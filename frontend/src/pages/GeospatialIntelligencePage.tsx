import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import {
  Building2,
  Bus,
  Compass,
  Crosshair,
  Hospital,
  Hotel,
  Landmark,
  LocateFixed,
  MapPin,
  Maximize2,
  Navigation,
  RefreshCw,
  Search,
  ShoppingBag,
  Utensils,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import {
  Circle,
  CircleMarker,
  MapContainer,
  Marker,
  Popup,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents,
} from "react-leaflet";
import { DemoDataBadge } from "../components/DemoDataBadge";
import { PageHeader } from "../components/PageHeader";
import { SeverityBadge } from "../components/SeverityBadge";
import { StatusBadge } from "../components/StatusBadge";
import { useDemoMode } from "../contexts/DemoModeContext";
import { sentinelApi } from "../services/api";
import type { Camera, Incident, Zone } from "../types";

// Verified coordinates for Cyber Towers, HITEC City, Hyderabad, Telangana, India
const CYBER_TOWERS_CENTER: [number, number] = [17.4504, 78.3812];
const RADIUS_METERS = 5000;
const RADIUS_KM = 5;

const CACHE_KEY = "centrix_cyber_towers_5km_pois_v1";
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes to prevent excessive Overpass API requests

const DEFAULT_OVERPASS_ENDPOINTS = [
  import.meta.env.VITE_OVERPASS_API_URL as string | undefined,
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass-api.de/api/interpreter",
  "https://lz4.overpass-api.de/api/interpreter",
].filter((u): u is string => Boolean(u && u.trim()));

const NOMINATIM_SEARCH_URL =
  (import.meta.env.VITE_NOMINATIM_API_URL as string | undefined)?.trim() ||
  "https://nominatim.openstreetmap.org/search";

type PoiCategory =
  | "mall_shop"
  | "food"
  | "hotel"
  | "health"
  | "finance"
  | "transport"
  | "office"
  | "landmark";

interface OsmPoi {
  id: string;
  name: string;
  category: PoiCategory;
  subType: string;
  latitude: number;
  longitude: number;
  distanceKm: number;
  address: string;
  road?: string;
  openingHours?: string;
  phone?: string;
  website?: string;
  source: "overpass" | "nominatim";
}

interface CachedPoiPayload {
  fetchedAt: number;
  pois: OsmPoi[];
}

const CATEGORY_META: Record<
  PoiCategory,
  { label: string; shortLabel: string; color: string; glyph: string }
> = {
  mall_shop: {
    label: "Malls & Retail Shops",
    shortLabel: "Shops",
    color: "#7C3AED",
    glyph: "S",
  },
  food: {
    label: "Restaurants & Cafes",
    shortLabel: "Dining",
    color: "#EA580C",
    glyph: "R",
  },
  hotel: {
    label: "Hotels & Stays",
    shortLabel: "Hotels",
    color: "#0284C7",
    glyph: "H",
  },
  health: {
    label: "Hospitals & Pharmacies",
    shortLabel: "Medical",
    color: "#DC2626",
    glyph: "+",
  },
  finance: {
    label: "Banks & ATMs",
    shortLabel: "Banks",
    color: "#0F766E",
    glyph: "₹",
  },
  transport: {
    label: "Metro, Bus & Transit",
    shortLabel: "Transit",
    color: "#2563EB",
    glyph: "M",
  },
  office: {
    label: "IT Companies & Offices",
    shortLabel: "IT / Offices",
    color: "#1E3A8A",
    glyph: "O",
  },
  landmark: {
    label: "Roads, Landmarks & Parks",
    shortLabel: "Landmarks",
    color: "#16A34A",
    glyph: "L",
  },
};

const ALL_CATEGORIES: PoiCategory[] = [
  "mall_shop",
  "food",
  "hotel",
  "health",
  "finance",
  "transport",
  "office",
  "landmark",
];

function computeHaversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371.0088;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getFiveKmBounds(): L.LatLngBounds {
  const [lat, lon] = CYBER_TOWERS_CENTER;
  const dLat = RADIUS_KM / 111.32;
  const dLon = RADIUS_KM / (111.32 * Math.cos((lat * Math.PI) / 180));
  return L.latLngBounds([
    [lat - dLat, lon - dLon],
    [lat + dLat, lon + dLon],
  ]);
}

function buildPoiIcon(category: PoiCategory, selected: boolean): L.DivIcon {
  const meta = CATEGORY_META[category];
  const size = selected ? 30 : 22;
  const ring = selected ? "3px solid #FACC15" : "2px solid #FFFFFF";
  const shadow = selected
    ? "0 0 0 3px rgba(30, 58, 138, 0.35), 0 3px 8px rgba(0,0,0,0.45)"
    : "0 2px 5px rgba(0,0,0,0.35)";

  return L.divIcon({
    className: "",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -(size / 2)],
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${meta.color};border:${ring};box-shadow:${shadow};display:flex;align-items:center;justify-content:center;color:#ffffff;font-weight:700;font-size:${selected ? 13 : 10}px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;line-height:1;">${meta.glyph}</div>`,
  });
}

