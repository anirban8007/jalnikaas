/**
 * Jal-Nikaas: Farmer Interface - Local Drainage Map (Leaflet)
 *
 * A simple map for farmers, built on the same Leaflet set-up as the officer's live map:
 *  - their field (approximate outline), coloured by current status
 *  - the drainage canal through their locality's 3 sensor nodes, with an arrow showing
 *    which way water is moving (into the field during backflow)
 *  - their main sensor node: tap for field vs canal water levels
 *  - big zoom buttons and "Back to my field"; labels follow EN / বাংলা / हिन्दी
 * Map tiles are free and keyless (OpenStreetMap) and need internet; without it the
 * field, canal and markers still draw on a plain background.
 */

import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { AgriculturalArea, LocationData, Language } from '../../types';
import { Crosshair, Plus, Minus, MapPin, WifiOff } from 'lucide-react';

interface FarmerLocalMapViewProps {
  areas: AgriculturalArea[];
  selectedAreaId: string;
  onSelectArea: (areaId: string) => void;
  location: LocationData;
  locations?: LocationData[];
  language: Language;
}

type Tone = 'safe' | 'warn' | 'danger' | 'fault';
const TONE_COLOR: Record<Tone, string> = { safe: '#1F7A4D', warn: '#E0A021', danger: '#A51D16', fault: '#475569' };

const toneOf = (loc: LocationData): Tone => {
  const r = loc.riskLevel as string;
  if (r === 'SENSOR_FAULT' || loc.farmSideSensor?.levelCm == null) return 'fault';
  if (r === 'CRITICAL' || r === 'DANGER' || r === 'BACKFLOW_RISK' || r === 'SUBMERGENCE_ALERT') return 'danger';
  if (r === 'WARNING') return 'warn';
  return 'safe';
};

