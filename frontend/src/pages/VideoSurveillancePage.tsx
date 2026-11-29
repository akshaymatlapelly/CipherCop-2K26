import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Play, RefreshCw, Trash2 } from "lucide-react";
import { ConfirmationDialog } from "../components/ConfirmationDialog";
import { DataTable, type ColumnDef } from "../components/DataTable";
import { DemoDataBadge } from "../components/DemoDataBadge";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { FilterBar } from "../components/FilterBar";
import { LoadingSkeleton } from "../components/LoadingSkeleton";
import { PageHeader } from "../components/PageHeader";
import { StatusBadge } from "../components/StatusBadge";
import { VideoPlayer } from "../components/VideoPlayer";
import { VideoUpload } from "../components/VideoUpload";
import { useDemoMode } from "../contexts/DemoModeContext";
import { useToast } from "../contexts/ToastContext";
import { useJobProgressSocket } from "../hooks/useJobProgressSocket";
import { extractApiError, sentinelApi } from "../services/api";
import type {
  Camera,
  DetectionRecord,
  Incident,
  TrackSummary,
  VideoJob,
  VideoStatusResponse,
} from "../types";
import { formatBytes, formatDateTime, formatDuration } from "../utils/formatters";

export const VideoSurveillancePage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { demoMode } = useDemoMode();
  const { notify } = useToast();

  const [jobs, setJobs] = useState<VideoJob[]>([]);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [selectedJob, setSelectedJob] = useState<VideoJob | null>(null);
  const [localPreviews, setLocalPreviews] = useState<Record<number, string>>({});
  const [detections, setDetections] = useState<DetectionRecord[]>([]);
  const [tracks, setTracks] = useState<TrackSummary[]>([]);
  const [associatedIncidents, setAssociatedIncidents] = useState<Incident[]>([]);
  const [jobStatusDetail, setJobStatusDetail] = useState<VideoStatusResponse | null>(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [showOverlay, setShowOverlay] = useState(false);
  const [showTrails, setShowTrails] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<VideoJob | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const seekParam = searchParams.get("t");
  const initialSeekSec = seekParam ? Number(seekParam) : null;

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [vidRes, camRes] = await Promise.all([
        sentinelApi.listVideoJobs(),
        sentinelApi.listCameras(),
      ]);
      setJobs(vidRes);
      setCameras(camRes);

      const paramId = Number(searchParams.get("video"));
      setSelectedJob((prev) => {
        if (paramId) {
          return vidRes.find((v) => v.id === paramId) ?? vidRes[0] ?? null;
        }
        if (prev) return vidRes.find((v) => v.id === prev.id) ?? vidRes[0] ?? null;
        return vidRes[0] ?? null;
      });
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [searchParams]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const loadJobDetails = useCallback(async (job: VideoJob) => {
    try {
      const [statusRes, detRes, trackRes, incRes] = await Promise.all([
        sentinelApi.getVideoStatus(job.id),
        sentinelApi.listVideoDetections(job.id, { limit: 1500 }),
        sentinelApi.getVideoTracksAndHeatmap(job.id),
        sentinelApi.listIncidents({ limit: 100 }),
      ]);
      setJobStatusDetail(statusRes);
      setDetections(detRes);
      setTracks(trackRes.tracks || []);
      setAssociatedIncidents(incRes.filter((i) => i.video_job_id === job.id));
    } catch {
      // keep existing state cleanly
    }
  }, []);

  useEffect(() => {
    if (selectedJob) {
      loadJobDetails(selectedJob);
    } else {
      setDetections([]);
      setTracks([]);
      setAssociatedIncidents([]);
      setJobStatusDetail(null);
    }
  }, [selectedJob, loadJobDetails]);

  useJobProgressSocket(selectedJob?.id ?? null, async (evt) => {
    if (evt.type === "job_completed" || evt.type === "job_failed") {
      await loadData();
      if (selectedJob) {
        try {
          const fresh = await sentinelApi.getVideoJob(selectedJob.id);
          setSelectedJob(fresh);
          await loadJobDetails(fresh);
        } catch {
          await loadJobDetails(selectedJob);
        }
      }
    } else if (evt.type === "job_progress" && selectedJob && evt.video_id === selectedJob.id) {
      setSelectedJob((prev) =>
        prev
          ? {
              ...prev,
              status: evt.status || "processing",
              progress_pct: evt.progress ?? prev.progress_pct,
              stage_label: `Frame ${evt.current_frame ?? 0}/${evt.total_frames ?? 0} (${
                evt.processing_fps ?? 0
              } FPS)`,
            }
          : prev
      );
    }
  });

  // Reliable polling while selected job is queued/processing
  useEffect(() => {
    if (!selectedJob || !["queued", "processing"].includes(selectedJob.status)) return;
    const jobId = selectedJob.id;
    const timer = setInterval(async () => {
      try {
        const st = await sentinelApi.getVideoStatus(jobId);
        setJobStatusDetail(st);
        if (st.video_status === "completed" || st.video_status === "failed") {
          const fresh = await sentinelApi.getVideoJob(jobId);
          setSelectedJob(fresh);
          await loadData();
          await loadJobDetails(fresh);
        } else {
          setSelectedJob((prev) =>
            prev && prev.id === jobId
              ? {
                  ...prev,
                  status: st.video_status,
                  progress_pct: st.progress_pct,
                  stage_label: st.stage_label,
                  processed_path: st.processed_path,
                  error_message: st.error_message,
                }
              : prev
          );
        }
      } catch {
        // ignore transient poll error
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [selectedJob?.id, selectedJob?.status, loadData, loadJobDetails]);

  const handleStartProcessing = async (job: VideoJob) => {
    try {
      await sentinelApi.startVideoProcessing(job.id);
      notify({
        type: "info",
        title: `Processing Started (${job.job_code})`,
        message: "YOLO 11 Nano + ByteTrack running in background.",
      });
      await loadData();
      setSelectedJob((prev) => (prev?.id === job.id ? { ...prev, status: "queued" } : prev));
    } catch (err) {
      notify({ type: "error", title: "Processing Failed", message: extractApiError(err) });
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await sentinelApi.deleteVideoJob(deleteTarget.id);
      notify({ type: "info", title: `Deleted ${deleteTarget.job_code}` });
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      notify({ type: "error", title: "Delete Failed", message: extractApiError(err) });
    }
  };

  const visibleJobs = useMemo(() => {
    return jobs.filter((j) => {
      if (!demoMode && j.is_demo_data) return false;
      if (statusFilter && j.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        if (
          !j.title.toLowerCase().includes(q) &&
          !j.original_filename.toLowerCase().includes(q) &&
          !j.job_code.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [jobs, demoMode, statusFilter, search]);

  const columns: ColumnDef<VideoJob>[] = [
    {
      key: "filename",
      header: "Recording",
      sortValue: (r) => r.original_filename,
      render: (r) => (
        <div>
          <div className="flex items-center gap-1.5 font-mono font-semibold text-sentinel-navy">
            <span>{r.job_code}</span>
            {r.is_demo_data && <DemoDataBadge />}
          </div>
          <p className="font-medium text-sentinel-text">{r.title}</p>
          <p className="text-[11px] text-sentinel-muted">
            {r.original_filename} · {formatBytes(r.file_size_bytes)}
          </p>
        </div>
      ),
    },
    {
      key: "metadata",
      header: "Duration / Resolution",
      render: (r) => (
        <div className="font-mono text-[11px]">
          <p>{formatDuration(r.duration_sec)}</p>
          <p className="text-sentinel-muted">
            {r.width && r.height ? `${r.width}×${r.height}` : "—"} @ {r.fps ?? "—"}fps
          </p>
        </div>
      ),
    },
    {
      key: "camera",
      header: "Camera",
      render: (r) => {
        const cam = cameras.find((c) => c.id === r.camera_id);
        return <span className="font-mono text-[11px]">{cam ? cam.code : "Unassigned"}</span>;
      },
    },
    {
      key: "uploaded",
      header: "Upload Date",
      sortValue: (r) => r.created_at,
      render: (r) => (
        <span className="text-[11px] text-sentinel-muted">{formatDateTime(r.created_at)}</span>
      ),
    },
    {
      key: "status",
      header: "Status",
      sortValue: (r) => r.status,
      render: (r) => (
        <div>
          <StatusBadge value={r.status} />
          {(r.status === "processing" || r.status === "queued") && (
            <p className="mt-1 font-mono text-[10px] text-sentinel-blue">{r.progress_pct}%</p>
          )}
        </div>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      render: (r) => (
        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
          {!r.is_demo_data && (
            <button
              type="button"
              disabled={r.status === "processing" || r.status === "queued"}
              onClick={() => handleStartProcessing(r)}
              className="inline-flex items-center gap-1 rounded bg-sentinel-blue px-2 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
              title="Run YOLO 11 Nano + ByteTrack analysis"
            >
              <Play className="h-3 w-3" />
              {r.status === "completed" ? "REPROCESS" : "PROCESS VIDEO"}
            </button>
          )}
          <button
            type="button"
            onClick={() => setDeleteTarget(r)}
            className="rounded border border-sentinel-border p-1 text-sentinel-critical hover:bg-red-50"
            title="Delete recording"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ),
    },
  ];

  const parsedSummary = useMemo(() => {
    if (!selectedJob?.detections_summary) return null;
    try {
      return JSON.parse(selectedJob.detections_summary);
    } catch {
      return null;
    }
  }, [selectedJob]);

  return (
    <div>
      <PageHeader
        title="Video Surveillance & AI Analysis"
        subtitle="Upload authorized aerial footage, run YOLO 11 Nano + ByteTrack analysis, and compare original vs. annotated processed outputs."
        breadcrumbs={["Command Portal", "Video Surveillance"]}
        actions={
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 rounded border border-sentinel-border bg-white px-3 py-1.5 text-xs font-medium text-sentinel-text hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Jobs
          </button>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Upload Column */}
        <div className="lg:col-span-4">
          <VideoUpload
            cameras={cameras}
            onUploaded={(job, localUrl) => {
              setLocalPreviews((prev) => ({ ...prev, [job.id]: localUrl }));
              setSelectedJob(job);
              loadData();
            }}
          />
        </div>

        {/* Video List & Filter Column */}
        <div className="space-y-4 lg:col-span-8">
          <FilterBar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search by job code, title, or filename..."
            onReset={() => {
              setSearch("");
              setStatusFilter("");
            }}
          >
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded border border-sentinel-border px-2.5 py-1.5 text-xs"
              aria-label="Filter by processing status"
            >
              <option value="">All Statuses</option>
              <option value="uploaded">Uploaded</option>
              <option value="queued">Queued</option>
              <option value="processing">Processing</option>
              <option value="completed">Completed</option>
              <option value="failed">Failed</option>
            </select>
          </FilterBar>

          {loading && <LoadingSkeleton rows={5} />}
          {!loading && error && <ErrorState message={error} onRetry={loadData} />}
          {!loading && !error && (
            <DataTable
              rows={visibleJobs}
              columns={columns}
              rowKey={(r) => r.id}
              selectedRowId={selectedJob?.id}
              onRowClick={(r) => setSelectedJob(r)}
              pageSize={5}
              emptyMessage="Upload an authorized surveillance recording to begin video analysis."
            />
          )}
        </div>
      </div>

      {/* Video Detail & Comparison Panel */}
      {selectedJob && (
        <div className="mt-5 space-y-4 rounded border border-sentinel-border bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sentinel-border pb-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-bold text-sentinel-navy">
                  {selectedJob.job_code}
                </span>
                <StatusBadge value={selectedJob.status} />
                {selectedJob.status === "completed" && !selectedJob.is_demo_data && (
                  <span className="rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-sentinel-success">
                    ACTUAL MODEL INFERENCE
                  </span>
                )}
                {selectedJob.is_demo_data && <DemoDataBadge />}
              </div>
              <h2 className="mt-0.5 text-sm font-semibold text-sentinel-text">
                {selectedJob.title}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="flex items-center gap-1.5 font-medium text-sentinel-text">
                <input
                  type="checkbox"
                  checked={showOverlay}
                  onChange={(e) => setShowOverlay(e.target.checked)}
                  className="accent-sentinel-blue"
                />
                <span>Detection Boxes ({detections.length})</span>
              </label>
              <label className="flex items-center gap-1.5 font-medium text-sentinel-text">
                <input
                  type="checkbox"
                  checked={showTrails}
                  onChange={(e) => setShowTrails(e.target.checked)}
                  className="accent-sentinel-blue"
                />
                <span>Movement Trails ({tracks.length})</span>
              </label>
              {!selectedJob.is_demo_data && selectedJob.status !== "processing" && (
                <button
                  type="button"
                  onClick={() => handleStartProcessing(selectedJob)}
                  className="inline-flex items-center gap-1 rounded bg-sentinel-navy px-3 py-1.5 text-xs font-semibold text-white hover:bg-sentinel-navy-secondary"
                >
                  <Play className="h-3.5 w-3.5" />
                  {selectedJob.status === "completed"
                    ? "RE-RUN YOLO11N + BYTETRACK"
                    : "PROCESS VIDEO"}
                </button>
              )}
            </div>
          </div>

          {(selectedJob.status === "processing" || selectedJob.status === "queued") && (
            <div className="rounded border border-blue-200 bg-blue-50 p-3 text-xs">
              <div className="mb-1 flex flex-wrap justify-between gap-2 font-semibold text-sentinel-navy">
                <span>
                  {selectedJob.status.toUpperCase()} — {selectedJob.stage_label}
                </span>
                <span className="font-mono">
                  {selectedJob.progress_pct}% · Frames:{" "}
                  {jobStatusDetail?.latest_processing_job?.processed_frames ?? 0}/
                  {jobStatusDetail?.latest_processing_job?.total_frames ??
                    selectedJob.frame_count ??
                    0}{" "}
                  · {jobStatusDetail?.latest_processing_job?.processing_fps ?? 0} FPS
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded bg-white">
                <div
                  className="h-full bg-sentinel-blue transition-all"
                  style={{ width: `${selectedJob.progress_pct}%` }}
                />
              </div>
            </div>
          )}

          {selectedJob.error_message && (
            <ErrorState message={selectedJob.error_message} />
          )}

          {/* Original vs Processed Video Players */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-2 rounded border border-sentinel-border bg-sentinel-bg p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-sentinel-navy">
                  Original Uploaded Recording
                </span>
                <span className="font-mono text-[11px] text-sentinel-muted">
                  Preserved untouched in backend/uploads
                </span>
              </div>
              {!selectedJob.is_demo_data ? (
                <VideoPlayer
                  src={
                    localPreviews[selectedJob.id] ||
                    sentinelApi.getOriginalVideoUrl(selectedJob.id)
                  }
                  title={`ORIGINAL: ${selectedJob.original_filename}`}
                  seekTimestampSec={initialSeekSec}
                  detections={detections}
                  tracks={tracks}
                  sourceWidth={selectedJob.width}
                  sourceHeight={selectedJob.height}
                  showDetectionOverlay={showOverlay}
                  showTrails={showTrails}
                />
              ) : (
                <div className="flex h-48 flex-col items-center justify-center rounded border border-dashed border-sentinel-border bg-white p-4 text-center text-xs text-sentinel-muted">
                  <p className="font-semibold text-sentinel-navy">
                    {selectedJob.original_filename}
                  </p>
                  <p className="mt-1">
                    DEMO DATA metadata reference record ({selectedJob.width ?? "—"}×
                    {selectedJob.height ?? "—"} @ {selectedJob.fps ?? "—"} FPS). Upload a real
                    video to stream and process.
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-2 rounded border border-sentinel-border bg-sentinel-bg p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-sentinel-navy">
                  Processed Annotated Output (YOLO11n + ByteTrack)
                </span>
                <span className="font-mono text-[11px] text-sentinel-muted">
                  backend/processed
                </span>
              </div>
              {selectedJob.processed_path && !selectedJob.is_demo_data ? (
                <VideoPlayer
                  src={sentinelApi.getProcessedVideoUrl(selectedJob.id)}
                  title={`PROCESSED: ${selectedJob.job_code}`}
                  badgeText="ACTUAL MODEL INFERENCE"
                  seekTimestampSec={initialSeekSec}
                  detections={detections}
                  tracks={tracks}
                  sourceWidth={selectedJob.width}
                  sourceHeight={selectedJob.height}
                  showDetectionOverlay={showOverlay}
                  showTrails={showTrails}
                />
              ) : (
                <EmptyState
                  title="Processed Video Not Yet Generated"
                  description={
                    selectedJob.is_demo_data
                      ? "DEMO DATA metadata record has no processed WebM/MP4 on disk."
                      : "Click 'PROCESS VIDEO' to run YOLO 11 Nano + ByteTrack and generate the annotated recording."
                  }
                />
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded border border-sentinel-border bg-sentinel-bg px-3 py-2 text-[11px] text-sentinel-muted">
            <span className="font-semibold text-sentinel-navy">Detection &amp; Tracking Legend:</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[#1E5AA8]" /> People</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[#16845B]" /> Cars</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[#D99A23]" /> Buses</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[#C83D45]" /> Trucks</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-[#0F766E]" /> Bikes</span>
            <span className="font-mono text-sentinel-navy">#ID = ByteTrack Persistent ID</span>
            <span>Dashed Line = Object Movement Trail</span>
          </div>

          {/* Processing Telemetry, People Count & Object Class Breakdown */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            <div className="rounded border border-sentinel-border bg-sentinel-bg/60 p-3 text-xs">
              <p className="text-[11px] font-semibold uppercase text-sentinel-muted">
                Total People Tracked (Unique)
              </p>
              <p className="mt-1 font-mono text-2xl font-bold text-sentinel-blue">
                {parsedSummary?.unique_tracked_objects?.person ??
                  tracks.filter((t) => t.object_class === "person").length}
              </p>
              <p className="mt-0.5 text-[11px] text-sentinel-muted">
                Peak in single frame: {parsedSummary?.peak_people_in_frame ?? 0} · Frame detections:{" "}
                {parsedSummary?.detections_by_class?.person ??
                  detections.filter((d) => d.object_class === "person").length}
              </p>
            </div>

            <div className="rounded border border-sentinel-border p-3 text-xs">
              <p className="text-[11px] font-semibold uppercase text-sentinel-muted">
                Vehicle &amp; Class Breakdown
              </p>
              <p className="mt-1 font-mono text-2xl font-bold text-sentinel-navy">
                {(["car", "bus", "truck", "bicycle", "motorcycle"] as const).reduce(
                  (acc, cls) => acc + (parsedSummary?.unique_tracked_objects?.[cls] ?? 0),
                  0
                )}{" "}
                <span className="text-xs font-medium text-sentinel-muted">vehicles tracked</span>
              </p>
              <p className="mt-0.5 text-[11px] text-sentinel-muted">
                {parsedSummary?.unique_tracked_objects
                  ? Object.entries(parsedSummary.unique_tracked_objects)
                      .map(([k, v]) => `${k}: ${v}`)
                      .join(" · ") || "No tracked classes yet"
                  : "Awaiting analysis"}
              </p>
            </div>

            <div className="rounded border border-sentinel-border p-3 text-xs">
              <p className="text-[11px] font-semibold uppercase text-sentinel-muted">
                Processing FPS / Frame Time
              </p>
              <p className="mt-1 font-mono text-2xl font-bold text-sentinel-navy">
                {jobStatusDetail?.latest_processing_job?.processing_fps ?? 0} FPS
              </p>
              <p className="mt-0.5 text-[11px] text-sentinel-muted">
                Avg inference:{" "}
                {jobStatusDetail?.latest_processing_job?.avg_frame_time_ms ?? 0} ms/frame · Total
                detections:{" "}
                {jobStatusDetail?.latest_processing_job?.detection_count ?? detections.length}
              </p>
            </div>

            <div className="rounded border border-sentinel-border p-3 text-xs">
              <p className="text-[11px] font-semibold uppercase text-sentinel-muted">
                Associated Incidents
              </p>
              <p className="mt-1 font-mono text-2xl font-bold text-sentinel-navy">
                {associatedIncidents.length}
              </p>
              <p className="mt-0.5 text-[11px] text-sentinel-muted">
                Generated from configured alert rules
              </p>
            </div>
          </div>

          <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-sentinel-muted">
            <strong className="text-sentinel-navy">Model Detection Scope:</strong> YOLO 11 Nano +
            ByteTrack detects &amp; tracks observable COCO object categories (<code>person</code>,{" "}
            <code>car</code>, <code>bus</code>, <code>truck</code>, <code>bicycle</code>,{" "}
            <code>motorcycle</code>). In accordance with Centrix Sentinel&apos;s Responsible AI
            policy (no biometric or facial recognition), demographic breakdown such as{" "}
            <em>boys vs. girls</em> is not inferred or estimated.
          </div>
        </div>
      )}

      <ConfirmationDialog
        open={deleteTarget !== null}
        title="Delete Surveillance Recording"
        message={`Remove ${deleteTarget?.job_code} (${deleteTarget?.original_filename}) and its processed output from storage? Existing incidents remain in the audit log.`}
        confirmLabel="Delete Video"
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