const CYBER_TOWERS_ICON = L.divIcon({
  className: "",
  iconSize: [36, 36],
  iconAnchor: [18, 18],
  popupAnchor: [0, -18],
  html: `<div style="width:36px;height:36px;border-radius:9999px;background:#0B1E38;border:3px solid #F59E0B;box-shadow:0 0 0 5px rgba(245,158,11,0.28),0 4px 10px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;color:#FDE68A;font-weight:800;font-size:12px;font-family:ui-sans-serif,system-ui,sans-serif;">CT</div>`,
});

function classifyOsmTags(tags: Record<string, string>): {
  category: PoiCategory;
  subType: string;
} {
  const shop = tags.shop || "";
  const amenity = tags.amenity || "";
  const tourism = tags.tourism || "";
  const office = tags.office || "";
  const railway = tags.railway || "";
  const highway = tags.highway || "";
  const building = tags.building || "";
  const leisure = tags.leisure || "";

  if (
    shop === "mall" ||
    shop === "department_store" ||
    shop === "supermarket" ||
    shop
  ) {
    return {
      category: "mall_shop",
      subType: shop.replace(/_/g, " "),
    };
  }
  if (["restaurant", "cafe", "fast_food", "food_court", "ice_cream", "bakery"].includes(amenity)) {
    return {
      category: "food",
      subType: amenity.replace(/_/g, " "),
    };
  }
  if (["hotel", "motel", "guest_house", "hostel"].includes(tourism) || building === "hotel") {
    return {
      category: "hotel",
      subType: (tourism || "hotel").replace(/_/g, " "),
    };
  }
  if (
    ["hospital", "clinic", "pharmacy", "doctors", "dentist"].includes(amenity) ||
    building === "hospital"
  ) {
    return {
      category: "health",
      subType: (amenity || "hospital").replace(/_/g, " "),
    };
  }
  if (["bank", "atm"].includes(amenity)) {
    return {
      category: "finance",
      subType: amenity.toUpperCase(),
    };
  }
  if (
    railway === "station" ||
    railway === "subway_entrance" ||
    tags.station === "subway" ||
    highway === "bus_stop" ||
    amenity === "bus_station" ||
    amenity === "fuel"
  ) {
    const tLabel =
      railway === "station" || tags.station === "subway"
        ? "Metro Station"
        : highway === "bus_stop"
          ? "Bus Stop"
          : amenity === "fuel"
            ? "Fuel Station"
            : "Transit Hub";
    return {
      category: "transport",
      subType: tLabel,
    };
  }
  if (office || building === "office" || building === "commercial") {
    return {
      category: "office",
      subType: (office || building || "office").replace(/_/g, " "),
    };
  }
  return {
    category: "landmark",
    subType: (
      leisure ||
      tourism ||
      amenity ||
      highway ||
      building ||
      "Landmark"
    ).replace(/_/g, " "),
  };
}

function buildAddressFromTags(tags: Record<string, string>): {
  address: string;
  road?: string;
} {
  const parts: string[] = [];
  if (tags["addr:housenumber"]) parts.push(tags["addr:housenumber"]);
  const road = tags["addr:street"] || tags["addr:road"] || undefined;
  if (road) parts.push(road);
  if (tags["addr:suburb"]) parts.push(tags["addr:suburb"]);
  if (tags["addr:neighbourhood"]) parts.push(tags["addr:neighbourhood"]);
  if (tags["addr:city"]) parts.push(tags["addr:city"]);
  if (tags["addr:postcode"]) parts.push(tags["addr:postcode"]);
  if (tags["addr:full"] && parts.length === 0) parts.push(tags["addr:full"]);
  return {
    address: parts.length > 0 ? parts.join(", ") : "HITEC City / Madhapur Vicinity, Hyderabad",
    road,
  };
}

interface MapViewportControllerProps {
  fitRadiusTrigger: number;
  flyTarget: { lat: number; lon: number; zoom: number; nonce: number } | null;
  onZoomChange: (zoom: number) => void;
}

const MapViewportController: React.FC<MapViewportControllerProps> = ({
  fitRadiusTrigger,
  flyTarget,
  onZoomChange,
}) => {
  const map = useMap();

  useMapEvents({
    zoomend: () => {
      onZoomChange(map.getZoom());
    },
  });

  useEffect(() => {
    const bounds = getFiveKmBounds();
    map.fitBounds(bounds, { padding: [24, 24] });
    onZoomChange(map.getZoom());
  }, [map, fitRadiusTrigger, onZoomChange]);

  useEffect(() => {
    if (!flyTarget) return;
    map.flyTo([flyTarget.lat, flyTarget.lon], flyTarget.zoom, { duration: 0.65 });
  }, [map, flyTarget]);

  return null;
};

