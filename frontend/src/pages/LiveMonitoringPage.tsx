import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  BellOff,
  Camera as CameraIcon,
  Car,
  Play,
  Plug,
  PowerOff,
  Radio,
  RefreshCw,
  ScanFace,
  ShieldAlert,
  Smartphone,
  Square,
  Trash2,
  Upload,
  UserCheck,
  Users,
  Video,
  Volume2,
  VolumeX,
} from "lucide-react";
import { CameraCard } from "../components/CameraCard";
import { DemoDataBadge } from "../components/DemoDataBadge";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { LoadingSkeleton } from "../components/LoadingSkeleton";
import { PageHeader } from "../components/PageHeader";
import { SeverityBadge } from "../components/SeverityBadge";
import { StatusBadge } from "../components/StatusBadge";
import { VideoPlayer } from "../components/VideoPlayer";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { extractApiError, sentinelApi } from "../services/api";
import { alarmAudio } from "../utils/alarmAudio";
import type {
  Camera,
  CameraDeviceInfo,
  CameraStatus,
  DetectionRecord,
  LiveCameraStatus,
  TrackSummary,
  VideoJob,
} from "../types";

type MonitoringMode = "live_droidcam" | "actual" | "demo";

const EMPTY_LIVE_STATUS: LiveCameraStatus = {
  connection_status: "disconnected",
  processing_status: "idle",
  device_index: null,
  device_name: null,
  backend: null,
  linked_camera_id: null,
  linked_camera_code: null,
  width: 0,
  height: 0,
  resolution: "—",
  capture_fps: 0,
  processing_fps: 0,
  frames_captured: 0,
  frames_processed: 0,
  person_count: 0,
  vehicle_count: 0,
  detections_by_class: {},
  active_tracking_ids: [],
  detections: [],
  recent_incidents: [],
  last_error: null,
  connected_at: null,
  last_frame_at: null,
  frame_seq: 0,
  face_detection_enabled: true,
  face_similarity_threshold: 0.50,
  watchlist_count: 0,
  watchlist_targets: [],
  face_detections: [],
  active_face_matches: [],
  last_face_alert: null,
  face_alert_seq: 0,
};

