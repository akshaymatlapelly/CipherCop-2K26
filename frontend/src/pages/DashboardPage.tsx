import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Cctv,
  Film,
  Radar,
  RefreshCw,
  ShieldCheck,
  Siren,
  Upload,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartPanel } from "../components/ChartPanel";
import { CrowdIntelligenceDashboardCard } from "../components/CrowdIntelligenceDashboardCard";
import { DataTable, type ColumnDef } from "../components/DataTable";
import { DemoDataBadge } from "../components/DemoDataBadge";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { GeospatialOperationsMapCard } from "../components/GeospatialOperationsMapCard";
import { LoadingSkeleton } from "../components/LoadingSkeleton";
import { MetricCard } from "../components/MetricCard";
import { PageHeader } from "../components/PageHeader";
import { PriorityIncidentQueueCard } from "../components/PriorityIncidentQueueCard";
import { SeverityBadge } from "../components/SeverityBadge";
import { StatusBadge } from "../components/StatusBadge";
import { SystemHealthCard } from "../components/SystemHealthCard";
import { useDemoMode } from "../contexts/DemoModeContext";
import { extractApiError, sentinelApi } from "../services/api";
import type {
  AnalyticsOverview,
  Camera,
  CrowdAnalyticsResponse,
  HeatmapData,
  Incident,
  SystemHealth,
  SystemMetrics,
  VideoJob,
  Zone,
} from "../types";
import { formatDateTime, labelize } from "../utils/formatters";

