import React, { useCallback, useEffect, useState } from "react";
import { Radio, RefreshCw } from "lucide-react";
import { CameraCard } from "../components/CameraCard";
import { DemoDataBadge } from "../components/DemoDataBadge";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { LoadingSkeleton } from "../components/LoadingSkeleton";
import { PageHeader } from "../components/PageHeader";
import { StatusBadge } from "../components/StatusBadge";
import { VideoPlayer } from "../components/VideoPlayer";
import { useToast } from "../contexts/ToastContext";
import { extractApiError, sentinelApi } from "../services/api";
import type { Camera, CameraStatus, DetectionRecord, TrackSummary, VideoJob } from "../types";

export const LiveMonitoringPage: React.FC = () => {
  const { notify } = useToast();
  const [mode, setMode] = useState<"demo" | "actual">("demo");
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

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [camRes, vidRes] = await Promise.all([
        sentinelApi.listCameras(),
        sentinelApi.listVideoJobs(),
      ]);
      setCameras(camRes);
      const realCompleted = vidRes.filter((v) => !v.is_demo_data && v.processed_path);
      setVideos(realCompleted);
      setSelectedCamera((prev) => prev ?? camRes[0] ?? null);
      setSelectedVideo((prev) => prev ?? realCompleted[0] ?? null);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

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

  return (
    <div>
      <PageHeader
        title="Surveillance Monitoring Console"
        subtitle="Switch between clearly marked DEMO EXPERIENCE and actual processed YOLO11n + ByteTrack recordings."
        breadcrumbs={["Command Portal", "Live Monitoring"]}
        actions={
          <div className="flex items-center gap-2">
            <div className="inline-flex overflow-hidden rounded border border-sentinel-border bg-white text-xs">
              <button
                type="button"
                onClick={() => setMode("demo")}
                className={`px-3 py-1.5 font-semibold ${
                  mode === "demo"
                    ? "bg-amber-500 text-white"
                    : "bg-white text-sentinel-text hover:bg-sentinel-bg"
                }`}
              >
                MODE A: DEMO EXPERIENCE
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
                MODE B: ANALYZE MY VIDEO
              </button>
            </div>
            <button
              type="button"
              onClick={loadData}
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

      {!loading && !error && mode === "actual" && (
        <div className="space-y-4">
          <div className="rounded border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-sentinel-navy">
            <strong>Actual Processed Video Playback Mode:</strong> Live RTSP / hardware UAV
            streaming is unavailable until a genuine compatible feed is connected. Select a
            processed recording below to review actual YOLO 11 Nano + ByteTrack detections and
            object movement trails.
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
