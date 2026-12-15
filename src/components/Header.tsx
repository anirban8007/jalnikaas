/**
 * Jal-Nikaas: Application Header & Simulator Toolbar
 */

import React from 'react';
import { BenchNodeTelemetrySummary, Language, UserRole } from '../types';
import { getTranslation } from '../utils/i18n';
import { BENCH_NODE_KEYS } from '../utils/benchTelemetry';
import {
  Waves,
  Play,
  Pause,
  CloudRain,
  Radio,
  Wifi,
  WifiOff,
  Sliders,
  Globe,
  RotateCcw,
  Cpu,
} from 'lucide-react';

interface HeaderProps {
  language: Language;
  onLanguageChange: (lang: Language) => void;
  currentRole?: UserRole;
  isSimulating: boolean;
  onToggleSimulation: () => void;
  simulationSpeed: number;
  onSpeedChange: (speed: number) => void;
  onTriggerStorm: () => void;
  onTriggerBackflow: () => void;
  onResetSimulation: () => void;
  isOfflineMode: boolean;
  onToggleOfflineMode: () => void;
  pendingSyncCount: number;
  onOpenThresholdModal: () => void;
  currentGeohash?: string;
  onNavigateToCalamity?: () => void;
  benchModeEnabled?: boolean;
  onToggleBenchMode?: (enabled?: boolean) => void;
  benchTargetNodeKey?: string;
  onSelectBenchTargetNode?: (nodeKey: string) => void;
  benchStatus?: BenchNodeTelemetrySummary | null;
  benchAnyConnected?: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  language,
  onLanguageChange,
  currentRole = 'farmer',
  currentGeohash,
  onNavigateToCalamity,
  isSimulating,
  onToggleSimulation,
  simulationSpeed,
  onSpeedChange,
  onTriggerStorm,
  onTriggerBackflow,
  onResetSimulation,
  isOfflineMode,
  onToggleOfflineMode,
  pendingSyncCount,
  onOpenThresholdModal,
  benchModeEnabled = false,
  onToggleBenchMode,
  benchTargetNodeKey = 'N1',
  onSelectBenchTargetNode,
  benchStatus = null,
  benchAnyConnected = false,
}) => {
  const isFarmer = currentRole === 'farmer';
  const benchConnected = Boolean(benchStatus?.connected);
  const benchStale = benchStatus?.status === 'stale';
  const ageSec = benchStatus?.ageMs != null ? Math.round(benchStatus.ageMs / 1000) : null;
  return (
    <header className="border-b border-emerald-950/20 bg-slate-900 text-slate-100 shadow-md">
      {/* Top Identity Row */}
      <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6 flex flex-wrap items-center justify-between gap-4">
        {/* Brand & Subtitle */}
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-600 to-teal-800 text-white shadow-lg ring-1 ring-emerald-400/30">
            <Waves className="h-6 w-6 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white font-mono">
                JAL-NIKAAS
              </h1>
              <span className="hidden xs:inline-block rounded-md bg-emerald-800/80 px-2 py-0.5 text-[10px] font-bold text-emerald-200 border border-emerald-600/50">
                AGRO-DRAIN
              </span>
              <span
                className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold uppercase border ${
                  currentRole === 'farmer'
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                }`}
              >
                {currentRole === 'farmer' ? '🌾 Farmer View' : '🏛️ Panchayat Officer'}
              </span>
              {!isFarmer && currentGeohash && (
                <button
                  onClick={onNavigateToCalamity}
                  className="hidden sm:inline-flex items-center gap-1 rounded-md bg-red-950/70 hover:bg-red-900 px-2 py-0.5 text-[10px] font-mono text-red-200 border border-red-700/60 transition-colors cursor-pointer"
                  title="Click to view Geohash Node Detection & Calamity Forecast"
                >
                  <span className="text-red-400">📍 Hash:</span>
                  <strong className="tracking-wide text-white">{currentGeohash}</strong>
                </button>
              )}
            </div>
            <p className={`text-xs text-emerald-300 font-medium tracking-wide ${isFarmer ? 'hidden' : ''}`}>
              {getTranslation(language, 'app_subtitle')} — {getTranslation(language, 'geography_tag')}
            </p>
          </div>
        </div>

        {/* Right Action Tools: Language, Offline Mode, Threshold Settings */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Compact Pi Bench indicator in Farmer View when active or detected */}
          {isFarmer && onToggleBenchMode && (benchModeEnabled || benchAnyConnected) && (
            <button
              type="button"
              onClick={() => onToggleBenchMode()}
              className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold border transition-all ${
                benchModeEnabled
                  ? benchConnected
                    ? 'bg-emerald-900/60 text-emerald-200 border-emerald-500/60'
                    : 'bg-sky-900/60 text-sky-200 border-sky-500/60'
                  : 'bg-slate-800 text-emerald-300 border-emerald-600/50 hover:bg-slate-700'
              }`}
              title="Switch between Simulated Telemetry and Live Raspberry Pi Bench Telemetry"
            >
              <Cpu className="h-3.5 w-3.5" />
              <span>
                {benchModeEnabled
                  ? `Live Pi (${benchTargetNodeKey})`
                  : `Pi Stream (${benchTargetNodeKey})`}
              </span>
            </button>
          )}

          {/* Offline-First Gateway Mode Toggle */}
          {!isFarmer && (<button
            onClick={onToggleOfflineMode}
            className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-all ${
              isOfflineMode
                ? 'bg-amber-600/20 text-amber-300 border border-amber-500/50 hover:bg-amber-600/30'
                : 'bg-emerald-900/40 text-emerald-300 border border-emerald-700/50 hover:bg-emerald-900/60'
            }`}
            title="Toggle simulated cellular outage to demonstrate edge gateway offline-first caching"
          >
            {isOfflineMode ? (
              <>
                <WifiOff className="h-3.5 w-3.5 text-amber-400" />
                <span>Offline Mode</span>
                {pendingSyncCount > 0 && (
                  <span className="rounded-full bg-amber-500 text-slate-950 px-1.5 py-0.2 text-[10px] font-bold">
                    {pendingSyncCount}
                  </span>
                )}
              </>
            ) : (
              <>
                <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                <span>Gateway Synced</span>
              </>
            )}
          </button>)}

          {/* Configurable Risk Rules Button */}
          {!isFarmer && (<button
            onClick={onOpenThresholdModal}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/90 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 hover:text-white transition-colors"
          >
            <Sliders className="h-3.5 w-3.5 text-emerald-400" />
            <span className="hidden sm:inline">Risk Rules</span>
          </button>)}

          {/* Language Selector */}
          <div className="flex items-center rounded-lg border border-slate-700 bg-slate-800 p-0.5 text-xs">
            <Globe className="h-3.5 w-3.5 ml-1.5 mr-1 text-slate-400 hidden sm:block" />
            {(['en', 'bn', 'hi'] as Language[]).map((lang) => (
              <button
                key={lang}
                onClick={() => onLanguageChange(lang)}
                className={`rounded px-2 py-1 text-xs font-semibold transition-colors ${
                  language === lang
                    ? 'bg-emerald-700 text-white shadow-sm'
                    : 'text-slate-300 hover:text-white hover:bg-slate-700'
                }`}
              >
                {lang === 'en' ? 'EN' : lang === 'bn' ? 'বাংলা' : 'हिन्दी'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Secondary Bar: Live Simulation Controller & Quick Scenarios (officer/demo only) */}
      {!isFarmer && (<div className="border-t border-slate-800 bg-slate-950/70 px-4 py-2 sm:px-6">
        <div className="mx-auto max-w-7xl flex flex-wrap items-center justify-between gap-3 text-xs">
          {/* Status Indicator & Play/Pause */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  isSimulating
                    ? 'bg-emerald-400 animate-pulse'
                    : 'bg-amber-400'
                }`}
              ></span>
              <span className="font-mono text-[11px] text-slate-300">
                {isSimulating ? 'TELEMETRY ENGINE: ACTIVE' : 'TELEMETRY ENGINE: PAUSED'}
              </span>
            </div>

            <button
              onClick={onToggleSimulation}
              className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700 transition-colors"
            >
              {isSimulating ? (
                <>
                  <Pause className="h-3 w-3 text-amber-400" />
                  <span>{getTranslation(language, 'pause')}</span>
                </>
              ) : (
                <>
                  <Play className="h-3 w-3 text-emerald-400" />
                  <span>{getTranslation(language, 'resume')}</span>
                </>
              )}
            </button>

            {/* Speed Selector */}
            <div className="hidden md:flex items-center gap-1 text-[11px] text-slate-400">
              <span>Speed:</span>
              {[1, 2, 5].map((spd) => (
                <button
                  key={spd}
                  onClick={() => onSpeedChange(spd)}
                  className={`rounded px-1.5 py-0.5 font-mono ${
                    simulationSpeed === spd
                      ? 'bg-emerald-800 text-emerald-200 font-bold'
                      : 'hover:text-white'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>

            {/* Bench Hardware Mode Toggle & Status Indicator */}
            {onToggleBenchMode && (
              <div className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/90 px-2 py-1">
                <button
                  type="button"
                  onClick={() => onToggleBenchMode()}
                  className={`flex items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-bold transition-colors ${
                    benchModeEnabled
                      ? 'bg-emerald-700 text-white shadow-xs'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
                  }`}
                  title="Switch target node between Simulated Telemetry and Live Pi Bench Telemetry (pauses simulation drift on active bench node)"
                >
                  <Cpu className="h-3 w-3" />
                  <span>{benchModeEnabled ? 'Live Pi Bench' : 'Bench Mode: Off'}</span>
                </button>

                {onSelectBenchTargetNode && (
                  <select
                    value={benchTargetNodeKey}
                    onChange={(e) => onSelectBenchTargetNode(e.target.value)}
                    aria-label="Bench hardware target node"
                    className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-200 focus:outline-emerald-500"
                  >
                    {BENCH_NODE_KEYS.map((key) => (
                      <option key={key} value={key}>
                        {key}
                      </option>
                    ))}
                  </select>
                )}

                <span
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                    benchConnected
                      ? 'bg-emerald-950/90 text-emerald-300 border border-emerald-700/60'
                      : benchStale
                      ? 'bg-amber-950/80 text-amber-300 border border-amber-700/60'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      benchConnected
                        ? 'bg-emerald-400 animate-pulse'
                        : benchStale
                        ? 'bg-amber-400'
                        : 'bg-slate-500'
                    }`}
                  />
                  {benchConnected
                    ? `Pi Connected${ageSec !== null ? ` (${ageSec}s)` : ''}`
                    : benchStale
                    ? 'Pi Stale'
                    : benchModeEnabled
                    ? 'Waiting for Pi'
                    : benchAnyConnected
                    ? 'Pi Stream Ready'
                    : 'Simulated'}
                </span>
              </div>
            )}
          </div>

          {/* Quick Hydraulic Scenario Triggers */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-slate-400 hidden lg:inline">Test Scenarios:</span>
            <button
              onClick={onTriggerStorm}
              className="flex items-center gap-1 rounded bg-sky-950/80 border border-sky-800/80 px-2 py-1 text-[11px] font-medium text-sky-200 hover:bg-sky-900 transition-colors"
              title="Simulates rapid storm runoff surge to test Rate-of-Rise and Submergence alerts"
            >
              <CloudRain className="h-3 w-3 text-sky-400" />
              <span>Simulate Storm Surge</span>
            </button>

            <button
              onClick={onTriggerBackflow}
              className="flex items-center gap-1 rounded bg-amber-950/80 border border-amber-800/80 px-2 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-900 transition-colors"
              title="Simulates canal water level rising higher than farm culvert (Δh < 0) to trigger Backflow Risk"
            >
              <Radio className="h-3 w-3 text-amber-400" />
              <span>Simulate Backflow Lock</span>
            </button>

            <button
              onClick={onResetSimulation}
              className="flex items-center gap-1 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-700 transition-colors"
              title="Reset all sensors to steady normal baseline"
            >
              <RotateCcw className="h-3 w-3 text-slate-400" />
              <span>Reset</span>
            </button>
          </div>
        </div>
      </div>)}
    </header>
  );
};