const SEVERITY_FILL: Record<string, string> = {
  critical: "#C83D45",
  high: "#D97706",
  medium: "#D99A23",
  low: "#667085",
};

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { demoMode } = useDemoMode();

  const [cameras, setCameras] = useState<Camera[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [videos, setVideos] = useState<VideoJob[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [crowd, setCrowd] = useState<CrowdAnalyticsResponse | null>(null);
  const [latestHeatmap, setLatestHeatmap] = useState<HeatmapData | null>(null);
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [metrics, setMetrics] = useState<SystemMetrics | null>(null);
  const [lastSynced, setLastSynced] = useState<string>("");

  const [trendSeverity, setTrendSeverity] = useState<string>("");
  const [trendDate, setTrendDate] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [camR, zoneR, vidR, incR, ovR, crowdR, hR, mR] = await Promise.all([
        sentinelApi.listCameras(),
        sentinelApi.listZones(),
        sentinelApi.listVideoJobs(),
        sentinelApi.listIncidents({ limit: 200 }),
        sentinelApi.getAnalyticsOverview(),
        sentinelApi.getCrowdAnalytics(),
        sentinelApi.getHealth(),
        sentinelApi.getSystemMetrics(),
      ]);
      setCameras(camR);
      setZones(zoneR);
      setVideos(vidR);
      setIncidents(incR);
      setOverview(ovR);
      setCrowd(crowdR);
      setHealth(hR);
      setMetrics(mR);
      setLastSynced(new Date().toLocaleTimeString("en-GB"));

      const completedReal = vidR.find((v) => !v.is_demo_data && v.status === "completed");
      if (completedReal) {
        sentinelApi
          .getVideoTracksAndHeatmap(completedReal.id)
          .then((res) => setLatestHeatmap(res.heatmap))
          .catch(() => setLatestHeatmap(null));
      } else {
        setLatestHeatmap(null);
      }
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const visibleCameras = useMemo(
    () => (demoMode ? cameras : cameras.filter((c) => !c.is_demo_data)),
    [cameras, demoMode]
  );
  const visibleVideos = useMemo(
    () => (demoMode ? videos : videos.filter((v) => !v.is_demo_data)),
    [videos, demoMode]
  );
  const visibleIncidents = useMemo(
    () => (demoMode ? incidents : incidents.filter((i) => !i.is_demo_data)),
    [incidents, demoMode]
  );

  const activeAlerts = useMemo(
    () => visibleIncidents.filter((i) => i.status === "open" || i.status === "under_review"),
    [visibleIncidents]
  );
  const criticalIncidents = useMemo(
    () => activeAlerts.filter((i) => i.priority === "critical"),
    [activeAlerts]
  );

  const visibleZones = useMemo(
    () => (demoMode ? zones : zones.filter((z) => !z.is_demo_data)),
    [zones, demoMode]
  );
  const activeZones = useMemo(
    () => visibleZones.filter((z) => z.is_active),
    [visibleZones]
  );
  const restrictedZonesCount = useMemo(
    () => activeZones.filter((z) => z.zone_type === "restricted").length,
    [activeZones]
  );
  const resolvedIncidentsCount = useMemo(
    () => visibleIncidents.filter((i) => i.status === "resolved").length,
    [visibleIncidents]
  );
  const verifiedOrDismissedCount = useMemo(
    () =>
      visibleIncidents.filter(
        (i) => i.status === "verified" || i.status === "resolved" || i.status === "dismissed"
      ).length,
    [visibleIncidents]
  );

  const crowdThreshold = useMemo(() => {
    const z = zones.find((item) => item.crowd_threshold != null && item.is_active);
    return z?.crowd_threshold ?? 10;
  }, [zones]);

  const trendSeries = useMemo(() => {
    const filtered = visibleIncidents.filter((inc) => {
      if (trendSeverity && inc.priority.toLowerCase() !== trendSeverity) return false;
      if (trendDate && !inc.detected_at.startsWith(trendDate)) return false;
      return true;
    });
    const buckets: Record<string, number> = {};
    for (const inc of filtered) {
      const dayHour = inc.detected_at.slice(0, 13) + ":00";
      buckets[dayHour] = (buckets[dayHour] || 0) + 1;
    }
    return Object.entries(buckets)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([time, count]) => ({ time: time.slice(5), count }));
  }, [visibleIncidents, trendSeverity, trendDate]);

  const distributionData = useMemo(() => {
    const counts: Record<string, number> = {
      "Crowd Threshold": 0,
      "Restricted Zone": 0,
      "Other Events": 0,
    };
    for (const inc of visibleIncidents) {
      if (inc.category.includes("crowd") || inc.category.includes("CROWD")) {
        counts["Crowd Threshold"] += 1;
      } else if (inc.category.includes("zone") || inc.category.includes("ZONE")) {
        counts["Restricted Zone"] += 1;
      } else {
        counts["Other Events"] += 1;
      }
    }
    return Object.entries(counts).map(([name, count]) => ({ name, count }));
  }, [visibleIncidents]);

  const incidentColumns: ColumnDef<Incident>[] = [
    {
      key: "code",
      header: "Incident ID",
      sortValue: (r) => r.incident_code,
      render: (r) => (
        <div className="flex items-center gap-1.5 font-mono font-semibold text-sentinel-navy">
          <span>{r.incident_code}</span>
          {r.is_demo_data && <DemoDataBadge />}
        </div>
      ),
    },
    {
      key: "type",
      header: "Event Type",
      sortValue: (r) => r.category,
      render: (r) => <span className="font-medium text-sentinel-text">{labelize(r.category)}</span>,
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
      key: "severity",
      header: "Severity",
      sortValue: (r) => r.priority_score,
      render: (r) => <SeverityBadge severity={r.priority} />,
    },
    {
      key: "detected_at",
      header: "Timestamp",
      sortValue: (r) => r.detected_at,
      render: (r) => (
        <span className="font-mono text-[11px] text-sentinel-muted">
          {formatDateTime(r.detected_at)}
        </span>
      ),
    },
    {
      key: "status",
      header: "Review Status",
      sortValue: (r) => r.status,
      render: (r) => <StatusBadge value={r.status} />,
    },
    {
      key: "action",
      header: "Action",
      render: (r) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            navigate(`/incidents?selected=${r.id}`);
          }}
          className="text-xs font-semibold text-sentinel-blue hover:underline"
        >
          View
        </button>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Public Safety Operations Dashboard"
        subtitle="Centralized aerial surveillance, incident awareness and geospatial monitoring."
        breadcrumbs={["Command Portal", "Overview Dashboard"]}
        actions={
          <>
            <span className="rounded border border-sentinel-border bg-white px-2.5 py-1.5 font-mono text-[11px] text-sentinel-muted">
              Date: {new Date().toLocaleDateString("en-GB")} · Synced: {lastSynced || "—"}
            </span>
            <button
              type="button"
              onClick={loadAll}
              className="inline-flex items-center gap-1.5 rounded border border-sentinel-border bg-white px-3 py-1.5 text-xs font-medium text-sentinel-text hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Synchronize
            </button>
            <button
              type="button"
              onClick={() => navigate("/video-surveillance")}
              className="inline-flex items-center gap-1.5 rounded bg-sentinel-blue px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload Surveillance Video
            </button>
          </>
        }
      />

      {loading && <LoadingSkeleton rows={6} label="Synchronizing command telemetry..." />}
      {!loading && error && <ErrorState message={error} onRetry={loadAll} />}

      {!loading && !error && (
        <div className="space-y-5">
          {/* Environment Banner */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded border px-3.5 py-2 text-xs ${
              demoMode
                ? "border-amber-300 bg-amber-50 text-amber-900"
                : "border-emerald-300 bg-emerald-50 text-emerald-900"
            }`}
          >
            <div className="flex items-center gap-2">
              {demoMode ? (
                <>
                  <DemoDataBadge />
                  <span>
                    Showing seeded <strong>DEMO DATA</strong> alongside live processed records.
                    Toggle switch in top header to isolate actual processed records only.
                  </span>
                </>
              ) : (
                <span>
                  <strong>ACTUAL PROCESSING MODE:</strong> Showing only real operator-registered
                  cameras, uploaded videos, and live YOLO11n + ByteTrack outputs.
                </span>
              )}
            </div>
            <span className="font-mono text-[11px] font-semibold">
              System: {health?.status.toUpperCase() ?? "UNKNOWN"}
            </span>
          </div>

          {/* 6 Top Metric Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <MetricCard
              label="Total Cameras"
              value={visibleCameras.length}
              subtext={`${visibleCameras.filter((c) => c.status === "online").length} online`}
              icon={Cctv}
              accent="blue"
            />
            <MetricCard
              label="Videos Processed"
              value={
                demoMode
                  ? visibleVideos.filter((v) => v.status === "completed").length
                  : overview?.total_processed_videos ?? 0
              }
              subtext={`${visibleVideos.length} total recordings`}
              icon={Film}
              accent="indigo"
            />
            <MetricCard
              label="Total Incidents"
              value={visibleIncidents.length}
              subtext="Observable conditions"
              icon={AlertTriangle}
              accent="amber"
            />
            <MetricCard
              label="Active Alerts"
              value={activeAlerts.length}
              subtext={`${criticalIncidents.length} critical priority`}
              icon={Siren}
              tone={criticalIncidents.length > 0 ? "critical" : "warning"}
            />
            <MetricCard
              label="Monitored Zones"
              value={activeZones.length}
              subtext={`${restrictedZonesCount} restricted · ${visibleZones.length} total`}
              icon={Radar}
              accent="teal"
            />
            <MetricCard
              label="Cases Resolved"
              value={resolvedIncidentsCount}
              subtext={`${verifiedOrDismissedCount} reviewed · ${visibleIncidents.length} total`}
              icon={ShieldCheck}
              accent="success"
            />
          </div>

          {/* Prominent Central Monitoring Section */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left Side: Interactive Geospatial Operations Map */}
            <div className="lg:col-span-6">
              <GeospatialOperationsMapCard
                cameras={visibleCameras}
                zones={visibleZones}
                incidents={visibleIncidents}
              />
            </div>

            {/* Right Side: Priority Incident Queue */}
            <div className="lg:col-span-6">
              <PriorityIncidentQueueCard
                incidents={visibleIncidents}
                onInspect={(item) => navigate(`/incidents?selected=${item.id}`)}
              />
            </div>
          </div>

          {/* Crowd Intelligence Dual Panel (People Count + Crowd Density Heatmap) */}
          <CrowdIntelligenceDashboardCard
            crowd={crowd}
            heatmap={latestHeatmap}
            crowdThreshold={crowdThreshold}
            demoMode={demoMode}
          />

          {/* Lower Charts Row */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <ChartPanel
              title="A. Incident Trend Chart"
              subtitle="Incidents over time (filtered by date & severity)"
              className="lg:col-span-6"
              actions={
                <div className="flex gap-1.5">
                  <input
                    type="date"
                    value={trendDate}
                    onChange={(e) => setTrendDate(e.target.value)}
                    className="rounded border border-sentinel-border px-1.5 py-1 text-[11px]"
                    aria-label="Filter trend by date"
                  />
                  <select
                    value={trendSeverity}
                    onChange={(e) => setTrendSeverity(e.target.value)}
                    className="rounded border border-sentinel-border px-1.5 py-1 text-[11px]"
                    aria-label="Filter trend by severity"
                  >
                    <option value="">All Sev</option>
                    <option value="critical">Critical</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
              }
            >
              <div className="h-52 w-full">
                {trendSeries.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={trendSeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#DCE3EB" />
                      <XAxis dataKey="time" tick={{ fontSize: 10, fill: "#667085" }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "#667085" }} />
                      <Tooltip />
                      <Area
                        type="monotone"
                        dataKey="count"
                        stroke="#1E5AA8"
                        fill="#1E5AA8"
                        fillOpacity={0.18}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyState
                    title="No Trend Data"
                    description="No incidents match the selected trend filters."
                  />
                )}
              </div>
            </ChartPanel>

            <ChartPanel
              title="C. Incident Distribution"
              subtitle="Crowd threshold, restricted-zone, and other events"
              className="lg:col-span-6"
            >
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={distributionData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#DCE3EB" />
                    <XAxis dataKey="name" tick={{ fontSize: 10, fill: "#667085" }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "#667085" }} />
                    <Tooltip />
                    <Bar dataKey="count" radius={[2, 2, 0, 0]}>
                      {distributionData.map((entry, idx) => (
                        <Cell
                          key={entry.name}
                          fill={
                            idx === 0
                              ? SEVERITY_FILL.high
                              : idx === 1
                                ? SEVERITY_FILL.critical
                                : "#1E5AA8"
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartPanel>
          </div>

          {/* D. Recent Incident Table */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-sentinel-navy">D. Recent Incidents</h2>
              <button
                type="button"
                onClick={() => navigate("/incidents")}
                className="text-xs font-semibold text-sentinel-blue hover:underline"
              >
                View All Incidents →
              </button>
            </div>
            <DataTable
              rows={visibleIncidents}
              columns={incidentColumns}
              rowKey={(r) => r.id}
              onRowClick={(r) => navigate(`/incidents?selected=${r.id}`)}
              pageSize={6}
              emptyMessage="No incidents recorded in current view mode."
            />
          </div>

          {/* E. System Health Panel */}
          <SystemHealthCard health={health} metrics={metrics} />
        </div>
      )}
    </div>
  );
};