export const LiveMonitoringPage: React.FC = () => {
  const navigate = useNavigate();
  const { operator } = useAuth();
  const { notify } = useToast();

  const [mode, setMode] = useState<MonitoringMode>("live_droidcam");

  // Live DroidCam Hardware & IP Stream State
  const [connectSource, setConnectSource] = useState<"ip" | "webcam">("ip");
  const [phoneIpInput, setPhoneIpInput] = useState<string>(() => {
    try {
      return localStorage.getItem("centrix_droidcam_last_ip") || "";
    } catch {
      return "";
    }
  });
  const [phonePort, setPhonePort] = useState<string>("4747");
  const [devices, setDevices] = useState<CameraDeviceInfo[]>([]);
  const [selectedDeviceIndex, setSelectedDeviceIndex] = useState<number | "">("");
  const [linkedCameraId, setLinkedCameraId] = useState<string>("");
  const [confidenceThreshold, setConfidenceThreshold] = useState<number>(0.35);
  const [crowdThreshold, setCrowdThreshold] = useState<string>("5");
  const [enableCrowdAlerts, setEnableCrowdAlerts] = useState<boolean>(true);
  const [enableZoneAlerts, setEnableZoneAlerts] = useState<boolean>(true);

  const [liveStatus, setLiveStatus] = useState<LiveCameraStatus>(EMPTY_LIVE_STATUS);
  const [hasLiveFrame, setHasLiveFrame] = useState<boolean>(false);
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [scanningDevices, setScanningDevices] = useState<boolean>(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const liveImgRef = useRef<HTMLImageElement | null>(null);
  const lastBlobUrlRef = useRef<string | null>(null);
  const hasLiveFrameRef = useRef<boolean>(false);

  // Live Multi-Person Facial Watchlist & Alarm State
  const [faceLabelInput, setFaceLabelInput] = useState<string>("");
  const [uploadingFaces, setUploadingFaces] = useState<boolean>(false);
  const [alarmSoundEnabled, setAlarmSoundEnabled] = useState<boolean>(() => !alarmAudio.isMuted());
  const [activeLiveAlarm, setActiveLiveAlarm] = useState<boolean>(false);
  const alarmSoundEnabledRef = useRef<boolean>(!alarmAudio.isMuted());
  const lastHandledAlertSeqRef = useRef<number>(0);
  const faceFileInputRef = useRef<HTMLInputElement | null>(null);

  // Existing Processed Recording & Demo Experience State
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [videos, setVideos] = useState<VideoJob[]>([]);
  const [selectedCamera, setSelectedCamera] = useState<Camera | null>(null);
  const [selectedVideo, setSelectedVideo] = useState<VideoJob | null>(null);
  const [detections, setDetections] = useState<DetectionRecord[]>([]);
  const [tracks, setTracks] = useState<TrackSummary[]>([]);
  const [showOverlay, setShowOverlay] = useState(true);
  const [showTrails, setShowTrails] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshDevices = useCallback(async () => {
    setScanningDevices(true);
    try {
      const res = await sentinelApi.discoverLiveCameras();
      setDevices(res.devices);
      setSelectedDeviceIndex((prev) => {
        if (prev !== "" && res.devices.some((d) => d.index === prev)) return prev;
        return res.recommended_index !== null ? res.recommended_index : "";
      });
    } catch (err) {
      notify({
        type: "warning",
        title: "Device Scan Failed",
        message: extractApiError(err),
      });
    } finally {
      setScanningDevices(false);
    }
  }, [notify]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [camRes, vidRes, liveSt] = await Promise.all([
        sentinelApi.listCameras(),
        sentinelApi.listVideoJobs(),
        sentinelApi.getLiveCameraStatus().catch(() => EMPTY_LIVE_STATUS),
      ]);
      setCameras(camRes);
      const realCompleted = vidRes.filter((v) => !v.is_demo_data && v.processed_path);
      setVideos(realCompleted);
      setSelectedCamera((prev) => prev ?? camRes[0] ?? null);
      setSelectedVideo((prev) => prev ?? realCompleted[0] ?? null);
      lastHandledAlertSeqRef.current = liveSt.face_alert_seq ?? 0;
      setLiveStatus(liveSt);
      if (liveSt.device_index !== null) {
        setSelectedDeviceIndex(liveSt.device_index);
      }
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    refreshDevices();
  }, [loadData, refreshDevices]);

  // Authenticated WebSocket subscription delivering real-time processed frames & telemetry
  useEffect(() => {
    if (mode !== "live_droidcam" || !operator?.name) return;

    const wsUrl = sentinelApi.buildLiveCameraWsUrl(operator.name);
    let ws: WebSocket | null = null;
    let disposed = false;

    try {
      ws = new WebSocket(wsUrl);
      ws.binaryType = "blob";
      wsRef.current = ws;
      ws.onopen = () => {
        if (!disposed) setWsConnected(true);
      };
      ws.onclose = () => {
        if (!disposed) setWsConnected(false);
      };
      ws.onerror = () => {
        if (!disposed) setWsConnected(false);
      };
      ws.onmessage = (evt) => {
        if (disposed) return;
        if (evt.data instanceof Blob) {
          const nextUrl = URL.createObjectURL(evt.data);
          const img = liveImgRef.current;
          const prevUrl = lastBlobUrlRef.current;
          lastBlobUrlRef.current = nextUrl;
          if (img) {
            img.onload = () => {
              if (prevUrl) URL.revokeObjectURL(prevUrl);
            };
            img.src = nextUrl;
          } else if (prevUrl) {
            URL.revokeObjectURL(prevUrl);
          }
          if (!hasLiveFrameRef.current) {
            hasLiveFrameRef.current = true;
            setHasLiveFrame(true);
          }
          return;
        }
        try {
          const msg = JSON.parse(evt.data as string) as {
            type: string;
            metadata?: LiveCameraStatus;
          };
          if (msg.metadata) {
            const incoming = msg.metadata;
            setLiveStatus(incoming);
            const seq = incoming.face_alert_seq ?? 0;
            if (seq > lastHandledAlertSeqRef.current) {
              lastHandledAlertSeqRef.current = seq;
              setActiveLiveAlarm(true);
              if (alarmSoundEnabledRef.current) {
                alarmAudio.start().catch(() => {});
              }
              const alertInfo = incoming.last_face_alert;
              if (alertInfo) {
                notify({
                  type: "error",
                  title: `FACE MATCH ALERT: ${alertInfo.label}`,
                  message: `Live feed matched ${alertInfo.label} (${Math.round(alertInfo.similarity * 100)}% similarity).`,
                });
              }
            }
            if (incoming.connection_status !== "connected") {
              hasLiveFrameRef.current = false;
              setHasLiveFrame(false);
            }
          }
        } catch {
          // ignore malformed telemetry
        }
      };
    } catch {
      setWsConnected(false);
    }

    return () => {
      disposed = true;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
      wsRef.current = null;
      if (lastBlobUrlRef.current) {
        URL.revokeObjectURL(lastBlobUrlRef.current);
        lastBlobUrlRef.current = null;
      }
    };
  }, [mode, operator?.name]);

  useEffect(() => {
    if (!selectedVideo) {
      setDetections([]);
      setTracks([]);
      return;
    }
    Promise.all([
      sentinelApi.listVideoDetections(selectedVideo.id, { limit: 1500 }),
      sentinelApi.getVideoTracksAndHeatmap(selectedVideo.id),
    ])
      .then(([detRes, trackRes]) => {
        setDetections(detRes);
        setTracks(trackRes.tracks || []);
      })
      .catch(() => {
        setDetections([]);
        setTracks([]);
      });
  }, [selectedVideo]);

  const handleConnectDroidCam = async () => {
    setBusyAction("connect");
    try {
      let st: LiveCameraStatus;
      if (connectSource === "ip") {
        const cleaned = phoneIpInput.trim();
        if (!cleaned) {
          notify({
            type: "warning",
            title: "Phone DroidCam IP Required",
            message: "Paste the Wi-Fi IP shown in your phone's DroidCam app (e.g. 192.168.1.45).",
          });
          setBusyAction(null);
          return;
        }
        try {
          localStorage.setItem("centrix_droidcam_last_ip", cleaned);
        } catch {
          // ignore storage errors
        }
        st = await sentinelApi.connectLiveCamera({
          ip_address: cleaned,
          port: Number(phonePort) || 4747,
          linked_camera_id: linkedCameraId ? Number(linkedCameraId) : null,
        });
      } else {
        if (selectedDeviceIndex === "") {
          notify({
            type: "warning",
            title: "No Camera Device Selected",
            message: "Click Scan Devices with DroidCam Client running on Windows.",
          });
          setBusyAction(null);
          return;
        }
        const chosen = devices.find((d) => d.index === selectedDeviceIndex);
        st = await sentinelApi.connectLiveCamera({
          device_index: Number(selectedDeviceIndex),
          device_name: chosen?.name,
          linked_camera_id: linkedCameraId ? Number(linkedCameraId) : null,
          preferred_backend: chosen?.backend || "MSMF",
        });
      }
      setLiveStatus(st);
      notify({
        type: "success",
        title: `Connected: ${st.device_name}`,
        message: `Live feed verified at ${st.resolution}. Click Start Monitoring for YOLO11n + ByteTrack.`,
      });
    } catch (err) {
      notify({ type: "error", title: "Camera Connection Failed", message: extractApiError(err) });
    } finally {
      setBusyAction(null);
    }
  };

  const handleStartMonitoring = async () => {
    setBusyAction("start");
    alarmAudio.unlock().catch(() => {});
    try {
      const parsedCrowd = Number(crowdThreshold);
      const st = await sentinelApi.startLiveMonitoring({
        confidence_threshold: confidenceThreshold,
        crowd_threshold: Number.isFinite(parsedCrowd) && parsedCrowd >= 1 ? parsedCrowd : null,
        enable_crowd: enableCrowdAlerts,
        enable_zones: enableZoneAlerts,
        linked_camera_id: linkedCameraId ? Number(linkedCameraId) : null,
      });
      setLiveStatus(st);
      notify({
        type: "success",
        title: "AI Monitoring Active",
        message: "YOLO 11 Nano + ByteTrack processing live DroidCam frames.",
      });
    } catch (err) {
      notify({ type: "error", title: "Failed to Start AI", message: extractApiError(err) });
    } finally {
      setBusyAction(null);
    }
  };

  const handleStopMonitoring = async () => {
    setBusyAction("stop");
    setActiveLiveAlarm(false);
    alarmAudio.stop();
    try {
      await sentinelApi.silenceLiveFaceAlarm().catch(() => null);
      const st = await sentinelApi.stopLiveMonitoring();
      setLiveStatus(st);
      window.dispatchEvent(new Event("centrix:incidents-updated"));
      notify({ type: "info", title: "AI Monitoring Stopped", message: "Camera preview remains connected." });
    } catch (err) {
      notify({ type: "error", title: "Stop Failed", message: extractApiError(err) });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDisconnectCamera = async () => {
    setBusyAction("disconnect");
    setActiveLiveAlarm(false);
    alarmAudio.stop();
    try {
      await sentinelApi.silenceLiveFaceAlarm().catch(() => null);
      const st = await sentinelApi.disconnectLiveCamera();
      setLiveStatus(st);
      window.dispatchEvent(new Event("centrix:incidents-updated"));
      hasLiveFrameRef.current = false;
      setHasLiveFrame(false);
      if (liveImgRef.current) {
        liveImgRef.current.removeAttribute("src");
      }
      notify({
        type: "info",
        title: "Camera Disconnected",
        message: "Capture stopped and Windows camera handle released.",
      });
    } catch (err) {
      notify({ type: "error", title: "Disconnect Failed", message: extractApiError(err) });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSilenceFaceAlarm = async () => {
    setActiveLiveAlarm(false);
    alarmAudio.stop();
    try {
      const st = await sentinelApi.silenceLiveFaceAlarm();
      setLiveStatus(st);
      window.dispatchEvent(new Event("centrix:incidents-updated"));
    } catch {
      // Audio is already stopped locally
    }
  };

  const handleToggleAlarmSound = async () => {
    const next = !alarmSoundEnabled;
    setAlarmSoundEnabled(next);
    alarmSoundEnabledRef.current = next;
    alarmAudio.setMuted(!next);
    if (next) {
      alarmAudio.unlock().catch(() => {});
      if (activeLiveAlarm) {
        alarmAudio.start().catch(() => {});
      }
    } else {
      setActiveLiveAlarm(false);
      alarmAudio.stop();
      try {
        const st = await sentinelApi.silenceLiveFaceAlarm();
        setLiveStatus(st);
        window.dispatchEvent(new Event("centrix:incidents-updated"));
      } catch {
        // Muted globally
      }
    }
  };

  const handleUploadWatchlistPhotos = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    alarmAudio.unlock().catch(() => {});
    const selected = Array.from(files);
    const rawLabels = faceLabelInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const mappedLabels = selected.map((_, idx) => rawLabels[idx] || "");

    setUploadingFaces(true);
    try {
      const res = await sentinelApi.uploadLiveWatchlistPhotos(
        selected,
        mappedLabels.some(Boolean) ? mappedLabels : undefined,
        liveStatus.face_similarity_threshold ?? 0.50
      );
      setLiveStatus(res.status);
      setFaceLabelInput("");
      if (faceFileInputRef.current) {
        faceFileInputRef.current.value = "";
      }
      if (res.added.length > 0) {
        notify({
          type: "success",
          title: `Added ${res.added.length} Face Target(s)`,
          message: `Scanning live feed for: ${res.added.map((a) => a.label).join(", ")}`,
        });
      }
      if (res.errors.length > 0) {
        notify({
          type: "warning",
          title: "Some Photos Skipped",
          message: res.errors.join(" | "),
        });
      }
    } catch (err) {
      notify({
        type: "error",
        title: "Face Upload Failed",
        message: extractApiError(err),
      });
    } finally {
      setUploadingFaces(false);
      if (faceFileInputRef.current) {
        faceFileInputRef.current.value = "";
      }
    }
  };

  const handleRemoveWatchlistTarget = async (targetId: string) => {
    try {
      const st = await sentinelApi.removeLiveWatchlistTarget(targetId);
      setLiveStatus(st);
      if ((st.active_face_matches?.length ?? 0) === 0) {
        setActiveLiveAlarm(false);
        alarmAudio.stop();
      }
    } catch (err) {
      notify({ type: "error", title: "Remove Failed", message: extractApiError(err) });
    }
  };

  const handleClearWatchlist = async () => {
    try {
      await sentinelApi.silenceLiveFaceAlarm().catch(() => null);
      const st = await sentinelApi.clearLiveWatchlist();
      setLiveStatus(st);
      setActiveLiveAlarm(false);
      alarmAudio.stop();
      window.dispatchEvent(new Event("centrix:incidents-updated"));
      notify({ type: "info", title: "Watchlist Cleared", message: "All facial targets removed." });
    } catch (err) {
      notify({ type: "error", title: "Clear Failed", message: extractApiError(err) });
    }
  };

  const handleToggleFaceDetection = async (enabled: boolean) => {
    alarmAudio.unlock().catch(() => {});
    try {
      if (!enabled) {
        await sentinelApi.silenceLiveFaceAlarm().catch(() => null);
      }
      const st = await sentinelApi.updateLiveFaceSettings({ face_detection_enabled: enabled });
      setLiveStatus(st);
      if (!enabled) {
        setActiveLiveAlarm(false);
        alarmAudio.stop();
        window.dispatchEvent(new Event("centrix:incidents-updated"));
      }
    } catch (err) {
      notify({ type: "error", title: "Settings Update Failed", message: extractApiError(err) });
    }
  };

  const handleThresholdChange = async (value: number) => {
    try {
      const st = await sentinelApi.updateLiveFaceSettings({ similarity_threshold: value });
      setLiveStatus(st);
    } catch (err) {
      notify({ type: "error", title: "Threshold Update Failed", message: extractApiError(err) });
    }
  };

  const handleStatusChange = async (cam: Camera, nextStatus: CameraStatus) => {
    try {
      const updated = await sentinelApi.updateCamera(cam.id, { status: nextStatus });
      notify({
        type: "success",
        title: `${cam.code} Status Updated`,
        message: `Sensor transitioned to ${nextStatus.toUpperCase()}.`,
      });
      setCameras((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      if (selectedCamera?.id === updated.id) setSelectedCamera(updated);
    } catch (err) {
      notify({ type: "error", title: "Update Failed", message: extractApiError(err) });
    }
  };

  const isConnected = liveStatus.connection_status === "connected";
  const isMonitoring = liveStatus.processing_status === "monitoring";

  return (
    <div>
      <PageHeader
        title="Live Surveillance & Mobile Feed Console"
        subtitle="Connect live DroidCam phone feeds with real-time YOLO 11 Nano + ByteTrack inference, inspect processed recordings, or preview demo simulations."
        breadcrumbs={["Command Portal", "Live Monitoring"]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex overflow-hidden rounded border border-sentinel-border bg-white text-xs">
              <button
                type="button"
                onClick={() => setMode("live_droidcam")}
                className={`px-3 py-1.5 font-semibold ${
                  mode === "live_droidcam"
                    ? "bg-sentinel-navy text-white"
                    : "bg-white text-sentinel-text hover:bg-sentinel-bg"
                }`}
              >
                LIVE DROIDCAM
              </button>
              <button
                type="button"
                onClick={() => setMode("actual")}
                className={`px-3 py-1.5 font-semibold ${
                  mode === "actual"
                    ? "bg-sentinel-blue text-white"
                    : "bg-white text-sentinel-text hover:bg-sentinel-bg"
                }`}
              >
                PROCESSED VIDEOS
              </button>
              <button
                type="button"
                onClick={() => setMode("demo")}
                className={`px-3 py-1.5 font-semibold ${
                  mode === "demo"
                    ? "bg-amber-500 text-white"
                    : "bg-white text-sentinel-text hover:bg-sentinel-bg"
                }`}
              >
                DEMO EXPERIENCE
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                loadData();
                refreshDevices();
              }}
              className="inline-flex items-center gap-1 rounded border border-sentinel-border bg-white px-2.5 py-1.5 text-xs hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>
        }
      />

      {loading && <LoadingSkeleton rows={4} />}
      {!loading && error && <ErrorState message={error} onRetry={loadData} />}

      {/* LIVE DROIDCAM REAL-TIME MODE */}
      {!loading && !error && mode === "live_droidcam" && (
        <div className="space-y-4">
          {/* Device Selection & Hardware Action Toolbar */}
          <div className="rounded-lg border border-sentinel-border bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sentinel-border pb-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sentinel-navy text-white">
                  <Smartphone className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-sentinel-navy">
                    DroidCam Phone Virtual Camera Controller
                  </h2>
                  <p className="text-[11px] text-sentinel-muted">
                    Select detected DroidCam / webcam device (ensure DroidCam Client is running on Windows)
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] font-semibold ${
                    isConnected
                      ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                      : liveStatus.connection_status === "error"
                        ? "border-red-300 bg-red-50 text-red-700"
                        : "border-slate-300 bg-slate-100 text-slate-700"
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      isConnected
                        ? "bg-emerald-500"
                        : liveStatus.connection_status === "error"
                          ? "bg-red-500"
                          : "bg-slate-400"
                    }`}
                  />
                  CAMERA: {liveStatus.connection_status.toUpperCase()}
                </span>

                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] font-semibold ${
                    isMonitoring
                      ? "border-blue-300 bg-blue-50 text-sentinel-blue"
                      : "border-slate-300 bg-slate-100 text-slate-600"
                  }`}
                >
                  <Activity className="h-3 w-3" />
                  AI: {liveStatus.processing_status.toUpperCase()}
                </span>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded border border-sentinel-border bg-sentinel-bg px-3 py-2">
              <div className="inline-flex overflow-hidden rounded border border-sentinel-border bg-white text-xs">
                <button
                  type="button"
                  disabled={isConnected}
                  onClick={() => setConnectSource("ip")}
                  className={`px-3 py-1 font-semibold ${
                    connectSource === "ip"
                      ? "bg-sentinel-blue text-white"
                      : "bg-white text-sentinel-text hover:bg-slate-50"
                  } disabled:opacity-65`}
                >
                  Phone DroidCam IP (Wi-Fi)
                </button>
                <button
                  type="button"
                  disabled={isConnected}
                  onClick={() => setConnectSource("webcam")}
                  className={`px-3 py-1 font-semibold ${
                    connectSource === "webcam"
                      ? "bg-sentinel-blue text-white"
                      : "bg-white text-sentinel-text hover:bg-slate-50"
                  } disabled:opacity-65`}
                >
                  Laptop Virtual Webcam
                </button>
              </div>
              <span className="text-[11px] text-sentinel-muted">
                {connectSource === "ip"
                  ? "Open DroidCam on your Android phone and paste the Wi-Fi IP shown (default port 4747)."
                  : "Uses the local DroidCam Client virtual webcam installed on Windows."}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-12">
              {connectSource === "ip" ? (
                <div className="lg:col-span-4">
                  <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-sentinel-muted">
                    Phone DroidCam IP / Stream URL
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      disabled={isConnected}
                      value={phoneIpInput}
                      onChange={(e) => setPhoneIpInput(e.target.value)}
                      placeholder="192.168.1.45 or http://...:4747/video"
                      className="flex-1 rounded border border-sentinel-border bg-white px-2.5 py-1.5 font-mono text-xs disabled:bg-slate-50"
                    />
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      disabled={isConnected}
                      value={phonePort}
                      onChange={(e) => setPhonePort(e.target.value)}
                      title="DroidCam Port (default 4747)"
                      className="w-20 rounded border border-sentinel-border bg-white px-2 py-1.5 font-mono text-xs disabled:bg-slate-50"
                    />
                  </div>
                </div>
              ) : (
                <div className="lg:col-span-4">
                  <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-sentinel-muted">
                    Camera Device Selector
                  </label>
                  <div className="flex gap-1.5">
                    <select
                      value={selectedDeviceIndex}
                      disabled={isConnected}
                      onChange={(e) =>
                        setSelectedDeviceIndex(e.target.value === "" ? "" : Number(e.target.value))
                      }
                      className="flex-1 rounded border border-sentinel-border bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                    >
                      {devices.length === 0 ? (
                        <option value="">No camera devices found</option>
                      ) : (
                        devices.map((d) => (
                          <option key={`${d.backend}-${d.index}`} value={d.index}>
                            #{d.index} — {d.name} {d.is_droidcam ? "(DroidCam)" : ""} [{d.backend}]
                          </option>
                        ))
                      )}
                    </select>
                    <button
                      type="button"
                      disabled={scanningDevices || isConnected}
                      onClick={refreshDevices}
                      title="Re-scan Windows camera devices"
                      className="rounded border border-sentinel-border bg-sentinel-bg px-2.5 py-1.5 text-xs font-medium text-sentinel-navy hover:bg-slate-200 disabled:opacity-50"
                    >
                      {scanningDevices ? "..." : "Scan"}
                    </button>
                  </div>
                </div>
              )}

              <div className="lg:col-span-3">
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-sentinel-muted">
                  Assign Camera / Zone Profile
                </label>
                <select
                  value={linkedCameraId}
                  onChange={(e) => setLinkedCameraId(e.target.value)}
                  className="w-full rounded border border-sentinel-border bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">Default Mobile Unit (CAM-DROID-01)</option>
                  {cameras.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-end gap-2 lg:col-span-5 lg:justify-end">
                <button
                  type="button"
                  disabled={
                    isConnected ||
                    busyAction !== null ||
                    (connectSource === "webcam" && selectedDeviceIndex === "") ||
                    (connectSource === "ip" && !phoneIpInput.trim())
                  }
                  onClick={handleConnectDroidCam}
                  className="inline-flex items-center gap-1.5 rounded bg-sentinel-blue px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-45"
                >
                  <Plug className="h-3.5 w-3.5" />
                  {busyAction === "connect"
                    ? "Connecting..."
                    : connectSource === "ip"
                      ? "Connect Phone IP"
                      : "Connect DroidCam"}
                </button>

                <button
                  type="button"
                  disabled={!isConnected || isMonitoring || busyAction !== null}
                  onClick={handleStartMonitoring}
                  className="inline-flex items-center gap-1.5 rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-45"
                >
                  <Play className="h-3.5 w-3.5" />
                  {busyAction === "start" ? "Starting AI..." : "Start Monitoring"}
                </button>

                <button
                  type="button"
                  disabled={!isMonitoring || busyAction !== null}
                  onClick={handleStopMonitoring}
                  className="inline-flex items-center gap-1.5 rounded border border-amber-400 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-45"
                >
                  <Square className="h-3.5 w-3.5" />
                  Stop Monitoring
                </button>

                <button
                  type="button"
                  disabled={!isConnected || busyAction !== null}
                  onClick={handleDisconnectCamera}
                  className="inline-flex items-center gap-1.5 rounded border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-semibold text-sentinel-critical hover:bg-red-100 disabled:opacity-45"
                >
                  <PowerOff className="h-3.5 w-3.5" />
                  Disconnect
                </button>
              </div>
            </div>

            {/* Detection & Alert Threshold Tuning Bar */}
            <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-sentinel-border pt-2.5 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-medium text-sentinel-navy">
                  YOLO Confidence ({confidenceThreshold.toFixed(2)}):
                </span>
                <input
                  type="range"
                  min={0.15}
                  max={0.85}
                  step={0.05}
                  value={confidenceThreshold}
                  onChange={(e) => setConfidenceThreshold(Number(e.target.value))}
                  className="w-24 accent-sentinel-blue"
                />
              </div>

              <div className="flex items-center gap-1.5">
                <span className="font-medium text-sentinel-navy">Crowd Alert Limit:</span>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={crowdThreshold}
                  onChange={(e) => setCrowdThreshold(e.target.value)}
                  className="w-16 rounded border border-sentinel-border px-2 py-0.5 font-mono text-xs"
                />
              </div>

              <label className="flex items-center gap-1.5 text-sentinel-text">
                <input
                  type="checkbox"
                  checked={enableCrowdAlerts}
                  onChange={(e) => setEnableCrowdAlerts(e.target.checked)}
                  className="accent-sentinel-blue"
                />
                <span>Crowd Threshold Alerts</span>
              </label>

              <label className="flex items-center gap-1.5 text-sentinel-text">
                <input
                  type="checkbox"
                  checked={enableZoneAlerts}
                  onChange={(e) => setEnableZoneAlerts(e.target.checked)}
                  className="accent-sentinel-blue"
                />
                <span>Restricted-Zone Alerts</span>
              </label>
            </div>
          </div>

          {liveStatus.last_error && <ErrorState message={liveStatus.last_error} />}

          {/* LIVE FACIAL MATCH CRITICAL WARNING & ALARM BANNER */}
          {((liveStatus.active_face_matches?.length ?? 0) > 0 || activeLiveAlarm) && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-red-600 bg-red-50 px-4 py-3 text-xs text-red-950 shadow-sm"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-600 text-white animate-pulse">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <p className="font-bold uppercase tracking-wider text-red-700">
                    WARNING: WATCHLIST FACE MATCH DETECTED IN LIVE VIDEO
                  </p>
                  <p className="mt-0.5 text-xs font-medium text-red-900">
                    {(liveStatus.active_face_matches && liveStatus.active_face_matches.length > 0
                      ? liveStatus.active_face_matches
                      : liveStatus.last_face_alert
                        ? [liveStatus.last_face_alert]
                        : []
                    )
                      .map((m) => `${m.label} (${Math.round(m.similarity * 100)}% match)`)
                      .join(" · ")}
                    {liveStatus.last_face_alert?.incident_code
                      ? ` — Logged as ${liveStatus.last_face_alert.incident_code}`
                      : ""}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {activeLiveAlarm && (
                  <button
                    type="button"
                    onClick={handleSilenceFaceAlarm}
                    className="inline-flex items-center gap-1.5 rounded bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700"
                  >
                    <BellOff className="h-3.5 w-3.5" />
                    Silence Alarm
                  </button>
                )}
                {liveStatus.last_face_alert?.incident_code && (
                  <button
                    type="button"
                    onClick={() => navigate("/incidents")}
                    className="inline-flex items-center gap-1 rounded border border-red-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100"
                  >
                    Inspect Alert
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Primary Video Stage (Left 8 cols) + Live Stats & Alerts Side Panel (Right 4 cols) */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Primary Video Display */}
            <div className="space-y-3 lg:col-span-8">
              <div className="overflow-hidden rounded-lg border border-sentinel-border bg-white shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#07172A] px-4 py-2.5 text-xs text-white">
                  <div className="flex items-center gap-2">
                    <Video className="h-4 w-4 text-blue-300" />
                    <span className="font-mono font-semibold">
                      {liveStatus.device_name
                        ? `${liveStatus.linked_camera_code ?? "CAM-DROID-01"} — ${liveStatus.device_name}`
                        : "NO LIVE CAMERA CONNECTED"}
                    </span>
                    {isMonitoring && (
                      <span className="rounded bg-emerald-600 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-white">
                        ACTUAL MODEL INFERENCE
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 font-mono text-[11px] text-slate-300">
                    <span>{liveStatus.resolution}</span>
                    <span>
                      {isMonitoring
                        ? `${liveStatus.processing_fps} AI FPS`
                        : isConnected
                          ? `${liveStatus.capture_fps} CAM FPS`
                          : "IDLE"}
                    </span>
                    <span className={wsConnected ? "text-emerald-300" : "text-amber-300"}>
                      WS: {wsConnected ? "LIVE" : "WAIT"}
                    </span>
                  </div>
                </div>

                <div className="relative flex min-h-[380px] items-center justify-center bg-[#09121D] p-2">
                  <img
                    ref={liveImgRef}
                    alt="Live DroidCam Surveillance Feed"
                    className={
                      hasLiveFrame && isConnected
                        ? "max-h-[480px] w-full rounded object-contain"
                        : "hidden"
                    }
                  />
                  {(!hasLiveFrame || !isConnected) && (
                    <div className="max-w-md p-6 text-center text-slate-300">
                      <CameraIcon className="mx-auto h-10 w-10 text-blue-400 opacity-85" />
                      <p className="mt-2 text-sm font-semibold text-white">
                        {isConnected
                          ? "Awaiting Camera Frame..."
                          : "DroidCam Feed Disconnected"}
                      </p>
                      <p className="mt-1 text-xs text-slate-400">
                        Ensure DroidCam is active on your Android phone and DroidCam Client is running on
                        Windows, select the DroidCam device above, and click{" "}
                        <strong className="text-slate-200">Connect DroidCam</strong>.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 rounded border border-sentinel-border bg-white px-3 py-2 text-[11px] text-sentinel-muted">
                <span className="font-semibold text-sentinel-navy">Overlay Legend:</span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#1E5AA8]" /> People
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#16845B]" /> Vehicles (Car, Bus, Truck, Bike)
                </span>
                <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#DC2626]" /> Face Match Alert
                </span>
                <span className="font-mono text-sentinel-navy">#ID = ByteTrack Persistent ID</span>
                <span>Confidence Score Shown Per Box</span>
              </div>
            </div>

            {/* Side Panel: Facial Watchlist + Live Statistics + Active Tracking IDs + Alerts */}
            <div className="space-y-4 lg:col-span-4">
              {/* Multi-Person Live Facial Detection Watchlist */}
              <div className="rounded-lg border border-sentinel-border bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between border-b border-sentinel-border pb-2">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sentinel-navy">
                    <ScanFace className="h-4 w-4 text-sentinel-blue" />
                    Facial Detection Watchlist ({liveStatus.watchlist_count ?? 0})
                  </h3>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleToggleAlarmSound}
                      title={alarmSoundEnabled ? "Mute Alarm Audio" : "Enable Alarm Audio"}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold ${
                        alarmSoundEnabled
                          ? "border-blue-200 bg-blue-50 text-sentinel-navy"
                          : "border-sentinel-border bg-slate-100 text-sentinel-muted"
                      }`}
                    >
                      {alarmSoundEnabled ? (
                        <>
                          <Volume2 className="h-3 w-3 text-sentinel-blue" /> Alarm ON
                        </>
                      ) : (
                        <>
                          <VolumeX className="h-3 w-3" /> Muted
                        </>
                      )}
                    </button>
                    <label className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-semibold text-sentinel-navy">
                      <input
                        type="checkbox"
                        checked={liveStatus.face_detection_enabled ?? true}
                        onChange={(e) => handleToggleFaceDetection(e.target.checked)}
                        className="accent-sentinel-blue"
                      />
                      Active
                    </label>
                  </div>
                </div>

                <div className="mt-3 space-y-2.5 text-xs">
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={faceLabelInput}
                      onChange={(e) => setFaceLabelInput(e.target.value)}
                      placeholder="Optional name(s) e.g. Person 1, Person 2"
                      className="min-w-0 flex-1 rounded border border-sentinel-border px-2.5 py-1.5 text-xs focus:border-sentinel-blue focus:outline-none"
                    />
                    <input
                      ref={faceFileInputRef}
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp,image/bmp"
                      onChange={(e) => handleUploadWatchlistPhotos(e.target.files)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingFaces}
                      onClick={() => faceFileInputRef.current?.click()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded bg-sentinel-navy px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0D2B4E] disabled:opacity-60"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {uploadingFaces ? "Adding..." : "Upload Face(s)"}
                    </button>
                  </div>

                  <p className="text-[11px] text-sentinel-muted">
                    Select 1, 2, 3, or 4+ person photos at once or add incrementally while live surveillance runs. Matches trigger a red box, warning banner, and alarm.
                  </p>

                  <div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-sentinel-text">
                        Match Sensitivity Threshold:
                      </span>
                      <span className="font-mono font-semibold text-sentinel-navy">
                        {Math.round((liveStatus.face_similarity_threshold ?? 0.50) * 100)}% cosine
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.35}
                      max={0.75}
                      step={0.01}
                      value={liveStatus.face_similarity_threshold ?? 0.50}
                      onChange={(e) => handleThresholdChange(Number(e.target.value))}
                      className="mt-1 w-full accent-sentinel-blue"
                    />
                  </div>

                  {(liveStatus.watchlist_targets?.length ?? 0) > 0 ? (
                    <div className="space-y-2 border-t border-sentinel-border pt-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-sentinel-navy">
                          Active Targets ({liveStatus.watchlist_targets?.length})
                        </span>
                        <button
                          type="button"
                          onClick={handleClearWatchlist}
                          className="text-[11px] font-semibold text-red-600 hover:underline"
                        >
                          Clear All
                        </button>
                      </div>
                      <div className="max-h-52 space-y-1.5 overflow-y-auto pr-0.5">
                        {liveStatus.watchlist_targets?.map((target) => {
                          const liveHit = liveStatus.active_face_matches?.find(
                            (m) => m.target_id === target.target_id
                          );
                          return (
                            <div
                              key={target.target_id}
                              className={`flex items-center justify-between gap-2 rounded border p-2 ${
                                liveHit
                                  ? "border-red-500 bg-red-50"
                                  : "border-sentinel-border bg-sentinel-bg"
                              }`}
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <img
                                  src={sentinelApi.resolveFaceScanAssetUrl(target.preview_url)}
                                  alt={target.label}
                                  className={`h-10 w-10 shrink-0 rounded border object-cover ${
                                    liveHit ? "border-red-600" : "border-sentinel-border"
                                  }`}
                                />
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-bold text-sentinel-navy">
                                    {target.label}
                                  </p>
                                  {liveHit ? (
                                    <p className="flex items-center gap-1 font-mono text-[10px] font-bold text-red-700">
                                      <UserCheck className="h-3 w-3" />
                                      MATCHED {Math.round(liveHit.similarity * 100)}%
                                    </p>
                                  ) : (
                                    <p className="font-mono text-[10px] text-sentinel-muted">
                                      {target.match_count > 0
                                        ? `Hits: ${target.match_count} · Best ${Math.round(target.last_similarity * 100)}%`
                                        : isMonitoring
                                          ? "Scanning live stream..."
                                          : "Ready for monitoring"}
                                    </p>
                                  )}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRemoveWatchlistTarget(target.target_id)}
                                title="Remove person from watchlist"
                                className="rounded p-1 text-sentinel-muted hover:bg-red-100 hover:text-red-700"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded border border-dashed border-sentinel-border bg-sentinel-bg px-3 py-2.5 text-center text-[11px] text-sentinel-muted">
                      No person faces uploaded yet. Upload 1–4+ reference photos to enable live match alarms.
                    </div>
                  )}
                </div>
              </div>

              {/* Real-Time Detection Counters */}
              <div className="rounded-lg border border-sentinel-border bg-white p-4 shadow-sm">
                <h3 className="border-b border-sentinel-border pb-2 text-xs font-bold uppercase tracking-wider text-sentinel-navy">
                  Live Frame Statistics
                </h3>
                <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded border border-sentinel-border bg-sentinel-bg p-2.5">
                    <div className="flex items-center justify-between text-sentinel-muted">
                      <span className="text-[10px] font-semibold uppercase">People (Frame)</span>
                      <Users className="h-3.5 w-3.5 text-sentinel-blue" />
                    </div>
                    <p className="mt-1 font-mono text-2xl font-bold text-sentinel-navy">
                      {liveStatus.person_count}
                    </p>
                  </div>

                  <div className="rounded border border-sentinel-border bg-sentinel-bg p-2.5">
                    <div className="flex items-center justify-between text-sentinel-muted">
                      <span className="text-[10px] font-semibold uppercase">Vehicles (Frame)</span>
                      <Car className="h-3.5 w-3.5 text-emerald-700" />
                    </div>
                    <p className="mt-1 font-mono text-2xl font-bold text-sentinel-navy">
                      {liveStatus.vehicle_count}
                    </p>
                  </div>

                  <div className="rounded border border-sentinel-border p-2.5">
                    <span className="block text-[10px] font-semibold uppercase text-sentinel-muted">
                      Processing FPS
                    </span>
                    <p className="mt-1 font-mono text-lg font-bold text-sentinel-navy">
                      {liveStatus.processing_fps} FPS
                    </p>
                  </div>

                  <div className="rounded border border-sentinel-border p-2.5">
                    <span className="block text-[10px] font-semibold uppercase text-sentinel-muted">
                      Resolution
                    </span>
                    <p className="mt-1 font-mono text-lg font-bold text-sentinel-navy">
                      {liveStatus.resolution}
                    </p>
                  </div>
                </div>

                {/* Active Tracking IDs */}
                <div className="mt-3 border-t border-sentinel-border pt-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sentinel-navy">
                      Active ByteTrack IDs ({liveStatus.active_tracking_ids.length})
                    </span>
                    <span className="font-mono text-[10px] text-sentinel-muted">
                      Frames: {liveStatus.frames_processed}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {liveStatus.active_tracking_ids.length === 0 ? (
                      <span className="text-[11px] text-sentinel-muted">No active tracked objects</span>
                    ) : (
                      liveStatus.active_tracking_ids.slice(0, 20).map((tid) => (
                        <span
                          key={tid}
                          className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sentinel-blue"
                        >
                          #{tid}
                        </span>
                      ))
                    )}
                  </div>
                </div>

                {/* Current Detections Breakdown */}
                <div className="mt-3 border-t border-sentinel-border pt-2.5">
                  <p className="mb-1.5 text-xs font-semibold text-sentinel-navy">
                    Current Frame Detections ({liveStatus.detections.length})
                  </p>
                  <div className="max-h-36 divide-y divide-sentinel-border overflow-y-auto text-xs">
                    {liveStatus.detections.length === 0 ? (
                      <p className="py-3 text-center text-[11px] text-sentinel-muted">
                        {isMonitoring ? "No objects detected in current frame" : "Start AI monitoring to detect objects"}
                      </p>
                    ) : (
                      liveStatus.detections.map((d, idx) => (
                        <div key={`${d.tracking_id ?? idx}-${idx}`} className="flex justify-between py-1.5">
                          <span>
                            <span className="font-semibold capitalize">{d.object_class}</span>{" "}
                            <span className="font-mono text-sentinel-blue">
                              {d.tracking_id != null ? `#${d.tracking_id}` : ""}
                            </span>
                          </span>
                          <span className="font-mono font-semibold text-sentinel-navy">
                            {Math.round(d.confidence * 100)}%
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Active Surveillance Alerts Generated from Live Feed */}
              <div className="rounded-lg border border-sentinel-border bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between border-b border-sentinel-border pb-2">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sentinel-navy">
                    <ShieldAlert className="h-4 w-4 text-sentinel-critical" />
                    Live Generated Alerts ({liveStatus.recent_incidents.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => navigate("/incidents")}
                    className="text-[11px] font-semibold text-sentinel-blue hover:underline"
                  >
                    Review Queue →
                  </button>
                </div>

                <div className="mt-2 max-h-48 divide-y divide-sentinel-border overflow-y-auto text-xs">
                  {liveStatus.recent_incidents.length === 0 ? (
                    <p className="py-4 text-center text-[11px] text-sentinel-muted">
                      No crowd threshold or restricted-zone incidents triggered in this live session yet.
                    </p>
                  ) : (
                    liveStatus.recent_incidents.map((inc) => (
                      <button
                        key={inc.id}
                        type="button"
                        onClick={() => navigate(`/incidents?selected=${inc.id}`)}
                        className="block w-full py-2 text-left hover:bg-sentinel-bg"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-bold text-sentinel-navy">
                            {inc.incident_code}
                          </span>
                          <SeverityBadge severity={inc.priority} />
                        </div>
                        <p className="mt-0.5 truncate text-xs font-medium text-sentinel-text">
                          {inc.title}
                        </p>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DEMO EXPERIENCE MODE */}
      {!loading && !error && mode === "demo" && (
        <div className="space-y-5">
          <div className="flex items-center gap-2 rounded border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            <DemoDataBadge />
            <span>
              <strong>DEMO EXPERIENCE:</strong> Playing bundled synthetic demonstration footage and
              sample camera telemetry. Does not represent live drone hardware or real AI inference.
            </span>
          </div>

          <div className="overflow-hidden rounded border border-sentinel-border bg-white">
            <div className="flex items-center justify-between border-b border-sentinel-border bg-sentinel-navy px-4 py-2 text-xs text-white">
              <div className="flex items-center gap-2">
                <Radio className="h-4 w-4 text-amber-300" />
                <span className="font-mono font-semibold">
                  {selectedCamera?.code ?? "CAM-UAV-01"} — {selectedCamera?.name ?? "Demo Feed"}
                </span>
                <DemoDataBadge />
              </div>
              <StatusBadge value={selectedCamera?.status ?? "online"} />
            </div>
            <div className="p-3">
              <VideoPlayer
                src="/demo_surveillance_sample.webm"
                title="BUNDLED SYNTHETIC SIMULATION (NOT LIVE DRONE FEED)"
                badgeText="DEMO DATA"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {cameras.map((cam) => (
              <CameraCard
                key={cam.id}
                camera={cam}
                selected={selectedCamera?.id === cam.id}
                onSelect={setSelectedCamera}
                onStatusChange={handleStatusChange}
              />
            ))}
          </div>
        </div>
      )}

      {/* PROCESSED VIDEOS PLAYBACK MODE */}
      {!loading && !error && mode === "actual" && (
        <div className="space-y-4">
          <div className="rounded border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-sentinel-navy">
            <strong>Processed Recording Playback Mode:</strong> Review uploaded videos processed by YOLO 11 Nano + ByteTrack, or switch to <strong>LIVE DROIDCAM</strong> above for real-time phone webcam monitoring.
          </div>

          {videos.length === 0 ? (
            <EmptyState
              title="No Processed Surveillance Recordings"
              description="Upload an authorized surveillance recording to begin video analysis."
            />
          ) : (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="space-y-3 lg:col-span-8">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-sentinel-border bg-white p-3 text-xs">
                  <div className="flex flex-1 items-center gap-2">
                    <label className="font-semibold text-sentinel-navy">Recording:</label>
                    <select
                      value={selectedVideo?.id ?? ""}
                      onChange={(e) =>
                        setSelectedVideo(
                          videos.find((v) => v.id === Number(e.target.value)) ?? null
                        )
                      }
                      className="flex-1 rounded border border-sentinel-border px-2.5 py-1.5 text-xs"
                    >
                      {videos.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.job_code} — {v.title} ({v.original_filename})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={showOverlay}
                        onChange={(e) => setShowOverlay(e.target.checked)}
                        className="accent-sentinel-blue"
                      />
                      <span>Boxes</span>
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={showTrails}
                        onChange={(e) => setShowTrails(e.target.checked)}
                        className="accent-sentinel-blue"
                      />
                      <span>Trails ({tracks.length})</span>
                    </label>
                  </div>
                </div>

                {selectedVideo && (
                  <VideoPlayer
                    src={sentinelApi.getProcessedVideoUrl(selectedVideo.id)}
                    title={`PROCESSED RECORDING: ${selectedVideo.job_code}`}
                    badgeText="ACTUAL MODEL INFERENCE"
                    detections={detections}
                    tracks={tracks}
                    sourceWidth={selectedVideo.width}
                    sourceHeight={selectedVideo.height}
                    showDetectionOverlay={showOverlay}
                    showTrails={showTrails}
                  />
                )}

                <div className="flex flex-wrap items-center gap-3 rounded border border-sentinel-border bg-white px-3 py-2 text-[11px] text-sentinel-muted">
                  <span className="font-semibold text-sentinel-navy">Legend:</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[#1E5AA8]" /> People</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[#16845B]" /> Cars</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[#D99A23]" /> Buses</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[#C83D45]" /> Trucks</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[#0F766E]" /> Bikes</span>
                  <span className="font-mono text-sentinel-navy">#ID = ByteTrack Persistent ID</span>
                </div>
              </div>

              <div className="rounded border border-sentinel-border bg-white p-4 lg:col-span-4">
                <h3 className="border-b border-sentinel-border pb-2 text-sm font-semibold text-sentinel-navy">
                  Persisted Detections ({detections.length}) · Tracks ({tracks.length})
                </h3>
                <div className="mt-2 max-h-[380px] divide-y divide-sentinel-border overflow-y-auto text-xs">
                  {detections.slice(0, 80).map((d) => (
                    <div key={d.id} className="flex items-center justify-between py-2">
                      <div>
                        <span className="font-semibold capitalize text-sentinel-text">
                          {d.object_class}
                        </span>{" "}
                        <span className="font-mono text-sentinel-blue">
                          {d.tracking_id != null ? `#${d.tracking_id}` : "(untracked)"}
                        </span>
                        <p className="font-mono text-[10px] text-sentinel-muted">
                          Frame {d.frame_number} · {d.timestamp_sec.toFixed(2)}s
                        </p>
                      </div>
                      <span className="font-mono font-semibold text-sentinel-navy">
                        {Math.round(d.confidence * 100)}%
                      </span>
                    </div>
                  ))}
                  {detections.length === 0 && (
                    <p className="py-6 text-center text-sentinel-muted">
                      No objects detected in this recording at the configured confidence threshold.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
