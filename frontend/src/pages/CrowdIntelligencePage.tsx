import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Info, Users } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CrowdHeatmap } from "../components/CrowdHeatmap";
import { DataTable, type ColumnDef } from "../components/DataTable";
import { DemoDataBadge } from "../components/DemoDataBadge";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { LoadingSkeleton } from "../components/LoadingSkeleton";
import { MetricCard } from "../components/MetricCard";
import { PageHeader } from "../components/PageHeader";
import { StatusBadge } from "../components/StatusBadge";
import { useDemoMode } from "../contexts/DemoModeContext";
import { extractApiError, sentinelApi } from "../services/api";
import type {
  Camera,
  CrowdAnalyticsResponse,
  HeatmapData,
  Incident,
  VideoJob,
  Zone,
} from "../types";
import { formatDateTime } from "../utils/formatters";

const DEMO_HEATMAP: HeatmapData = {
  density_type: "image_space_crowd_density_heatmap",
  calibration_note:
    "DEMO DATA: Image-space grid occupancy only; not calibrated ground-plane persons-per-square-metre.",
  grid_rows: 6,
  grid_cols: 8,
  frames_analyzed: 60,
  peak_person_count: 78,
  density_ranges: { low: [0.0, 0.33], medium: [0.33, 0.66], high: [0.66, 1.0] },
  mean_occupancy_matrix: [
    [0.2, 0.4, 0.8, 1.2, 1.1, 0.6, 0.3, 0.1],
    [0.5, 1.1, 2.3, 3.4, 2.9, 1.4, 0.7, 0.2],
    [0.8, 1.9, 4.1, 5.2, 4.5, 2.1, 1.0, 0.3],
    [0.6, 1.5, 3.2, 4.0, 3.4, 1.8, 0.8, 0.2],
    [0.3, 0.8, 1.4, 1.9, 1.5, 0.9, 0.4, 0.1],
    [0.1, 0.2, 0.4, 0.5, 0.4, 0.2, 0.1, 0.0],
  ],
  normalized_heatmap_matrix: [
    [0.04, 0.08, 0.15, 0.23, 0.21, 0.12, 0.06, 0.02],
    [0.1, 0.21, 0.44, 0.65, 0.56, 0.27, 0.13, 0.04],
    [0.15, 0.37, 0.79, 1.0, 0.87, 0.4, 0.19, 0.06],
    [0.12, 0.29, 0.62, 0.77, 0.65, 0.35, 0.15, 0.04],
    [0.06, 0.15, 0.27, 0.37, 0.29, 0.17, 0.08, 0.02],
    [0.02, 0.04, 0.08, 0.1, 0.08, 0.04, 0.02, 0.0],
  ],
};

