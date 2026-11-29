# CENTRIX SENTINEL

> **"SEE THE SIGNAL. REVIEW THE CONTEXT. ACT WITH CONFIDENCE."**
> **PROTOTYPE — CipherCop 2026 | Track 1: AI for Smart Public Safety**

---

## 1. Project Introduction

**Centrix Sentinel** is a prototype AI-assisted aerial surveillance and geospatial incident-awareness platform designed as a government-grade public-safety command-and-control portal. It analyses authorized aerial surveillance recordings using **Ultralytics YOLO 11 Nano** and **ByteTrack**, monitors configured crowd-density and restricted-zone rules, presents geospatial situational context, and maintains a human-reviewable incident and audit trail.

**Core Responsible AI Principle:**
> *"AI identifies observable conditions. Human operators review the evidence and make decisions."*

---

## 2. Problem Statement

Public-safety and civic operations teams reviewing aerial UAV or elevated mast video feeds face high-volume footage, fragmented tooling between video review and GIS mapping, uncalibrated alerts without persistence or cooldown logic, and opaque black-box detections lacking human accountability.

---

## 3. Proposed Solution

Centrix Sentinel unifies video ingestion, YOLO 11 Nano object detection, ByteTrack multi-object tracking, image-space crowd intelligence, polygon zone monitoring, rule-based alert prioritization, Leaflet geospatial context, human-in-the-loop incident review, and CSV/PDF reporting inside a restrained navy/slate command-and-control portal.

---

## 4. Key Features

- **12-Module Operations Portal**: Overview Dashboard, Video Surveillance, Live Monitoring, Crowd Intelligence, Geospatial Intelligence, Incident Management, Incident Timeline, Analytics & Reports, Camera Management, Zone Configuration, Audit Logs, and System Settings.
- **YOLO 11 Nano + ByteTrack Pipeline**: Frame-level detection across COCO classes (`person`, `bicycle`, `car`, `motorcycle`, `bus`, `truck`) with persistent tracking IDs and object movement trails.
- **Crowd Intelligence**: Per-frame person counts, temporal persistence + cooldown thresholds, and normalized image-space crowd-density heatmaps (`low`, `medium`, `high`).
- **Restricted-Zone Polygon Monitoring**: Normalized video-frame polygon intersection checks using Shapely and bounding-box bottom-center reference points, with per-class filtering and cooldown suppression.
- **Human-in-the-Loop Incident Review**: Explainable rule-triggered alerts with captured frame evidence snapshots, deterministic factual summaries, operator review workflows (`under_review`, `verified`, `resolved`, `dismissed`), and immutable-style audit logs.
- **Strict Demo vs. Actual Separation**: Top-header mode toggle isolating clearly badged `DEMO DATA` from real uploaded/processed records (`ACTUAL MODEL INFERENCE`).
- **CSV & PDF Briefing Export**: Server-side Pandas CSV and ReportLab PDF exports filtered by date, severity, category, and camera.

---

## 5. Technology Stack

- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS, React Router, Axios, Lucide React, Recharts, Leaflet & React Leaflet.
- **Backend**: Python 3.14, FastAPI, Uvicorn, SQLAlchemy, SQLite, Pydantic & Pydantic Settings, Python Multipart, OpenCV (`opencv-python`), Ultralytics YOLO 11 Nano (`ultralytics`), ByteTrack (`lap`), NumPy, Pandas, Shapely, ReportLab, Pytest & HTTPX.

---

## 6. System Architecture

- **Frontend (`frontend/`)**: SPA structured into `layouts/`, `pages/`, `components/`, `services/` (12 modular Axios API service files), `contexts/` (`AuthContext`, `DemoModeContext`, `ToastContext`), `hooks/`, `types/`, and `utils/`.
- **Backend (`backend/`)**: Modular FastAPI application with routers in `api/`, domain logic in `services/`, ORM models in `models/`, SQLite persistence in `database/`, and background processing (`ThreadPoolExecutor` + WebSocket `/ws/jobs` progress broadcaster).
- **Strict Separation**: All Python/CV/DB logic remains inside `backend/`; all React/TS UI code remains inside `frontend/`.

---

## 7. Folder Structure

