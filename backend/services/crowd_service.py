from dataclasses import dataclass
from typing import Any, Dict, List, Optional
import numpy as np

from app.config import settings
from services.detection_service import DetectionItem


@dataclass
class CrowdEvaluationResult:
    person_count: int
    threshold_exceeded: bool
    triggered_alert: bool
    persistence_elapsed_sec: float
    max_cell_density_norm: float
    density_level: str
    high_density_triggered: bool
    grid_counts: List[List[int]]
    grid_normalized: List[List[float]]


class CrowdAnalyzer:
    """Computes per-frame crowd counts, temporal persistence, and image-space density heatmaps.

    IMPORTANT: Density values represent image-space grid occupancy, NOT calibrated
    real-world persons-per-square-metre density.
    """

    def __init__(
        self,
        *,
        crowd_threshold: int = 10,
        persistence_duration_sec: float = 2.0,
        cooldown_duration_sec: float = 20.0,
        grid_rows: int = settings.heatmap_grid_rows,
        grid_cols: int = settings.heatmap_grid_cols,
        low_density_max: float = 0.33,
        medium_density_max: float = 0.66,
    ) -> None:
        self.crowd_threshold = max(1, crowd_threshold)
        self.persistence_duration_sec = max(0.0, persistence_duration_sec)
        self.cooldown_duration_sec = max(0.0, cooldown_duration_sec)
        self.grid_rows = max(2, grid_rows)
        self.grid_cols = max(2, grid_cols)
        self.low_density_max = low_density_max
        self.medium_density_max = medium_density_max

        self._exceed_start_ts: Optional[float] = None
        self._last_threshold_alert_ts: Optional[float] = None
        self._high_density_start_ts: Optional[float] = None
        self._last_density_alert_ts: Optional[float] = None
        self._accumulated_grid = np.zeros((self.grid_rows, self.grid_cols), dtype=np.float64)
        self._frames_analyzed = 0
        self._peak_person_count = 0

    def evaluate_frame(
        self,
        detections: List[DetectionItem],
        *,
        frame_width: int,
        frame_height: int,
        timestamp_sec: float,
    ) -> CrowdEvaluationResult:
        people = [d for d in detections if d.object_class == "person"]
        person_count = len(people)
        self._frames_analyzed += 1
        self._peak_person_count = max(self._peak_person_count, person_count)

        # Build image-space grid counts
        grid = np.zeros((self.grid_rows, self.grid_cols), dtype=np.int32)
        safe_w = max(1, frame_width)
        safe_h = max(1, frame_height)
        for person in people:
            cx, cy = person.center
            col = min(self.grid_cols - 1, max(0, int((cx / safe_w) * self.grid_cols)))
            row = min(self.grid_rows - 1, max(0, int((cy / safe_h) * self.grid_rows)))
            grid[row, col] += 1

        self._accumulated_grid += grid
        max_cell = int(grid.max()) if grid.size > 0 else 0
        # Normalize relative to local saturation reference (max(4, crowd_threshold / 2))
        norm_ref = max(4.0, self.crowd_threshold / 2.0)
        normalized = np.clip(grid.astype(np.float64) / norm_ref, 0.0, 1.0)
        max_norm = round(float(normalized.max()), 3) if normalized.size > 0 else 0.0

        if max_norm <= self.low_density_max:
            density_level = "low"
        elif max_norm <= self.medium_density_max:
            density_level = "medium"
        else:
            density_level = "high"

        # Temporal persistence for crowd threshold
        threshold_exceeded = person_count >= self.crowd_threshold
        persistence_elapsed = 0.0
        triggered_alert = False

        if threshold_exceeded:
            if self._exceed_start_ts is None:
                self._exceed_start_ts = timestamp_sec
            persistence_elapsed = round(timestamp_sec - self._exceed_start_ts, 2)
            cooldown_ok = (
                self._last_threshold_alert_ts is None
                or (timestamp_sec - self._last_threshold_alert_ts) >= self.cooldown_duration_sec
            )
            if persistence_elapsed >= self.persistence_duration_sec and cooldown_ok:
                triggered_alert = True
                self._last_threshold_alert_ts = timestamp_sec
        else:
            self._exceed_start_ts = None

        # Temporal persistence for high image-space crowd density cell
        high_density_triggered = False
        if density_level == "high" and max_cell >= 2:
            if self._high_density_start_ts is None:
                self._high_density_start_ts = timestamp_sec
            dens_elapsed = timestamp_sec - self._high_density_start_ts
            dens_cooldown_ok = (
                self._last_density_alert_ts is None
                or (timestamp_sec - self._last_density_alert_ts) >= self.cooldown_duration_sec
            )
            if dens_elapsed >= self.persistence_duration_sec and dens_cooldown_ok:
                high_density_triggered = True
                self._last_density_alert_ts = timestamp_sec
        else:
            self._high_density_start_ts = None

        return CrowdEvaluationResult(
            person_count=person_count,
            threshold_exceeded=threshold_exceeded,
            triggered_alert=triggered_alert,
            persistence_elapsed_sec=persistence_elapsed,
            max_cell_density_norm=max_norm,
            density_level=density_level,
            high_density_triggered=high_density_triggered,
            grid_counts=grid.tolist(),
            grid_normalized=np.round(normalized, 3).tolist(),
        )

    def build_heatmap_summary(self) -> Dict[str, Any]:
        """Return aggregated image-space crowd density matrix for frontend visualization."""
        avg_grid = (
            self._accumulated_grid / float(self._frames_analyzed)
            if self._frames_analyzed > 0
            else self._accumulated_grid
        )
        peak_val = float(avg_grid.max()) if avg_grid.size > 0 else 0.0
        norm_avg = (avg_grid / peak_val) if peak_val > 0 else avg_grid
        return {
            "density_type": "image_space_crowd_density_heatmap",
            "calibration_note": "Image-space grid occupancy only; not calibrated ground-plane persons-per-square-metre.",
            "grid_rows": self.grid_rows,
            "grid_cols": self.grid_cols,
            "frames_analyzed": self._frames_analyzed,
            "peak_person_count": self._peak_person_count,
            "density_ranges": {
                "low": [0.0, self.low_density_max],
                "medium": [self.low_density_max, self.medium_density_max],
                "high": [self.medium_density_max, 1.0],
            },
            "mean_occupancy_matrix": np.round(avg_grid, 3).tolist(),
            "normalized_heatmap_matrix": np.round(norm_avg, 3).tolist(),
        }
