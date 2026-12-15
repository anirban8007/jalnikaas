/**
 * Jal-Nikaas: Real-Time Live Location Map & Relative Node Position View
 *
 * Built on Leaflet + free, keyless tile providers (no API key, no billing account):
 *  - Satellite / Hybrid: Esri World Imagery (+ Esri place labels for hybrid)
 *  - Terrain: OpenTopoMap
 *  - Roadmap: OpenStreetMap
 *
 * Features:
 * 1. Visualizes all 12 monitoring nodes (N1 to N12) positioned by GPS coordinates
 * 2. Shows relative spatial distance (km) and drainage vectors between nodes in each basin
 * 3. Hash-based node inspector: click any node or type N1, N2... to retrieve waterlogging depth,
 *    reasons, previous history, wider consequences, and calamity damages
 */

import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  NodeHashRecord,
  NODE_HASH_REGISTRY,
  lookupNodeByHashOrLocation,
  RelativeNodeVector,
} from '../../utils/nodeHashRegistry';
import { LocationData, AgriculturalArea, Language } from '../../types';

import {
  MapPin,
  Layers,
  Crosshair,
  Search,
  AlertTriangle,
  ShieldCheck,
  Droplets,
  ExternalLink,
  PhoneCall,
  Activity,
  History,
  FileText,
  Key,
  Compass,
  ArrowRight,
  TrendingUp,
  X,
  Radio,
} from 'lucide-react';

interface LeafletLiveViewProps {
  locations: LocationData[];
  areas: AgriculturalArea[];
  selectedLocationId: string;
  onSelectLocation: (locId: string) => void;
  language: Language;
  initialKeySearch?: string;
}

type MapType = 'roadmap' | 'satellite' | 'terrain' | 'hybrid';

const ESRI_IMAGERY =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const ESRI_LABELS =
  'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';

const buildBaseLayers = (type: MapType): L.TileLayer[] => {
  switch (type) {
    case 'satellite':
      return [L.tileLayer(ESRI_IMAGERY, { maxZoom: 18, attribution: 'Tiles &copy; Esri &mdash; Maxar, Earthstar Geographics, GIS User Community' })];
    case 'hybrid':
      return [
        L.tileLayer(ESRI_IMAGERY, { maxZoom: 18, attribution: 'Tiles &copy; Esri &mdash; Maxar, Earthstar Geographics, GIS User Community' }),
        L.tileLayer(ESRI_LABELS, { maxZoom: 18 }),
      ];
    case 'terrain':
      return [L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 17, attribution: 'Map data &copy; OpenStreetMap contributors, SRTM | Style &copy; OpenTopoMap (CC-BY-SA)' })];
    default:
      return [L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' })];
  }
};

