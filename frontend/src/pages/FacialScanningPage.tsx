import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Clock,
  ImagePlus,
  Play,
  ScanFace,
  Search,
  UploadCloud,
  UserCheck,
  UserX,
  Video as VideoIcon,
} from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { MetricCard } from "../components/MetricCard";
import { PageHeader } from "../components/PageHeader";
import { useToast } from "../contexts/ToastContext";
import { extractApiError, sentinelApi } from "../services/api";
import type { FaceScanMatch, FaceScanResult, VideoJob } from "../types";
import { formatDuration } from "../utils/formatters";

const ALLOWED_PHOTO_EXT = [".jpg", ".jpeg", ".png", ".webp", ".bmp"];
const ALLOWED_VIDEO_EXT = [".mp4", ".mov", ".avi", ".mkv", ".webm"];

export const FacialScanningPage: React.FC = () => {
  const { notify } = useToast();
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);

  const [videoSourceMode, setVideoSourceMode] = useState<"upload" | "library">("upload");
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [libraryVideos, setLibraryVideos] = useState<VideoJob[]>([]);
  const [selectedVideoId, setSelectedVideoId] = useState<string>("");

  const [similarityThreshold, setSimilarityThreshold] = useState<number>(0.36);
  const [maxFrames, setMaxFrames] = useState<number>(24);

  const [scanning, setScanning] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<FaceScanResult | null>(null);
  const [activeMatch, setActiveMatch] = useState<FaceScanMatch | null>(null);

  useEffect(() => {
    sentinelApi
      .listVideoJobs()
      .then((jobs) => {
        const real = jobs.filter((j) => !j.is_demo_data);
        setLibraryVideos(real);
        if (real.length > 0) {
          setSelectedVideoId(String(real[0].id));
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    };
  }, [photoPreviewUrl, videoPreviewUrl]);

  const handleSelectPhoto = (file: File | null) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!ALLOWED_PHOTO_EXT.some((ext) => lower.endsWith(ext))) {
      notify({
        type: "error",
        title: "Unsupported Photo Format",
        message: `Allowed formats: ${ALLOWED_PHOTO_EXT.join(", ")}`,
      });
      return;
    }
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    setPhotoFile(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
    setError(null);
  };

  const handleSelectVideo = (file: File | null) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!ALLOWED_VIDEO_EXT.some((ext) => lower.endsWith(ext))) {
      notify({
        type: "error",
        title: "Unsupported Video Format",
        message: `Allowed formats: ${ALLOWED_VIDEO_EXT.join(", ")}`,
      });
      return;
    }
    if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    setVideoFile(file);
    setVideoPreviewUrl(URL.createObjectURL(file));
    setError(null);
  };

  const handleRunScan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!photoFile) {
      notify({
        type: "warning",
        title: "Reference Photo Required",
        message: "Upload a clear photo of the person to verify.",
      });
      return;
    }
    if (videoSourceMode === "upload" && !videoFile) {
      notify({
        type: "warning",
        title: "Target Video Required",
        message: "Upload a video file or switch to an existing Video Surveillance recording.",
      });
      return;
    }
    if (videoSourceMode === "library" && !selectedVideoId) {
      notify({
        type: "warning",
        title: "Select Existing Recording",
        message: "Choose a recording from the library or upload a new video file.",
      });
      return;
    }

    const formData = new FormData();
    formData.append("photo", photoFile);
    if (videoSourceMode === "upload" && videoFile) {
      formData.append("video", videoFile);
    } else if (selectedVideoId) {
      formData.append("video_id", selectedVideoId);
    }
    formData.append("similarity_threshold", String(similarityThreshold));
    formData.append("max_frames", String(maxFrames));

    setScanning(true);
    setUploadProgress(0);
    setError(null);
    try {
      const scanRes = await sentinelApi.scanFacesInVideo(formData, setUploadProgress);
      setResult(scanRes);
      setActiveMatch(scanRes.matches[0] ?? null);
      notify({
        type: scanRes.person_found ? "success" : "info",
        title: scanRes.person_found
          ? `Person Matched (${scanRes.match_count} Frame Hits)`
          : "Scan Complete — No Match",
        message: scanRes.person_found
          ? `Best SFace cosine similarity: ${(scanRes.best_similarity * 100).toFixed(1)}%`
          : `Scanned ${scanRes.total_faces_detected} faces across ${scanRes.frames_scanned} frames.`,
      });
    } catch (err) {
      const msg = extractApiError(err);
      setError(msg);
      notify({ type: "error", title: "Facial Scan Failed", message: msg });
    } finally {
      setScanning(false);
    }
  };

  const jumpToTimestamp = (sec: number, matchItem?: FaceScanMatch) => {
    if (matchItem) setActiveMatch(matchItem);
    const el = videoRef.current;
    if (!el) return;
    try {
      el.currentTime = Math.max(0, sec);
      el.play().catch(() => {});
    } catch {
      // ignore seek error before metadata ready
    }
  };

  return (
    <div>
      <PageHeader
        title="Facial Scanning & Identity Verification"
        subtitle="Upload a reference portrait photo and surveillance video to detect all faces and verify whether the target person appears using YuNet + SFace 128-D embeddings."
        breadcrumbs={["Command Portal", "Facial Scanning"]}
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Input Controls */}
        <form
          onSubmit={handleRunScan}
          className="space-y-4 rounded-lg border border-sentinel-border bg-white p-4 shadow-sm lg:col-span-4"
        >
          <div className="border-b border-sentinel-border pb-2.5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-sentinel-navy">
              <ScanFace className="h-4 w-4 text-sentinel-blue" />
              Target Person &amp; Video Input
            </h2>
            <p className="mt-0.5 text-[11px] text-sentinel-muted">
              Powered by OpenCV YuNet face detector + SFace 128-D deep similarity matching
            </p>
          </div>

          {/* 1. Reference Person Photo */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-sentinel-navy">
              1. Upload Person Photo (Target Reference) *
            </label>
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-md border-2 border-dashed border-sentinel-border bg-sentinel-bg p-3.5 text-center transition-colors hover:border-sentinel-blue">
              {photoPreviewUrl ? (
                <div className="flex w-full items-center gap-3 text-left">
                  <img
                    src={photoPreviewUrl}
                    alt="Target person preview"
                    className="h-16 w-16 shrink-0 rounded-md border border-sentinel-border object-cover shadow-sm"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-sentinel-navy">
                      {photoFile?.name}
                    </p>
                    <p className="mt-0.5 text-[11px] text-sentinel-muted">
                      Click to replace portrait image
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  <ImagePlus className="h-6 w-6 text-sentinel-blue" />
                  <p className="mt-1.5 text-xs font-semibold text-sentinel-navy">
                    Drop or select target photo (JPG, PNG, WEBP)
                  </p>
                  <p className="mt-0.5 text-[11px] text-sentinel-muted">
                    Use a clear frontal or three-quarter portrait photo
                  </p>
                </>
              )}
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.webp,.bmp,image/*"
                onChange={(e) => handleSelectPhoto(e.target.files?.[0] ?? null)}
                className="hidden"
              />
            </label>
          </div>

          {/* 2. Target Video Source */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-semibold text-sentinel-navy">
                2. Target Surveillance Video *
              </label>
              <div className="inline-flex overflow-hidden rounded border border-sentinel-border text-[11px]">
                <button
                  type="button"
                  onClick={() => setVideoSourceMode("upload")}
                  className={`px-2 py-0.5 font-medium ${
                    videoSourceMode === "upload"
                      ? "bg-sentinel-blue text-white"
                      : "bg-white text-sentinel-muted hover:bg-slate-50"
                  }`}
                >
                  Upload Video
                </button>
                <button
                  type="button"
                  onClick={() => setVideoSourceMode("library")}
                  className={`px-2 py-0.5 font-medium ${
                    videoSourceMode === "library"
                      ? "bg-sentinel-blue text-white"
                      : "bg-white text-sentinel-muted hover:bg-slate-50"
                  }`}
                >
                  Existing ({libraryVideos.length})
                </button>
              </div>
            </div>

            {videoSourceMode === "upload" ? (
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-md border-2 border-dashed border-sentinel-border bg-sentinel-bg p-4 text-center transition-colors hover:border-sentinel-blue">
                <UploadCloud className="h-6 w-6 text-sentinel-blue" />
                <p className="mt-1.5 max-w-full truncate text-xs font-semibold text-sentinel-navy">
                  {videoFile ? videoFile.name : "Select video to scan (MP4, MOV, AVI, WEBM)"}
                </p>
                <p className="mt-0.5 text-[11px] text-sentinel-muted">
                  {videoFile
                    ? `${(videoFile.size / (1024 * 1024)).toFixed(2)} MB ready`
                    : "All visible faces will be extracted & verified"}
                </p>
                <input
                  type="file"
                  accept=".mp4,.mov,.avi,.mkv,.webm,video/*"
                  onChange={(e) => handleSelectVideo(e.target.files?.[0] ?? null)}
                  className="hidden"
                />
              </label>
            ) : (
              <select
                value={selectedVideoId}
                onChange={(e) => setSelectedVideoId(e.target.value)}
                className="w-full rounded border border-sentinel-border px-2.5 py-2 text-xs"
              >
                {libraryVideos.length === 0 ? (
                  <option value="">No uploaded recordings yet</option>
                ) : (
                  libraryVideos.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.job_code} — {v.title} ({formatDuration(v.duration_sec)})
                    </option>
                  ))
                )}
              </select>
            )}
          </div>

          {/* 3. Matching Sensitivity & Keyframe Density */}
          <div className="space-y-3 rounded-md border border-sentinel-border bg-sentinel-bg p-3 text-xs">
            <div>
              <div className="mb-1 flex justify-between">
                <span className="font-medium text-sentinel-navy">Match Cosine Threshold</span>
                <span className="font-mono font-semibold text-sentinel-blue">
                  {similarityThreshold.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0.25}
                max={0.60}
                step={0.01}
                value={similarityThreshold}
                onChange={(e) => setSimilarityThreshold(Number(e.target.value))}
                className="w-full accent-sentinel-blue"
              />
              <p className="mt-0.5 text-[10px] text-sentinel-muted">
                0.36 recommended default for SFace (lower = broader recall, higher = stricter match)
              </p>
            </div>

            <div>
              <label className="mb-1 block font-medium text-sentinel-navy">
                Keyframe Scan Depth
              </label>
              <select
                value={maxFrames}
                onChange={(e) => setMaxFrames(Number(e.target.value))}
                className="w-full rounded border border-sentinel-border bg-white px-2.5 py-1.5 text-xs"
              >
                <option value={18}>Fast Scan (18 evenly spaced frames)</option>
                <option value={24}>Balanced Scan (24 evenly spaced frames)</option>
                <option value={40}>Deep Scan (40 evenly spaced frames)</option>
              </select>
            </div>
          </div>

          {scanning && (
            <div className="space-y-1.5 rounded border border-blue-200 bg-blue-50 p-2.5 text-xs">
              <div className="flex justify-between font-semibold text-sentinel-navy">
                <span>Running YuNet + SFace facial scan...</span>
                <span className="font-mono">{uploadProgress}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded bg-white">
                <div
                  className="h-full animate-pulse bg-sentinel-blue transition-all"
                  style={{ width: `${Math.max(25, uploadProgress)}%` }}
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={scanning}
            className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-sentinel-navy py-2.5 text-xs font-semibold text-white transition-colors hover:bg-sentinel-navy-secondary disabled:opacity-60"
          >
            <Search className="h-4 w-4" />
            {scanning ? "Scanning All Faces in Video..." : "Scan Faces & Identify Person"}
          </button>
        </form>

        {/* Right Verification & Match Results */}
        <div className="space-y-4 lg:col-span-8">
          {error && <ErrorState message={error} />}

          {!result && !scanning && !error && (
            <div className="rounded-lg border border-sentinel-border bg-white p-8 shadow-sm">
              <EmptyState
                title="Ready for Facial Scanning Verification"
                description="Upload a reference portrait photo and select or upload a surveillance video on the left to detect all faces and identify whether that person appears."
              />
            </div>
          )}

          {result && (
            <>
              {/* Clear Match / No Match Verdict Banner */}
              <div
                className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3.5 shadow-sm ${
                  result.person_found
                    ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                    : "border-slate-300 bg-slate-50 text-sentinel-navy"
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-xl text-white shadow ${
                      result.person_found ? "bg-emerald-600" : "bg-slate-600"
                    }`}
                  >
                    {result.person_found ? (
                      <UserCheck className="h-5 w-5" />
                    ) : (
                      <UserX className="h-5 w-5" />
                    )}
                  </div>
                  <div>
                    <h2 className="text-sm font-bold tracking-wide">
                      {result.person_found
                        ? `PERSON IDENTIFIED IN VIDEO (${result.match_count} Frame Hit${
                            result.match_count > 1 ? "s" : ""
                          })`
                        : "NO MATCH FOUND IN VIDEO"}
                    </h2>
                    <p className="text-xs opacity-85">
                      {result.person_found
                        ? `Highest cosine similarity ${(result.best_similarity * 100).toFixed(
                            1
                          )}% (${result.best_similarity.toFixed(3)}) — threshold ${
                            result.similarity_threshold
                          }`
                        : `Scanned ${result.total_faces_detected} face detection(s) across ${result.frames_scanned} frames. Highest similarity observed: ${(
                            result.best_similarity * 100
                          ).toFixed(1)}%.`}
                    </p>
                  </div>
                </div>

                <span className="rounded border border-current/25 bg-white/70 px-2.5 py-1 font-mono text-[11px] font-semibold">
                  {result.scan_id}
                </span>
              </div>

              {/* 4 KPI Cards */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <MetricCard
                  label="Match Verdict"
                  value={result.person_found ? "MATCH" : "NO MATCH"}
                  subtext={`Best score: ${result.best_similarity.toFixed(3)}`}
                  icon={result.person_found ? CheckCircle2 : UserX}
                  accent={result.person_found ? "success" : "indigo"}
                />
                <MetricCard
                  label="Matched Frame Hits"
                  value={result.match_count}
                  subtext={`Across ${result.frames_scanned} scanned frames`}
                  icon={UserCheck}
                  accent={result.person_found ? "blue" : "amber"}
                />
                <MetricCard
                  label="Total Faces Scanned"
                  value={result.total_faces_detected}
                  subtext={`${result.all_scanned_faces.length} distinct face thumbnails`}
                  icon={ScanFace}
                  accent="teal"
                />
                <MetricCard
                  label="Scan Runtime"
                  value={`${result.processing_time_sec}s`}
                  subtext={result.model_name}
                  icon={Clock}
                  accent="indigo"
                />
              </div>

              {/* Video Player & Evidence Comparison */}
              <div className="grid grid-cols-1 gap-4 rounded-lg border border-sentinel-border bg-white p-4 shadow-sm xl:grid-cols-12">
                <div className="space-y-2 xl:col-span-7">
                  <div className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 font-semibold text-sentinel-navy">
                      <VideoIcon className="h-4 w-4 text-sentinel-blue" />
                      Source Video Verification Player
                    </span>
                    <span className="font-mono text-[11px] text-sentinel-muted">
                      {result.source_video_name}
                    </span>
                  </div>
                  <div className="overflow-hidden rounded border border-sentinel-border bg-black">
                    <video
                      ref={videoRef}
                      src={sentinelApi.resolveFaceScanAssetUrl(result.video_playback_url)}
                      controls
                      className="max-h-[300px] w-full"
                    />
                  </div>
                </div>

                {/* Target vs Matched Face Comparison + Evidence Snapshot */}
                <div className="space-y-3 xl:col-span-5">
                  <p className="text-xs font-semibold text-sentinel-navy">
                    Identity Side-by-Side Comparison
                  </p>
                  <div className="grid grid-cols-2 gap-2.5 rounded-md border border-sentinel-border bg-sentinel-bg p-2.5 text-center text-[11px]">
                    <div>
                      <img
                        src={sentinelApi.resolveFaceScanAssetUrl(result.target_preview_url)}
                        alt="Reference portrait face"
                        className="mx-auto h-24 w-24 rounded-md border border-sentinel-border object-cover shadow-sm"
                      />
                      <p className="mt-1.5 font-semibold text-sentinel-navy">Uploaded Photo</p>
                    </div>
                    <div>
                      {activeMatch ? (
                        <>
                          <img
                            src={sentinelApi.resolveFaceScanAssetUrl(activeMatch.crop_url)}
                            alt="Matched video face crop"
                            className="mx-auto h-24 w-24 rounded-md border-2 border-emerald-500 object-cover shadow-sm"
                          />
                          <p className="mt-1.5 font-semibold text-emerald-700">
                            Video Match ({(activeMatch.similarity * 100).toFixed(1)}%)
                          </p>
                        </>
                      ) : (
                        <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-md border border-dashed border-slate-300 bg-white text-slate-400">
                          No Match
                        </div>
                      )}
                    </div>
                  </div>

                  {activeMatch?.annotated_frame_url && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-sentinel-navy">
                          Evidence Frame @ {activeMatch.timestamp_sec}s
                        </span>
                        <button
                          type="button"
                          onClick={() => jumpToTimestamp(activeMatch.timestamp_sec, activeMatch)}
                          className="inline-flex items-center gap-1 font-semibold text-sentinel-blue hover:underline"
                        >
                          <Play className="h-3 w-3" />
                          Play Timestamp
                        </button>
                      </div>
                      <img
                        src={sentinelApi.resolveFaceScanAssetUrl(activeMatch.annotated_frame_url)}
                        alt="Annotated face match frame"
                        className="max-h-40 w-full rounded border border-sentinel-border object-cover"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Matched Appearances Timeline Table */}
              {result.matches.length > 0 && (
                <div className="rounded-lg border border-sentinel-border bg-white p-4 shadow-sm">
                  <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-sentinel-navy">
                    Matched Appearances in Video ({result.matches.length})
                  </h3>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3">
                    {result.matches.map((m) => (
                      <button
                        key={`${m.frame_number}-${m.timestamp_sec}`}
                        type="button"
                        onClick={() => jumpToTimestamp(m.timestamp_sec, m)}
                        className={`flex items-center gap-3 rounded-md border p-2.5 text-left transition-colors hover:bg-sentinel-bg ${
                          activeMatch?.frame_number === m.frame_number
                            ? "border-sentinel-blue bg-blue-50/40"
                            : "border-sentinel-border"
                        }`}
                      >
                        <img
                          src={sentinelApi.resolveFaceScanAssetUrl(m.crop_url)}
                          alt={`Match at ${m.timestamp_sec}s`}
                          className="h-12 w-12 shrink-0 rounded border border-emerald-400 object-cover"
                        />
                        <div className="min-w-0 flex-1 text-xs">
                          <p className="font-mono font-bold text-sentinel-navy">
                            @ {m.timestamp_sec}s (Frame {m.frame_number})
                          </p>
                          <p className="text-[11px] font-semibold text-emerald-700">
                            Similarity: {(m.similarity * 100).toFixed(1)}% ({m.similarity.toFixed(3)})
                          </p>
                          <p className="text-[10px] text-sentinel-blue">Click to seek video →</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* All Scanned Distinct Faces Gallery */}
              {result.all_scanned_faces.length > 0 && (
                <div className="rounded-lg border border-sentinel-border bg-white p-4 shadow-sm">
                  <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-sentinel-navy">
                    Scanned Faces Detected in Video ({result.all_scanned_faces.length} distinct snapshots)
                  </h3>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 md:grid-cols-6">
                    {result.all_scanned_faces.map((face, idx) => (
                      <button
                        key={`${face.frame_number}-${idx}`}
                        type="button"
                        onClick={() => jumpToTimestamp(face.timestamp_sec)}
                        className={`overflow-hidden rounded-md border p-1.5 text-left text-[11px] transition-colors hover:bg-sentinel-bg ${
                          face.is_match
                            ? "border-emerald-500 bg-emerald-50/40"
                            : "border-sentinel-border"
                        }`}
                      >
                        <img
                          src={sentinelApi.resolveFaceScanAssetUrl(face.crop_url)}
                          alt={`Detected face at ${face.timestamp_sec}s`}
                          className="h-20 w-full rounded object-cover"
                        />
                        <div className="mt-1 flex items-center justify-between font-mono text-[10px]">
                          <span className="text-sentinel-muted">{face.timestamp_sec}s</span>
                          <span
                            className={`font-bold ${
                              face.is_match ? "text-emerald-700" : "text-sentinel-navy"
                            }`}
                          >
                            {(face.similarity * 100).toFixed(0)}%
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
