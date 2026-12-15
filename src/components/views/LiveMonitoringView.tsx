/**
 * Jal-Nikaas: Live Multi-Node Sensor Monitoring View
 *
 * - For simulated nodes: displays full multi-sensor hydraulic telemetry (dual ultrasonic,
 *   open-channel radar velocity/discharge, blockage diagnostics, and 72-hour chart).
 * - For live Raspberry Pi bench hardware nodes: strictly displays ONLY what the physical
 *   two-box bench rig actually measures/determines (Sensor A Box A, Sensor B Box B,
 *   direct Box A vs Box B comparison, and Green LED / Red LED / Active Buzzer states),
 *   and omits unmeasured or simulated metrics (radar flow, capacity %, blockage score, 72h curves).
 */

import React, { useState } from 'react';
import {
  BenchNodeTelemetrySummary,
  LocationData,
  Language,
  PiTelemetryReading,
  RiskThresholdConfig,
} from '../../types';
import { nodeCodeToNodeKey } from '../../utils/benchTelemetry';
import { WaterLevelChart } from '../charts/WaterLevelChart';
import {
  Droplets,
  Activity,
  AlertTriangle,
  CheckCircle2,
  Sliders,
  Radio,
  Compass,
  Search,
  Waves,
  Cpu,
  Volume2,
  Lightbulb,
} from 'lucide-react';

interface LiveMonitoringViewProps {
  locations: LocationData[];
  selectedLocationId: string;
  onSelectLocation: (id: string) => void;
  language: Language;
  isSimulating: boolean;
  onToggleSimulation: () => void;
  onTriggerStorm: () => void;
  onTriggerBackflow: () => void;
  onOpenThresholdModal?: () => void;
  onToggleBeacon?: (locationId: string) => void;
  thresholds?: RiskThresholdConfig;
  piReading?: PiTelemetryReading;
  piTelemetryAvailable: boolean;
  benchModeEnabled?: boolean;
  benchTargetNodeKey?: string;
  benchStatus?: BenchNodeTelemetrySummary | null;
  onToggleBenchForNode?: (nodeKey: string) => void;
  farmerMode?: boolean;
}

