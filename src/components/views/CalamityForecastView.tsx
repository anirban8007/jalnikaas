/**
 * Jal-Nikaas: Geohash Location Detection & Calamity Forecasting Hub
 * 
 * Features:
 * 1. Mathematical Geohash generation, Morton code bitmask, and nearest-node spatial detection
 * 2. Hash-indexed historical flood incident ledger & return period marks
 * 3. Incoming extreme calamity simulation & hydrograph consequence forecast
 * 4. Plot-level agricultural loss projection & emergency Panchayat mobilization directives
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  LocationData,
  AgriculturalArea,
  HistoricalIncident,
  HistoricalEvent,
  Language,
  CalamityScenarioType,
  CalamityForecast,
  GeohashMatchResult,
  HashIndexedHistoricalLedger,
} from '../../types';
import {
  encodeGeohash,
  decodeGeohash,
  detectNodeByLocation,
  getHistoricalLedgerByHash,
  generateCalamityForecast,
  GEOHASH_PRECISION_KM,
} from '../../utils/geohashEngine';
import { VoicePlayer } from '../common/VoicePlayer';
import {
  Compass,
  MapPin,
  CloudLightning,
  AlertOctagon,
  Flame,
  Waves,
  ShieldAlert,
  ArrowRight,
  TrendingUp,
  History,
  Layers,
  CheckCircle2,
  Send,
  RefreshCw,
  Search,
  Crosshair,
  Building2,
  Clock,
  Coins,
  ShieldCheck,
  AlertTriangle,
  Info,
} from 'lucide-react';

interface CalamityForecastViewProps {
  locations: LocationData[];
  areas: AgriculturalArea[];
  incidents: HistoricalIncident[];
  events: HistoricalEvent[];
  selectedLocationId: string;
  selectedAreaId: string | null;
  onSelectLocation: (locId: string) => void;
  onSelectArea: (areaId: string) => void;
  language: Language;
}

export const CalamityForecastView: React.FC<CalamityForecastViewProps> = ({
  locations,
  areas,
  incidents,
  events,
  selectedLocationId,
  selectedAreaId,
  onSelectLocation,
  onSelectArea,
  language,
}) => {
  // Current active location & area
  const currentLocation =
    locations.find((l) => l.id === selectedLocationId) || locations[0];
  const currentArea =
    areas.find((a) => a.id === selectedAreaId) ||
    areas.find((a) => a.id === currentLocation.localityId) ||
    areas[0];

  // Geohash radar coordinates & input states
  const [inputLat, setInputLat] = useState<number>(currentLocation.coordinates.lat);
  const [inputLng, setInputLng] = useState<number>(currentLocation.coordinates.lng);
  const [customGeohash, setCustomGeohash] = useState<string>('');
  const [isGpsLoading, setIsGpsLoading] = useState<boolean>(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  // Calamity scenario selector
  const [selectedScenario, setSelectedScenario] =
    useState<CalamityScenarioType>('CYCLONE_STORM_SURGE');

  // Simulated live siren broadcast state
  const [isBroadcastDispatched, setIsBroadcastDispatched] = useState<boolean>(false);
  const [broadcastFeedback, setBroadcastFeedback] = useState<string | null>(null);

  // Countdown timer state
  const [secondsRemaining, setSecondsRemaining] = useState<number>(3.5 * 3600);

  // Sync inputs when location changes
  useEffect(() => {
    setInputLat(currentLocation.coordinates.lat);
    setInputLng(currentLocation.coordinates.lng);
    setCustomGeohash('');
  }, [currentLocation.id]);

  // Countdown clock tick
  useEffect(() => {
    const timer = setInterval(() => {
      setSecondsRemaining((prev) => (prev > 1 ? prev - 1 : 3600 * 3));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Compute Geohash match result
  const matchResult: GeohashMatchResult = useMemo(() => {
    if (customGeohash.trim().length > 0) {
      return detectNodeByLocation({ geohash: customGeohash }, locations, areas);
    }
    return detectNodeByLocation({ lat: inputLat, lng: inputLng }, locations, areas);
  }, [inputLat, inputLng, customGeohash, locations, areas]);

  // Fetch hash-indexed historical ledger
  const historicalLedger: HashIndexedHistoricalLedger = useMemo(() => {
    return getHistoricalLedgerByHash(
      matchResult.geohash,
      incidents,
      events,
      areas
    );
  }, [matchResult.geohash, incidents, events, areas]);

  // Generate incoming calamity forecast
  const calamityForecast: CalamityForecast = useMemo(() => {
    return generateCalamityForecast(
      selectedScenario,
      matchResult.geohash,
      matchResult.matchedArea,
      matchResult.nearestNode
    );
  }, [selectedScenario, matchResult]);

  // Device GPS detection handler
  const handleDetectDeviceGps = () => {
    if (!navigator.geolocation) {
      setGpsError('Geolocation is not supported in this browser.');
      return;
    }
    setIsGpsLoading(true);
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        setInputLat(lat);
        setInputLng(lng);
        setCustomGeohash('');
        setIsGpsLoading(false);
      },
      (err) => {
        setIsGpsLoading(false);
        // Fallback to Diamond Harbour coordinates
        setGpsError(`GPS access not granted (${err.message}). Using preset coordinates.`);
        setInputLat(22.1845);
        setInputLng(88.1924);
      },
      { timeout: 8000 }
    );
  };

  // Preset location handler
  const handleSelectPreset = (lat: number, lng: number, locId: string) => {
    setInputLat(lat);
    setInputLng(lng);
    setCustomGeohash('');
    onSelectLocation(locId);
  };

  // Broadcast dispatch action
  const handleDispatchSiren = () => {
    setIsBroadcastDispatched(true);
    setBroadcastFeedback(
      `Emergency Siren & Automated Voice Advisory queued for ${calamityForecast.affectedFarmerCount} farmers in Geohash sector '${matchResult.geohash.slice(0, 5)}'.`
    );
    setTimeout(() => {
      setBroadcastFeedback(null);
    }, 6000);
  };

  // Format countdown
  const hours = Math.floor(secondsRemaining / 3600);
  const minutes = Math.floor((secondsRemaining % 3600) / 60);
  const seconds = secondsRemaining % 60;
  const countdownFormatted = `${String(hours).padStart(2, '0')}h : ${String(minutes).padStart(2, '0')}m : ${String(seconds).padStart(2, '0')}s`;

  // Max peak water level in hydrograph for scaling
  const maxHydrographLevel = Math.max(
    ...calamityForecast.hydrographPoints.map((p) => p.predictedLevelCm),
    180
  );

  return (
    <div className="space-y-6">
      {/* =========================================================================
          HERO BANNER: GEOHASH DETECTION & CALAMITY FORECAST HUB
         ========================================================================= */}
      <div className="rounded-2xl border-2 border-red-200 bg-gradient-to-r from-red-950 via-slate-900 to-stone-900 p-6 text-white shadow-lg relative overflow-hidden">
        <div className="absolute right-0 top-0 h-full w-1/3 opacity-10 pointer-events-none flex items-center justify-center">
          <CloudLightning className="h-96 w-96 text-red-500" />
        </div>

        <div className="relative z-10 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600/90 px-3 py-1 text-xs font-black tracking-wider uppercase text-white shadow-xs">
              <ShieldAlert className="h-3.5 w-3.5" />
              {language === 'bn' ? 'আকস্মিক দুর্যোগ ও জিওহ্যাস গোয়েন্দা ব্যবস্থা' : language === 'hi' ? 'आपदा एवं जियोहैश खुफिया प्रणाली' : 'Geohash Early-Warning & Calamity Hub'}
            </span>
            <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-mono font-bold text-red-200">
              Morton Base32 Spatial Key: <strong className="text-white underline">{matchResult.geohash}</strong>
            </span>
          </div>

          <h2 className="text-2xl sm:text-3xl font-black tracking-tight">
            {language === 'bn'
              ? 'স্থানিক হ্যাশ শনাক্তকরণ ও চরম প্রাকৃতিক দুর্যোগের পূর্বাভাস'
              : language === 'hi'
              ? 'स्थानिक हैश पहचान एवं विनाशकारी आपदा पूर्वानुमान'
              : 'Hash-Based Node Detection & Catastrophic Calamity Forecast'}
          </h2>

          <p className="text-xs sm:text-sm text-slate-300 max-w-3xl leading-relaxed">
            {language === 'bn'
              ? 'অক্ষাংশ-দ্রাঘিমাংশ থেকে স্থানিক মর্টন কোড রূপান্তর করে তাৎক্ষণিক নিকটবর্তী নোড ও স্লুইস গেট শনাক্তকরণ। স্থানিক হ্যাশ ইনভার্টেড ইনডেক্সের সাহায্যে অতীতের দুর্যোগ ইতিহাস উদ্ধার এবং আসন্ন সাইক্লোন বা বাঁধ ভাঙা বন্যার পূর্বাভাস।'
              : language === 'hi'
              ? 'अक्षांश-देशांतर से मॉर्टन कोड रूपांतरण द्वारा नजदीकी टेलीमेट्री नोड व नहर संगम की पहचान। स्थानिक हैश इंडेक्स द्वारा ऐतिहासिक आपदा रिकॉर्ड की प्राप्ति तथा आगामी बाढ़ एवं तूफान के विनाशकारी प्रभावों का सटीक पूर्वानुमान।'
              : 'Deterministic Base32 Morton geohashing for instantaneous O(1) node resolution, hash-indexed historical flood retrieval, and predictive hydrodynamic surge modeling for high-risk agricultural basins.'}
          </p>
        </div>
      </div>

      {/* =========================================================================
          SECTION 1: HASH-BASED LOCATION DETECTION RADAR
         ========================================================================= */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-emerald-700 p-2 text-white">
              <Crosshair className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-black text-lg text-slate-900">
                {language === 'bn' ? '১. হ্যাশ-ভিত্তিক অবস্থান শনাক্তকরণ রাডার' : language === 'hi' ? '1. हैश-आधारित स्थल पहचान रडार' : '1. Hash-Based Node & Junction Location Radar'}
              </h3>
              <p className="text-xs text-slate-500">
                {language === 'bn' ? 'সরাসরি জিপিএস বা স্থানাঙ্ক থেকে ৭-অক্ষরের স্থানিক জিওহ্যাস গণনা' : language === 'hi' ? 'सीधे जीपीएस अथवा निर्देशांक से 7-वर्ण का जियोहैश परिकलन' : 'Computes standard 7-character Base32 Morton geohash from coordinates or GPS'}
              </p>
            </div>
          </div>

          {/* Quick Node Preset Selector */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-slate-500 mr-1">Presets:</span>
            <button
              onClick={() => handleSelectPreset(22.1845, 88.1924, 'LOC-JN-001')}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-all cursor-pointer ${
                matchResult.nearestNode.nodeCode === 'JN-001'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Diamond Harbour (JN-001)
            </button>
            <button
              onClick={() => handleSelectPreset(21.8744, 88.1884, 'LOC-JN-004')}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-all cursor-pointer ${
                matchResult.nearestNode.nodeCode === 'JN-004'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Kakdwip Polder (JN-004)
            </button>
            <button
              onClick={() => handleSelectPreset(22.6572, 88.8672, 'LOC-JN-007')}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-all cursor-pointer ${
                matchResult.nearestNode.nodeCode === 'JN-007'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Basirhat Basin (JN-007)
            </button>
            <button
              onClick={() => handleSelectPreset(22.8105, 88.2289, 'LOC-JN-010')}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-all cursor-pointer ${
                matchResult.nearestNode.nodeCode === 'JN-010'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Singur Damodar (JN-010)
            </button>
          </div>
        </div>

        {/* Coordinate & Geohash Input Grid */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label className="text-xs font-bold text-slate-600 block mb-1">
              Latitude (°N)
            </label>
            <input
              type="number"
              step="0.0001"
              value={inputLat}
              onChange={(e) => {
                setInputLat(parseFloat(e.target.value) || 0);
                setCustomGeohash('');
              }}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-mono font-bold text-slate-900 focus:outline-emerald-600"
            />
          </div>

          <div>
            <label className="text-xs font-bold text-slate-600 block mb-1">
              Longitude (°E)
            </label>
            <input
              type="number"
              step="0.0001"
              value={inputLng}
              onChange={(e) => {
                setInputLng(parseFloat(e.target.value) || 0);
                setCustomGeohash('');
              }}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-mono font-bold text-slate-900 focus:outline-emerald-600"
            />
          </div>

          <div>
            <label className="text-xs font-bold text-slate-600 block mb-1">
              Direct Geohash Token Input
            </label>
            <div className="flex gap-1.5">
              <input
                type="text"
                placeholder="e.g. tgywnye"
                value={customGeohash}
                onChange={(e) => setCustomGeohash(e.target.value.toLowerCase().trim())}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-mono font-bold text-slate-900 uppercase focus:outline-emerald-600"
              />
              {customGeohash && (
                <button
                  onClick={() => setCustomGeohash('')}
                  className="rounded-lg bg-slate-200 px-2 text-xs font-bold hover:bg-slate-300"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col justify-end">
            <button
              onClick={handleDetectDeviceGps}
              disabled={isGpsLoading}
              className="flex items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold py-2.5 px-4 text-xs transition-colors shadow-xs cursor-pointer"
            >
              {isGpsLoading ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <MapPin className="h-4 w-4" />
              )}
              <span>{language === 'bn' ? 'ডিভাইস জিপিএস স্ক্যান' : language === 'hi' ? 'डिवाइस जीपीएस स्कैन' : 'Scan Device GPS / Field'}</span>
            </button>
          </div>
        </div>

        {gpsError && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-center gap-2">
            <Info className="h-4 w-4 text-amber-700 shrink-0" />
            <span>{gpsError}</span>
          </div>
        )}

        {/* Detailed Detection Output Display */}
        <div className="rounded-2xl border-2 border-emerald-500/60 bg-emerald-50/40 p-5 grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Geohash Token & Morton Code */}
          <div className="space-y-2">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-900">
              Resolved Base32 Spatial Geohash
            </span>
            <div className="flex items-center gap-2">
              <span className="text-3xl font-black font-mono text-emerald-950 bg-white px-3 py-1.5 rounded-xl border border-emerald-300 shadow-xs tracking-wider">
                {matchResult.geohash}
              </span>
              <span className="rounded-lg bg-emerald-200 text-emerald-900 px-2.5 py-1 text-[11px] font-black">
                Level {matchResult.precisionLength} (~150m)
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-600 bg-white/80 p-2 rounded-lg border border-emerald-200/60">
              <span className="font-bold text-slate-800">Morton Bitmask:</span> {matchResult.mortonBitmask}
            </div>
          </div>

          {/* Nearest Telemetry Node Detected */}
          <div className="space-y-1.5">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-900 flex items-center gap-1">
              <Building2 className="h-3.5 w-3.5 text-emerald-700" />
              Nearest Monitoring Node
            </span>
            <div className="text-lg font-black text-slate-900">
              {matchResult.nearestNode.nodeCode} — {matchResult.nearestNode.name}
            </div>
            <p className="text-xs text-slate-600">
              Distance from target: <strong className="font-mono text-emerald-800">{matchResult.distanceMeters} meters</strong>
            </p>
            <div className="text-xs font-semibold text-slate-700">
              Channel: <span className="font-mono">{matchResult.nearestNode.totalChannelDepthCm} cm depth</span> • Sluice Status: <span className="font-bold text-emerald-800">{matchResult.nearestNode.sluiceGateStatus}</span>
            </div>
          </div>

          {/* Matched Canal Junction & Catchment Basin */}
          <div className="space-y-1.5">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-900">
              Catchment Basin & Canal Junction
            </span>
            <div className="text-lg font-black text-slate-900">
              {matchResult.matchedArea.name}
            </div>
            <p className="text-xs text-slate-600 font-semibold">
              Primary Outfall: <span className="text-sky-800">{matchResult.matchedJunction}</span>
            </p>
            <div className="text-xs text-slate-600">
              Block: <strong>{matchResult.matchedArea.block}</strong> • Area: <strong>{matchResult.matchedArea.acreageHectares} Ha</strong>
            </div>
          </div>
        </div>

        {/* Adjacent Geohashes Neighborhood Chips */}
        <div>
          <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-2">
            Adjacent Spatial Hash Ring (8 Neighboring Grid Cells for Radius Querying):
          </span>
          <div className="flex flex-wrap gap-1.5">
            {matchResult.adjacentGeohashes.map((adj, i) => (
              <button
                key={i}
                onClick={() => setCustomGeohash(adj)}
                className="rounded-lg bg-slate-100 hover:bg-emerald-100 hover:text-emerald-900 px-2.5 py-1 text-xs font-mono font-bold text-slate-700 transition-colors cursor-pointer"
                title="Click to query this adjacent spatial cell"
              >
                {adj}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* =========================================================================
          SECTION 2: HASH-INDEXED HISTORICAL CALAMITY LEDGER
         ========================================================================= */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-amber-600 p-2 text-white">
              <History className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-black text-lg text-slate-900">
                {language === 'bn' ? '২. স্থানিক হ্যাশ আর্কাইভ: ঐতিহাসিক দুর্যোগ ও বাঁধ বিপর্যয়ের খতিয়ান' : language === 'hi' ? '2. स्थानिक हैश अभिलेखागार: ऐतिहासिक आपदा एवं तटबंध विफलता रिकॉर्ड' : '2. Spatial Hash Archival: Historical Calamity & Flood Ledger'}
              </h3>
              <p className="text-xs text-slate-500">
                Retrieved via O(1) hash query on geohash prefix <code className="font-mono font-bold text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded">'{historicalLedger.geohashPrefix}*'</code>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`rounded-full px-3 py-1 text-xs font-black ${
                historicalLedger.breachFrequencyRating === 'HIGH'
                  ? 'bg-red-100 text-red-900 border border-red-300'
                  : 'bg-amber-100 text-amber-900 border border-amber-300'
              }`}
            >
              Breach Vulnerability: {historicalLedger.breachFrequencyRating} RISK
            </span>
          </div>
        </div>

        {/* 3 Metric Cards for Historical Benchmarks */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center">
            <span className="text-[11px] font-bold uppercase text-slate-500">
              Worst Recorded Flood Crest
            </span>
            <div className="text-3xl font-black font-mono text-red-700 mt-1">
              {historicalLedger.worstRecordedPeakLevelCm} cm
            </div>
            <p className="text-xs text-slate-600 mt-1 font-medium truncate" title={historicalLedger.worstRecordedIncidentName}>
              {historicalLedger.worstRecordedIncidentName} ({historicalLedger.worstIncidentDate})
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center">
            <span className="text-[11px] font-bold uppercase text-slate-500">
              5-Year Return Flood Mark
            </span>
            <div className="text-3xl font-black font-mono text-amber-700 mt-1">
              {historicalLedger.fiveYearFloodMarkCm} cm
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Statistical high-water mark for agricultural bunds
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center">
            <span className="text-[11px] font-bold uppercase text-slate-500">
              10-Year Extreme Surge Mark
            </span>
            <div className="text-3xl font-black font-mono text-purple-700 mt-1">
              {historicalLedger.tenYearFloodMarkCm} cm
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Severe cyclonic surge inundation baseline
            </p>
          </div>
        </div>

        {/* Incident List */}
        <div className="space-y-3 pt-2">
          <span className="text-xs font-bold text-slate-700 uppercase">
            Historical Incident Log in Sector '{historicalLedger.geohashPrefix}':
          </span>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {historicalLedger.records.map((inc) => (
              <div
                key={inc.id}
                className="rounded-xl border border-slate-200 bg-white p-4 space-y-2 hover:border-slate-300 transition-colors shadow-2xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-black text-xs text-slate-900">
                    {inc.startDate.split(' ')[0]} • {inc.incidentType.replace('_', ' ')}
                  </span>
                  <span className="font-mono text-xs font-black text-red-700 bg-red-50 px-2 py-0.5 rounded border border-red-200">
                    Peak: {inc.peakWaterLevelCm} cm
                  </span>
                </div>
                <p className="text-xs text-slate-700 leading-relaxed font-medium">
                  {inc.description}
                </p>
                <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-100 flex flex-wrap justify-between gap-1">
                  <span><strong>Cause:</strong> {inc.cause}</span>
                  <span className="text-emerald-800"><strong>Intervention:</strong> {inc.intervention}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* =========================================================================
          SECTION 3: INCOMING DRASTIC CALAMITY FORECAST & HYDRODYNAMIC MODEL
         ========================================================================= */}
      <div className="rounded-2xl border-2 border-red-500 bg-white p-6 shadow-md space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-red-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-red-600 p-2 text-white animate-pulse">
              <CloudLightning className="h-6 w-6" />
            </div>
            <div>
              <h3 className="font-black text-xl text-slate-900">
                {language === 'bn' ? '৩. চরম আসন্ন প্রাকৃতিক বিপর্যয়ের পূর্বাভাস ও ক্ষয়ক্ষতি বিশ্লেষণ' : language === 'hi' ? '3. आसन्न विनाशकारी प्राकृतिक आपदा पूर्वानुमान एवं क्षति विश्लेषण' : '3. Incoming Drastic Calamity & Hydrodynamic Surge Forecast'}
              </h3>
              <p className="text-xs text-slate-500">
                Simulation based on hydrological catchment models, tidal bore projections, and crop submergence tolerances
              </p>
            </div>
          </div>

          {/* Scenario Selector Dropdown */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-600">Simulated Calamity:</span>
            <select
              value={selectedScenario}
              onChange={(e) => setSelectedScenario(e.target.value as CalamityScenarioType)}
              className="rounded-xl border-2 border-red-500 bg-red-50/50 px-3.5 py-2 text-xs font-black text-red-950 focus:outline-red-700 shadow-xs cursor-pointer"
            >
              <option value="CYCLONE_STORM_SURGE">🌪️ Category-4 Super Cyclone & Storm Surge</option>
              <option value="DAMODAR_DAM_RELEASE">🌊 Damodar Basin 95,000 Cusecs Dam Release</option>
              <option value="MONSOON_CLOUDBURST">⛈️ Extreme Monsoon Cloudburst (180mm / 4h)</option>
              <option value="SLUICE_EMBANKMENT_BREACH">⚠️ Sluice Flap Jam & Embankment Breach</option>
            </select>
          </div>
        </div>

        {/* DRASIC WARNING HEADER WITH COUNTDOWN */}
        <div className="rounded-2xl border-2 border-red-600 bg-gradient-to-r from-red-600 via-rose-600 to-red-700 p-5 text-white shadow-md">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-white text-red-700 px-2 py-0.5 text-xs font-black uppercase tracking-wider">
                  {calamityForecast.urgencyLevel}
                </span>
                <span className="text-xs font-bold text-red-100">
                  Target Geohash Sector: <span className="font-mono underline">{calamityForecast.geohash}</span>
                </span>
              </div>
              <h4 className="text-xl sm:text-2xl font-black">
                {language === 'bn' ? calamityForecast.titleBengali : language === 'hi' ? calamityForecast.titleHindi : calamityForecast.title}
              </h4>
              <p className="text-xs sm:text-sm text-red-100 max-w-2xl leading-relaxed">
                {calamityForecast.description}
              </p>
            </div>

            {/* Countdown Box */}
            <div className="rounded-xl bg-black/40 border border-white/20 p-4 text-center min-w-[200px]">
              <span className="text-[11px] font-extrabold uppercase tracking-widest text-red-200 block">
                Time to Catastrophic Inundation
              </span>
              <div className="text-2xl sm:text-3xl font-mono font-black text-yellow-300 mt-1 tracking-wider">
                {countdownFormatted}
              </div>
              <span className="text-[10px] font-bold text-red-200 block mt-0.5">
                Onset in {calamityForecast.expectedOnsetHours} hrs
              </span>
            </div>
          </div>
        </div>

        {/* 48-HOUR INUNDATION HYDROGRAPH VISUAL CHART */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between text-xs font-bold text-slate-700">
            <span className="flex items-center gap-1.5">
              <TrendingUp className="h-4 w-4 text-red-600" />
              Hydrodynamic Water Level Trajectory vs. Channel Capacity (0 - 48 Hours)
            </span>
            <span className="font-mono text-red-700">
              Peak Predicted Crest: <strong>{calamityForecast.peakPredictedWaterLevelCm} cm</strong> ({calamityForecast.channelCapacitySurplusCm > 0 ? `+${calamityForecast.channelCapacitySurplusCm} cm OVER BANK CAPACITY!` : 'Near bank capacity'})
            </span>
          </div>

          {/* SVG Hydrograph Chart */}
          <div className="rounded-2xl border border-slate-200 bg-slate-900 p-5 text-white shadow-inner">
            <svg viewBox="0 0 800 240" className="w-full h-auto">
              {/* Reference Grid lines */}
              <line x1="50" y1="30" x2="760" y2="30" stroke="#ef4444" strokeWidth="1.5" strokeDasharray="4 4" />
              <text x="55" y="24" className="fill-red-400 text-[10px] font-mono font-bold">
                Bank Capacity (160 cm)
              </text>

              <line x1="50" y1="130" x2="760" y2="130" stroke="#f59e0b" strokeWidth="1" strokeDasharray="3 3" />
              <text x="55" y="124" className="fill-amber-400 text-[10px] font-mono font-bold">
                Crop Submergence Caution (70 cm)
              </text>

              <line x1="50" y1="180" x2="760" y2="180" stroke="#10b981" strokeWidth="1" strokeDasharray="2 2" />
              <text x="55" y="174" className="fill-emerald-400 text-[10px] font-mono font-bold">
                Safe Furrow Baseline (40 cm)
              </text>

              {/* Inundation Area Fill */}
              {(() => {
                const points = calamityForecast.hydrographPoints;
                const minX = 70;
                const maxX = 740;
                const step = (maxX - minX) / (points.length - 1);
                const coords = points.map((p, i) => {
                  const x = minX + i * step;
                  // Map level 0-200cm to Y 210 -> 20
                  const y = 210 - (p.predictedLevelCm / 200) * 190;
                  return { x, y, level: p.predictedLevelCm, hr: p.hour };
                });

                const pathD =
                  `M ${coords[0].x},210 ` +
                  coords.map((c) => `L ${c.x},${c.y}`).join(' ') +
                  ` L ${coords[coords.length - 1].x},210 Z`;

                const lineD =
                  `M ${coords[0].x},${coords[0].y} ` +
                  coords.slice(1).map((c) => `L ${c.x},${c.y}`).join(' ');

                return (
                  <>
                    <defs>
                      <linearGradient id="hydroFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#ef4444" stopOpacity="0.7" />
                        <stop offset="60%" stopColor="#f59e0b" stopOpacity="0.3" />
                        <stop offset="100%" stopColor="#0284c7" stopOpacity="0.05" />
                      </linearGradient>
                    </defs>
                    <path d={pathD} fill="url(#hydroFill)" />
                    <path d={lineD} fill="none" stroke="#ef4444" strokeWidth="3" />

                    {/* Coordinate circles & labels */}
                    {coords.map((c, i) => (
                      <g key={i}>
                        <circle cx={c.x} cy={c.y} r="5" fill="#ef4444" stroke="#ffffff" strokeWidth="2" />
                        <text
                          x={c.x}
                          y={c.y - 10}
                          textAnchor="middle"
                          className="fill-white text-[10px] font-mono font-bold"
                        >
                          {c.level}cm
                        </text>
                        <text
                          x={c.x}
                          y="225"
                          textAnchor="middle"
                          className="fill-slate-400 text-[10px] font-mono"
                        >
                          +{c.hr}h
                        </text>
                      </g>
                    ))}
                  </>
                );
              })()}
            </svg>
          </div>
        </div>

        {/* IMPACT ASSESSMENTS: ACREAGE, FINANCIAL LOSS & CROPS DESTROYED */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-xl border border-red-200 bg-red-50/50 p-4 text-center">
            <span className="text-xs font-bold text-red-900 uppercase">
              Projected Inundated Farmland
            </span>
            <div className="text-3xl font-black font-mono text-red-700 mt-1">
              {calamityForecast.affectedAcreageHectares} Hectares
            </div>
            <p className="text-xs text-red-800 mt-1 font-semibold">
              Affecting {calamityForecast.affectedFarmerCount} farming households
            </p>
          </div>

          <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4 text-center">
            <span className="text-xs font-bold text-rose-900 uppercase">
              Total Estimated Crop Financial Loss
            </span>
            <div className="text-3xl font-black font-mono text-rose-700 mt-1">
              ₹ {calamityForecast.estimatedFinancialLossLakhs} Lakhs
            </div>
            <p className="text-xs text-rose-800 mt-1 font-semibold">
              Root asphyxiation & fungal decay
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center">
            <span className="text-xs font-bold text-slate-700 uppercase">
              Historical Analog Incident
            </span>
            <div className="text-sm font-black text-slate-900 mt-1">
              {calamityForecast.historicalAnalogTitle}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Previous response: emergency sluice clearance
            </p>
          </div>
        </div>

        {/* HIGH-VULNERABILITY CROP DAMAGE MATRIX */}
        <div className="space-y-3">
          <h5 className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
            <Coins className="h-4 w-4 text-amber-600" />
            Vulnerable Crops Financial Impact Breakdown:
          </h5>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {calamityForecast.impactedCrops.map((crop) => (
              <div
                key={crop.cropId}
                className="rounded-xl border border-slate-200 p-3.5 space-y-2 bg-slate-50/60"
              >
                <div className="flex items-center justify-between">
                  <span className="font-black text-sm text-slate-900">
                    {language === 'bn' ? crop.cropNameBengali : language === 'hi' ? crop.cropNameHindi : crop.cropName}
                  </span>
                  <span className="rounded-full bg-red-100 text-red-800 px-2 py-0.5 text-xs font-black">
                    {crop.lossPercentage}% Loss
                  </span>
                </div>
                <div className="text-xs text-slate-600 space-y-0.5">
                  <div>Affected Area: <strong>{crop.affectedHectares} Ha</strong></div>
                  <div>Estimated Financial Loss: <strong className="text-red-700">₹{crop.estimatedLossLakhs} Lakhs</strong></div>
                  <div>Root Submergence Limit: <strong>{crop.criticalToleranceHours} hrs</strong></div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* VULNERABLE INFRASTRUCTURE & EMBANKMENT STRESS */}
        <div className="space-y-3">
          <h5 className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
            <Building2 className="h-4 w-4 text-red-700" />
            Infrastructure Breach & Overtopping Vulnerability:
          </h5>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {calamityForecast.vulnerableInfrastructure.map((inf) => (
              <div
                key={inf.id}
                className="rounded-xl border border-red-200 bg-red-50/40 p-3.5 space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-black text-xs text-slate-900 truncate" title={inf.name}>
                    {inf.name}
                  </span>
                  <span className="rounded-md bg-red-600 text-white px-2 py-0.2 text-[10px] font-black shrink-0">
                    {inf.failureRiskPct}% Risk
                  </span>
                </div>
                <p className="text-xs text-red-950 font-medium">
                  {language === 'bn' ? inf.consequenceBengali : language === 'hi' ? inf.consequenceHindi : inf.consequence}
                </p>
                <div className="text-[10px] text-slate-500 font-mono">
                  Breach threshold: {inf.criticalLevelCm} cm
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* PANCHAYAT & FARMER EMERGENCY DEFENSE DIRECTIVES */}
        <div className="space-y-3 pt-2 border-t border-slate-100">
          <div className="flex items-center justify-between">
            <h5 className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-emerald-700" />
              Prioritized Emergency Defense Protocols:
            </h5>
            <VoicePlayer
              text={calamityForecast.emergencyDirectives.map((d) => d.action).join('. ')}
              language={language}
              size="sm"
            />
          </div>

          <div className="space-y-2">
            {calamityForecast.emergencyDirectives.map((dir, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-slate-200 bg-white p-3.5 flex items-start gap-3 shadow-2xs"
              >
                <span
                  className={`rounded-lg px-2.5 py-1 text-xs font-black shrink-0 ${
                    dir.priority === 1
                      ? 'bg-red-600 text-white'
                      : dir.priority === 2
                      ? 'bg-amber-600 text-white'
                      : 'bg-slate-700 text-white'
                  }`}
                >
                  Priority {dir.priority}
                </span>

                <div className="space-y-0.5">
                  <span className="text-[11px] font-bold uppercase text-slate-500">
                    Target: {dir.target}
                  </span>
                  <p className="text-xs sm:text-sm font-bold text-slate-900 leading-relaxed">
                    {language === 'bn' ? dir.actionBengali : language === 'hi' ? dir.actionHindi : dir.action}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* ONE-CLICK SIREN DISPATCH & PANCHAYAT ACTION */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs text-slate-600">
            {broadcastFeedback ? (
              <span className="font-bold text-emerald-800 flex items-center gap-1">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                {broadcastFeedback}
              </span>
            ) : (
              <span>
                Dispatch immediate automated voice & SMS sirens to all farmers in this spatial geohash polygon.
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={handleDispatchSiren}
              className="flex items-center gap-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-black px-5 py-2.5 text-xs sm:text-sm shadow-md transition-all cursor-pointer active:scale-95"
            >
              <Send className="h-4 w-4" />
              <span>{language === 'bn' ? 'জরুরি সাইরেন ও এসএমএস সম্প্রচার করুন' : language === 'hi' ? 'आपातकालीन सायरन एवं एसएमएस भेजें' : 'Broadcast Emergency Siren to Geohash Sector'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
