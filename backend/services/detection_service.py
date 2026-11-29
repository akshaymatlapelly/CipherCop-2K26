import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional

import cv2
import numpy as np

from app.config import settings
from utils.logger import logger

SUPPORTED_COCO_CLASSES: Dict[int, str] = {
    0: "person",
    1: "bicycle",
    2: "car",
    3: "motorcycle",
    5: "bus",
    7: "truck",
}

REVERSE_COCO_CLASSES: Dict[str, int] = {v: k for k, v in SUPPORTED_COCO_CLASSES.items()}


class ModelLoadError(RuntimeError):
    """Raised explicitly when YOLO 11 Nano weights cannot be loaded."""


@dataclass
class DetectionItem:
    object_class: str
    class_id: int
    confidence: float
    bbox: List[float]  # [x1, y1, x2, y2]
    center: List[float]  # [cx, cy]
    tracking_id: Optional[int] = None


class YOLODetectorService:
    """Thread-safe wrapper around Ultralytics YOLO 11 Nano object detection."""

    def __init__(self) -> None:
        self._model: Optional[Any] = None
        self._load_error: Optional[str] = None
        self._loaded_path: Optional[str] = None

    def get_status(self) -> Dict[str, Any]:
        return {
            "model_name": Path(settings.yolo_model_path).name,
            "loaded": self._model is not None,
            "load_error": self._load_error,
            "supported_classes": list(SUPPORTED_COCO_CLASSES.values()),
        }

    @staticmethod
    def resolve_safe_yolo_arg() -> str:
        """Return a relative path when possible so Ultralytics does not strip apostrophes from parent dirs."""
        resolved = settings.resolved_yolo_path
        if resolved.exists():
            try:
                return os.path.relpath(resolved, Path.cwd())
            except ValueError:
                return str(resolved)
        return settings.yolo_model_path

    def load_model(self) -> Any:
        """Load YOLO 11 Nano weights safely without fabricating results on failure."""
        if self._model is not None:
            return self._model
        try:
            from ultralytics import YOLO  # type: ignore

            model_arg = self.resolve_safe_yolo_arg()
            logger.info("Loading Ultralytics YOLO11n weights from %s", model_arg)
            self._model = YOLO(model_arg)
            self._loaded_path = str(settings.resolved_yolo_path)
            self._load_error = None
            return self._model
        except Exception as exc:
            self._load_error = f"{type(exc).__name__}: {exc}"
            logger.error("Failed to load YOLO11n model: %s", self._load_error)
            raise ModelLoadError(
                f"Unable to load YOLO 11 Nano weights ({settings.yolo_model_path}): {self._load_error}"
            ) from exc

    def detect_frame(
        self,
        frame: np.ndarray,
        *,
        conf_threshold: float = 0.35,
        imgsz: int = 640,
        aerial_tiled_boost: bool = True,
    ) -> List[DetectionItem]:
        """Run YOLO 11 Nano detection with automatic batched 2x3 zoom tiling for small/aerial objects."""
        model = self.load_model()
        target_ids = list(SUPPORTED_COCO_CLASSES.keys())
        effective_conf = min(conf_threshold, 0.25)

        full_results = model.predict(
            source=frame,
            conf=effective_conf,
            classes=target_ids,
            imgsz=imgsz,
            verbose=False,
        )
        detections = self._parse_results(full_results)

        # If full-frame pass detects few objects on non-trivial frames (e.g., high-altitude drone footage),
        # run batched 2x3 zoomed tiles in a single forward call and merge with NMS.
        h, w = frame.shape[:2]
        if aerial_tiled_boost and len(detections) < 3 and w >= 320 and h >= 240:
            tile_conf = min(conf_threshold, 0.20)
            tiles: List[np.ndarray] = []
            offsets: List[tuple[int, int]] = []
            rows, cols = 2, 3
            pad_x = max(12, int(w * 0.03))
            pad_y = max(12, int(h * 0.03))

            for r in range(rows):
                for c in range(cols):
                    x1 = max(0, (c * w) // cols - (pad_x if c > 0 else 0))
                    x2 = min(w, ((c + 1) * w) // cols + (pad_x if c < cols - 1 else 0))
                    y1 = max(0, (r * h) // rows - (pad_y if r > 0 else 0))
                    y2 = min(h, ((r + 1) * h) // rows + (pad_y if r < rows - 1 else 0))
                    tiles.append(frame[y1:y2, x1:x2])
                    offsets.append((x1, y1))

            tile_results = model.predict(
                source=tiles,
                conf=tile_conf,
                classes=target_ids,
                imgsz=640,
                verbose=False,
            )

            merged: List[DetectionItem] = list(detections)
            for res, (ox, oy) in zip(tile_results, offsets):
                for item in self._parse_results([res]):
                    bx1, by1, bx2, by2 = item.bbox
                    gx1 = round(bx1 + ox, 2)
                    gy1 = round(by1 + oy, 2)
                    gx2 = round(bx2 + ox, 2)
                    gy2 = round(by2 + oy, 2)
                    merged.append(
                        DetectionItem(
                            object_class=item.object_class,
                            class_id=item.class_id,
                            confidence=item.confidence,
                            bbox=[gx1, gy1, gx2, gy2],
                            center=[round((gx1 + gx2) / 2.0, 2), round((gy1 + gy2) / 2.0, 2)],
                            tracking_id=None,
                        )
                    )
            detections = self._nms_merge(merged, iou_threshold=0.45)

        return detections

    @staticmethod
    def _nms_merge(detections: List[DetectionItem], *, iou_threshold: float = 0.45) -> List[DetectionItem]:
        """Deduplicate overlapping multi-tile detections per class."""
        if len(detections) <= 1:
            return detections
        boxes_xywh: List[List[float]] = []
        scores: List[float] = []
        for d in detections:
            x1, y1, x2, y2 = d.bbox
            boxes_xywh.append([x1, y1, max(1.0, x2 - x1), max(1.0, y2 - y1)])
            scores.append(float(d.confidence))

        indices = cv2.dnn.NMSBoxes(boxes_xywh, scores, score_threshold=0.05, nms_threshold=iou_threshold)
        if len(indices) == 0:
            return []
        flat_idx = np.array(indices).flatten().tolist()
        return [detections[i] for i in flat_idx]

    @staticmethod
    def _parse_results(results: Any) -> List[DetectionItem]:
        detections: List[DetectionItem] = []
        if not results:
            return detections
        result = results[0]
        boxes = getattr(result, "boxes", None)
        if boxes is None or len(boxes) == 0:
            return detections

        xyxy_list = boxes.xyxy.cpu().tolist()
        conf_list = boxes.conf.cpu().tolist()
        cls_list = boxes.cls.cpu().tolist()
        id_list = (
            boxes.id.int().cpu().tolist()
            if getattr(boxes, "id", None) is not None
            else [None] * len(xyxy_list)
        )

        for xyxy, conf, cls_id, track_id in zip(xyxy_list, conf_list, cls_list, id_list):
            int_cls = int(cls_id)
            if int_cls not in SUPPORTED_COCO_CLASSES:
                continue
            x1, y1, x2, y2 = [round(float(v), 2) for v in xyxy]
            cx = round((x1 + x2) / 2.0, 2)
            cy = round((y1 + y2) / 2.0, 2)
            detections.append(
                DetectionItem(
                    object_class=SUPPORTED_COCO_CLASSES[int_cls],
                    class_id=int_cls,
                    confidence=round(float(conf), 4),
                    bbox=[x1, y1, x2, y2],
                    center=[cx, cy],
                    tracking_id=int(track_id) if track_id is not None else None,
                )
            )
        return detections


yolo_detector = YOLODetectorService()