export const LiveMonitoringView: React.FC<LiveMonitoringViewProps> = ({
  locations,
  selectedLocationId,
  onSelectLocation,
  onOpenThresholdModal,
  onToggleBeacon,
  thresholds,
  piReading,
  piTelemetryAvailable,
  benchModeEnabled = false,
  benchTargetNodeKey = 'N1',
  benchStatus = null,
  onToggleBenchForNode,
  farmerMode = false,
}) => {
  const [localityFilter, setLocalityFilter] = useState<string>('ALL');
  const [riskFilter, setRiskFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const filteredLocations = locations.filter((loc) => {
    if (localityFilter !== 'ALL' && loc.localityId !== localityFilter) return false;
    if (riskFilter !== 'ALL' && loc.riskLevel !== riskFilter) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        loc.nodeCode.toLowerCase().includes(q) ||
        loc.name.toLowerCase().includes(q) ||
        loc.localityName.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const location =
    locations.find((l) => l.id === selectedLocationId) || filteredLocations[0] || locations[0];

  const currentNodeKey = nodeCodeToNodeKey(location.nodeCode);
  const isTargetBenchNode = benchModeEnabled && currentNodeKey === benchTargetNodeKey;
  const hasBenchReading = Boolean(benchStatus?.reading);
  const hasPiReading = Boolean(piReading);

  // Farmer monitoring is always live-only; it must never present simulated node metrics.
  // Strict live hardware mode also applies to nodes receiving Pi telemetry or bound to Bench Mode.
  const isNodeLivePi =
    farmerMode ||
    location.telemetrySource === 'PI_BENCH' ||
    isTargetBenchNode ||
    hasBenchReading ||
    hasPiReading;

  const farm = location.farmSideSensor;
  const downstream = location.downstreamSensor;

  // Unified connection & staleness status across /api/telemetry/bench and /api/telemetry
  const piReadingAgeMs = piReading ? Date.now() - Date.parse(piReading.receivedAt) : Infinity;
  const benchAgeMs = benchStatus?.ageMs ?? null;

  let connectionState: 'connected' | 'stale' | 'waiting' | 'unavailable';
  let lastReceivedIso: string | null = null;

  if (benchStatus?.connected) {
    connectionState = 'connected';
    lastReceivedIso = benchStatus.reading?.receivedAt ?? null;
  } else if (hasPiReading && piReadingAgeMs <= 30_000) {
    connectionState = 'connected';
    lastReceivedIso = piReading!.receivedAt;
  } else if (benchStatus?.status === 'stale' || (hasPiReading && piReadingAgeMs > 30_000)) {
    connectionState = 'stale';
    lastReceivedIso = benchStatus?.reading?.receivedAt ?? piReading?.receivedAt ?? null;
  } else if (!piTelemetryAvailable && !benchStatus) {
    connectionState = 'unavailable';
  } else {
    connectionState = 'waiting';
    lastReceivedIso = benchStatus?.reading?.receivedAt ?? piReading?.receivedAt ?? null;
  }

  const connectionLabel =
    connectionState === 'connected'
      ? 'Pi connected'
      : connectionState === 'stale'
      ? 'Pi data stale'
      : connectionState === 'unavailable'
      ? 'API unavailable'
      : 'Waiting for Pi';

  const waitingForFirstReading =
    isNodeLivePi &&
    !hasBenchReading &&
    !hasPiReading &&
    location.telemetrySource !== 'PI_BENCH';

  const isBackflow = location.differentialLevelCm <= 0;
  const farmFault = waitingForFirstReading || farm.status === 'FAULT' || farm.levelCm === null;
  const downFault =
    waitingForFirstReading || downstream.status === 'FAULT' || downstream.levelCm === null;

  const greenLedOn = waitingForFirstReading
    ? false
    : location.benchHardwareState?.greenLedOn ?? location.riskLevel === 'NORMAL';
  const redLedOn = waitingForFirstReading
    ? false
    : location.benchHardwareState?.redLedOn ?? location.riskLevel !== 'NORMAL';
  const buzzerOn = waitingForFirstReading
    ? false
    : location.benchHardwareState?.buzzerOn ?? location.beaconState.buzzerActive;

  const rawDistFarm = location.benchRawDistancesCm?.farmCm ?? null;
  const rawDistCanal = location.benchRawDistancesCm?.downstreamCm ?? null;

  const ageLabel =
    benchAgeMs !== null
      ? `${Math.round(benchAgeMs / 1000)}s ago`
      : lastReceivedIso
      ? `received ${new Date(lastReceivedIso).toLocaleTimeString()}`
      : null;

  // Derived Box A vs Box B comparison label for live bench hardware
  const benchComparisonCondition = waitingForFirstReading
    ? 'WAITING FOR HARDWARE TELEMETRY'
    : farmFault || downFault
    ? 'SENSOR FAULT / OUT-OF-RANGE'
    : location.benchJunctionStatus?.junctionDetail ||
      (isBackflow
        ? 'CANAL >= FARM: BACKFLOW RISK (TUBE/SLUICE)'
        : 'BOX A > BOX B: GRAVITY DRAINING');

  return (
    <div className="space-y-6">
      {/* Top Header & Search / Filters */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-emerald-800" />
            <h2 className="text-lg font-bold text-slate-900">
              {isNodeLivePi
                ? 'Live Raspberry Pi Two-Box Bench Telemetry'
                : 'Multi-Node Drainage Telemetry & Hydraulic Monitoring'}
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            {isNodeLivePi
              ? 'Live hardware view: Sensor A (Box A Farm Side), Sensor B (Box B Canal), direct head comparison, and LED/Buzzer state only'
              : '12 Distributed monitoring junctions across 4 agricultural localities with dual-level sensing & open-channel radar velocity'}
          </p>
        </div>

        {/* Filter Controls */}
        {!farmerMode && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={localityFilter}
              onChange={(e) => setLocalityFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:outline-emerald-600"
            >
              <option value="ALL">All 4 Localities</option>
              <option value="LOC-DHR-A">Locality A: Diamond Harbour South</option>
              <option value="LOC-KKD-B">Locality B: Kakdwip Island North</option>
              <option value="LOC-BSR-C">Locality C: Basirhat Basin</option>
              <option value="LOC-SNG-D">Locality D: Singur-Haripal Plain</option>
            </select>

            <select
              value={riskFilter}
              onChange={(e) => setRiskFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:outline-emerald-600"
            >
              <option value="ALL">All Risk Conditions</option>
              <option value="NORMAL">Normal</option>
              <option value="ELEVATED">Elevated</option>
              <option value="WARNING">Warning</option>
              <option value="DANGER">Danger</option>
              <option value="CRITICAL">Critical</option>
              <option value="SENSOR_FAULT">Sensor Fault</option>
            </select>

            <div className="relative">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                placeholder="Search node code, junction..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-44 sm:w-52 rounded-lg border border-slate-300 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-slate-800 placeholder-slate-400 focus:outline-emerald-600"
              />
            </div>

            {onOpenThresholdModal && (
              <button
                type="button"
                onClick={onOpenThresholdModal}
                className="flex items-center gap-1.5 rounded-lg border border-emerald-700 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 px-3 py-1.5 text-xs font-bold transition-colors shadow-xs"
                title="Configure hydraulic risk rules and submergence limits"
              >
                <Sliders className="h-3.5 w-3.5 text-emerald-700" />
                <span>Risk Rules</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* 12-Node Selector Chips */}
      {!farmerMode && (
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-1">
          {locations.map((loc) => {
            const isSelected = loc.id === location.id;
            const locIsPi =
              loc.telemetrySource === 'PI_BENCH' ||
              (benchModeEnabled && nodeCodeToNodeKey(loc.nodeCode) === benchTargetNodeKey);
            let badgeColor = 'bg-slate-100 text-slate-700 hover:bg-slate-200';
            if (isSelected) {
              badgeColor = 'bg-emerald-800 text-white shadow-xs ring-1 ring-emerald-600';
            } else if (loc.riskLevel === 'CRITICAL' || loc.riskLevel === 'DANGER') {
              badgeColor = 'bg-red-50 text-red-800 border border-red-300';
            } else if (loc.riskLevel === 'WARNING') {
              badgeColor = 'bg-amber-50 text-amber-800 border border-amber-300';
            }

            return (
              <button
                key={loc.id}
                onClick={() => onSelectLocation(loc.id)}
                className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-all ${badgeColor}`}
              >
                <span className="font-mono text-[10px] font-bold">{loc.nodeCode}</span>
                <span className="truncate max-w-[120px]">{loc.name.split(' ')[0]}</span>
                {locIsPi && (
                  <span className="rounded bg-emerald-500/20 px-1 py-0.5 font-mono text-[9px] font-bold uppercase">
                    PI
                  </span>
                )}
                {loc.beaconState.isActive && (
                  <span className="h-2 w-2 rounded-full bg-red-500 animate-ping" />
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Selected Node Detailed Inspection Deck */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="rounded bg-emerald-800 text-white font-mono text-xs px-2.5 py-1 font-bold">
                {location.nodeCode}
              </span>
              <h3 className="text-xl font-bold text-slate-900">{location.name}</h3>
              <span
                className={`rounded px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider ${
                  waitingForFirstReading
                    ? 'bg-slate-100 text-slate-600'
                    : location.riskLevel === 'NORMAL'
                    ? 'bg-emerald-100 text-emerald-800'
                    : location.riskLevel === 'ELEVATED'
                    ? 'bg-sky-100 text-sky-800'
                    : location.riskLevel === 'WARNING'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-red-100 text-red-800'
                }`}
              >
                {waitingForFirstReading ? 'WAITING FOR PI' : location.riskLevel.replace('_', ' ')}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Locality: {location.localityName} • {location.block} Block, {location.district} District • Canal Type: {location.canalType.replace('_', ' ')}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold ${
                  connectionState === 'connected'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : connectionState === 'stale'
                    ? 'border-amber-300 bg-amber-50 text-amber-800'
                    : connectionState === 'unavailable'
                    ? 'border-red-300 bg-red-50 text-red-800'
                    : 'border-slate-200 bg-slate-50 text-slate-600'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    connectionState === 'connected'
                      ? 'bg-emerald-500 animate-pulse'
                      : connectionState === 'stale'
                      ? 'bg-amber-500'
                      : connectionState === 'unavailable'
                      ? 'bg-red-500'
                      : 'bg-slate-400'
                  }`}
                />
                <span>Raspberry Pi Hardware: {connectionLabel}</span>
                {ageLabel && <span className="font-mono text-[11px] opacity-80">({ageLabel})</span>}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onToggleBenchForNode && (
              <button
                type="button"
                onClick={() => onToggleBenchForNode(currentNodeKey)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
                  isNodeLivePi
                    ? 'border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800'
                    : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Cpu className="h-3.5 w-3.5" />
                <span>
                  {isNodeLivePi
                    ? `Live Pi Bench Active (${currentNodeKey}) — Switch to Simulated`
                    : `Bind Live Pi Bench to ${currentNodeKey}`}
                </span>
              </button>
            )}

            {!isNodeLivePi && location.beaconState.isActive && (
              <span className="inline-flex items-center gap-1.5 bg-red-600 text-white text-xs font-bold px-3 py-1.5 rounded-lg animate-pulse">
                <Radio className="h-4 w-4" /> WARNING BEACON ACTIVE
              </span>
            )}
            {!isNodeLivePi && onToggleBeacon && (
              <button
                onClick={() => onToggleBeacon(location.id)}
                className="rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                Toggle Beacon
              </button>
            )}
          </div>
        </div>

        {isNodeLivePi ? (
          /* ===================== STRICT LIVE PI BENCH HARDWARE VIEW ===================== */
          <div className="space-y-5">
            {/* Two-Box Bench Sensors + Derived Comparison & Hardware Indicators */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Sensor A: Farm Side — Box A */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5 shadow-xs">
                <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
                  <span className="flex items-center gap-1.5 text-slate-800 font-bold">
                    <Droplets className="h-4 w-4 text-emerald-600" />
                    <span>Sensor A (Farm Side — Box A)</span>
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">HC-SR04</span>
                </div>

                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-extrabold font-mono text-slate-900">
                    {waitingForFirstReading ? '—' : farm.levelCm !== null ? farm.levelCm : 'FAULT'}
                  </span>
                  {!waitingForFirstReading && farm.levelCm !== null && (
                    <span className="text-xs text-slate-500 font-bold">cm</span>
                  )}
                </div>

                <div className="flex flex-wrap justify-between items-center gap-2 text-[11px] border-t border-slate-100 pt-2 font-mono">
                  <span
                    className={`inline-flex items-center gap-1 font-bold ${
                      waitingForFirstReading
                        ? 'text-slate-500'
                        : farm.status === 'FAULT' || farm.levelCm === null
                        ? 'text-red-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {waitingForFirstReading ? (
                      'Waiting for Pi'
                    ) : farm.status === 'FAULT' || farm.levelCm === null ? (
                      <>
                        <AlertTriangle className="h-3.5 w-3.5" /> Fault / Out-of-Range
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" /> Live
                      </>
                    )}
                  </span>
                  {rawDistFarm !== null && (
                    <span className="text-slate-500">Echo Dist: {rawDistFarm} cm</span>
                  )}
                </div>
                {!waitingForFirstReading && location.benchJunctionStatus && (
                  <p className="text-[10px] font-mono font-semibold text-slate-600">
                    Junction status: {location.benchJunctionStatus.boxAStatus}
                  </p>
                )}

                <p className="text-[10px] font-mono text-slate-400">
                  Box A (21×15 cm) • TRIG GPIO17 (Pin 11) • ECHO GPIO27 (Pin 13, 1kΩ/2kΩ)
                </p>
              </div>

              {/* Sensor B: Canal — Box B */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5 shadow-xs">
                <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
                  <span className="flex items-center gap-1.5 text-slate-800 font-bold">
                    <Droplets className="h-4 w-4 text-sky-600" />
                    <span>Sensor B (Canal — Box B)</span>
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">HC-SR04</span>
                </div>

                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-extrabold font-mono text-slate-900">
                    {waitingForFirstReading
                      ? '—'
                      : downstream.levelCm !== null
                      ? downstream.levelCm
                      : 'FAULT'}
                  </span>
                  {!waitingForFirstReading && downstream.levelCm !== null && (
                    <span className="text-xs text-slate-500 font-bold">cm</span>
                  )}
                </div>

                <div className="flex flex-wrap justify-between items-center gap-2 text-[11px] border-t border-slate-100 pt-2 font-mono">
                  <span
                    className={`inline-flex items-center gap-1 font-bold ${
                      waitingForFirstReading
                        ? 'text-slate-500'
                        : downstream.status === 'FAULT' || downstream.levelCm === null
                        ? 'text-red-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {waitingForFirstReading ? (
                      'Waiting for Pi'
                    ) : downstream.status === 'FAULT' || downstream.levelCm === null ? (
                      <>
                        <AlertTriangle className="h-3.5 w-3.5" /> Fault / Out-of-Range
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" /> Live
                      </>
                    )}
                  </span>
                  {rawDistCanal !== null && (
                    <span className="text-slate-500">Echo Dist: {rawDistCanal} cm</span>
                  )}
                </div>
                {!waitingForFirstReading && location.benchJunctionStatus && (
                  <p className="text-[10px] font-mono font-semibold text-slate-600">
                    Junction status: {location.benchJunctionStatus.boxBStatus}
                  </p>
                )}

                <p className="text-[10px] font-mono text-slate-400">
                  Box B (21×15 cm) • TRIG GPIO22 (Pin 15) • ECHO GPIO23 (Pin 16, 1kΩ/2kΩ)
                </p>
              </div>

              {/* Direct Two-Sensor Comparison (Box A vs Box B) */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5 shadow-xs">
                <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
                  <span className="flex items-center gap-1.5 text-slate-800 font-bold">
                    <Compass className="h-4 w-4 text-purple-600" />
                    <span>Box A vs. Box B Comparison</span>
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">Δh = A − B</span>
                </div>

                <div className="flex items-baseline gap-2">
                  <span
                    className={`text-3xl font-extrabold font-mono ${
                      waitingForFirstReading || farmFault || downFault
                        ? 'text-slate-400'
                        : isBackflow
                        ? 'text-red-600'
                        : 'text-emerald-700'
                    }`}
                  >
                    {waitingForFirstReading || farmFault || downFault
                      ? '—'
                      : location.differentialLevelCm > 0
                      ? `+${location.differentialLevelCm}`
                      : location.differentialLevelCm}
                  </span>
                  {!waitingForFirstReading && !farmFault && !downFault && (
                    <span className="text-xs text-slate-500 font-bold">cm</span>
                  )}
                </div>

                <div className="flex flex-wrap justify-between items-center gap-2 text-[11px] border-t border-slate-100 pt-2 font-mono">
                  <span
                    className={`font-bold ${
                      waitingForFirstReading
                        ? 'text-slate-500'
                        : farmFault || downFault
                        ? 'text-red-700'
                        : isBackflow
                        ? 'text-red-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {benchComparisonCondition}
                  </span>
                </div>

                <p className="text-[10px] font-mono text-slate-400">
                  Connected via sluice clamp tube • Backflow if Canal (Box B) ≥ Farm (Box A)
                </p>
              </div>
            </div>

            {/* Derived Hardware Output & Alert State Panel */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Measured Junction Condition &amp; Physical Hardware Outputs
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  {lastReceivedIso
                    ? `Last hardware timestamp: ${new Date(lastReceivedIso).toLocaleTimeString()}`
                    : 'Awaiting first packet from Pi'}
                </span>
              </div>

              <p className="text-xs font-medium text-slate-700">
                {waitingForFirstReading
                  ? `Listening on /api/telemetry/bench and /api/telemetry for ${location.nodeCode}. Start your Raspberry Pi telemetry script to stream live Box A & Box B levels.`
                  : location.riskReason}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                {/* Green LED */}
                <div
                  className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-xs ${
                    greenLedOn
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 bg-white text-slate-500'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Lightbulb
                      className={`h-4 w-4 ${greenLedOn ? 'text-emerald-600' : 'text-slate-400'}`}
                    />
                    <div>
                      <div className="font-bold">Green LED</div>
                      <div className="font-mono text-[10px] opacity-80">GPIO24 (Pin 18 · 330 Ω)</div>
                    </div>
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${
                      greenLedOn
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {greenLedOn ? 'ON' : 'OFF'}
                  </span>
                </div>

                {/* Red LED */}
                <div
                  className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-xs ${
                    redLedOn
                      ? 'border-red-300 bg-red-50 text-red-900'
                      : 'border-slate-200 bg-white text-slate-500'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Lightbulb
                      className={`h-4 w-4 ${redLedOn ? 'text-red-600' : 'text-slate-400'}`}
                    />
                    <div>
                      <div className="font-bold">Red LED</div>
                      <div className="font-mono text-[10px] opacity-80">GPIO25 (Pin 22 · 330 Ω)</div>
                    </div>
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${
                      redLedOn ? 'bg-red-600 text-white' : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {redLedOn ? 'ON' : 'OFF'}
                  </span>
                </div>

                {/* Active Buzzer */}
                <div
                  className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-xs ${
                    buzzerOn
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-white text-slate-500'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Volume2
                      className={`h-4 w-4 ${buzzerOn ? 'text-amber-600 animate-pulse' : 'text-slate-400'}`}
                    />
                    <div>
                      <div className="font-bold">Active Buzzer</div>
                      <div className="font-mono text-[10px] opacity-80">GPIO18 (Pin 12 · ≤14 mA)</div>
                    </div>
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${
                      buzzerOn ? 'bg-amber-600 text-white' : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {buzzerOn ? 'SOUNDING' : 'OFF'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* ===================== FULL SIMULATED TELEMETRY VIEW ===================== */
          <>
            {/* Operational Hydraulic State Banner */}
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Operational Hydraulic Condition
                </span>
                <span className="font-mono text-xs font-bold uppercase bg-slate-200 text-slate-800 px-2 py-0.5 rounded">
                  {location.hydraulicState}
                </span>
              </div>
              <p className="text-xs text-slate-700 font-medium">{location.hydraulicReason}</p>
            </div>

            {/* Main Hydraulic Telemetry Gauges (Dual-Sensor + Flow Rate) */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              {/* Farm-Side Intake */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2 shadow-xs">
                <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
                  <span className="flex items-center gap-1.5">
                    <Droplets className="h-4 w-4 text-emerald-600" />
                    <span>Farm-Side Level</span>
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">JSN-SR04T</span>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-extrabold font-mono text-slate-900">
                    {farm.levelCm !== null ? farm.levelCm : 'FAULT'}
                  </span>
                  <span className="text-xs text-slate-500 font-bold">cm</span>
                </div>
                <div className="flex justify-between items-center text-[11px] text-slate-500 border-t border-slate-100 pt-2 font-mono">
                  <span>Raw Dist: {location.rawSensorDistanceCm}cm</span>
                  <span>Bat: {farm.batteryPct}%</span>
                </div>
              </div>

              {/* Downstream Canal Level */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2 shadow-xs">
                <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
                  <span className="flex items-center gap-1.5">
                    <Droplets className="h-4 w-4 text-sky-600" />
                    <span>Downstream Canal</span>
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">JSN-SR04T</span>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-extrabold font-mono text-slate-900">
                    {downstream.levelCm !== null ? downstream.levelCm : 'FAULT'}
                  </span>
                  <span className="text-xs text-slate-500 font-bold">cm</span>
                </div>
                <div className="flex justify-between items-center text-[11px] text-slate-500 border-t border-slate-100 pt-2 font-mono">
                  <span>Freeboard: {location.freeboardCm}cm</span>
                  <span>Bat: {downstream.batteryPct}%</span>
                </div>
              </div>

              {/* Differential Head (Δh) */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2 shadow-xs">
                <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
                  <span className="flex items-center gap-1.5">
                    <Compass className="h-4 w-4 text-purple-600" />
                    <span>Differential Head (Δh)</span>
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">h_farm - h_down</span>
                </div>
                <div className="flex items-baseline gap-2">
                  <span
                    className={`text-3xl font-extrabold font-mono ${
                      isBackflow ? 'text-amber-600' : 'text-emerald-700'
                    }`}
                  >
                    {location.differentialLevelCm > 0
                      ? `+${location.differentialLevelCm}`
                      : location.differentialLevelCm}
                  </span>
                  <span className="text-xs text-slate-500 font-bold">cm</span>
                </div>
                <div className="flex justify-between items-center text-[11px] text-slate-500 border-t border-slate-100 pt-2 font-mono">
                  <span>
                    Rate: {location.rateOfRiseCmHr > 0 ? `+${location.rateOfRiseCmHr}` : location.rateOfRiseCmHr} cm/h
                  </span>
                  <span>Cap: {location.channelCapacityPct}%</span>
                </div>
              </div>

              {/* Flow Velocity & Discharge */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2 shadow-xs">
                <div className="flex items-center justify-between text-slate-500 text-xs font-semibold">
                  <span className="flex items-center gap-1.5">
                    <Waves className="h-4 w-4 text-sky-600" />
                    <span>Open-Channel Flow</span>
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">24GHz Radar</span>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-extrabold font-mono text-slate-900">
                    {location.flowSensor.status === 'FAULT' ? '—' : location.flowSensor.velocityMs}
                  </span>
                  <span className="text-xs text-slate-500 font-bold">m/s</span>
                </div>
                <div className="flex justify-between items-center text-[11px] text-slate-500 border-t border-slate-100 pt-2 font-mono">
                  <span>
                    {location.flowSensor.status === 'FAULT'
                      ? 'Not measured'
                      : `Discharge: ${location.flowSensor.dischargeLs} L/s`}
                  </span>
                  <span className="uppercase font-bold text-slate-700">
                    {location.flowSensor.status === 'FAULT'
                      ? 'Not equipped'
                      : location.flowSensor.direction}
                  </span>
                </div>
              </div>
            </div>

            {/* Blockage Diagnosis & Reason Card */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-800 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  <span>Diagnostic Analysis &amp; Blockage Evaluation:</span>
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  Blockage Probability: <strong>{location.blockageDiagnosis.confidenceScore}%</strong> • Severity:{' '}
                  <strong>{location.blockageDiagnosis.severity}</strong>
                </span>
              </div>
              <p className="text-slate-700 leading-relaxed font-medium">{location.riskReason}</p>
              <div className="text-[11px] text-slate-500 border-t border-slate-200 pt-2 flex flex-wrap gap-4">
                <span>
                  <strong>Affected Segment:</strong> {location.blockageDiagnosis.affectedSegment}
                </span>
                <span>
                  <strong>Action:</strong> {location.blockageDiagnosis.recommendedAction}
                </span>
              </div>
            </div>

            {/* Historical Charting (Dual Level + Differential + Rainfall) */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  Telemetry Time-Series (Last 72 Hours)
                </h4>
                <span className="font-mono text-[11px] text-slate-500">
                  Updated: {new Date(location.lastUpdated).toLocaleTimeString()}
                </span>
              </div>
              <div className="h-72 w-full rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
                <WaterLevelChart
                  history={location.history}
                  submergenceCriticalCm={thresholds?.submergenceCriticalCm ?? 75}
                  submergenceWarningCm={thresholds?.submergenceWarningCm ?? 50}
                  locationName={location.name}
                />
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
