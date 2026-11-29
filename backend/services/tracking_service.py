from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Set
import numpy as np

from app.config import settings
from services.detection_service import (
    SUPPORTED_COCO_CLASSES,
    DetectionItem,
    ModelLoadError,
    yolo_detector,
)


@dataclass
class TrackTrajectory:
    tracking_id: int
    object_class: str
    first_frame: int
    last_frame: int
    first_seen_sec: float
    last_seen_sec: float
    points: List[Dict[str, float]] = field(default_factory=list)
    zones_entered: Set[str] = field(default_factory=set)


class TrackStateManager:
    """Maintains multi-frame object trajectories, unique IDs, and zone membership."""

    def __init__(self, max_trajectory_points: int = 200) -> None:
        self.trajectories: Dict[int, TrackTrajectory] = {}
        self.unique_ids_by_class: Dict[str, Set[int]] = defaultdict(set)
        self.max_trajectory_points = max_trajectory_points

    def update(
        self,
        detections: List[DetectionItem],
        *,
        frame_number: int,
        timestamp_sec: float,
    ) -> None:
        for det in detections:
            if det.tracking_id is None:
                continue
            tid = det.tracking_id
            self.unique_ids_by_class[det.object_class].add(tid)
            if tid not in self.trajectories:
                self.trajectories[tid] = TrackTrajectory(
                    tracking_id=tid,
                    object_class=det.object_class,
                    first_frame=frame_number,
                    last_frame=frame_number,
                    first_seen_sec=round(timestamp_sec, 3),
                    last_seen_sec=round(timestamp_sec, 3),
                )
            traj = self.trajectories[tid]
            traj.last_frame = frame_number
            traj.last_seen_sec = round(timestamp_sec, 3)
            if len(traj.points) < self.max_trajectory_points:
                traj.points.append(
                    {
                        "frame": frame_number,
                        "t": round(timestamp_sec, 3),
                        "cx": det.center[0],
                        "cy": det.center[1],
                    }
                )

    def mark_zone_entry(self, tracking_id: int, zone_code: str) -> None:
        if tracking_id in self.trajectories:
            self.trajectories[tracking_id].zones_entered.add(zone_code)

    def summary(self) -> Dict[str, Any]:
        unique_counts = {cls_name: len(ids) for cls_name, ids in self.unique_ids_by_class.items()}
        return {
            "total_unique_tracked_objects": sum(unique_counts.values()),
            "unique_by_class": unique_counts,
            "tracks": [
                {
                    "tracking_id": t.tracking_id,
                    "object_class": t.object_class,
                    "first_frame": t.first_frame,
                    "last_frame": t.last_frame,
                    "first_seen_sec": t.first_seen_sec,
                    "last_seen_sec": t.last_seen_sec,
                    "zones_entered": sorted(t.zones_entered),
                    "points": t.points,
                }
                for t in sorted(self.trajectories.values(), key=lambda x: x.tracking_id)
            ],
        }


class _DetectionsAdapter:
    """Minimal NumPy-backed adapter compatible with Ultralytics BYTETracker.update."""

    def __init__(self, xywh: np.ndarray, conf: np.ndarray, cls: np.ndarray) -> None:
        self.xywh = xywh
        self.conf = conf
        self.cls = cls

    def __len__(self) -> int:
        return len(self.conf)

    def __getitem__(self, idx: Any) -> "_DetectionsAdapter":
        return _DetectionsAdapter(self.xywh[idx], self.conf[idx], self.cls[idx])


class ByteTrackService:
    """Isolated per-job ByteTrack tracker fed by YOLO 11 Nano (including multi-tile aerial detections)."""

    def __init__(self, tracker_config: Optional[str] = None) -> None:
        self.tracker_config = tracker_config or settings.tracker_config
        self._tracker: Optional[Any] = None

    def initialize_session(
        self,
        *,
        track_high_thresh: float = 0.20,
        track_low_thresh: float = 0.05,
        new_track_thresh: float = 0.20,
        track_buffer: int = 30,
        match_thresh: float = 0.85,
    ) -> None:
        """Load shared YOLO weights and instantiate an isolated BYTETracker instance."""
        try:
            from ultralytics.trackers.byte_tracker import BYTETracker  # type: ignore
            from ultralytics.utils import IterableSimpleNamespace  # type: ignore

            yolo_detector.load_model()
            args = IterableSimpleNamespace(
                tracker_type="bytetrack",
                track_high_thresh=track_high_thresh,
                track_low_thresh=track_low_thresh,
                new_track_thresh=new_track_thresh,
                track_buffer=track_buffer,
                match_thresh=match_thresh,
                fuse_score=False,
            )
            self._tracker = BYTETracker(args)
        except ModelLoadError:
            raise
        except Exception as exc:
            raise ModelLoadError(f"Failed to initialize ByteTrack session: {exc}") from exc

    def track_frame(
        self,
        frame: np.ndarray,
        *,
        conf_threshold: float = 0.35,
        imgsz: int = 640,
        aerial_tiled_boost: bool = True,
        strict_conf: bool = False,
        classes: Optional[List[int]] = None,
    ) -> List[DetectionItem]:
        """Run YOLO11n adaptive detection + ByteTrack association preserving persistent IDs."""
        if self._tracker is None:
            self.initialize_session()

        raw_dets = yolo_detector.detect_frame(
            frame,
            conf_threshold=conf_threshold,
            imgsz=imgsz,
            aerial_tiled_boost=aerial_tiled_boost,
            strict_conf=strict_conf,
            classes=classes,
        )
        return self.track_detections(frame, raw_dets)

    def track_detections(
        self,
        frame: np.ndarray,
        raw_dets: List[DetectionItem],
    ) -> List[DetectionItem]:
        """Run ByteTrack association on caller-provided detections."""
        if self._tracker is None:
            self.initialize_session()

        if not raw_dets:
            return []

        xywh = np.array(
            [
                [
                    (d.bbox[0] + d.bbox[2]) * 0.5,
                    (d.bbox[1] + d.bbox[3]) * 0.5,
                    max(1.0, d.bbox[2] - d.bbox[0]),
                    max(1.0, d.bbox[3] - d.bbox[1]),
                ]
                for d in raw_dets
            ],
            dtype=np.float32,
        )
        conf = np.array([d.confidence for d in raw_dets], dtype=np.float32)
        cls_arr = np.array([d.class_id for d in raw_dets], dtype=np.float32)

        tracked_rows = self._tracker.update(_DetectionsAdapter(xywh, conf, cls_arr), frame)  # type: ignore[union-attr]
        if tracked_rows is None or len(tracked_rows) == 0:
            return raw_dets

        tracked_items: List[DetectionItem] = []
        for row in tracked_rows:
            x1, y1, x2, y2, track_id, score, cls_id = row[:7]
            int_cls = int(cls_id)
            cls_name = SUPPORTED_COCO_CLASSES.get(int_cls, "person")
            bx1, by1, bx2, by2 = round(float(x1), 2), round(float(y1), 2), round(float(x2), 2), round(float(y2), 2)
            tracked_items.append(
                DetectionItem(
                    object_class=cls_name,
                    class_id=int_cls,
                    confidence=round(float(score), 4),
                    bbox=[bx1, by1, bx2, by2],
                    center=[round((bx1 + bx2) / 2.0, 2), round((by1 + by2) / 2.0, 2)],
                    tracking_id=int(track_id),
                )
            )
        return tracked_items

    def release(self) -> None:
        """Release per-job tracker state cleanly."""
        self._tracker = None