```text
CENTRIX-SENTINEL/
├── backend/
│   ├── app/                # Settings & environment config
│   ├── models/             # 9 SQLAlchemy ORM models
│   ├── services/           # Ingestion, YOLO11n, ByteTrack, Crowd, Zone, Alert, Export, Audit
│   ├── api/                # FastAPI routers mounted at /api and /api/v1
│   ├── database/           # SQLite engine, column migrations, rule & demo seeding
│   ├── utils/              # Logging, auth header context, path-safe file helpers, schemas
│   ├── uploads/            # Original uploaded surveillance videos
│   ├── processed/          # Annotated WebM/MP4 processed videos
│   ├── evidence/           # Captured JPEG incident evidence frames
│   ├── exports/            # Generated CSV and PDF reports
│   ├── tests/              # Automated pytest suite
│   ├── requirements.txt
│   ├── .env.example
│   └── main.py
├── frontend/
│   ├── public/             # Bundled synthetic demo_surveillance_sample.webm
│   ├── src/
│   │   ├── components/     # 24 reusable government command UI components
│   │   ├── contexts/       # Auth, DemoMode, Toast providers
│   │   ├── hooks/          # Clock & WebSocket job progress hooks
│   │   ├── layouts/        # Top header, collapsible sidebar, footer notice
│   │   ├── pages/          # 12 operational portal pages
│   │   ├── services/       # Modular Axios API service layer
│   │   ├── styles/         # Tailwind & Leaflet styles
│   │   ├── types/          # TypeScript domain contracts
│   │   └── utils/          # Formatting helpers
│   ├── .env.example
│   ├── package.json
│   └── vite.config.ts
└── README.md
```

---

## 8. Database Structure

SQLite (`backend/database/centrix_sentinel.db`) managed via SQLAlchemy ORM (`backend/models/`):
1. `cameras` — Registered aerial/mast camera metadata and GPS coordinates.
2. `zones` — Geospatial metadata + normalized image-space polygon coordinates, monitored classes, and cooldowns.
3. `video_jobs` — Uploaded recording metadata, processing parameters, processed video path, and heatmap matrix.
4. `processing_jobs` — Per-run execution progress (`current_frame`, `total_frames`, `processing_fps`, `avg_frame_time_ms`).
5. `detections` — Persisted frame-level YOLO11n + ByteTrack detections indexed by `(video_id, frame_number)` and `(video_id, tracking_id)`.
6. `alert_rules` — Configurable thresholds, persistence durations, cooldowns, and rule severities.
7. `incidents` — Observable-condition alerts linked to camera, zone, video, rule, and evidence path.
8. `operator_reviews` — Human verification remarks and status transition history.
9. `audit_logs` — Operational audit trail for uploads, processing, reviews, CRUD mutations, and exports.

---

## 9. API Documentation

Interactive OpenAPI docs are available at `http://127.0.0.1:8000/docs`. Key routes (mounted at `/api` and mirrored at `/api/v1`):

- **Health & System**: `GET /api/health`, `GET /api/dashboard/summary`, `GET /api/system/metrics`, `GET /api/demo/summary`, `GET /api/settings`
- **Videos & AI Pipeline**: `POST /api/videos/upload`, `GET /api/videos`, `GET/DELETE /api/videos/{video_id}`, `POST /api/videos/{video_id}/process`, `GET /api/videos/{video_id}/status`, `GET /api/videos/{video_id}/detections`, `GET /api/videos/{video_id}/tracks`, `GET /api/videos/{video_id}/original`, `GET /api/videos/{video_id}/processed`
- **Cameras & Zones**: `GET/POST /api/cameras`, `GET/PATCH/DELETE /api/cameras/{camera_id}`, `GET /api/cameras/{camera_id}/recordings`, `GET /api/cameras/{camera_id}/incidents`, `GET/POST /api/zones`, `GET/PATCH/DELETE /api/zones/{zone_id}`
- **Alerts & Incidents**: `GET /api/alerts`, `GET/POST /api/alerts/rules`, `PATCH /api/alerts/rules/{rule_id}`, `GET/POST /api/incidents`, `GET /api/incidents/timeline`, `GET /api/incidents/{incident_id}/evidence`, `GET /api/incidents/{incident_id}/reviews`, `PATCH /api/incidents/{incident_id}/review`
- **Geospatial, Analytics, Reports & Audit**: `GET /api/geospatial/cameras`, `/incidents`, `/zones`, `GET /api/analytics/overview`, `/crowd`, `/vehicles`, `/incidents`, `GET /api/reports/csv`, `GET /api/reports/pdf`, `GET /api/audit-logs`, `WS /ws/jobs`, `WS /ws/jobs/{video_id}`