export const GeospatialIntelligencePage: React.FC = () => {
  const { demoMode } = useDemoMode();
  const mapWrapperRef = useRef<HTMLDivElement | null>(null);
  const markerRefs = useRef<Record<string, L.Marker>>({});

  // Live OSM POI state
  const [pois, setPois] = useState<OsmPoi[]>([]);
  const [poiStatus, setPoiStatus] = useState<"loading" | "live" | "cached" | "error">("loading");
  const [poiError, setPoiError] = useState<string | null>(null);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string | null>(null);
  const [activeProvider, setActiveProvider] = useState<string>("OpenStreetMap Overpass API");

  // Map tiles state
  const [tileStatus, setTileStatus] = useState<"loading" | "ready" | "error">("loading");
  const [mapZoom, setMapZoom] = useState<number>(13);
  const [fitRadiusTrigger, setFitRadiusTrigger] = useState<number>(0);
  const [flyTarget, setFlyTarget] = useState<{
    lat: number;
    lon: number;
    zoom: number;
    nonce: number;
  } | null>(null);

  // Filters, search & selection
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [searchingNominatim, setSearchingNominatim] = useState<boolean>(false);
  const [nominatimNote, setNominatimNote] = useState<string | null>(null);
  const [activeCategories, setActiveCategories] = useState<Set<PoiCategory>>(
    () => new Set(ALL_CATEGORIES)
  );
  const [showPlaceLabels, setShowPlaceLabels] = useState<boolean>(true);
  const [selectedPoi, setSelectedPoi] = useState<OsmPoi | null>(null);

  // Optional Sentinel Surveillance Overlay (read-only integration)
  const [showSurveillanceLayer, setShowSurveillanceLayer] = useState<boolean>(false);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);

  const iconCacheRef = useRef<Record<string, L.DivIcon>>({});
  const getCachedIcon = useCallback((cat: PoiCategory, selected: boolean) => {
    const key = `${cat}-${selected ? "1" : "0"}`;
    if (!iconCacheRef.current[key]) {
      iconCacheRef.current[key] = buildPoiIcon(cat, selected);
    }
    return iconCacheRef.current[key];
  }, []);

  const loadLivePois = useCallback(async (forceRefresh = false) => {
    setPoiError(null);

    if (!forceRefresh) {
      try {
        const raw = localStorage.getItem(CACHE_KEY);
        if (raw) {
          const cached = JSON.parse(raw) as CachedPoiPayload;
          if (
            cached?.pois?.length > 0 &&
            Date.now() - cached.fetchedAt < CACHE_TTL_MS
          ) {
            setPois(cached.pois);
            setPoiStatus("cached");
            setLastRefreshedAt(new Date(cached.fetchedAt).toLocaleTimeString());
            return;
          }
        }
      } catch {
        // Ignore corrupted cache
      }
    }

    setPoiStatus("loading");
    const [lat, lon] = CYBER_TOWERS_CENTER;
    const overpassQuery = `[out:json][timeout:22];
(
  nwr(around:${RADIUS_METERS},${lat},${lon})[name]["shop"];
  nwr(around:${RADIUS_METERS},${lat},${lon})[name]["amenity"~"restaurant|cafe|fast_food|hospital|clinic|pharmacy|bank|atm|bus_station|fuel|police"];
  nwr(around:${RADIUS_METERS},${lat},${lon})[name]["tourism"~"hotel|attraction|museum"];
  nwr(around:${RADIUS_METERS},${lat},${lon})[name]["office"];
  nwr(around:${RADIUS_METERS},${lat},${lon})[name]["building"~"commercial|office|retail|hotel|hospital"];
  node(around:${RADIUS_METERS},${lat},${lon})[name]["railway"~"station|subway_entrance"];
  node(around:${RADIUS_METERS},${lat},${lon})[name]["highway"="bus_stop"];
  nwr(around:${RADIUS_METERS},${lat},${lon})[name]["leisure"~"park|garden"];
);
out center 420;`;

    let lastErrMsg = "Unable to reach OpenStreetMap Overpass servers.";
    for (const endpoint of DEFAULT_OVERPASS_ENDPOINTS) {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 18000);
      try {
        const resp = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          },
          body: new URLSearchParams({ data: overpassQuery }).toString(),
          signal: controller.signal,
        });
        window.clearTimeout(timeoutId);
        if (!resp.ok) {
          lastErrMsg = `Overpass HTTP ${resp.status} from ${new URL(endpoint).hostname}`;
          continue;
        }
        const json = (await resp.json()) as {
          elements?: Array<{
            id: number;
            type: string;
            lat?: number;
            lon?: number;
            center?: { lat: number; lon: number };
            tags?: Record<string, string>;
          }>;
        };
        const elements = json.elements ?? [];
        const dedupMap = new Map<string, OsmPoi>();

        for (const el of elements) {
          const tags = el.tags || {};
          const rawName = (tags.name || tags["name:en"] || "").trim();
          if (!rawName) continue;

          const elLat = el.lat ?? el.center?.lat;
          const elLon = el.lon ?? el.center?.lon;
          if (typeof elLat !== "number" || typeof elLon !== "number") continue;

          const dist = computeHaversineKm(lat, lon, elLat, elLon);
          if (dist > RADIUS_KM) continue;

          const { category, subType } = classifyOsmTags(tags);
          const { address, road } = buildAddressFromTags(tags);
          const dedupKey = `${rawName.toLowerCase()}|${category}|${elLat.toFixed(3)}|${elLon.toFixed(3)}`;
          if (dedupMap.has(dedupKey)) continue;

          dedupMap.set(dedupKey, {
            id: `${el.type}-${el.id}`,
            name: rawName,
            category,
            subType,
            latitude: elLat,
            longitude: elLon,
            distanceKm: Number(dist.toFixed(2)),
            address,
            road,
            openingHours: tags.opening_hours,
            phone: tags.phone || tags["contact:phone"],
            website: tags.website || tags["contact:website"],
            source: "overpass",
          });
        }

        const sortedPois = Array.from(dedupMap.values()).sort(
          (a, b) => a.distanceKm - b.distanceKm
        );
        setPois(sortedPois);
        setPoiStatus("live");
        setActiveProvider(`OpenStreetMap (${new URL(endpoint).hostname})`);
        setLastRefreshedAt(new Date().toLocaleTimeString());

        try {
          const toCache: CachedPoiPayload = {
            fetchedAt: Date.now(),
            pois: sortedPois,
          };
          localStorage.setItem(CACHE_KEY, JSON.stringify(toCache));
        } catch {
          // ignore storage quota
        }
        return;
      } catch (err) {
        window.clearTimeout(timeoutId);
        lastErrMsg =
          err instanceof Error && err.name === "AbortError"
            ? `Timeout contacting ${new URL(endpoint).hostname}`
            : `Network error contacting ${new URL(endpoint).hostname}`;
      }
    }

    setPoiStatus("error");
    setPoiError(lastErrMsg);
  }, []);

  useEffect(() => {
    loadLivePois(false);
  }, [loadLivePois]);

  // Optional Sentinel overlay loader (kept read-only and non-blocking)
  useEffect(() => {
    if (!showSurveillanceLayer) return;
    Promise.all([
      sentinelApi.getGeospatialCameras(),
      sentinelApi.listIncidents({ limit: 150 }),
      sentinelApi.getGeospatialZones(),
    ])
      .then(([camGeo, incRes, zoneGeo]) => {
        setCameras(camGeo.markers);
        setIncidents(incRes);
        setZones(zoneGeo.zones);
      })
      .catch(() => {
        // Keep OSM map unaffected if local backend unavailable
      });
  }, [showSurveillanceLayer]);

  const handleNominatimSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;

    setSearchingNominatim(true);
    setNominatimNote(null);
    const bounds = getFiveKmBounds();
    const viewbox = [
      bounds.getWest().toFixed(5),
      bounds.getNorth().toFixed(5),
      bounds.getEast().toFixed(5),
      bounds.getSouth().toFixed(5),
    ].join(",");

    try {
      const url = `${NOMINATIM_SEARCH_URL}?q=${encodeURIComponent(
        q
      )}&format=jsonv2&addressdetails=1&extratags=1&limit=12&bounded=1&viewbox=${viewbox}`;
      const resp = await fetch(url, { headers: { Accept: "application/json" } });
      if (!resp.ok) {
        setNominatimNote(`OpenStreetMap Nominatim lookup returned HTTP ${resp.status}.`);
        return;
      }
      const rows = (await resp.json()) as Array<{
        place_id: number;
        lat: string;
        lon: string;
        display_name: string;
        name?: string;
        class?: string;
        type?: string;
        address?: Record<string, string>;
      }>;

      const [cLat, cLon] = CYBER_TOWERS_CENTER;
      const validFound: OsmPoi[] = [];
      for (const r of rows) {
        const pLat = Number(r.lat);
        const pLon = Number(r.lon);
        if (!Number.isFinite(pLat) || !Number.isFinite(pLon)) continue;
        const dist = computeHaversineKm(cLat, cLon, pLat, pLon);
        if (dist > RADIUS_KM) continue;
        const rawName = (r.name || r.display_name.split(",")[0] || q).trim();
        const tagSim: Record<string, string> = {};
        if (r.class && r.type) tagSim[r.class] = r.type;
        const { category, subType } = classifyOsmTags(tagSim);
        validFound.push({
          id: `nom-${r.place_id}`,
          name: rawName,
          category,
          subType: subType || (r.type || "place").replace(/_/g, " "),
          latitude: pLat,
          longitude: pLon,
          distanceKm: Number(dist.toFixed(2)),
          address: r.display_name,
          road: r.address?.road,
          source: "nominatim",
        });
      }

      if (validFound.length === 0) {
        setNominatimNote(
          `No verified OpenStreetMap location matched "${q}" within the 5 KM Cyber Towers boundary.`
        );
        return;
      }

      setPois((prev) => {
        const existingKeys = new Set(
          prev.map((p) => `${p.name.toLowerCase()}|${p.latitude.toFixed(3)}|${p.longitude.toFixed(3)}`)
        );
        const additions = validFound.filter(
          (v) =>
            !existingKeys.has(
              `${v.name.toLowerCase()}|${v.latitude.toFixed(3)}|${v.longitude.toFixed(3)}`
            )
        );
        return [...additions, ...prev];
      });

      // Ensure result's category is enabled so the marker appears
      const top = validFound[0];
      setActiveCategories((prev) => {
        if (prev.has(top.category)) return prev;
        const next = new Set(prev);
        next.add(top.category);
        return next;
      });
      handleFocusPoi(top);
      setNominatimNote(
        `Located ${validFound.length} verified OSM match(es) within 5 KM; centered on "${top.name}".`
      );
    } catch {
      setNominatimNote("Unable to contact OpenStreetMap Nominatim search right now.");
    } finally {
      setSearchingNominatim(false);
    }
  };

  const handleFocusPoi = (poi: OsmPoi) => {
    setSelectedPoi(poi);
    setFlyTarget({
      lat: poi.latitude,
      lon: poi.longitude,
      zoom: 16,
      nonce: Date.now(),
    });
    window.setTimeout(() => {
      const m = markerRefs.current[poi.id];
      if (m) m.openPopup();
    }, 350);
  };

  const handleToggleCategory = (cat: PoiCategory) => {
    setActiveCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) {
        next.delete(cat);
      } else {
        next.add(cat);
      }
      return next;
    });
  };

  const categoryCounts = useMemo(() => {
    const counts: Record<PoiCategory, number> = {
      mall_shop: 0,
      food: 0,
      hotel: 0,
      health: 0,
      finance: 0,
      transport: 0,
      office: 0,
      landmark: 0,
    };
    for (const p of pois) {
      counts[p.category] += 1;
    }
    return counts;
  }, [pois]);

  const filteredPois = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return pois.filter((p) => {
      if (!activeCategories.has(p.category)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.subType.toLowerCase().includes(q) ||
        p.address.toLowerCase().includes(q) ||
        CATEGORY_META[p.category].label.toLowerCase().includes(q)
      );
    });
  }, [pois, activeCategories, searchQuery]);

  const visibleCameras = useMemo(() => {
    if (!showSurveillanceLayer) return [];
    return cameras.filter((c) => demoMode || !c.is_demo_data);
  }, [showSurveillanceLayer, cameras, demoMode]);

  const visibleZones = useMemo(() => {
    if (!showSurveillanceLayer) return [];
    return zones.filter((z) => z.is_active && (demoMode || !z.is_demo_data));
  }, [showSurveillanceLayer, zones, demoMode]);

  const visibleIncidents = useMemo(() => {
    if (!showSurveillanceLayer) return [];
    return incidents.filter((i) => demoMode || !i.is_demo_data);
  }, [showSurveillanceLayer, incidents, demoMode]);

  const getCategoryIconComponent = (cat: PoiCategory) => {
    switch (cat) {
      case "mall_shop":
        return <ShoppingBag className="h-3.5 w-3.5" />;
      case "food":
        return <Utensils className="h-3.5 w-3.5" />;
      case "hotel":
        return <Hotel className="h-3.5 w-3.5" />;
      case "health":
        return <Hospital className="h-3.5 w-3.5" />;
      case "finance":
        return <Landmark className="h-3.5 w-3.5" />;
      case "transport":
        return <Bus className="h-3.5 w-3.5" />;
      case "office":
        return <Building2 className="h-3.5 w-3.5" />;
      default:
        return <Compass className="h-3.5 w-3.5" />;
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Geospatial Intelligence — Cyber Towers (5 KM Perimeter)"
        subtitle="Live OpenStreetMap & Overpass POI situational map centered on Cyber Towers, HITEC City, Hyderabad (17.4504° N, 78.3812° E) covering a complete 5 KM 360° radius."
        breadcrumbs={["Command Portal", "Geospatial Intelligence"]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedPoi(null);
                setFitRadiusTrigger((n) => n + 1);
              }}
              className="inline-flex items-center gap-1.5 rounded border border-sentinel-border bg-white px-3 py-1.5 text-xs font-semibold text-sentinel-navy hover:bg-sentinel-bg"
            >
              <LocateFixed className="h-3.5 w-3.5 text-sentinel-blue" />
              Fit 5 KM Radius
            </button>
            <button
              type="button"
              onClick={() => loadLivePois(true)}
              disabled={poiStatus === "loading"}
              className="inline-flex items-center gap-1.5 rounded bg-sentinel-navy px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0D2B4E] disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${poiStatus === "loading" ? "animate-spin" : ""}`}
              />
              Refresh POI Data
            </button>
          </div>
        }
      />

      {/* Live Map Tiles & Overpass POI Provider Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sentinel-border bg-white px-3.5 py-2 text-xs shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-semibold ${
              tileStatus === "ready"
                ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                : tileStatus === "error"
                  ? "bg-red-50 text-red-700 border border-red-200"
                  : "bg-blue-50 text-sentinel-blue border border-blue-200"
            }`}
          >
            {tileStatus === "error" ? (
              <WifiOff className="h-3.5 w-3.5" />
            ) : (
              <Wifi className="h-3.5 w-3.5" />
            )}
            Map Tiles:{" "}
            {tileStatus === "ready"
              ? "Loaded (OSM)"
              : tileStatus === "error"
                ? "Tile Connection Issue"
                : "Loading..."}
          </span>

          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-semibold ${
              poiStatus === "live" || poiStatus === "cached"
                ? "bg-blue-50 text-sentinel-navy border border-blue-200"
                : poiStatus === "error"
                  ? "bg-red-50 text-red-700 border border-red-200"
                  : "bg-amber-50 text-amber-800 border border-amber-200"
            }`}
          >
            <MapPin className="h-3.5 w-3.5 text-sentinel-blue" />
            Locations:{" "}
            {poiStatus === "loading"
              ? "Fetching 5 KM Overpass POIs..."
              : poiStatus === "live"
                ? `Live Overpass (${pois.length} verified POIs)`
                : poiStatus === "cached"
                  ? `Cached OSM (${pois.length} POIs${lastRefreshedAt ? ` · ${lastRefreshedAt}` : ""})`
                  : "POI Fetch Failed"}
          </span>

          <span className="hidden font-mono text-[11px] text-sentinel-muted md:inline">
            Center: 17.4504° N, 78.3812° E · 5.00 KM Radius · {activeProvider}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-sentinel-navy">
            <input
              type="checkbox"
              checked={showPlaceLabels}
              onChange={(e) => setShowPlaceLabels(e.target.checked)}
              className="accent-sentinel-blue"
            />
            Place Labels (Zoom ≥ 15)
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-sentinel-muted">
            <input
              type="checkbox"
              checked={showSurveillanceLayer}
              onChange={(e) => setShowSurveillanceLayer(e.target.checked)}
              className="accent-sentinel-blue"
            />
            Sentinel Overlay
          </label>
        </div>
      </div>

      {poiError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-red-300 bg-red-50 px-3.5 py-2 text-xs text-red-900">
          <span>
            <strong>OSM Overpass Error:</strong> {poiError}. OpenStreetMap street tiles remain interactive; click Retry to reload shop & landmark markers.
          </span>
          <button
            type="button"
            onClick={() => loadLivePois(true)}
            className="rounded border border-red-300 bg-white px-2.5 py-1 font-semibold text-red-700 hover:bg-red-100"
          >
            Retry POIs
          </button>
        </div>
      )}

      {/* Search Bar & Category Filters */}
      <div className="rounded-lg border border-sentinel-border bg-white p-3.5 shadow-sm">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <form onSubmit={handleNominatimSearch} className="flex flex-1 items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-sentinel-muted" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setNominatimNote(null);
                }}
                placeholder="Search shops, malls, hospitals, metro stations, IT parks, hotels or roads within 5 KM..."
                className="w-full rounded border border-sentinel-border bg-sentinel-bg py-1.5 pl-8 pr-8 text-xs text-sentinel-navy focus:border-sentinel-blue focus:bg-white focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setNominatimNote(null);
                  }}
                  className="absolute right-2 top-1.5 rounded p-0.5 text-sentinel-muted hover:text-sentinel-navy"
                  title="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={searchingNominatim || !searchQuery.trim()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded bg-sentinel-blue px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Navigation className="h-3.5 w-3.5" />
              {searchingNominatim ? "Locating..." : "Locate in 5 KM"}
            </button>
          </form>

          <div className="flex items-center gap-2 text-[11px] text-sentinel-muted">
            <button
              type="button"
              onClick={() => setActiveCategories(new Set(ALL_CATEGORIES))}
              className="font-semibold text-sentinel-blue hover:underline"
            >
              Select All
            </button>
            <span>·</span>
            <button
              type="button"
              onClick={() => setActiveCategories(new Set())}
              className="font-semibold text-sentinel-muted hover:underline"
            >
              Clear Filters
            </button>
            <span className="ml-1 font-mono font-semibold text-sentinel-navy">
              Showing {filteredPois.length} places
            </span>
          </div>
        </div>

        {nominatimNote && (
          <p className="mt-2 rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] text-sentinel-navy">
            {nominatimNote}
          </p>
        )}

        {/* Category Filter Pills */}
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {ALL_CATEGORIES.map((cat) => {
            const meta = CATEGORY_META[cat];
            const active = activeCategories.has(cat);
            return (
              <button
                key={cat}
                type="button"
                onClick={() => handleToggleCategory(cat)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                  active
                    ? "border-sentinel-navy bg-sentinel-navy/5 text-sentinel-navy"
                    : "border-sentinel-border bg-white text-sentinel-muted opacity-60 hover:opacity-100"
                }`}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: meta.color }}
                />
                {getCategoryIconComponent(cat)}
                <span>{meta.shortLabel}</span>
                <span className="font-mono text-[10px] opacity-80">
                  ({categoryCounts[cat]})
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Primary Map (Left 8 cols) + Selected Details & Directory (Right 4 cols) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Interactive Cyber Towers 5 KM Map */}
        <div className="lg:col-span-8">
          <div
            ref={mapWrapperRef}
            className="relative h-[590px] w-full overflow-hidden rounded-lg border border-sentinel-border bg-white shadow-sm"
          >
            <button
              type="button"
              onClick={() => mapWrapperRef.current?.requestFullscreen?.().catch(() => {})}
              className="absolute right-2.5 top-2.5 z-[400] inline-flex items-center gap-1 rounded border border-sentinel-border bg-white px-2.5 py-1 text-[11px] font-semibold text-sentinel-navy shadow hover:bg-sentinel-bg"
              title="Toggle fullscreen map"
            >
              <Maximize2 className="h-3 w-3" />
              Fullscreen
            </button>

            <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-[400] rounded border border-sentinel-border bg-white/95 px-2.5 py-1 text-[10px] text-sentinel-navy shadow">
              Zoom: <strong className="font-mono">{mapZoom}</strong> · OSM data refreshed via Overpass/Nominatim (static business hours may vary)
            </div>

            <MapContainer
              center={CYBER_TOWERS_CENTER}
              zoom={13}
              minZoom={11}
              maxZoom={19}
              scrollWheelZoom
              className="h-full w-full"
            >
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                eventHandlers={{
                  loading: () => setTileStatus("loading"),
                  load: () => setTileStatus("ready"),
                  tileerror: () => setTileStatus("error"),
                }}
              />

              <MapViewportController
                fitRadiusTrigger={fitRadiusTrigger}
                flyTarget={flyTarget}
                onZoomChange={setMapZoom}
              />

              {/* Exact Geodesic 5 KM (5000m) Radius Perimeter around Cyber Towers */}
              <Circle
                center={CYBER_TOWERS_CENTER}
                radius={RADIUS_METERS}
                pathOptions={{
                  color: "#1E3A8A",
                  weight: 2.5,
                  dashArray: "8 6",
                  fillColor: "#1E5AA8",
                  fillOpacity: 0.05,
                }}
              >
                <Popup>
                  <div className="space-y-1 text-xs">
                    <p className="font-bold text-sentinel-navy">
                      5.00 KM Surveillance & POI Perimeter
                    </p>
                    <p className="text-sentinel-muted">
                      360° Geodesic Boundary around Cyber Towers, HITEC City, Hyderabad.
                    </p>
                  </div>
                </Popup>
              </Circle>

              {/* Cyber Towers Center Reference Marker */}
              <Marker position={CYBER_TOWERS_CENTER} icon={CYBER_TOWERS_ICON} zIndexOffset={1000}>
                <Tooltip direction="top" offset={[0, -18]} permanent>
                  <span className="font-bold text-sentinel-navy">
                    Cyber Towers · HITEC City (Center)
                  </span>
                </Tooltip>
                <Popup>
                  <div className="min-w-[210px] space-y-1 text-xs">
                    <span className="inline-block rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-900">
                      CENTRAL REFERENCE HUB
                    </span>
                    <p className="text-sm font-bold text-sentinel-navy">
                      Cyber Towers, HITEC City
                    </p>
                    <p className="text-sentinel-muted">
                      Madhapur, Hyderabad, Telangana 500081, India
                    </p>
                    <p className="font-mono text-[11px] text-sentinel-blue">
                      17.4504° N, 78.3812° E · 5.00 KM Radius Origin
                    </p>
                  </div>
                </Popup>
              </Marker>

              {/* Verified OSM Shops, Malls, Hospitals, Transit, Offices, Hotels & Landmarks */}
              {filteredPois.map((poi) => {
                const isSelected = selectedPoi?.id === poi.id;
                const meta = CATEGORY_META[poi.category];
                const showInlineLabel =
                  isSelected || (showPlaceLabels && mapZoom >= 15);
                return (
                  <Marker
                    key={poi.id}
                    position={[poi.latitude, poi.longitude]}
                    icon={getCachedIcon(poi.category, isSelected)}
                    zIndexOffset={isSelected ? 900 : 100}
                    ref={(el) => {
                      if (el) {
                        markerRefs.current[poi.id] = el;
                      } else {
                        delete markerRefs.current[poi.id];
                      }
                    }}
                    eventHandlers={{
                      click: () => setSelectedPoi(poi),
                    }}
                  >
                    {showInlineLabel && (
                      <Tooltip
                        direction="right"
                        offset={[10, 0]}
                        permanent={isSelected}
                      >
                        <span className="text-[11px] font-semibold text-sentinel-navy">
                          {poi.name}
                        </span>
                      </Tooltip>
                    )}
                    <Popup>
                      <div className="min-w-[215px] space-y-1 text-xs">
                        <span
                          className="inline-block rounded px-1.5 py-0.5 text-[10px] font-bold uppercase text-white"
                          style={{ backgroundColor: meta.color }}
                        >
                          {meta.shortLabel} · {poi.subType}
                        </span>
                        <p className="text-sm font-bold text-sentinel-navy">{poi.name}</p>
                        <p className="text-[11px] text-sentinel-muted">{poi.address}</p>
                        {poi.openingHours && (
                          <p className="text-[11px] text-sentinel-text">
                            Hours: <span className="font-mono">{poi.openingHours}</span>
                          </p>
                        )}
                        {poi.phone && (
                          <p className="text-[11px] text-sentinel-text">
                            Phone: <span className="font-mono">{poi.phone}</span>
                          </p>
                        )}
                        <p className="font-mono text-[10px] text-sentinel-blue">
                          {poi.distanceKm.toFixed(2)} km from Cyber Towers ·{" "}
                          {poi.latitude.toFixed(4)}, {poi.longitude.toFixed(4)}
                        </p>
                      </div>
                    </Popup>
                  </Marker>
                );
              })}

              {/* Optional Centrix Sentinel Overlay (only when toggled ON) */}
              {visibleZones.map((zone) => (
                <Circle
                  key={`szone-${zone.id}`}
                  center={[zone.latitude, zone.longitude]}
                  radius={zone.radius_m}
                  pathOptions={{
                    color: "#C83D45",
                    fillColor: "#C83D45",
                    fillOpacity: 0.12,
                    weight: 2,
                  }}
                >
                  <Popup>
                    <div className="text-xs">
                      <p className="font-mono font-bold">{zone.code}</p>
                      <p className="font-semibold">{zone.name}</p>
                    </div>
                  </Popup>
                </Circle>
              ))}

              {visibleCameras.map((cam) => (
                <CircleMarker
                  key={`scam-${cam.id}`}
                  center={[cam.latitude, cam.longitude]}
                  radius={7}
                  pathOptions={{
                    color: "#0B1E38",
                    fillColor: "#1E5AA8",
                    fillOpacity: 0.95,
                    weight: 2,
                  }}
                >
                  <Popup>
                    <div className="space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold">{cam.code}</span>
                        <StatusBadge value={cam.status} />
                      </div>
                      <p className="font-semibold">{cam.name}</p>
                      {cam.is_demo_data && <DemoDataBadge />}
                    </div>
                  </Popup>
                </CircleMarker>
              ))}

              {visibleIncidents.map((inc) => (
                <CircleMarker
                  key={`sinc-${inc.id}`}
                  center={[inc.latitude, inc.longitude]}
                  radius={8}
                  pathOptions={{
                    color: "#FFFFFF",
                    fillColor: "#C83D45",
                    fillOpacity: 0.9,
                    weight: 2,
                  }}
                >
                  <Popup>
                    <div className="space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold">{inc.incident_code}</span>
                        <SeverityBadge severity={inc.priority} />
                      </div>
                      <p className="font-semibold">{inc.title}</p>
                    </div>
                  </Popup>
                </CircleMarker>
              ))}
            </MapContainer>
          </div>
        </div>

        {/* Side Panel: Selected Location Inspector + Searchable Verified 5 KM Directory */}
        <div className="flex h-[590px] flex-col gap-3 lg:col-span-4">
          {/* Selected POI Inspector */}
          <div className="rounded-lg border border-sentinel-border bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between border-b border-sentinel-border pb-2">
              <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sentinel-navy">
                <Crosshair className="h-4 w-4 text-sentinel-blue" />
                Location Details
              </h2>
              {selectedPoi && (
                <button
                  type="button"
                  onClick={() => setSelectedPoi(null)}
                  className="text-[11px] font-semibold text-sentinel-muted hover:text-sentinel-navy"
                >
                  Reset
                </button>
              )}
            </div>

            {selectedPoi ? (
              <div className="mt-2.5 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold uppercase text-white"
                    style={{ backgroundColor: CATEGORY_META[selectedPoi.category].color }}
                  >
                    {getCategoryIconComponent(selectedPoi.category)}
                    {CATEGORY_META[selectedPoi.category].shortLabel}
                  </span>
                  <span className="font-mono text-[11px] font-bold text-sentinel-blue">
                    {selectedPoi.distanceKm.toFixed(2)} km away
                  </span>
                </div>
                <h3 className="text-sm font-bold text-sentinel-navy">{selectedPoi.name}</h3>
                <p className="capitalize text-[11px] font-medium text-sentinel-text">
                  Type: {selectedPoi.subType}
                </p>
                <p className="text-[11px] text-sentinel-muted">{selectedPoi.address}</p>
                {(selectedPoi.openingHours || selectedPoi.phone) && (
                  <div className="rounded border border-sentinel-border bg-sentinel-bg px-2.5 py-1.5 text-[11px]">
                    {selectedPoi.openingHours && (
                      <p>
                        <strong>Hours:</strong> {selectedPoi.openingHours}
                      </p>
                    )}
                    {selectedPoi.phone && (
                      <p>
                        <strong>Phone:</strong> {selectedPoi.phone}
                      </p>
                    )}
                  </div>
                )}
                <p className="font-mono text-[10px] text-sentinel-muted">
                  GPS: {selectedPoi.latitude.toFixed(5)}, {selectedPoi.longitude.toFixed(5)} · Source:{" "}
                  {selectedPoi.source.toUpperCase()}
                </p>
              </div>
            ) : (
              <div className="mt-2.5 space-y-1.5 text-xs text-sentinel-muted">
                <p className="font-semibold text-sentinel-navy">
                  Cyber Towers, HITEC City (Central Reference)
                </p>
                <p className="text-[11px]">
                  Click any category marker on the map or pick an establishment below to inspect its exact location, address, and distance within the 5 KM perimeter.
                </p>
              </div>
            )}
          </div>

          {/* Live Verified 5 KM Directory */}
          <div className="flex min-h-0 flex-1 flex-col rounded-lg border border-sentinel-border bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between border-b border-sentinel-border pb-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-sentinel-navy">
                Verified 5 KM Directory ({filteredPois.length})
              </h3>
              <span className="font-mono text-[10px] text-sentinel-muted">
                Sorted by Distance
              </span>
            </div>

            <div className="mt-2.5 min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
              {poiStatus === "loading" && (
                <p className="py-8 text-center text-xs text-sentinel-muted">
                  Loading live OpenStreetMap places within 5 KM of Cyber Towers...
                </p>
              )}

              {poiStatus !== "loading" && filteredPois.length === 0 && (
                <p className="py-8 text-center text-xs text-sentinel-muted">
                  No places match the current search or category filters. Try clicking{" "}
                  <strong>Locate in 5 KM</strong> or enabling more categories.
                </p>
              )}

              {filteredPois.slice(0, 180).map((poi) => {
                const isSelected = selectedPoi?.id === poi.id;
                const meta = CATEGORY_META[poi.category];
                return (
                  <button
                    key={poi.id}
                    type="button"
                    onClick={() => handleFocusPoi(poi)}
                    className={`flex w-full items-start justify-between gap-2 rounded border p-2 text-left text-xs transition ${
                      isSelected
                        ? "border-sentinel-blue bg-blue-50"
                        : "border-sentinel-border bg-sentinel-bg hover:bg-slate-200/60"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="inline-block h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: meta.color }}
                        />
                        <span className="truncate font-bold text-sentinel-navy">
                          {poi.name}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate pl-3.5 text-[11px] capitalize text-sentinel-muted">
                        {poi.subType} · {poi.road || poi.address}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] font-semibold text-sentinel-blue">
                      {poi.distanceKm.toFixed(1)} km
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
