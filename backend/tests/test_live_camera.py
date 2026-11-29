import os
import sys
import time
from pathlib import Path
from unittest.mock import patch

import cv2
import numpy as np
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

TEST_DB_PATH = BACKEND_DIR / "database" / "test_live_camera.db"
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB_PATH.as_posix()}"

from database.session import Base, engine, init_db  # noqa: E402
from main import app  # noqa: E402
from services.detection_service import DetectionItem  # noqa: E402
from services.live_camera_service import build_droidcam_candidate_urls  # noqa: E402


class _FakeVideoCapture:
    def __init__(self) -> None:
        self._open = True
        self._frame = np.full((240, 320, 3), 140, dtype=np.uint8)

    def isOpened(self) -> bool:
        return self._open

    def set(self, *_args, **_kwargs) -> bool:
        return True

    def read(self):
        if not self._open:
            return False, None
        return True, self._frame.copy()

    def release(self) -> None:
        self._open = False


def setup_module() -> None:
    if TEST_DB_PATH.exists():
        TEST_DB_PATH.unlink()
    Base.metadata.drop_all(bind=engine)
    init_db()


def teardown_module() -> None:
    engine.dispose()
    if TEST_DB_PATH.exists():
        TEST_DB_PATH.unlink()


def test_live_camera_endpoints_require_authorized_operator() -> None:
    with TestClient(app) as client:
        assert client.get("/api/live-camera/devices").status_code == 401
        assert (
            client.get(
                "/api/live-camera/status", headers={"X-Operator-Id": "Unauthenticated"}
            ).status_code
            == 401
        )
        assert (
            client.post(
                "/api/live-camera/connect",
                json={"device_index": 1},
                headers={"X-Operator-Id": "Unauthenticated"},
            ).status_code
            == 401
        )


def test_live_camera_connect_start_stop_disconnect_lifecycle() -> None:
    fake_cap = _FakeVideoCapture()
    fake_det = [
        DetectionItem(
            object_class="person",
            class_id=0,
            confidence=0.88,
            bbox=[40.0, 50.0, 120.0, 200.0],
            center=[80.0, 125.0],
            tracking_id=7,
        )
    ]

    with (
        patch(
            "services.live_camera_service._open_camera_capture",
            return_value=(fake_cap, "MSMF"),
        ),
        patch("services.tracking_service.ByteTrackService.initialize_session", return_value=None),
        patch("services.tracking_service.ByteTrackService.track_frame", return_value=fake_det),
    ):
        headers = {"X-Operator-Id": "Duty Officer Test"}
        with TestClient(app) as client:
            c_res = client.post(
                "/api/live-camera/connect",
                json={"device_index": 1, "device_name": "DroidCam Video"},
                headers=headers,
            )
            assert c_res.status_code == 200
            assert c_res.json()["connection_status"] == "connected"
            assert c_res.json()["resolution"] == "320x240"

            s_res = client.post(
                "/api/live-camera/start",
                json={"confidence_threshold": 0.35, "crowd_threshold": 5},
                headers=headers,
            )
            assert s_res.status_code == 200
            assert s_res.json()["processing_status"] == "monitoring"

            f_res = client.get("/api/live-camera/frame.jpg", headers=headers)
            assert f_res.status_code in (200, 204)

            stop_res = client.post("/api/live-camera/stop", headers=headers)
            assert stop_res.status_code == 200
            assert stop_res.json()["processing_status"] == "idle"

            disc_res = client.post("/api/live-camera/disconnect", headers=headers)
            assert disc_res.status_code == 200
            assert disc_res.json()["connection_status"] == "disconnected"
            assert not fake_cap.isOpened()