---

## 10. Frontend Installation

```powershell
cd frontend
npm install
```

## 11. Backend Installation

```powershell
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

## 12. Environment Configuration

- Backend: copy `backend/.env.example` to `backend/.env` (optional; safe prototype defaults apply automatically).
- Frontend: copy `frontend/.env.example` to `frontend/.env` (`VITE_API_BASE_URL=http://127.0.0.1:8000` or `/api` for Vite proxy).

## 13. YOLO Model Setup

The backend loads Ultralytics YOLO 11 Nano via `YOLO_MODEL_PATH=yolo11n.pt` (stored in `backend/yolo11n.pt`). On first run with internet access, Ultralytics downloads `yolo11n.pt` (`~5.4 MB`). If weights cannot load, the backend raises an explicit `ModelLoadError` and never fabricates synthetic detections.

## 14. ByteTrack Setup

ByteTrack tracking uses `TRACKER_CONFIG=bytetrack.yaml` bundled with `ultralytics` and requires `lap==0.5.14` (included in `backend/requirements.txt`). Each processing job initializes an isolated tracker session so track IDs never leak across videos.

---

## 15. Running Instructions

Start backend and frontend in two separate terminals:

**Terminal 1 — Backend:**
```powershell
cd backend
.venv\Scripts\activate
uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

**Terminal 2 — Frontend:**
```powershell
cd frontend
npm run dev
```

Open `http://localhost:5173` in a desktop browser.

---

## 16. Demo Mode Instructions

- The top header displays a **`DEMO DATA: ON` / `ACTUAL ONLY`** toggle.
- In **`Live Monitoring -> MODE A: DEMO EXPERIENCE`**, Centrix Sentinel plays the bundled synthetic video (`/demo_surveillance_sample.webm`) alongside explicitly labeled `DEMO DATA` camera, zone, heatmap, and incident records.

## 17. Actual Video-Processing Instructions

1. Toggle **`ACTUAL ONLY`** in the top header (or keep `DEMO DATA: ON` while testing).
2. Register a camera in **Camera Management** with valid latitude/longitude.
3. Configure a **Restricted** or **Crowd Threshold** zone in **Zone Configuration** using the Video-Frame Polygon Editor.
4. Go to **Video Surveillance**, upload an `.mp4`, `.mov`, `.avi`, `.mkv`, or `.webm` video linked to the camera, and click **`PROCESS VIDEO`**.
5. Inspect **`ACTUAL MODEL INFERENCE`** bounding boxes, ByteTrack `#ID` movement trails, image-space crowd heatmaps, generated rule alerts, captured JPEG evidence, and CSV/PDF reports.

---

## 18. Testing Instructions

```powershell
# Backend unit + YOLO/ByteTrack pipeline integration tests
cd backend
.venv\Scripts\pytest.exe tests -v

# Frontend TypeScript check & production build
cd frontend
npm run build
```

---

## 19. Current Limitations

- **Prototype Status**: Designed for authorized surveillance recording analysis; not production-hardened or certified for operational government deployment.
- **No Live Hardware Ingestion**: Does not connect to live RTSP or UAV drone radio telemetry streams yet.
- **Camera-Level Geospatial Coordinates**: Maps registered camera coordinates; per-object GPS localization requires calibrated drone gimbal/DEM telemetry.
- **Image-Space Crowd Density**: Density matrices reflect pixel-grid occupancy, not calibrated real-world persons-per-square-metre.
- **Ground-Truth Metrics Omitted**: Precision, recall, and false-positive percentages are omitted until evaluated against a labelled validation dataset.

## 20. Future Enhancements

- Authorized RTSP / WebRTC UAV stream ingestion with MAVLink gimbal telemetry for ground-plane GPS projection.
- Role-based SSO/OAuth2 authentication and PostgreSQL + PostGIS database scaling.
- Calibrated homography projection for metric crowd density estimation and ground-truth evaluation benchmark suite.