// Approximate field outline (sample data has no surveyed boundary): a block sized to the local
// sensor spacing, with the main node on its edge, on the side that is clear of the canal branches.
const fieldOutline = (
  main: { lat: number; lng: number },
  branches: Array<{ lat: number; lng: number }>
): L.LatLngExpression[] => {
  const dirs = branches.map((t) => {
    const d = Math.hypot(t.lat - main.lat, t.lng - main.lng) || 1;
    return { x: (t.lng - main.lng) / d, y: (t.lat - main.lat) / d, d };
  });
  const spacing = dirs.length ? Math.min(...dirs.map((v) => v.d)) : 0.01;
  // Try 8 directions; keep the one farthest (in angle) from every canal branch
  let best = { x: 0, y: -1 };
  let bestScore = -Infinity;
  for (let k = 0; k < 8; k++) {
    const ang = (k * Math.PI) / 4;
    const c = { x: Math.cos(ang), y: Math.sin(ang) };
    const score = dirs.length ? -Math.max(...dirs.map((v) => v.x * c.x + v.y * c.y)) : 0;
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  const len = Math.max(0.0025, spacing * 0.4); // away from the node
  const wid = Math.max(0.002, spacing * 0.32); // along the node's edge
  const far = { lat: main.lat + best.y * len, lng: main.lng + best.x * len };
  const px = -best.y;
  const py = best.x;
  const c = (base: { lat: number; lng: number }, k: number): [number, number] => [base.lat + py * wid * k, base.lng + px * wid * k];
  return [c(main, 0.5), c(far, 0.5), c(far, -0.5), c(main, -0.5)];
};

export const FarmerLocalMapView: React.FC<FarmerLocalMapViewProps> = ({
  areas,
  selectedAreaId,
  onSelectArea,
  location,
  locations = [],
  language,
}) => {
  const tr = (bn: string, hi: string, en: string) => (language === 'bn' ? bn : language === 'hi' ? hi : en);
  const selectedArea = areas.find((a) => a.id === selectedAreaId) || areas[0];
  const areaName = (a: AgriculturalArea) => (language === 'bn' ? a.localNameBengali || a.name : language === 'hi' ? a.localNameHindi || a.name : a.name);

  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const groupRef = useRef<L.LayerGroup | null>(null);
  const boundsRef = useRef<L.LatLngBounds | null>(null);
  const mainMarkerRef = useRef<L.Marker | null>(null);
  const [tilesFailed, setTilesFailed] = useState(false);

  const tone = toneOf(location);
  const color = TONE_COLOR[tone];
  const farm = location.farmSideSensor?.levelCm ?? 0;
  const canal = location.downstreamSensor?.levelCm ?? 0;
  const backflow = tone !== 'fault' && (location.differentialLevelCm <= 0 || location.flowSensor?.direction === 'REVERSED');
  const cm = tr('সেমি', 'सेमी', 'cm');
  const statusWord = {
    safe: tr('সব ঠিক আছে', 'सब ठीक है', 'All clear'),
    warn: tr('সতর্কতা', 'चेतावनी', 'Warning'),
    danger: tr('বিপদ', 'खतरा', 'Danger'),
    fault: tr('রিডিং নেই', 'रीडिंग नहीं', 'No reading'),
  }[tone];

  const popupHtml = () => `<div style="font:600 14px/1.4 Inter,system-ui,sans-serif;min-width:180px">
      <div style="font-weight:800;margin-bottom:4px">${location.nodeCode} · ${statusWord}</div>
      <div>${tr('জমির জল', 'खेत का पानी', 'Field water')}: <b>${farm.toFixed(1)} ${cm}</b></div>
      <div>${tr('খালের জল', 'नहर का पानी', 'Canal water')}: <b>${canal.toFixed(1)} ${cm}</b></div>
      <div style="margin-top:4px;color:${backflow ? '#A51D16' : '#0B5D43'}">${
        backflow
          ? tr('খালের জল জমিতে ঢুকছে', 'नहर का पानी खेत में आ रहा है', 'Canal water is flowing into the field')
          : tr('জমির জল খালে নামছে', 'खेत का पानी नहर में जा रहा है', 'Field water is draining to the canal')
      }</div></div>`;

  // Create the map once
  useEffect(() => {
    if (!mapEl.current) return;
    const map = L.map(mapEl.current, { zoomControl: false, attributionControl: true });
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    });
    let failures = 0;
    tiles.on('tileerror', () => {
      failures += 1;
      if (failures >= 3) setTilesFailed(true);
    });
    tiles.on('tileload', () => setTilesFailed(false));
    tiles.addTo(map);
    groupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    const t = window.setTimeout(() => map.invalidateSize(), 150);
    return () => {
      window.clearTimeout(t);
      map.remove();
      mapRef.current = null;
      groupRef.current = null;
    };
  }, []);

  // Draw field, canal, flow arrow and nodes for the selected locality
  useEffect(() => {
    const map = mapRef.current;
    const group = groupRef.current;
    if (!map || !group) return;
    group.clearLayers();

    const main = location.coordinates;
    const localNodes = locations.filter((l) => l.localityId === selectedArea.id);
    const others = localNodes.filter((l) => l.id !== location.id);
    // Nearest other node first: the canal the field drains into
    others.sort(
      (p, q) =>
        Math.hypot(p.coordinates.lat - main.lat, p.coordinates.lng - main.lng) -
        Math.hypot(q.coordinates.lat - main.lat, q.coordinates.lng - main.lng)
    );
    const canalPath: L.LatLngExpression[] = [[main.lat, main.lng], ...others.map((o) => [o.coordinates.lat, o.coordinates.lng] as [number, number])];

    // Canal: one branch from the field's outfall to each other node in the locality
    others.forEach((o) => {
      const seg: L.LatLngExpression[] = [[main.lat, main.lng], [o.coordinates.lat, o.coordinates.lng]];
      L.polyline(seg, { color: '#1E5AA8', weight: 7, opacity: 0.9, lineCap: 'round' }).addTo(group);
      L.polyline(seg, { color: '#9CC3F0', weight: 2, opacity: 0.9, dashArray: '2 10' }).addTo(group);
    });

    // Field
    const outline = fieldOutline(main, others.map((o) => o.coordinates));
    L.polygon(outline, { color, weight: 3, fillColor: color, fillOpacity: 0.35 })
      .bindTooltip(`${tr('আপনার জমি', 'आपका खेत', 'Your field')} · ${statusWord}`, { permanent: true, direction: 'center', className: 'jn-field-label' })
      .addTo(group);

    // Flow arrow between field and canal: away from the field normally, into it during backflow
    if (others.length > 0) {
      const a = main;
      const b = others[0].coordinates;
      const mid: [number, number] = [a.lat + (b.lat - a.lat) * 0.35, a.lng + (b.lng - a.lng) * 0.35];
      const toward = backflow ? { lat: a.lat - b.lat, lng: a.lng - b.lng } : { lat: b.lat - a.lat, lng: b.lng - a.lng };
      const deg = (-Math.atan2(toward.lat, toward.lng) * 180) / Math.PI;
      const arrowColor = backflow ? '#A51D16' : '#1E5AA8';
      L.marker(mid, {
        interactive: false,
        icon: L.divIcon({
          className: '',
          iconSize: [44, 44],
          iconAnchor: [22, 22],
          html: `<div style="width:44px;height:44px;border-radius:22px;background:${arrowColor};display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,.35);transform:rotate(${deg}deg)"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="M13 6l6 6-6 6"/></svg></div>`,
        }),
      }).addTo(group);
    }

    // Other nodes (small, grey)
    others.forEach((o) => {
      L.circleMarker([o.coordinates.lat, o.coordinates.lng], { radius: 7, color: '#334155', weight: 2, fillColor: '#ffffff', fillOpacity: 1 })
        .bindTooltip(o.nodeCode)
        .addTo(group);
    });

    // Main node: tap for levels
    const levels = popupHtml();

    mainMarkerRef.current = L.marker([main.lat, main.lng], {
      zIndexOffset: 1000,
      icon: L.divIcon({
        className: '',
        iconSize: [40, 40],
        iconAnchor: [20, 20],
        html: `<div style="width:40px;height:40px;border-radius:20px;background:${color};border:3px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/></svg></div>`,
      }),
      title: tr('সেন্সর', 'सेंसर', 'Sensor'),
    })
      .bindPopup(levels)
      .addTo(group);

    const bounds = L.latLngBounds([...outline, ...canalPath] as L.LatLngExpression[]).pad(0.15);
    const areaChanged = !boundsRef.current || !boundsRef.current.equals(bounds);
    boundsRef.current = bounds;
    if (areaChanged) map.fitBounds(bounds);
    // Redraw only when the area, status, flow direction or language changes (not on every reading),
    // so an open popup stays open; the levels inside it update below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedArea.id, location.id, tone, backflow, language]);

  // Keep the popup's levels current without redrawing the map
  useEffect(() => {
    mainMarkerRef.current?.setPopupContent(popupHtml());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [farm, canal]);

  const recentre = () => boundsRef.current && mapRef.current?.fitBounds(boundsRef.current);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-3">
      <style>{`.jn-field-label{background:#fff;border:0;border-radius:999px;padding:4px 10px;font:700 14px Inter,system-ui,sans-serif;color:#10201A;box-shadow:0 1px 4px rgba(0,0,0,.25)}.jn-field-label:before{display:none}.leaflet-container{font-family:Inter,system-ui,sans-serif}`}</style>

      <div className="flex flex-wrap items-center gap-2">
        <MapPin className="h-5 w-5 text-emerald-800" aria-hidden="true" />
        <label htmlFor="farmer-map-area" className="sr-only">
          {tr('এলাকা', 'क्षेत्र', 'Area')}
        </label>
        <select
          id="farmer-map-area"
          value={selectedArea.id}
          onChange={(e) => onSelectArea(e.target.value)}
          className="min-h-11 flex-1 rounded-xl border-2 border-emerald-800 bg-white px-3 text-base font-bold text-emerald-950"
        >
          {areas.map((a) => (
            <option key={a.id} value={a.id}>
              {areaName(a)}
            </option>
          ))}
        </select>
      </div>

      <div className="relative overflow-hidden rounded-3xl border border-slate-200 shadow-sm">
        <div ref={mapEl} className="h-[460px] w-full bg-[#E8EFE9] sm:h-[520px]" role="region" aria-label={tr('মানচিত্র', 'नक्शा', 'Map')} />

        <div className="absolute right-3 top-3 z-[500] flex flex-col gap-2">
          <button type="button" onClick={() => mapRef.current?.zoomIn()} aria-label={tr('বড় করুন', 'बड़ा करें', 'Zoom in')} className="flex h-12 w-12 items-center justify-center rounded-xl bg-white text-slate-900 shadow-md active:scale-95">
            <Plus className="h-6 w-6" />
          </button>
          <button type="button" onClick={() => mapRef.current?.zoomOut()} aria-label={tr('ছোট করুন', 'छोटा करें', 'Zoom out')} className="flex h-12 w-12 items-center justify-center rounded-xl bg-white text-slate-900 shadow-md active:scale-95">
            <Minus className="h-6 w-6" />
          </button>
        </div>

        <button
          type="button"
          onClick={recentre}
          className="absolute bottom-6 left-1/2 z-[500] flex min-h-12 -translate-x-1/2 items-center gap-2 rounded-full bg-emerald-800 px-5 text-base font-bold text-white shadow-lg active:scale-95"
        >
          <Crosshair className="h-5 w-5" aria-hidden="true" />
          {tr('আমার জমিতে ফিরুন', 'मेरे खेत पर वापस', 'Back to my field')}
        </button>

        {tilesFailed && (
          <div className="absolute left-3 top-3 z-[500] flex max-w-[70%] items-center gap-1.5 rounded-lg bg-white/95 px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow">
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            {tr('মানচিত্রের ছবি লোড হয়নি (ইন্টারনেট নেই)', 'नक्शे की तस्वीर लोड नहीं हुई (इंटरनेट नहीं)', 'Map background needs internet')}
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-x-5 gap-y-2 rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-slate-700 shadow-sm">
        <span className="flex items-center gap-2">
          <span className="h-4 w-4 rounded" style={{ background: color }} aria-hidden="true" />
          {tr('আপনার জমি (আনুমানিক)', 'आपका खेत (अनुमानित)', 'Your field (approximate)')} · {statusWord}
        </span>
        <span className="flex items-center gap-2">
          <span className="h-1.5 w-6 rounded bg-[#1E5AA8]" aria-hidden="true" />
          {tr('নিকাশী খাল', 'निकासी नहर', 'Drainage canal')}
        </span>
        <span className="flex items-center gap-2">
          <span className="h-4 w-4 rounded-full" style={{ background: backflow ? '#A51D16' : '#1E5AA8' }} aria-hidden="true" />
          {backflow ? tr('জল জমিতে ঢুকছে', 'पानी खेत में आ रहा है', 'Water flowing into field') : tr('জলের প্রবাহের দিক', 'पानी बहने की दिशा', 'Direction of water flow')}
        </span>
      </div>
    </div>
  );
};