def test_droidcam_ip_url_builder_and_connect_via_ip() -> None:
    urls, label = build_droidcam_candidate_urls("192.168.1.45", port=4747)
    assert urls[0] == "http://192.168.1.45:4747/video"
    assert "192.168.1.45:4747" in label

    headers = {"X-Operator-Id": "Duty Officer Test"}
    with TestClient(app) as client:
        bad = client.post(
            "/api/live-camera/connect",
            json={"stream_url": "file:///etc/passwd"},
            headers=headers,
        )
        assert bad.status_code == 400

    fake_cap = _FakeVideoCapture()
    with patch(
        "services.live_camera_service._open_stream_url_capture",
        return_value=(fake_cap, "HTTP_MJPEG", "http://192.168.1.45:4747/video", label),
    ):
        with TestClient(app) as client:
            res = client.post(
                "/api/live-camera/connect",
                json={"ip_address": "192.168.1.45", "port": 4747},
                headers=headers,
            )
            assert res.status_code == 200
            assert res.json()["connection_status"] == "connected"
            assert res.json()["source_type"] == "ip_stream"

            client.post("/api/live-camera/disconnect", headers=headers)


def test_live_camera_multi_person_face_watchlist_and_alarm_flow() -> None:
    headers = {"X-Operator-Id": "Duty Officer Test"}
    blank = np.full((120, 120, 3), 190, dtype=np.uint8)
    ok_jpg, jpg_buf = cv2.imencode(".jpg", blank)
    assert ok_jpg
    raw_jpg = jpg_buf.tobytes()

    with TestClient(app) as client:
        # Unauthenticated upload blocked
        assert (
            client.post(
                "/api/live-camera/watchlist",
                files=[("photos", ("p1.jpg", raw_jpg, "image/jpeg"))],
                headers={"X-Operator-Id": "Unauthenticated"},
            ).status_code
            == 401
        )

        # Clear any existing targets first
        clr = client.delete("/api/live-camera/watchlist", headers=headers)
        assert clr.status_code == 200
        assert clr.json()["watchlist_count"] == 0

        # Real YuNet validation rejects blank image with 422
        no_face = client.post(
            "/api/live-camera/watchlist",
            files=[("photos", ("blank.jpg", raw_jpg, "image/jpeg"))],
            headers=headers,
        )
        assert no_face.status_code == 422

    fake_feat = np.ones((1, 128), dtype=np.float32)
    fake_crop = np.full((96, 96, 3), 120, dtype=np.uint8)
    with patch(
        "services.face_scan_service.face_scan_service.extract_reference_face",
        return_value=(fake_feat, fake_crop, 0.94),
    ):
        with TestClient(app) as client:
            # Upload 3 persons at once with labels
            add_res = client.post(
                "/api/live-camera/watchlist",
                files=[
                    ("photos", ("person1.jpg", raw_jpg, "image/jpeg")),
                    ("photos", ("person2.jpg", raw_jpg, "image/jpeg")),
                    ("photos", ("person3.jpg", raw_jpg, "image/jpeg")),
                ],
                data={"labels_json": '["Alpha", "Bravo", "Charlie"]', "similarity_threshold": "0.40"},
                headers=headers,
            )
            assert add_res.status_code == 200
            body = add_res.json()
            assert len(body["added"]) == 3
            assert body["status"]["watchlist_count"] == 3
            assert [t["label"] for t in body["status"]["watchlist_targets"]] == ["Alpha", "Bravo", "Charlie"]

            # Settings update
            set_res = client.patch(
                "/api/live-camera/watchlist/settings",
                json={"face_detection_enabled": False, "similarity_threshold": 0.45},
                headers=headers,
            )
            assert set_res.status_code == 200
            assert set_res.json()["face_detection_enabled"] is False
            assert set_res.json()["face_similarity_threshold"] == 0.45

            # Re-enable and verify live frame match triggers alert_seq + incident
            client.patch(
                "/api/live-camera/watchlist/settings",
                json={"face_detection_enabled": True, "similarity_threshold": 0.38},
                headers=headers,
            )
            target_id = body["added"][0]["target_id"]
            fake_match = [
                {
                    "bbox": [40.0, 30.0, 140.0, 160.0],
                    "face_confidence": 0.95,
                    "matched": True,
                    "target_id": target_id,
                    "target_label": "Alpha",
                    "preview_url": body["added"][0]["preview_url"],
                    "similarity": 0.64,
                }
            ]
            fake_cap = _FakeVideoCapture()
            with (
                patch(
                    "services.live_camera_service._open_camera_capture",
                    return_value=(fake_cap, "MSMF"),
                ),
                patch("services.tracking_service.ByteTrackService.initialize_session", return_value=None),
                patch("services.tracking_service.ByteTrackService.track_frame", return_value=[]),
                patch(
                    "services.face_scan_service.face_scan_service.match_frame_against_watchlist",
                    return_value=fake_match,
                ),
            ):
                client.post(
                    "/api/live-camera/connect",
                    json={"device_index": 1, "device_name": "DroidCam Video"},
                    headers=headers,
                )
                client.post(
                    "/api/live-camera/start",
                    json={"confidence_threshold": 0.35},
                    headers=headers,
                )
                status_data = {}
                for _ in range(30):
                    time.sleep(0.08)
                    status_data = client.get("/api/live-camera/status", headers=headers).json()
                    if (status_data.get("face_alert_seq") or 0) > 0:
                        break
                assert (status_data.get("face_alert_seq") or 0) >= 1
                assert len(status_data.get("active_face_matches") or []) == 1
                assert status_data["active_face_matches"][0]["label"] == "Alpha"
                inc_code = status_data.get("last_face_alert", {}).get("incident_code", "")
                assert inc_code.startswith("INC-")

                # Test silencing stops alarm and moves open incident to under_review
                sil_res = client.post("/api/live-camera/watchlist/silence", headers=headers)
                assert sil_res.status_code == 200
                assert sil_res.json()["active_face_matches"] == []
                assert sil_res.json()["last_face_alert"] is None
                open_face_inc = [
                    i
                    for i in client.get("/api/incidents?status=open", headers=headers).json()
                    if i["incident_code"] == inc_code
                ]
                assert open_face_inc == []

                client.post("/api/live-camera/disconnect", headers=headers)

            # Verify a single transient frame glitch does NOT trigger face_alert_seq
            transient_match = [
                {
                    "bbox": [40.0, 30.0, 140.0, 160.0],
                    "face_confidence": 0.92,
                    "matched": True,
                    "target_id": target_id,
                    "target_label": "Alpha",
                    "preview_url": body["added"][0]["preview_url"],
                    "similarity": 0.61,
                }
            ]
            non_match = [
                {
                    "bbox": [40.0, 30.0, 140.0, 160.0],
                    "face_confidence": 0.92,
                    "matched": False,
                    "target_id": None,
                    "target_label": None,
                    "preview_url": None,
                    "similarity": 0.39,
                }
            ]
            call_counter = {"n": 0}

            def _single_glitch(*_args, **_kwargs):
                call_counter["n"] += 1
                return transient_match if call_counter["n"] == 1 else non_match

            fake_cap2 = _FakeVideoCapture()
            with (
                patch(
                    "services.live_camera_service._open_camera_capture",
                    return_value=(fake_cap2, "MSMF"),
                ),
                patch("services.tracking_service.ByteTrackService.initialize_session", return_value=None),
                patch("services.tracking_service.ByteTrackService.track_frame", return_value=[]),
                patch(
                    "services.face_scan_service.face_scan_service.match_frame_against_watchlist",
                    side_effect=_single_glitch,
                ),
            ):
                before_seq = client.get("/api/live-camera/status", headers=headers).json()["face_alert_seq"]
                client.post(
                    "/api/live-camera/connect",
                    json={"device_index": 1, "device_name": "DroidCam Video"},
                    headers=headers,
                )
                client.post("/api/live-camera/start", json={"confidence_threshold": 0.35}, headers=headers)
                time.sleep(0.35)
                after_st = client.get("/api/live-camera/status", headers=headers).json()
                assert after_st["face_alert_seq"] == before_seq
                assert after_st["active_face_matches"] == []
                client.post("/api/live-camera/disconnect", headers=headers)

            # Remove one and clear remaining
            del_res = client.delete(f"/api/live-camera/watchlist/{target_id}", headers=headers)
            assert del_res.status_code == 200
            assert del_res.json()["watchlist_count"] == 2
            clr_res = client.delete("/api/live-camera/watchlist", headers=headers)
            assert clr_res.status_code == 200
            assert clr_res.json()["watchlist_count"] == 0

