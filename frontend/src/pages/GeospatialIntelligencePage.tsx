import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { LocateFixed, RefreshCw } from "lucide-react";
import { DemoDataBadge } from "../components/DemoDataBadge";
import { ErrorState } from "../components/ErrorState";
import { InteractiveMap } from "../components/InteractiveMap";
import { LoadingSkeleton } from "../components/LoadingSkeleton";
import { PageHeader } from "../components/PageHeader";
import { SeverityBadge } from "../components/SeverityBadge";
import { StatusBadge } from "../components/StatusBadge";
import { useDemoMode } from "../contexts/DemoModeContext";
import { extractApiError, sentinelApi } from "../services/api";
import type { Camera, Incident, VideoJob, Zone } from "../types";
import { formatDateTime, labelize } from "../utils/formatters";

export const GeospatialIntelligencePage: React.FC = () => {
  const navigate = useNavigate();
  const { demoMode } = useDemoMode();

  const [cameras, setCameras] = useState<Camera[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [selectedIncident, setSelectedIncident] = useState<Incident | null>(null);
  const [selectedCamera, setSelectedCamera] = useState<Camera | null>(null);
  const [camRecordings, setCamRecordings] = useState<VideoJob[]>([]);
  const [camIncidents, setCamIncidents] = useState<Incident[]>([]);
  const [coordNote, setCoordNote] = useState("");

  const [cameraFilter, setCameraFilter] = useState<"all" | "active" | "none">("all");
  const [incidentFilter, setIncidentFilter] = useState<
    "all" | "critical" | "crowd" | "restricted" | "none"
  >("all");
  const [showZones, setShowZones] = useState(true);
  const [fitTrigger, setFitTrigger] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadGeo = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [camGeo, incRes, zoneGeo] = await Promise.all([
        sentinelApi.getGeospatialCameras(),
        sentinelApi.listIncidents({ limit: 200 }),
        sentinelApi.getGeospatialZones(),
      ]);
      setCameras(camGeo.markers);
      setCoordNote(camGeo.coordinate_precision_note);
      setIncidents(incRes);
      setZones(zoneGeo.zones);
      setFitTrigger((n) => n + 1);
    } catch (err) {
      setError(extractApiError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGeo();
  }, [loadGeo]);

  const handleSelectCamera = async (cam: Camera) => {
    setSelectedIncident(null);
    setSelectedCamera(cam);
    try {
      const [recs, incs] = await Promise.all([
        sentinelApi.listCameraRecordings(cam.id),
        sentinelApi.listCameraIncidents(cam.id),
      ]);
      setCamRecordings(recs);
      setCamIncidents(incs);
    } catch {
      setCamRecordings([]);
      setCamIncidents([]);
    }
  };

  const handleSelectIncident = (inc: Incident) => {
    setSelectedCamera(null);
    setSelectedIncident(inc);
  };

  const filteredCameras = useMemo(() => {
    if (cameraFilter === "none") return [];
    return cameras.filter((c) => {
      if (!demoMode && c.is_demo_data) return false;
      if (cameraFilter === "active" && c.status !== "online") return false;
      return true;
    });
  }, [cameras, demoMode, cameraFilter]);

  const filteredZones = useMemo(() => {
    if (!showZones) return [];
    return zones.filter((z) => demoMode || !z.is_demo_data);
  }, [zones, demoMode, showZones]);

  const filteredIncidents = useMemo(() => {
    if (incidentFilter === "none") return [];
    return incidents.filter((i) => {
      if (!demoMode && i.is_demo_data) return false;
      if (incidentFilter === "critical" && i.priority !== "critical") return false;
      if (
        incidentFilter === "crowd" &&
        !i.category.includes("crowd") &&
        !i.category.includes("CROWD")
      ) {
        return false;
      }
      if (
        incidentFilter === "restricted" &&
        !i.category.includes("zone") &&
        !i.category.includes("ZONE")
      ) {
        return false;
      }
      return true;
    });
  }, [incidents, demoMode, incidentFilter]);

  return (
    <div>
      <PageHeader
        title="Geospatial Intelligence Map"
        subtitle="Leaflet operational situational map displaying registered camera locations, monitored zones, and camera-linked incident markers."
        breadcrumbs={["Command Portal", "Geospatial Intelligence"]}
        actions={
          <>
            <button
              type="button"
              onClick={() => setFitTrigger((n) => n + 1)}
              className="inline-flex items-center gap-1.5 rounded border border-sentinel-border bg-white px-3 py-1.5 text-xs font-medium text-sentinel-navy hover:bg-sentinel-bg"
            >
              <LocateFixed className="h-3.5 w-3.5" />
              Fit All Markers
            </button>
            <button
              type="button"
              onClick={loadGeo}
              className="inline-flex items-center gap-1.5 rounded border border-sentinel-border bg-white px-3 py-1.5 text-xs font-medium text-sentinel-text hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh Layers
            </button>
          </>
        }
      />

      {coordNote && (
        <div className="mb-4 rounded border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs text-sentinel-navy">
          <strong>Geospatial Precision Note:</strong> {coordNote}
        </div>
      )}

      {loading && <LoadingSkeleton rows={5} label="Loading geospatial layers..." />}
      {!loading && error && <ErrorState message={error} onRetry={loadGeo} />}

      {!loading && !error && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-sentinel-border bg-white px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5">
                <span className="font-semibold text-sentinel-muted">Cameras:</span>
                <select
                  value={cameraFilter}
                  onChange={(e) => setCameraFilter(e.target.value as "all" | "active" | "none")}
                  className="rounded border border-sentinel-border px-2 py-1 text-xs"
                >
                  <option value="all">All Cameras ({filteredCameras.length})</option>
                  <option value="active">Active Online Cameras</option>
                  <option value="none">Hide Cameras</option>
                </select>
              </label>

              <label className="flex items-center gap-1.5">
                <span className="font-semibold text-sentinel-muted">Incidents:</span>
                <select
                  value={incidentFilter}
                  onChange={(e) =>
                    setIncidentFilter(
                      e.target.value as "all" | "critical" | "crowd" | "restricted" | "none"
                    )
                  }
                  className="rounded border border-sentinel-border px-2 py-1 text-xs"
                >
                  <option value="all">All Incidents ({filteredIncidents.length})</option>
                  <option value="critical">Critical Incidents</option>
                  <option value="crowd">Crowd Alerts</option>
                  <option value="restricted">Restricted-Zone Alerts</option>
                  <option value="none">Hide Incidents</option>
                </select>
              </label>

              <label className="flex items-center gap-1.5 font-medium text-sentinel-text">
                <input
                  type="checkbox"
                  checked={showZones}
                  onChange={(e) => setShowZones(e.target.checked)}
                  className="accent-sentinel-blue"
                />
                <span>Monitored Zones ({filteredZones.filter((z) => z.is_active).length})</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] text-sentinel-muted">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-sentinel-blue" /> Camera
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-sentinel-critical" /> Critical /
                Restricted
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-sentinel-warning" /> Medium / High
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-sentinel-success" /> Corridor
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="lg:col-span-8">
              <InteractiveMap
                cameras={filteredCameras}
                zones={filteredZones}
                incidents={filteredIncidents}
                heightClass="h-[520px]"
                fitTrigger={fitTrigger}
                onSelectIncident={handleSelectIncident}
                onSelectCamera={handleSelectCamera}
              />
            </div>

            {/* Marker Details Panel (Camera OR Incident) */}
            <div className="rounded border border-sentinel-border bg-white p-4 lg:col-span-4">
              <h2 className="border-b border-sentinel-border pb-2 text-sm font-semibold text-sentinel-navy">
                Selected Marker Details
              </h2>

              {!selectedIncident && !selectedCamera && (
                <div className="py-6 text-center text-xs text-sentinel-muted">
                  Click any camera or incident marker on the Leaflet map to inspect details.
                  <div className="mt-4 space-y-1.5 text-left">
                    <p className="text-[11px] font-semibold uppercase text-sentinel-muted">
                      Quick Select Cameras
                    </p>
                    {filteredCameras.slice(0, 3).map((cam) => (
                      <button
                        key={cam.id}
                        type="button"
                        onClick={() => handleSelectCamera(cam)}
                        className="flex w-full items-center justify-between rounded border border-sentinel-border bg-sentinel-bg px-2.5 py-1.5 text-xs hover:bg-slate-200/70"
                      >
                        <span className="font-mono font-semibold text-sentinel-navy">
                          {cam.code}
                        </span>
                        <StatusBadge value={cam.status} />
                      </button>
                    ))}
                    <p className="pt-2 text-[11px] font-semibold uppercase text-sentinel-muted">
                      Quick Select Incidents
                    </p>
                    {filteredIncidents.slice(0, 3).map((inc) => (
                      <button
                        key={inc.id}
                        type="button"
                        onClick={() => handleSelectIncident(inc)}
                        className="flex w-full items-center justify-between rounded border border-sentinel-border bg-sentinel-bg px-2.5 py-1.5 text-xs hover:bg-slate-200/70"
                      >
                        <span className="font-mono font-semibold text-sentinel-navy">
                          {inc.incident_code}
                        </span>
                        <SeverityBadge severity={inc.priority} />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {selectedCamera && (
                <div className="mt-3 space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-sentinel-navy">
                      {selectedCamera.code}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <StatusBadge value={selectedCamera.status} />
                      {selectedCamera.is_demo_data && <DemoDataBadge />}
                    </div>
                  </div>
                  <h3 className="text-sm font-semibold text-sentinel-text">
                    {selectedCamera.name}
                  </h3>
                  <p className="text-sentinel-muted">
                    {selectedCamera.sector} · {selectedCamera.stream_type}
                  </p>
                  <p className="font-mono text-[11px] text-sentinel-muted">
                    Coords: {selectedCamera.latitude.toFixed(4)}, {selectedCamera.longitude.toFixed(4)} · Alt{" "}
                    {selectedCamera.altitude_m}m
                  </p>

                  <div className="border-t border-sentinel-border pt-2">
                    <p className="mb-1 text-[11px] font-semibold uppercase text-sentinel-muted">
                      Associated Recordings ({camRecordings.length})
                    </p>
                    <div className="max-h-28 space-y-1 overflow-y-auto">
                      {camRecordings.map((rec) => (
                        <button
                          key={rec.id}
                          type="button"
                          onClick={() => navigate(`/video-surveillance?video=${rec.id}`)}
                          className="flex w-full items-center justify-between rounded border border-sentinel-border bg-sentinel-bg px-2 py-1 text-left text-[11px] hover:bg-slate-200/60"
                        >
                          <span className="truncate font-mono">{rec.job_code}</span>
                          <StatusBadge value={rec.status} />
                        </button>
                      ))}
                      {camRecordings.length === 0 && (
                        <p className="text-[11px] text-sentinel-muted">No recordings linked.</p>
                      )}
                    </div>
                  </div>

                  <div className="border-t border-sentinel-border pt-2">
                    <p className="mb-1 text-[11px] font-semibold uppercase text-sentinel-muted">
                      Associated Incidents ({camIncidents.length})
                    </p>
                    <div className="max-h-28 space-y-1 overflow-y-auto">
                      {camIncidents.map((inc) => (
                        <button
                          key={inc.id}
                          type="button"
                          onClick={() => navigate(`/incidents?selected=${inc.id}`)}
                          className="flex w-full items-center justify-between rounded border border-sentinel-border bg-sentinel-bg px-2 py-1 text-left text-[11px] hover:bg-slate-200/60"
                        >
                          <span className="truncate font-mono">{inc.incident_code}</span>
                          <SeverityBadge severity={inc.priority} />
                        </button>
                      ))}
                      {camIncidents.length === 0 && (
                        <p className="text-[11px] text-sentinel-muted">No incidents linked.</p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {selectedIncident && (
                <div className="mt-3 space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-sentinel-navy">
                      {selectedIncident.incident_code}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <SeverityBadge severity={selectedIncident.priority} />
                      {selectedIncident.is_demo_data && <DemoDataBadge />}
                    </div>
                  </div>
                  <h3 className="text-sm font-semibold text-sentinel-text">
                    {selectedIncident.title}
                  </h3>
                  <dl className="space-y-1.5 border-y border-sentinel-border py-2.5 text-[11px]">
                    <div className="flex justify-between">
                      <dt className="text-sentinel-muted">Category</dt>
                      <dd className="font-medium">{labelize(selectedIncident.category)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-sentinel-muted">Camera ID</dt>
                      <dd className="font-mono">
                        {cameras.find((c) => c.id === selectedIncident.camera_id)?.code ?? "N/A"}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-sentinel-muted">Timestamp</dt>
                      <dd className="font-mono">{formatDateTime(selectedIncident.detected_at)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-sentinel-muted">Review Status</dt>
                      <dd>
                        <StatusBadge value={selectedIncident.status} />
                      </dd>
                    </div>
                  </dl>
                  <p className="text-xs text-sentinel-muted">
                    {selectedIncident.observable_condition}
                  </p>
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => navigate(`/incidents?selected=${selectedIncident.id}`)}
                      className="w-full rounded bg-sentinel-navy py-2 text-xs font-semibold text-white hover:bg-sentinel-navy-secondary"
                    >
                      View Evidence & Full Incident Review
                    </button>
                    {selectedIncident.video_job_id != null && (
                      <button
                        type="button"
                        onClick={() =>
                          navigate(
                            `/video-surveillance?video=${selectedIncident.video_job_id}${
                              selectedIncident.frame_timestamp_sec != null
                                ? `&t=${selectedIncident.frame_timestamp_sec}`
                                : ""
                            }`
                          )
                        }
                        className="w-full rounded border border-sentinel-border bg-sentinel-bg py-1.5 text-xs font-semibold text-sentinel-navy hover:bg-slate-200"
                      >
                        Open Associated Video
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
