import React, { useState } from "react";
import { UploadCloud } from "lucide-react";
import { useToast } from "../contexts/ToastContext";
import { extractApiError, sentinelApi } from "../services/api";
import type { Camera, VideoJob } from "../types";

interface VideoUploadProps {
  cameras: Camera[];
  onUploaded: (job: VideoJob, localPreviewUrl: string) => void;
}

const ALLOWED_EXT = [".mp4", ".mov", ".avi", ".mkv", ".webm"];
const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

export const VideoUpload: React.FC<VideoUploadProps> = ({ cameras, onUploaded }) => {
  const { notify } = useToast();
  const [dragActive, setDragActive] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [cameraId, setCameraId] = useState("");
  const [confidence, setConfidence] = useState(0.35);
  const [sampleRate, setSampleRate] = useState(4);
  const [enableTracking, setEnableTracking] = useState(true);
  const [enableCrowd, setEnableCrowd] = useState(true);
  const [enableZone, setEnableZone] = useState(true);
  const [autoAnalyze, setAutoAnalyze] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);

  const selectFile = (candidate: File | null) => {
    if (!candidate) return;
    const lower = candidate.name.toLowerCase();
    if (!ALLOWED_EXT.some((ext) => lower.endsWith(ext))) {
      notify({
        type: "error",
        title: "Unsupported Format",
        message: `Supported formats: ${ALLOWED_EXT.join(", ")}`,
      });
      return;
    }
    if (candidate.size <= 0 || candidate.size > MAX_UPLOAD_BYTES) {
      notify({
        type: "error",
        title: "Invalid File Size",
        message: "Video size must be greater than 0 bytes and at most 500 MB.",
      });
      return;
    }
    setFile(candidate);
    if (!title) {
      setTitle(candidate.name.replace(/\.[^/.]+$/, ""));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      notify({ type: "warning", title: "Select Video", message: "Choose or drop a video file." });
      return;
    }
    if (title.trim().length < 3) {
      notify({ type: "warning", title: "Title Required", message: "Enter at least 3 characters." });
      return;
    }

    const formData = new FormData();
    formData.append("file", file);
    formData.append("title", title.trim());
    if (cameraId) formData.append("camera_id", cameraId);
    formData.append("confidence_threshold", String(confidence));
    formData.append("frame_sample_rate", String(sampleRate));
    formData.append("enable_tracking", String(enableTracking));
    formData.append("enable_crowd_density", String(enableCrowd));
    formData.append("enable_zone_monitoring", String(enableZone));

    setUploading(true);
    setProgress(0);
    try {
      const localUrl = URL.createObjectURL(file);
      const created = await sentinelApi.uploadVideo(formData, setProgress);
      let finalJob = created;
      if (autoAnalyze) {
        try {
          await sentinelApi.startVideoProcessing(created.id);
          finalJob = {
            ...created,
            status: "queued",
            stage_label: "Queued for fast YOLO11n + ByteTrack analysis",
          };
          notify({
            type: "success",
            title: `Uploaded & Analyzing (${created.job_code})`,
            message: "YOLO 11 Nano + ByteTrack started automatically.",
          });
        } catch (procErr) {
          notify({
            type: "warning",
            title: `Uploaded ${created.job_code} (Auto-Start Delayed)`,
            message: extractApiError(procErr),
          });
        }
      } else {
        notify({
          type: "success",
          title: `Uploaded ${created.job_code}`,
          message: "OpenCV metadata verified. Ready to start AI processing.",
        });
      }
      onUploaded(finalJob, localUrl);
      setFile(null);
      setTitle("");
    } catch (err) {
      notify({ type: "error", title: "Upload Rejected", message: extractApiError(err) });
    } finally {
      setUploading(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-3.5 rounded border border-sentinel-border bg-white p-4"
    >
      <div className="border-b border-sentinel-border pb-2">
        <h2 className="text-sm font-semibold text-sentinel-navy">Upload Surveillance Video</h2>
        <p className="text-[11px] text-sentinel-muted">
          Supported formats: MP4, MOV, AVI, MKV, WEBM
        </p>
      </div>

      {/* Drag & Drop Zone */}
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          selectFile(e.dataTransfer.files?.[0] ?? null);
        }}
        className={`flex cursor-pointer flex-col items-center justify-center rounded border-2 border-dashed px-4 py-5 text-center transition-colors ${
          dragActive
            ? "border-sentinel-blue bg-blue-50"
            : "border-sentinel-border bg-sentinel-bg hover:border-sentinel-blue"
        }`}
      >
        <UploadCloud className="h-6 w-6 text-sentinel-blue" />
        <p className="mt-1.5 text-xs font-semibold text-sentinel-navy">
          {file ? file.name : "Drag & drop aerial video here, or click to browse"}
        </p>
        <p className="mt-0.5 text-[11px] text-sentinel-muted">
          {file
            ? `${(file.size / (1024 * 1024)).toFixed(2)} MB selected`
            : "Original file is preserved untouched inside backend/uploads"}
        </p>
        <input
          type="file"
          accept=".mp4,.mov,.avi,.mkv,.webm,video/*"
          onChange={(e) => selectFile(e.target.files?.[0] ?? null)}
          className="hidden"
        />
      </label>

      <div>
        <label className="mb-1 block text-xs font-medium text-sentinel-text">
          Recording Title *
        </label>
        <input
          type="text"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Sector A Aerial Patrol Clip"
          className="w-full rounded border border-sentinel-border px-2.5 py-1.5 text-xs focus:border-sentinel-blue focus:outline-none"
        />
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-medium text-sentinel-text">
            Associated Camera
          </label>
          <select
            value={cameraId}
            onChange={(e) => setCameraId(e.target.value)}
            className="w-full rounded border border-sentinel-border px-2 py-1.5 text-xs"
          >
            <option value="">Unassigned Sensor</option>
            {cameras.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {c.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-sentinel-text">
            Frame Sample Rate (every {sampleRate} frame{sampleRate > 1 ? "s" : ""})
          </label>
          <input
            type="number"
            min={1}
            max={30}
            value={sampleRate}
            onChange={(e) => setSampleRate(Number(e.target.value))}
            className="w-full rounded border border-sentinel-border px-2.5 py-1.5 font-mono text-xs"
          />
        </div>
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-sentinel-text">
          YOLO Confidence Threshold ({confidence.toFixed(2)})
        </label>
        <input
          type="range"
          min={0.1}
          max={0.9}
          step={0.05}
          value={confidence}
          onChange={(e) => setConfidence(Number(e.target.value))}
          className="w-full accent-sentinel-blue"
        />
      </div>

      <div className="space-y-1 rounded border border-sentinel-border bg-sentinel-bg p-2.5 text-xs">
        <label className="flex items-center gap-2 font-semibold text-sentinel-navy">
          <input
            type="checkbox"
            checked={autoAnalyze}
            onChange={(e) => setAutoAnalyze(e.target.checked)}
            className="accent-sentinel-blue"
          />
          <span>Auto-analyze immediately after upload</span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={enableTracking}
            onChange={(e) => setEnableTracking(e.target.checked)}
            className="accent-sentinel-blue"
          />
          <span>ByteTrack Object Tracking</span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={enableCrowd}
            onChange={(e) => setEnableCrowd(e.target.checked)}
            className="accent-sentinel-blue"
          />
          <span>Crowd Threshold & Image-Space Heatmap</span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={enableZone}
            onChange={(e) => setEnableZone(e.target.checked)}
            className="accent-sentinel-blue"
          />
          <span>Polygon Zone Intersection Monitoring</span>
        </label>
      </div>

      {uploading && (
        <div className="space-y-1">
          <div className="flex justify-between text-[11px] text-sentinel-navy">
            <span>Uploading & inspecting stream...</span>
            <span className="font-mono">{progress}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded bg-sentinel-bg">
            <div className="h-full bg-sentinel-blue" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}

      <button
        type="submit"
        disabled={uploading}
        className="w-full rounded bg-sentinel-navy py-2 text-xs font-semibold text-white hover:bg-sentinel-navy-secondary disabled:opacity-60"
      >
        {uploading
          ? "Uploading Video..."
          : autoAnalyze
            ? "Upload & Analyze Video"
            : "Upload Video"}
      </button>
    </form>
  );
};