export const CrowdIntelligencePage: React.FC = () => {
  const { demoMode } = useDemoMode();
  const [videos, setVideos] = useState<VideoJob[]>([]);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [selectedVideoId, setSelectedVideoId] = useState<number | "demo">("demo");
  const [selectedCameraFilter, setSelectedCameraFilter] = useState<string>("");
  const [zones, setZones] = useState<Zone[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [crowdAnalytics, setCrowdAnalytics] = useState<CrowdAnalyticsResponse | null>(null);
  const [videoHeatmap, setVideoHeatmap] = useState<HeatmapData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [vidRes, camRes, zoneRes, incRes, crowdRes] = await Promise.all([
        sentinelApi.listVideoJobs(),
        sentinelApi.listCameras(),
        sentinelApi.listZones(),
        sentinelApi.listIncidents(),
        sentinelApi.getCrowdAnalytics(),
      ]);
      const realCompleted = vidRes.filter((v) => !v.is_demo_data && v.status === "completed");
      setVideos(realCompleted);
      setCameras(camRes);
      setZones(zoneRes);
      setIncidents(
        incRes.filter(
          (i) =>
            i.category.includes("crowd") ||
            i.category.includes("CROWD") ||
            i.category === "traffic_congestion"
        )
      );
      setCrowdAnalytics(crowdRes);
      if (!demoMode && realCompleted.length > 0) {
        setSelectedVideoId(realCompleted[0].id);
      } else if (realCompleted.length > 0 && selectedVideoId === "demo" && !demoMode) {
        setSelectedVideoId(realCompleted[0].id);
      }
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, [demoMode]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (selectedVideoId === "demo") {
      setVideoHeatmap(demoMode ? DEMO_HEATMAP : null);
      return;
    }
    sentinelApi
      .getVideoTracksAndHeatmap(selectedVideoId)
      .then((res) => setVideoHeatmap(res.heatmap))
      .catch(() => setVideoHeatmap(null));
  }, [selectedVideoId, demoMode]);

  const activeThreshold = useMemo(() => {
    const z = zones.find((item) => item.crowd_threshold != null && item.is_active);
    return z?.crowd_threshold ?? 10;
  }, [zones]);

  const trendPoints = useMemo(() => {
    if (!crowdAnalytics) return [];
    const targetId = typeof selectedVideoId === "number" ? selectedVideoId : null;
    const rows = targetId
      ? crowdAnalytics.people_per_frame.filter((r) => r.video_id === targetId)
      : crowdAnalytics.people_per_frame;
    return rows.map((r) => ({
      ...r,
      exceeded: r.person_count >= activeThreshold ? r.person_count : 0,
    }));
  }, [crowdAnalytics, selectedVideoId, activeThreshold]);

  const latestCount = trendPoints.length > 0 ? trendPoints[trendPoints.length - 1].person_count : 0;
  const maxObserved =
    trendPoints.length > 0
      ? Math.max(...trendPoints.map((p) => p.person_count))
      : selectedVideoId === "demo" && demoMode
        ? 78
        : 0;

  const visibleAlerts = useMemo(
    () => (demoMode ? incidents : incidents.filter((i) => !i.is_demo_data)),
    [incidents, demoMode]
  );

  const alertCols: ColumnDef<Incident>[] = [
    {
      key: "code",
      header: "Event ID",
      render: (r) => (
        <div className="flex items-center gap-1.5 font-mono font-semibold text-sentinel-navy">
          <span>{r.incident_code}</span>
          {r.is_demo_data && <DemoDataBadge />}
        </div>
      ),
    },
    {
      key: "ts",
      header: "Timestamp",
      render: (r) => (
        <span className="font-mono text-[11px] text-sentinel-muted">
          {formatDateTime(r.detected_at)}
        </span>
      ),
    },
    {
      key: "count",
      header: "Observed Count",
      render: (r) => <span className="font-mono font-bold">{r.object_count}</span>,
    },
    {
      key: "threshold",
      header: "Configured Threshold",
      render: () => <span className="font-mono">{activeThreshold}</span>,
    },
    {
      key: "condition",
      header: "Observable Details",
      render: (r) => <span className="text-xs text-sentinel-text">{r.observable_condition}</span>,
    },
    {
      key: "status",
      header: "Review Status",
      render: (r) => <StatusBadge value={r.status} />,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Crowd Intelligence & Image-Space Heatmap"
        subtitle="Frame-level person counts, configured threshold persistence, and image-space occupancy grids."
        breadcrumbs={["Command Portal", "Crowd Intelligence"]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedCameraFilter}
              onChange={(e) => {
                setSelectedCameraFilter(e.target.value);
                const camId = e.target.value ? Number(e.target.value) : null;
                if (camId) {
                  const match = videos.find((v) => v.camera_id === camId);
                  if (match) setSelectedVideoId(match.id);
                }
              }}
              className="rounded border border-sentinel-border bg-white px-2.5 py-1.5 text-xs"
              aria-label="Filter by camera"
            >
              <option value="">All Cameras</option>
              {cameras.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.name}
                </option>
              ))}
            </select>
            <select
              value={selectedVideoId}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedVideoId(val === "demo" ? "demo" : Number(val));
              }}
              className="rounded border border-sentinel-border bg-white px-3 py-1.5 text-xs font-medium text-sentinel-navy"
              aria-label="Select video source for crowd intelligence"
            >
              {demoMode && <option value="demo">DEMO DATA — Sample Crowd Grid</option>}
              {videos
                .filter((v) => !selectedCameraFilter || v.camera_id === Number(selectedCameraFilter))
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.job_code} — {v.title}
                  </option>
                ))}
            </select>
          </div>
        }
      />

      <div className="mb-4 flex items-start gap-2 rounded border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-sentinel-navy">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-sentinel-blue" />
        <span>
          <strong>Image-Space Crowd Density Notice:</strong> All heatmap matrices represent
          normalized image-space pixel grid occupancy, not calibrated real-world people-per-square-metre
          measurements.
        </span>
      </div>

      {loading && <LoadingSkeleton rows={4} />}
      {!loading && error && <ErrorState message={error} onRetry={loadData} />}

      {!loading && !error && (
        <div className="space-y-5">
          {/* A. Crowd Statistics */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              label="Latest Observed Count"
              value={latestCount}
              subtext="Persons in last analyzed frame"
              icon={Users}
            />
            <MetricCard
              label="Configured Threshold"
              value={activeThreshold}
              subtext="Active crowd zone limit"
              icon={Users}
            />
            <MetricCard
              label="Maximum Observed Count"
              value={maxObserved}
              subtext={selectedVideoId === "demo" ? "DEMO DATA peak" : "Processed peak"}
              icon={Users}
              tone={maxObserved >= activeThreshold ? "warning" : "default"}
            />
            <MetricCard
              label="Crowd Events"
              value={visibleAlerts.length}
              subtext="Threshold & density alerts"
              icon={Users}
            />
          </div>

          {/* B. Heatmap + C. Trend Chart */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="lg:col-span-6">
              {videoHeatmap ? (
                <CrowdHeatmap
                  heatmap={videoHeatmap}
                  isDemo={selectedVideoId === "demo"}
                  cameraLabel={(() => {
                    if (selectedVideoId === "demo") return "CAM-UAV-01 (DEMO)";
                    const vid = videos.find((v) => v.id === selectedVideoId);
                    const cam = cameras.find((c) => c.id === vid?.camera_id);
                    return cam ? `${cam.code}` : "Unassigned";
                  })()}
                  videoLabel={
                    selectedVideoId === "demo"
                      ? "demo_plaza_patrol_reference"
                      : videos.find((v) => v.id === selectedVideoId)?.job_code
                  }
                  timestampRange={
                    trendPoints.length > 0
                      ? `${trendPoints[0].timestamp_sec.toFixed(1)}s–${trendPoints[
                          trendPoints.length - 1
                        ].timestamp_sec.toFixed(1)}s`
                      : selectedVideoId === "demo"
                        ? "0.0s–120.0s"
                        : undefined
                  }
                />
              ) : (
                <EmptyState
                  title="No Heatmap Data Available"
                  description="Process an uploaded video with Crowd Density enabled to compute an image-space heatmap."
                />
              )}
            </div>

            <div className="rounded border border-sentinel-border bg-white p-4 lg:col-span-6">
              <h2 className="text-sm font-semibold text-sentinel-navy">
                C. Person Count vs. Video Timestamp
              </h2>
              <p className="mb-3 text-xs text-sentinel-muted">
                Red reference line marks configured threshold ({activeThreshold} persons)
              </p>
              <div className="h-64 w-full">
                {trendPoints.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={trendPoints}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#DCE3EB" />
                      <XAxis
                        dataKey="timestamp_sec"
                        tickFormatter={(v) => `${v}s`}
                        tick={{ fontSize: 11, fill: "#667085" }}
                      />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#667085" }} />
                      <Tooltip />
                      <ReferenceLine
                        y={activeThreshold}
                        stroke="#C83D45"
                        strokeDasharray="4 4"
                      />
                      <Area
                        type="monotone"
                        dataKey="person_count"
                        name="Detected Persons"
                        stroke="#1E5AA8"
                        fill="#1E5AA8"
                        fillOpacity={0.18}
                      />
                      <Area
                        type="monotone"
                        dataKey="exceeded"
                        name="Threshold Exceeded"
                        stroke="#C83D45"
                        fill="#C83D45"
                        fillOpacity={0.3}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyState
                    title="No Real-Time Frame Counts Yet"
                    description="Select a processed video recording to inspect per-frame person count trends."
                  />
                )}
              </div>
            </div>
          </div>

          {/* D. Crowd Alerts */}
          <div>
            <h2 className="mb-2 text-sm font-semibold text-sentinel-navy">D. Crowd Alerts</h2>
            <DataTable
              rows={visibleAlerts}
              columns={alertCols}
              rowKey={(r) => r.id}
              pageSize={6}
              emptyMessage="No crowd threshold alerts recorded."
            />
          </div>
        </div>
      )}
    </div>
  );
};
