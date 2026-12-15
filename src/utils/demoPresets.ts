/**
 * Jal-Nikaas: demo water-level presets.
 *
 * One shared definition of the four field states, used for:
 *  - the starting sample data (each of the 4 localities opens in a different state), and
 *  - the presenter panel buttons (1-4).
 * Readings are simulated demo values, not field measurements.
 */

import { LocationData, RiskThresholdConfig } from '../types';
import {
  DEFAULT_THRESHOLDS,
  evaluateLocationRisk,
  classifyHydraulicState,
  diagnoseBlockage,
  computeDifferential,
} from './riskEngine';

export type DemoPreset = 'clear' | 'rising' | 'backflow' | 'flood';

export const DEMO_PRESETS: Record<
  DemoPreset,
  { farm: number; down: number; vel: number; rate: number; dir: 'DOWNSTREAM' | 'REVERSED' }
> = {
  clear: { farm: 30, down: 18, vel: 0.45, rate: -0.5, dir: 'DOWNSTREAM' }, // green: field drains into canal
  rising: { farm: 58, down: 46, vel: 0.3, rate: 4.5, dir: 'DOWNSTREAM' }, // amber: above 50 cm caution level, rising
  backflow: { farm: 62, down: 74, vel: 0.05, rate: 2.5, dir: 'REVERSED' }, // red: canal higher than field (tidal lock)
  flood: { farm: 82, down: 70, vel: 0.2, rate: 6.5, dir: 'DOWNSTREAM' }, // red: above 75 cm danger level
};

/** Starting state of each locality's main node in the sample data. */
export const STARTING_PRESET_BY_NODE: Record<string, DemoPreset> = {
  'JN-001': 'backflow', // Diamond Harbour South Basin: estuary high tide pushes back
  'JN-004': 'flood', // Kakdwip Island North Polder: field above danger level
  'JN-007': 'rising', // Basirhat Basin / Ichhamati Belt: water rising after rain
  'JN-010': 'clear', // Singur-Haripal Plain: draining normally
};

/** Returns the node with readings set to the preset and risk re-evaluated. */
export function applyDemoPreset(
  loc: LocationData,
  preset: DemoPreset,
  thresholds: RiskThresholdConfig = DEFAULT_THRESHOLDS,
  nowIso: string = new Date().toISOString()
): LocationData {
  const P = DEMO_PRESETS[preset];
  const farmSideSensor = { ...loc.farmSideSensor, levelCm: P.farm, status: 'OK' as const, lastReadingTime: nowIso };
  const downstreamSensor = { ...loc.downstreamSensor, levelCm: P.down, status: 'OK' as const, lastReadingTime: nowIso };
  const dischargeLs = Math.round(P.vel * 1000) * (P.dir === 'REVERSED' ? -1 : 1);
  const flowSensor = {
    ...loc.flowSensor,
    velocityMs: P.vel,
    dischargeLs,
    dischargeM3s: Number((dischargeLs / 1000).toFixed(2)),
    direction: P.dir,
    status: 'OK' as const,
  };
  const floatSwitch = { ...loc.floatSwitch, status: 'NORMAL' as const };
  const diff = computeDifferential(P.farm, P.down)!;
  const freeboard = Math.max(0, loc.totalChannelDepthCm - P.farm);
  const ev = evaluateLocationRisk(farmSideSensor, downstreamSensor, flowSensor, P.rate, floatSwitch, freeboard, thresholds);
  const hyd = classifyHydraulicState(P.farm, P.down, P.rate, P.vel, P.dir, freeboard);
  const diag = diagnoseBlockage(
    loc.nodeCode,
    loc.localityName,
    loc.blockageDiagnosis.affectedSegment,
    loc.blockageDiagnosis.segmentInterval,
    loc.blockageDiagnosis.estimatedDistanceMeters,
    P.farm,
    P.down,
    diff,
    P.vel,
    dischargeLs,
    P.rate,
    thresholds
  );
  return {
    ...loc,
    farmSideSensor,
    downstreamSensor,
    flowSensor,
    floatSwitch,
    differentialLevelCm: diff,
    rateOfRiseCmHr: P.rate,
    freeboardCm: freeboard,
    channelCapacityPct: Math.min(100, Math.round((P.farm / loc.totalChannelDepthCm) * 100)),
    riskLevel: ev.riskLevel,
    riskReason: ev.reason,
    hydraulicState: hyd.hydraulicState,
    hydraulicReason: hyd.hydraulicReason,
    blockageDiagnosis: diag,
    beaconState: {
      isActive: ev.shouldActivateBeacon,
      mode: ev.shouldActivateBeacon ? ('FLASHING_RED' as const) : ('OFF' as const),
      buzzerActive: ev.shouldActivateBeacon,
      activatedAt: ev.shouldActivateBeacon ? nowIso : undefined,
      holdSecondsRemaining: 0,
    },
    lastUpdated: nowIso,
    history: [
      ...loc.history.slice(1),
      {
        timestamp: nowIso,
        farmLevel: P.farm,
        downstreamLevel: P.down,
        differential: diff,
        flowVelocityMs: P.vel,
        dischargeLs,
        rainfallMm: loc.history[loc.history.length - 1]?.rainfallMm || 0,
      },
    ],
  };
}

/** Sample data with each locality's main node set to its starting preset. */
export function buildStartingLocations(locations: LocationData[]): LocationData[] {
  const nowIso = new Date().toISOString();
  return locations.map((loc) => {
    const preset = STARTING_PRESET_BY_NODE[loc.nodeCode];
    return preset ? applyDemoPreset(loc, preset, DEFAULT_THRESHOLDS, nowIso) : loc;
  });
}