export const LeafletLiveView: React.FC<LeafletLiveViewProps> = ({
  locations,
  areas,
  selectedLocationId,
  onSelectLocation,
  language,
  initialKeySearch = '',
}) => {
  const mapRef = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<L.Map | null>(null);
  const baseLayersRef = useRef<L.TileLayer[]>([]);
  const overlayRef = useRef<L.LayerGroup | null>(null);

  // Active searched node dossier
  const [searchKey, setSearchKey] = useState<string>(initialKeySearch || 'N1');
  const [activeNodeRecord, setActiveNodeRecord] = useState<NodeHashRecord>(
    NODE_HASH_REGISTRY['N1']
  );
  const [searchFeedback, setSearchFeedback] = useState<string | null>(null);

  // Map view type (roadmap, satellite, terrain, hybrid)
  const [mapTypeId, setMapTypeId] = useState<MapType>('satellite');

  // Trigger search by key (N1, N2, ...) or location
  const handlePerformSearch = (query: string) => {
    if (!query.trim()) return;
    const found = lookupNodeByHashOrLocation({ query: query.trim() });
    if (found) {
      setActiveNodeRecord(found);
      setSearchKey(found.key);
      setSearchFeedback(null);

      // Center map on this node
      map?.setView([found.coordinates.lat, found.coordinates.lng], 15);

      // Sync with parent state
      const matchingLoc = locations.find((l) => l.nodeCode === found.nodeCode);
      if (matchingLoc) {
        onSelectLocation(matchingLoc.id);
      }
    } else {
      setSearchFeedback(`No node found matching '${query}'. Try N1, N2, N4, N7, N10 or 'Hooghly'.`);
    }
  };

  // Create the Leaflet map once
  useEffect(() => {
    if (!mapRef.current) return;
    const start = NODE_HASH_REGISTRY['N1']?.coordinates ?? { lat: 22.1845, lng: 88.1924 };
    const instance = L.map(mapRef.current, { center: [start.lat, start.lng], zoom: 13, zoomControl: true });
    overlayRef.current = L.layerGroup().addTo(instance);
    setMap(instance);
    // Ensure tiles fill the container after layout settles
    const t = window.setTimeout(() => instance.invalidateSize(), 150);
    return () => {
      window.clearTimeout(t);
      instance.remove();
      overlayRef.current = null;
      baseLayersRef.current = [];
      setMap(null);
    };
  }, []);

  // Swap base tile layers when the map type changes
  useEffect(() => {
    if (!map) return;
    baseLayersRef.current.forEach((l) => map.removeLayer(l));
    const layers = buildBaseLayers(mapTypeId);
    layers.forEach((l) => {
      l.addTo(map);
      l.bringToBack();
    });
    baseLayersRef.current = layers;
  }, [map, mapTypeId]);

  // Plot all 12 nodes and canal vectors
  useEffect(() => {
    const group = overlayRef.current;
    if (!map || !group) return;
    group.clearLayers();

    ['N1','N2','N3','N4','N5','N6','N7','N8','N9','N10','N11','N12'].forEach((key) => {
      const node = NODE_HASH_REGISTRY[key];
      if (!node) return;

      const isCurrent = node.key === activeNodeRecord.key;
      const isDanger = node.hydraulicState === 'DANGER' || node.hydraulicState === 'CRITICAL';
      const isWarning = node.hydraulicState === 'WARNING';
      const pinColor = isDanger ? '#dc2626' : isWarning ? '#d97706' : '#16a34a';
      const size = isCurrent ? 36 : 28;

      const icon = L.divIcon({
        className: '',
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
        html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${pinColor};border:${isCurrent ? 3 : 2}px solid ${isCurrent ? '#ffffff' : '#0f172a'};color:#fff;font:700 11px monospace;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,.5)">${node.key}</div>`,
      });

      L.marker([node.coordinates.lat, node.coordinates.lng], {
        icon,
        title: `${node.key}: ${node.name} (${node.currentWaterDepthCm} cm)`,
        zIndexOffset: isCurrent ? 1000 : 0,
      })
        .on('click', () => handlePerformSearch(node.key))
        .addTo(group);
    });

    // Drainage / relative-position vectors from the active node
    activeNodeRecord.relativeNodes.forEach((rel) => {
      const target = NODE_HASH_REGISTRY[rel.targetKey];
      if (!target) return;
      L.polyline(
        [
          [activeNodeRecord.coordinates.lat, activeNodeRecord.coordinates.lng],
          [target.coordinates.lat, target.coordinates.lng],
        ],
        { color: '#38bdf8', opacity: 0.9, weight: 3, dashArray: '6 6' }
      )
        .bindTooltip(`${rel.distanceKm} km (${rel.directionCompass}) → ${rel.targetKey}`, { sticky: true })
        .addTo(group);
    });
  }, [map, activeNodeRecord.key]);

  return (
    <div className="space-y-6">
      {/* =========================================================================
          TOP SEARCH BAR (EXCLUSIVE TO PANCHAYAT OFFICER)
         ========================================================================= */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-sky-700 p-2 text-white">
              <Key className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-black text-lg text-slate-900">
                  Panchayat Node Access & Hash-Mapped Live Location
                </h3>
                <span className="rounded-full bg-sky-100 text-sky-800 text-[10px] font-black px-2.5 py-0.5 border border-sky-300">
                  OFFICER EXCLUSIVE
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Instant access to waterlogging depth, historical flood records, and damage by inserting node keys (N1 - N12) or location
              </p>
            </div>
          </div>

          {/* Quick Key Buttons N1 to N12 */}
          <div className="flex flex-wrap items-center gap-1">
            {['N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'N8', 'N9', 'N10', 'N11', 'N12'].map((k) => (
              <button
                key={k}
                onClick={() => handlePerformSearch(k)}
                className={`rounded-lg px-2.5 py-1 text-xs font-mono font-black transition-all cursor-pointer ${
                  activeNodeRecord.key === k
                    ? 'bg-sky-800 text-white ring-2 ring-sky-400 shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {k}
              </button>
            ))}
          </div>
        </div>

        {/* Search Input Bar */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
          <div className="relative flex-1 min-w-[260px]">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Enter node key (e.g. N1, N4) or location (e.g. Diamond Harbour, Singur, South 24 Parganas)..."
              value={searchKey}
              onChange={(e) => setSearchKey(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handlePerformSearch(searchKey)}
              className="w-full rounded-xl border border-slate-300 pl-10 pr-4 py-2.5 text-xs sm:text-sm font-semibold text-slate-900 focus:outline-sky-600 shadow-2xs"
            />
          </div>

          <button
            onClick={() => handlePerformSearch(searchKey)}
            className="flex items-center gap-1.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white font-bold px-5 py-2.5 text-xs sm:text-sm shadow-xs transition-colors cursor-pointer"
          >
            <span>Query Node Dossier</span>
            <ArrowRight className="h-4 w-4" />
          </button>

        </div>

        {searchFeedback && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 font-medium">
            ⚠️ {searchFeedback}
          </div>
        )}
      </div>

      {/* =========================================================================
          MAP CONTAINER WITH RELATIVE POSITION VECTORS
         ========================================================================= */}
      <div className="rounded-2xl border-2 border-slate-800 bg-[#0c1825] overflow-hidden shadow-lg relative min-h-[460px] flex flex-col">
        {/* Floating Map Controls Toolbar */}
        <div className="p-3 bg-slate-900/90 border-b border-slate-800 backdrop-blur-sm flex flex-wrap items-center justify-between gap-2 z-10">
          <div className="flex items-center gap-2">
            <span className="flex items-center gap-1.5 text-xs font-mono font-bold text-sky-300 bg-sky-950/80 px-2.5 py-1 rounded-lg border border-sky-700/50">
              <Radio className="h-3.5 w-3.5 text-red-400 animate-pulse" />
              Live Relative Positioning Map • {activeNodeRecord.district}
            </span>
            <span className="text-xs text-slate-300 hidden md:inline">
              Selected: <strong className="text-white">{activeNodeRecord.key} ({activeNodeRecord.nodeCode})</strong>
            </span>
          </div>

          <div className="flex items-center gap-1">
            {(['satellite', 'hybrid', 'terrain', 'roadmap'] as const).map((type) => (
              <button
                key={type}
                onClick={() => setMapTypeId(type)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold uppercase transition-all cursor-pointer ${
                  mapTypeId === type
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {type}
              </button>
            ))}
          </div>
        </div>

        {/* Leaflet map mount */}
        <div ref={mapRef} className="w-full flex-1 min-h-[460px] z-0" style={{ height: 460 }} />
      </div>

      {/* =========================================================================
          DETAILED NODE DOSSIER: WATERLOGGING DEPTH, REASONS, CONSEQUENCES & CALAMITY DAMAGE
         ========================================================================= */}
      <div className="rounded-2xl border-2 border-slate-200 bg-white p-6 shadow-md space-y-6">
        {/* Dossier Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-slate-900 text-white font-mono font-black text-xs px-2.5 py-1">
                Node Key: {activeNodeRecord.key}
              </span>
              <span className="rounded-md bg-sky-100 text-sky-900 font-mono font-bold text-xs px-2.5 py-1">
                Code: {activeNodeRecord.nodeCode}
              </span>
              <span className="rounded-md bg-emerald-100 text-emerald-900 font-mono font-bold text-xs px-2.5 py-1">
                Geohash: {activeNodeRecord.geohash}
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-black uppercase ${
                  activeNodeRecord.hydraulicState === 'DANGER'
                    ? 'bg-red-600 text-white'
                    : activeNodeRecord.hydraulicState === 'WARNING'
                    ? 'bg-amber-500 text-white'
                    : 'bg-emerald-600 text-white'
                }`}
              >
                {activeNodeRecord.hydraulicState}
              </span>
            </div>

            <h3 className="text-xl sm:text-2xl font-black text-slate-900 mt-1">
              {activeNodeRecord.name}
            </h3>

            <p className="text-xs sm:text-sm text-slate-600">
              {activeNodeRecord.areaName} • {activeNodeRecord.block} Block • <strong>{activeNodeRecord.district} District</strong> • Elevation: {activeNodeRecord.elevationMeters}m MSL
            </p>
          </div>

          {/* Real-Time Water Depth Gauge Box */}
          <div className="rounded-xl border border-sky-300 bg-sky-50/70 p-4 text-center min-w-[170px]">
            <span className="text-[11px] font-bold uppercase text-sky-900">
              Depth of Waterlogged Node
            </span>
            <div className="text-3xl font-black font-mono text-sky-900 mt-0.5">
              {activeNodeRecord.currentWaterDepthCm} cm
            </div>
            <div className="text-[11px] text-slate-600 mt-0.5">
              Capacity: {activeNodeRecord.channelCapacityCm} cm ({activeNodeRecord.capacityUtilizationPct}% utilized)
            </div>
          </div>
        </div>

        {/* 2-Column Grid: Reasons of Waterlogging & Wider Consequences Recorded */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Reasons of Waterlogging */}
          <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-5 space-y-3">
            <h4 className="font-black text-sm text-amber-950 flex items-center gap-1.5 uppercase tracking-wide">
              <AlertTriangle className="h-4 w-4 text-amber-700" />
              Reasons of Waterlogging at Node {activeNodeRecord.key}:
            </h4>
            <ul className="space-y-2 text-xs text-amber-950 leading-relaxed font-medium">
              {activeNodeRecord.reasonsOfWaterlogging.map((reason, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-600 mt-1.5 shrink-0" />
                  <span>{reason}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Wider Consequences Previously Recorded */}
          <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-5 space-y-3">
            <h4 className="font-black text-sm text-rose-950 flex items-center gap-1.5 uppercase tracking-wide">
              <Activity className="h-4 w-4 text-rose-700" />
              Wider Consequences Previously Recorded in this Area:
            </h4>
            <ul className="space-y-2 text-xs text-rose-950 leading-relaxed font-medium">
              {activeNodeRecord.widerConsequencesRecorded.map((consequence, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-rose-600 mt-1.5 shrink-0" />
                  <span>{consequence}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Previous History of Waterlogging specifically affecting this node */}
        <div className="space-y-3 pt-2">
          <h4 className="font-black text-sm text-slate-900 flex items-center gap-1.5 uppercase tracking-wide">
            <History className="h-4 w-4 text-slate-700" />
            Previous History of Waterlogging at Node {activeNodeRecord.key} ({activeNodeRecord.nodeCode}):
          </h4>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {activeNodeRecord.previousHistoryOfWaterlogging.map((hist) => (
              <div
                key={hist.id}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-black text-slate-900 text-xs truncate" title={hist.eventName}>
                    {hist.eventName}
                  </span>
                  <span className="font-mono font-bold text-red-700 bg-red-100 px-1.5 py-0.5 rounded text-[10px]">
                    {hist.peakDepthCm} cm
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 font-semibold">
                  Date: {hist.date} ({hist.durationHours} hrs duration)
                </div>
                <p className="text-slate-700 leading-relaxed font-medium pt-1 border-t border-slate-200/60">
                  {hist.consequenceSummary}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Damage Due to Previous Calamities */}
        <div className="space-y-3 pt-2">
          <h4 className="font-black text-sm text-red-950 flex items-center gap-1.5 uppercase tracking-wide">
            <TrendingUp className="h-4 w-4 text-red-700" />
            Damage Due to Previous Calamities (Cyclones & Floods):
          </h4>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {activeNodeRecord.damageDueToPreviousCalamities.map((dmg, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-red-200 bg-red-50/40 p-4 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-black text-sm text-red-950">
                    {dmg.calamityName} ({dmg.year})
                  </span>
                  <span className="font-mono font-black text-xs text-red-800 bg-red-100 px-2.5 py-0.5 rounded-full border border-red-200">
                    Loss: ₹{dmg.financialLossLakhs} Lakhs
                  </span>
                </div>

                <div className="text-slate-700 space-y-1">
                  <div>
                    <strong>Damaged Crops:</strong> {dmg.damagedCrops.join(', ')}
                  </div>
                  <div>
                    <strong>Infrastructure Impact:</strong> {dmg.infrastructureImpact}
                  </div>
                  <div className="text-emerald-900 pt-1 font-semibold">
                    ✓ <strong>Recovery Intervention:</strong> {dmg.recoveryIntervention}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Immediate Recovery Steps & Preventive Measures for Panchayat */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 border-t border-slate-100">
          <div className="rounded-xl border border-emerald-300 bg-emerald-50/60 p-4 space-y-2 text-xs text-emerald-950">
            <h5 className="font-black uppercase tracking-wider text-emerald-900 flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-emerald-700" />
              Immediate Panchayat Recovery Actions:
            </h5>
            <ul className="space-y-1.5 font-medium leading-relaxed">
              {activeNodeRecord.immediateRecoverySteps.map((step, i) => (
                <li key={i} className="flex items-start gap-1.5">
                  <span className="font-bold text-emerald-800">{i + 1}.</span>
                  <span>{step}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-xl border border-sky-300 bg-sky-50/60 p-4 space-y-2 text-xs text-sky-950">
            <h5 className="font-black uppercase tracking-wider text-sky-900 flex items-center gap-1.5">
              <Compass className="h-4 w-4 text-sky-700" />
              Long-Term Preventive Hydraulic Measures:
            </h5>
            <ul className="space-y-1.5 font-medium leading-relaxed">
              {activeNodeRecord.preventiveHydraulicMeasures.map((measure, i) => (
                <li key={i} className="flex items-start gap-1.5">
                  <span className="font-bold text-sky-800">•</span>
                  <span>{measure}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>

    </div>
  );
};