/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  LocationData,
  AlertItem,
  WorkOrder,
  CommunicationLogItem,
  FarmerRecord,
  AgriculturalPlot,
  RiskThresholdConfig,
  Language,
  UserRole,
  FarmerTab,
  OfficerTab,
  AgriculturalArea,
  HistoricalIncident,
  HistoricalEvent,
  AreaRecommendation,
  CropInfo,
  PiTelemetryReading,
  BenchAllTelemetryResponse,
} from './types';
import {
  INITIAL_LOCATIONS,
  INITIAL_ALERTS,
  INITIAL_WORK_ORDERS,
  INITIAL_COMM_LOGS,
  AGRICULTURAL_AREAS,
  AGRICULTURAL_PLOTS,
  REGISTERED_FARMERS,
  HISTORICAL_INCIDENTS,
  HISTORICAL_EVENTS,
  AREA_RECOMMENDATIONS,
  CROPS_CATALOG,
} from './data/seedData';
import {
  DEFAULT_THRESHOLDS,
  evaluateLocationRisk,
  classifyHydraulicState,
  diagnoseBlockage,
  computeDifferential,
  checkMitigationEligibility,
} from './utils/riskEngine';
import {
  applyBenchTelemetryToLocation,
  applyPiTelemetryToLocation,
  nodeCodeToNodeKey,
  nodeKeyToNodeCode,
} from './utils/benchTelemetry';
import { RoleSelector } from './components/RoleSelector';
import { Header } from './components/Header';
import { Navigation } from './components/Navigation';
import { FarmerNavigation } from './components/farmer/FarmerNavigation';
import { SystemBanner } from './components/SystemBanner';
import { ThresholdSettingsModal } from './components/ThresholdSettingsModal';
import { PresenterPanel } from './components/PresenterPanel';
import { DemoPreset, DEMO_PRESETS, STARTING_PRESET_BY_NODE, applyDemoPreset, buildStartingLocations } from './utils/demoPresets';
import { AlertToasts, AlertToast } from './components/AlertToasts';

// Farmer Views
import { FarmerHomeView } from './components/farmer/FarmerHomeView';
import { FarmerFieldStatusView } from './components/farmer/FarmerFieldStatusView';
import { FarmerAlertsView } from './components/farmer/FarmerAlertsView';
import { FarmerRecommendationsView } from './components/farmer/FarmerRecommendationsView';
import { FarmerLocalMapView } from './components/farmer/FarmerLocalMapView';
import { FarmerSettingsView } from './components/farmer/FarmerSettingsView';

// Panchayat Officer Views
import { OverviewView } from './components/views/OverviewView';
import { LiveMonitoringView } from './components/views/LiveMonitoringView';
import { GisDrainageMapView } from './components/views/GisDrainageMapView';
import { AlertCenterView } from './components/views/AlertCenterView';
import { CropVulnerabilityView } from './components/views/CropVulnerabilityView';
import { FarmersDirectoryView } from './components/views/FarmersDirectoryView';
import { ReportsHistoryView } from './components/views/ReportsHistoryView';
import { CalamityForecastView } from './components/views/CalamityForecastView';
import { LeafletLiveView } from './components/gis/LeafletLiveView';
import { encodeGeohash } from './utils/geohashEngine';

// Each simulation tick stands for this many minutes of field time (used to turn level changes into cm/hr).
const SIM_MINUTES_PER_TICK = 10;

// Order of seriousness, used to raise an alert only when a node gets worse.
const RISK_RANK: Record<string, number> = {
  NORMAL: 0,
  ELEVATED: 1,
  SENSOR_FAULT: 1,
  WARNING: 2,
  BACKFLOW_RISK: 3,
  DANGER: 3,
  SUBMERGENCE_ALERT: 4,
  CRITICAL: 4,
};

// Sample data: each of the 4 localities starts in a different state (backflow, flood, rising, clear).
const START_LOCATIONS = buildStartingLocations(INITIAL_LOCATIONS);

// A demo preset holds its rate of rise until something else changes that node, so e.g. "rising"
// keeps reading as rising for the whole demo. Keyed by location id.
const startingTrends = (): Record<string, number> =>
  Object.fromEntries(
    INITIAL_LOCATIONS.filter((l) => STARTING_PRESET_BY_NODE[l.nodeCode]).map((l) => [
      l.id,
      DEMO_PRESETS[STARTING_PRESET_BY_NODE[l.nodeCode]].rate,
    ])
  );

export default function App() {
  // Underlying primary datasets
  const [locations, setLocations] = useState<LocationData[]>(START_LOCATIONS);
  const [alerts, setAlerts] = useState<AlertItem[]>(INITIAL_ALERTS);
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>(INITIAL_WORK_ORDERS);
  const [commLogs, setCommLogs] = useState<CommunicationLogItem[]>(INITIAL_COMM_LOGS);
  const [farmers, setFarmers] = useState<FarmerRecord[]>(REGISTERED_FARMERS);
  const [plots, setPlots] = useState<AgriculturalPlot[]>(AGRICULTURAL_PLOTS);
  const [areas] = useState<AgriculturalArea[]>(AGRICULTURAL_AREAS);
  const [incidents] = useState<HistoricalIncident[]>(HISTORICAL_INCIDENTS);
  const [events, setEvents] = useState<HistoricalEvent[]>(HISTORICAL_EVENTS);
  const [recommendations] = useState<AreaRecommendation[]>(AREA_RECOMMENDATIONS);
  const [crops] = useState<CropInfo[]>(CROPS_CATALOG);
  const [piTelemetry, setPiTelemetry] = useState<Record<string, PiTelemetryReading>>({});
  const [piTelemetryAvailable, setPiTelemetryAvailable] = useState(true);
  const [benchModeEnabled, setBenchModeEnabled] = useState<boolean>(false);
  const [benchTargetNodeKey, setBenchTargetNodeKey] = useState<string>('N1');
  const [benchTelemetryState, setBenchTelemetryState] = useState<BenchAllTelemetryResponse | null>(null);

  // Role and Navigation states
  const [role, setRole] = useState<UserRole>('farmer');
  const [farmerTab, setFarmerTab] = useState<FarmerTab>('home');
  const [officerTab, setOfficerTab] = useState<OfficerTab>('overview');
  const [officerInitialKeySearch, setOfficerInitialKeySearch] = useState<string>('N1');
  const [language, setLanguage] = useState<Language>('en');

  // Synchronized persistent area and location selections
  const [selectedAreaId, setSelectedAreaId] = useState<string | null>('LOC-DHR-A');
  const [selectedLocationId, setSelectedLocationId] = useState<string>(START_LOCATIONS[0].id);

  // Simulation controls & Active Scenario tracker
  const [isSimulating, setIsSimulating] = useState<boolean>(true);
  const [simulationSpeed, setSimulationSpeed] = useState<number>(1);
  const [activeScenarioName, setActiveScenarioName] = useState<string | null>(null);

  // Offline-first store-and-forward queue
  const [isOfflineMode, setIsOfflineMode] = useState<boolean>(false);
  const [syncQueue, setSyncQueue] = useState<AlertItem[]>([]);

  // Configurable risk thresholds
  const [thresholds, setThresholds] = useState<RiskThresholdConfig>(DEFAULT_THRESHOLDS);
  const [isThresholdModalOpen, setIsThresholdModalOpen] = useState<boolean>(false);

  // Interval refs
  const simulationTimerRef = useRef<NodeJS.Timeout | null>(null);
  const holdCountdownRef = useRef<NodeJS.Timeout | null>(null);
  const simTicksRef = useRef(0); // simulation ticks since start or reset
  const demoTrendRef = useRef<Record<string, number>>(startingTrends());
  const manualBenchOptOutRef = useRef<boolean>(false);
  const benchLastAppliedRef = useRef<Record<string, string>>({});
  const piLastAppliedRef = useRef<Record<string, string>>({});
  const thresholdsRef = useRef<RiskThresholdConfig>(thresholds);
  thresholdsRef.current = thresholds;

  // ---------------- RASPBERRY PI & BENCH HARDWARE TELEMETRY ----------------
  useEffect(() => {
    let active = true;
    let requestInFlight = false;

    const pollAllPiTelemetry = async () => {
      if (requestInFlight) return;
      requestInFlight = true;
      try {
        const [piRes, benchRes] = await Promise.allSettled([
          fetch('/api/telemetry'),
          fetch('/api/telemetry/bench'),
        ]);
        if (!active) return;

        let nextPiReadings: Record<string, PiTelemetryReading> = {};
        if (piRes.status === 'fulfilled' && piRes.value.ok) {
          const result = (await piRes.value.json()) as {
            readings?: Record<string, PiTelemetryReading>;
          };
          nextPiReadings = result.readings || {};
          setPiTelemetry(nextPiReadings);
          setPiTelemetryAvailable(true);
        } else {
          setPiTelemetryAvailable(false);
        }

        let nextBenchData: BenchAllTelemetryResponse | null = null;
        if (benchRes.status === 'fulfilled' && benchRes.value.ok) {
          nextBenchData = (await benchRes.value.json()) as BenchAllTelemetryResponse;
          setBenchTelemetryState(nextBenchData);
        }

        const hasFreshPiStream =
          Object.keys(nextPiReadings).length > 0 || Boolean(nextBenchData?.anyConnected);

        if (hasFreshPiStream && !manualBenchOptOutRef.current && !benchModeEnabled) {
          setBenchModeEnabled(true);
        }

        if (
          nextBenchData?.anyConnected &&
          !manualBenchOptOutRef.current &&
          !nextBenchData.nodes?.[benchTargetNodeKey]?.connected &&
          nextBenchData.latestNodeKey &&
          nextBenchData.nodes?.[nextBenchData.latestNodeKey]?.connected
        ) {
          setBenchTargetNodeKey(nextBenchData.latestNodeKey);
        }

        if (manualBenchOptOutRef.current && !benchModeEnabled) {
          return;
        }

        const targetNodeCode = nodeKeyToNodeCode(benchTargetNodeKey);
        const activeThresholds = thresholdsRef.current;

        setLocations((previous) => {
          let changed = false;
          const next = previous.map((location) => {
            // 1. Check /api/telemetry/bench for this node (when Bench Mode active or node connected)
            const nodeKey = nodeCodeToNodeKey(location.nodeCode);
            const benchNodeSummary = nextBenchData?.nodes?.[nodeKey];
            const shouldApplyBench =
              benchNodeSummary?.reading &&
              (benchNodeSummary.connected ||
                (benchModeEnabled && location.nodeCode === targetNodeCode));

            if (shouldApplyBench && benchNodeSummary?.reading) {
              const bReading = benchNodeSummary.reading;
              if (benchLastAppliedRef.current[location.nodeCode] !== bReading.receivedAt) {
                benchLastAppliedRef.current[location.nodeCode] = bReading.receivedAt;
                changed = true;
                return applyBenchTelemetryToLocation(location, bReading, activeThresholds);
              }
              return location;
            }

            // 2. Otherwise check /api/telemetry (authenticated Pi monitor pipeline)
            const piReading = nextPiReadings[location.nodeCode];
            if (piReading && piLastAppliedRef.current[location.nodeCode] !== piReading.receivedAt) {
              piLastAppliedRef.current[location.nodeCode] = piReading.receivedAt;
              changed = true;
              return applyPiTelemetryToLocation(location, piReading, activeThresholds);
            }

            return location;
          });
          return changed ? next : previous;
        });
      } finally {
        requestInFlight = false;
      }
    };

    void pollAllPiTelemetry();
    const pollIntervalMs = benchModeEnabled || benchTelemetryState?.anyConnected ? 1500 : 3000;
    const timer = window.setInterval(() => void pollAllPiTelemetry(), pollIntervalMs);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [benchModeEnabled, benchTargetNodeKey, benchTelemetryState?.anyConnected]);

  // Synchronize area selection to location
  const handleSelectArea = (areaId: string | null) => {
    setSelectedAreaId(areaId);
    if (areaId) {
      const match = areas.find((a) => a.id === areaId);
      if (match) {
        setSelectedLocationId(match.locationId);
      }
    }
  };

  // Synchronize location selection to area
  const handleSelectLocation = (locId: string) => {
    setSelectedLocationId(locId);
    const match = locations.find((l) => l.id === locId);
    if (match && match.localityId) {
      setSelectedAreaId(match.localityId);
    }
  };

  // ---------------- PERIODIC TELEMETRY SIMULATION ----------------
  useEffect(() => {
    if (!isSimulating) {
      if (simulationTimerRef.current) clearInterval(simulationTimerRef.current);
      return;
    }

    const intervalMs = Math.max(1000, 3500 / simulationSpeed);

    const targetBenchNodeCode = nodeKeyToNodeCode(benchTargetNodeKey);

    simulationTimerRef.current = setInterval(() => {
      simTicksRef.current += 1;
      setLocations((prevLocations) =>
        prevLocations.map((loc) => {
          // Do not overwrite live Raspberry Pi hardware nodes with simulated drift
          const isNodeLivePi =
            (benchModeEnabled && loc.nodeCode === targetBenchNodeCode) ||
            (loc.telemetrySource === 'PI_BENCH' && !manualBenchOptOutRef.current);
          if (isNodeLivePi) {
            return loc;
          }

          if (loc.farmSideSensor.status === 'FAULT' || loc.farmSideSensor.levelCm === null) {
            return loc;
          }

          // Subtle physical fluctuation
          const driftFarm = (Math.random() - 0.5) * 0.35;
          const driftDown = (Math.random() - 0.5) * 0.3;
          const driftVelocity = (Math.random() - 0.5) * 0.02;

          const newFarmLevel = Math.max(
            5,
            Number((loc.farmSideSensor.levelCm + driftFarm).toFixed(1))
          );
          const newDownstreamLevel = Math.max(
            4,
            Number(((loc.downstreamSensor.levelCm ?? 20) + driftDown).toFixed(1))
          );

          const newDiff = computeDifferential(newFarmLevel, newDownstreamLevel)!;
          const newVelocity = Math.max(
            -0.5,
            Number((loc.flowSensor.velocityMs + driftVelocity).toFixed(2))
          );
          const newDischargeLs = Math.max(
            -500,
            Math.round(newVelocity * 1000)
          );

          const updatedFarmSensor = {
            ...loc.farmSideSensor,
            levelCm: newFarmLevel,
            lastReadingTime: new Date().toISOString(),
          };

          const updatedDownstreamSensor = {
            ...loc.downstreamSensor,
            levelCm: newDownstreamLevel,
            lastReadingTime: new Date().toISOString(),
          };

          const updatedFlowSensor = {
            ...loc.flowSensor,
            velocityMs: newVelocity,
            dischargeLs: newDischargeLs,
            dischargeM3s: Number((newDischargeLs / 1000).toFixed(2)),
          };

          const newFreeboard = Math.max(0, loc.totalChannelDepthCm - newFarmLevel);
          const newCapacityPct = Math.min(
            100,
            Math.round((newFarmLevel / loc.totalChannelDepthCm) * 100)
          );

          // Rate of rise measured from the change in farm level (smoothed so one noisy reading can't trigger an alarm)
          const instantRateCmHr =
            (newFarmLevel - (loc.farmSideSensor.levelCm ?? newFarmLevel)) * (60 / SIM_MINUTES_PER_TICK);
          const heldTrend = demoTrendRef.current[loc.id];
          const newRateCmHr = Number(
            (heldTrend !== undefined
              ? heldTrend + instantRateCmHr * 0.15
              : loc.rateOfRiseCmHr * 0.85 + instantRateCmHr * 0.15
            ).toFixed(2)
          );

          // Evaluate risk and hydraulic state
          const evalResult = evaluateLocationRisk(
            updatedFarmSensor,
            updatedDownstreamSensor,
            updatedFlowSensor,
            newRateCmHr,
            loc.floatSwitch,
            newFreeboard,
            thresholds
          );

          const hydraulicResult = classifyHydraulicState(
            newFarmLevel,
            newDownstreamLevel,
            newRateCmHr,
            newVelocity,
            loc.flowSensor.direction,
            newFreeboard
          );

          const diag = diagnoseBlockage(
            loc.nodeCode,
            loc.localityName,
            loc.blockageDiagnosis.affectedSegment,
            loc.blockageDiagnosis.segmentInterval,
            loc.blockageDiagnosis.estimatedDistanceMeters,
            newFarmLevel,
            newDownstreamLevel,
            newDiff,
            newVelocity,
            newDischargeLs,
            newRateCmHr,
            thresholds
          );

          const updatedHistory = [
            ...loc.history.slice(1),
            {
              timestamp: new Date().toISOString(),
              farmLevel: newFarmLevel,
              downstreamLevel: newDownstreamLevel,
              differential: newDiff,
              flowVelocityMs: newVelocity,
              dischargeLs: newDischargeLs,
              rainfallMm: loc.history[loc.history.length - 1]?.rainfallMm || 0,
            },
          ];

          // Once on, the beacon stays on until the node meets the clearance rules
          // (5 cm below warning level, positive head, flow restored, not rising).
          const mitigationMet = checkMitigationEligibility(
            newFarmLevel,
            newDiff,
            newVelocity,
            newRateCmHr,
            thresholds
          );
          const shouldBeaconBeOn =
            evalResult.shouldActivateBeacon ||
            (loc.beaconState.isActive &&
              ((loc.beaconState.holdSecondsRemaining ?? 0) > 0 || !mitigationMet));

          return {
            ...loc,
            farmSideSensor: updatedFarmSensor,
            downstreamSensor: updatedDownstreamSensor,
            flowSensor: updatedFlowSensor,
            differentialLevelCm: newDiff,
            rateOfRiseCmHr: newRateCmHr,
            freeboardCm: newFreeboard,
            channelCapacityPct: newCapacityPct,
            riskLevel: evalResult.riskLevel,
            riskReason: evalResult.reason,
            hydraulicState: hydraulicResult.hydraulicState,
            hydraulicReason: hydraulicResult.hydraulicReason,
            blockageDiagnosis: diag,
            beaconState: {
              ...loc.beaconState,
              isActive: shouldBeaconBeOn,
              mode: shouldBeaconBeOn ? 'FLASHING_RED' : 'OFF',
              buzzerActive: evalResult.shouldActivateBeacon,
            },
            lastUpdated: new Date().toISOString(),
            history: updatedHistory,
          };
        })
      );
    }, intervalMs);

    return () => {
      if (simulationTimerRef.current) clearInterval(simulationTimerRef.current);
    };
  }, [isSimulating, simulationSpeed, thresholds, benchModeEnabled, benchTargetNodeKey]);

  // ---------------- AUTOMATIC ALERTS FROM LIVE READINGS ----------------
  // When a node gets worse and reaches WARNING or above, raise an alert and log the
  // SMS to a registered farmer of that locality (queued if the gateway is offline).
  const prevRiskRef = useRef<Record<string, string>>(
    Object.fromEntries(START_LOCATIONS.map((l) => [l.id, l.riskLevel]))
  );

  // The first simulation tick re-scores the seeded sample data; don't treat that as new alerts.
  // Until a tick has run (after start or reset), only record each node's level.
  const alertsBaselinedRef = useRef(false);

  useEffect(() => {
    const prev = prevRiskRef.current;
    if (!alertsBaselinedRef.current) {
      for (const loc of locations) prev[loc.id] = loc.riskLevel;
      if (simTicksRef.current >= 1) alertsBaselinedRef.current = true;
      return;
    }
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const newAlerts: AlertItem[] = [];
    const newLogs: CommunicationLogItem[] = [];

    for (const loc of locations) {
      const before = prev[loc.id];
      prev[loc.id] = loc.riskLevel;
      if (before === undefined) continue;
      const rankNow = RISK_RANK[loc.riskLevel] ?? 0;
      if (rankNow < 2 || rankNow <= (RISK_RANK[before] ?? 0)) continue;

      // Skip if this node already has a recent open alert at this level or worse (e.g. from a demo scenario)
      const hasRecent = [...alerts, ...syncQueue].some(
        (a) =>
          a.nodeCode === loc.nodeCode &&
          !a.acknowledged &&
          now - Date.parse(a.timestamp) < 2 * 60 * 1000 &&
          (RISK_RANK[a.category] ?? 0) >= rankNow
      );
      if (hasRecent) continue;

      const backflow = loc.differentialLevelCm <= 0;
      const action = backflow
        ? {
            en: 'Close farm inlet flap gates and check the outfall for tidal lock or downstream congestion.',
            bn: 'জমির ইনলেট ফ্ল্যাপ গেট বন্ধ করুন এবং নিকাশী মুখে জোয়ার বা জল আটকে আছে কি না দেখুন।',
            hi: 'खेत के इनलेट फ्लैप गेट बंद करें और निकास पर ज्वार या रुकावट की जाँच करें।',
          }
        : loc.riskLevel === 'CRITICAL'
        ? {
            en: 'Open field drains, move seedlings to high ground and dispatch the drainage crew.',
            bn: 'জমির নালা খুলে দিন, চারা উঁচু জায়গায় সরান এবং নিকাশী দল পাঠান।',
            hi: 'खेत की नालियाँ खोलें, पौधे ऊँची जगह ले जाएँ और निकासी दल भेजें।',
          }
        : {
            en: 'Inspect the downstream channel for blockage and clear culvert trash screens.',
            bn: 'নিচের খালে কোনো বাধা আছে কি না দেখুন এবং কালভার্টের জাল পরিষ্কার করুন।',
            hi: 'नीचे की नहर में रुकावट जाँचें और पुलिया की जाली साफ़ करें।',
          };

      const alert: AlertItem = {
        id: `ALT-AUTO-${loc.nodeCode}-${now.toString().slice(-5)}`,
        nodeCode: loc.nodeCode,
        locationId: loc.id,
        locationName: loc.name,
        localityName: loc.localityName,
        category: loc.riskLevel,
        severity: rankNow >= 3 ? 'CRITICAL' : 'WARNING',
        triggerCondition: loc.riskReason,
        readings: {
          farmLevel: loc.farmSideSensor.levelCm,
          downstreamLevel: loc.downstreamSensor.levelCm,
          differential: loc.differentialLevelCm,
          rateOfRise: loc.rateOfRiseCmHr,
          flowVelocityMs: loc.flowSensor.velocityMs,
          dischargeLs: loc.flowSensor.dischargeLs,
        },
        timestamp: nowIso,
        recommendedAction: action.en,
        recommendedActionBengali: action.bn,
        recommendedActionHindi: action.hi,
        acknowledged: false,
      };
      newAlerts.push(alert);

      const farmer = farmers.find((f) => f.localityId === loc.localityId);
      if (farmer) {
        const msg =
          farmer.language === 'bn'
            ? `জল-নিকাশ সতর্কতা (${loc.nodeCode}): জমির জল ${loc.farmSideSensor.levelCm} সেমি। ${action.bn}`
            : farmer.language === 'hi'
            ? `जल-निकास चेतावनी (${loc.nodeCode}): खेत का पानी ${loc.farmSideSensor.levelCm} सेमी। ${action.hi}`
            : `Jal-Nikaas alert (${loc.nodeCode}): field water ${loc.farmSideSensor.levelCm} cm. ${action.en}`;
        newLogs.push({
          id: `LOG-AUTO-${loc.nodeCode}-${now.toString().slice(-5)}`,
          recipientType: 'FARMER',
          recipientName: farmer.name,
          phone: farmer.phone,
          nodeCode: loc.nodeCode,
          localityName: loc.localityName,
          channel: farmer.notificationMethod === 'IVR_ONLY' ? 'IVR' : 'SMS',
          language: farmer.language,
          messageType: rankNow >= 3 ? 'DANGER_ALERT' : 'WARNING_ALERT',
          messageContent: msg,
          status: isOfflineMode ? 'QUEUED_OFFLINE' : 'DELIVERED',
          retryCount: 0,
          timestamp: nowIso,
        });
      }
    }

    if (newAlerts.length > 0) {
      if (isOfflineMode) setSyncQueue((q) => [...newAlerts, ...q]);
      else setAlerts((a) => [...newAlerts, ...a]);
    }
    if (newLogs.length > 0) setCommLogs((l) => [...newLogs, ...l]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locations]);

  // When the farmer's own area goes amber or red, show the full-screen alert (home tab).
  const farmerRisk = (locations.find((l) => l.id === selectedLocationId) || locations[0]).riskLevel;
  useEffect(() => {
    if (['WARNING', 'DANGER', 'CRITICAL', 'BACKFLOW_RISK', 'SUBMERGENCE_ALERT'].includes(farmerRisk)) {
      setFarmerTab('home');
    }
  }, [farmerRisk]);

  // ---------------- LIVE ALERT POP-UPS (officer view) ----------------
  const [toasts, setToasts] = useState<AlertToast[]>([]);
  const seenAlertIdsRef = useRef<Set<string>>(new Set(INITIAL_ALERTS.map((a) => a.id)));

  useEffect(() => {
    const seen = seenAlertIdsRef.current;
    const fresh = alerts.filter((a) => !seen.has(a.id));
    if (fresh.length === 0) return;
    fresh.forEach((a) => seen.add(a.id));
    const items: AlertToast[] = fresh.map((a) => {
      const sms = commLogs.find((l) => l.nodeCode === a.nodeCode && l.recipientType === 'FARMER' && Date.parse(a.timestamp) - Date.parse(l.timestamp) < 5000 && Date.parse(l.timestamp) - Date.parse(a.timestamp) < 5000);
      return {
        id: a.id,
        nodeCode: a.nodeCode,
        locationName: a.locationName,
        severity: a.severity,
        category: a.category,
        smsTo: sms ? `${sms.recipientName} (${sms.channel})` : undefined,
      };
    });
    setToasts((t) => [...items, ...t].slice(0, 3));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alerts]);

  // Pop-ups wait until the officer view is open, then clear after 12 seconds.
  useEffect(() => {
    if (role !== 'officer' || toasts.length === 0) return;
    const timer = setTimeout(() => setToasts([]), 12000);
    return () => clearTimeout(timer);
  }, [role, toasts]);

  // ---------------- PRESENTER MODE (demo only) ----------------
  // Open with ?demo=1 or Shift + D. Sets the selected area's readings so the screens change live.
  const [demoMode, setDemoMode] = useState<boolean>(() => {
    try {
      return new URLSearchParams(window.location.search).has('demo') || window.location.hash === '#demo';
    } catch {
      return false;
    }
  });

  const handleDemoPreset = (preset: DemoPreset) => {
    setActiveScenarioName(`Presenter: ${preset}`);
    demoTrendRef.current[selectedLocationId] = DEMO_PRESETS[preset].rate;
    setLocations((prev) =>
      prev.map((loc) => (loc.id === selectedLocationId ? applyDemoPreset(loc, preset, thresholds) : loc))
    );
  };

  // Keyboard: Shift + D toggles the panel; 1-4 set a preset and 0 resets while it is open.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.shiftKey && (e.key === 'D' || e.key === 'd')) {
        setDemoMode((d) => !d);
        return;
      }
      if (!demoMode || e.ctrlKey || e.metaKey || e.altKey) return;
      const map: Record<string, DemoPreset> = { '1': 'clear', '2': 'rising', '3': 'backflow', '4': 'flood' };
      if (map[e.key]) handleDemoPreset(map[e.key]);
      else if (e.key === '0') handleResetSimulation();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Toggle Bench Hardware Mode cleanly
  const handleToggleBenchMode = (explicit?: boolean) => {
    const next = typeof explicit === 'boolean' ? explicit : !benchModeEnabled;
    setBenchModeEnabled(next);
    if (!next) {
      manualBenchOptOutRef.current = true;
      benchLastAppliedRef.current = {};
      piLastAppliedRef.current = {};
      const targetCode = nodeKeyToNodeCode(benchTargetNodeKey);
      setLocations((prev) =>
        prev.map((loc) => {
          if (loc.nodeCode === targetCode || loc.telemetrySource === 'PI_BENCH') {
            const baseline = START_LOCATIONS.find((s) => s.id === loc.id);
            return baseline
              ? { ...baseline, telemetrySource: 'SIMULATION' }
              : { ...loc, telemetrySource: 'SIMULATION' };
          }
          return loc;
        })
      );
    } else {
      manualBenchOptOutRef.current = false;
      benchLastAppliedRef.current = {};
      piLastAppliedRef.current = {};
    }
  };

  const handleSelectBenchTargetNode = (nodeKey: string) => {
    const normalized = nodeCodeToNodeKey(nodeKey);
    manualBenchOptOutRef.current = false;
    benchLastAppliedRef.current = {};
    setBenchTargetNodeKey(normalized);
    setBenchModeEnabled(true);
    const targetCode = nodeKeyToNodeCode(normalized);
    const match = locations.find((l) => l.nodeCode === targetCode);
    if (match) {
      handleSelectLocation(match.id);
    }
  };

  // Recalculate risks and blockages when thresholds change
  const handleSaveThresholds = (newThresholds: RiskThresholdConfig) => {
    setThresholds(newThresholds);
    setLocations((prev) =>
      prev.map((loc) => {
        const evalFlowSensor =
          loc.telemetrySource === 'PI_BENCH' && !loc.flowSensor.isDirectlyMeasured
            ? {
                ...loc.flowSensor,
                velocityMs: Math.max(newThresholds.flowVelocityMinThresholdMs, 0.3),
                direction:
                  loc.differentialLevelCm <= 0 ? ('REVERSED' as const) : ('DOWNSTREAM' as const),
                status:
                  loc.farmSideSensor.status === 'FAULT' || loc.downstreamSensor.status === 'FAULT'
                    ? ('FAULT' as const)
                    : ('OK' as const),
              }
            : loc.flowSensor;

        const evalResult = evaluateLocationRisk(
          loc.farmSideSensor,
          loc.downstreamSensor,
          evalFlowSensor,
          loc.rateOfRiseCmHr,
          loc.floatSwitch,
          loc.freeboardCm,
          newThresholds
        );
        const diag = diagnoseBlockage(
          loc.nodeCode,
          loc.localityName,
          loc.blockageDiagnosis.affectedSegment,
          loc.blockageDiagnosis.segmentInterval,
          loc.blockageDiagnosis.estimatedDistanceMeters,
          loc.farmSideSensor.levelCm ?? 0,
          loc.downstreamSensor.levelCm ?? 0,
          loc.differentialLevelCm,
          loc.flowSensor.velocityMs,
          loc.flowSensor.dischargeLs,
          loc.rateOfRiseCmHr,
          newThresholds
        );

        const shouldBeaconBeOn =
          evalResult.shouldActivateBeacon ||
          (loc.beaconState.isActive && (loc.beaconState.holdSecondsRemaining ?? 0) > 0);

        return {
          ...loc,
          riskLevel: evalResult.riskLevel,
          riskReason: evalResult.reason,
          blockageDiagnosis: diag,
          beaconState: {
            ...loc.beaconState,
            isActive: shouldBeaconBeOn,
            mode: shouldBeaconBeOn ? 'FLASHING_RED' : 'OFF',
            buzzerActive: evalResult.shouldActivateBeacon,
          },
        };
      })
    );
  };

  // ---------------- 7 DEMONSTRATION SCENARIOS ENGINE ----------------
  const handleTriggerScenario = (scenarioNumber: 1 | 2 | 3 | 4 | 5 | 6 | 7) => {
    demoTrendRef.current = {}; // scripted scenarios set their own rates
    const nowIso = new Date().toISOString();

    // 1. Heavy rainfall runoff surge
    if (scenarioNumber === 1) {
      setActiveScenarioName('Scenario 1: Heavy Rainfall Runoff Surge');

      setLocations((prev) =>
        prev.map((loc) => {
          if (loc.nodeCode === 'JN-007' || loc.nodeCode === 'JN-011') {
            const surgedFarm = Number(((loc.farmSideSensor.levelCm || 60) + 22.0).toFixed(1));
            const surgedDown = Number(((loc.downstreamSensor.levelCm || 50) + 12.0).toFixed(1));
            const diff = Number((surgedFarm - surgedDown).toFixed(1));
            const surgedRate = 8.5;
            const surgedVel = 0.88;
            const surgedDischarge = 880;

            const updatedFarm = { ...loc.farmSideSensor, levelCm: surgedFarm, lastReadingTime: nowIso };
            const updatedDown = { ...loc.downstreamSensor, levelCm: surgedDown, lastReadingTime: nowIso };
            const updatedFlow = {
              ...loc.flowSensor,
              velocityMs: surgedVel,
              dischargeLs: surgedDischarge,
              dischargeM3s: 0.88,
              direction: 'DOWNSTREAM' as const,
            };

            const evalRes = evaluateLocationRisk(
              updatedFarm,
              updatedDown,
              updatedFlow,
              surgedRate,
              loc.floatSwitch,
              loc.totalChannelDepthCm - surgedFarm,
              thresholds
            );

            return {
              ...loc,
              farmSideSensor: updatedFarm,
              downstreamSensor: updatedDown,
              flowSensor: updatedFlow,
              differentialLevelCm: diff,
              rateOfRiseCmHr: surgedRate,
              riskLevel: evalRes.riskLevel,
              riskReason: evalRes.reason,
              hydraulicState: 'RISING' as const,
              hydraulicReason: `Heavy monsoon downpour: runoff surging at +${surgedRate} cm/hr.`,
              lastUpdated: nowIso,
            };
          }
          return loc;
        })
      );

      const surgeAlert: AlertItem = {
        id: `ALT-SURGE-${Date.now().toString().slice(-4)}`,
        nodeCode: 'JN-007',
        locationId: 'LOC-JN-007',
        locationName: 'Basirhat Vegetable Belt Inflow V-02',
        localityName: 'Basirhat Basin / Ichhamati Belt',
        category: 'CRITICAL',
        severity: 'CRITICAL',
        triggerCondition: 'Cloudburst: Farm level surged +22.0cm, rate of rise 8.5 cm/hr, discharge 880 L/s',
        readings: { farmLevel: 111.5, downstreamLevel: 89.0, differential: 22.5, rateOfRise: 8.5, flowVelocityMs: 0.82, dischargeLs: 880 },
        timestamp: nowIso,
        recommendedAction: 'Hoist Regulator R-03 radial gates. Dig drainage trenches to protect pointed gourd and brinjal roots.',
        recommendedActionBengali: 'রেগুলেটর আর-০৩ এর গেট অবিলম্বে পুরোপুরি তুলুন। পটল ও বেগুনের গোড়ায় নিকাশী নালা কাটুন।',
        recommendedActionHindi: 'नियामक आर-03 के गेट खोलें। परवल और बैंगन की जड़ों को बचाने के लिए नालियां बनाएं।',
        acknowledged: false,
      };

      const surgeCommLog: CommunicationLogItem = {
        id: `LOG-SMS-${Date.now().toString().slice(-4)}`,
        recipientType: 'FARMER',
        recipientName: 'Khokan Mondal',
        phone: '+91-00000-00014',
        nodeCode: 'JN-007',
        localityName: 'Basirhat Basin / Ichhamati Belt',
        channel: 'SMS',
        language: 'bn',
        messageType: 'DANGER_ALERT',
        messageContent: 'জল-নিকাশ জরুরি অ্যালার্ট: বসিরহাটে জলস্তর আশঙ্কাজনকভাবে বাড়ছে (১১১.৫ সেমি)। পটল ও বেগুনের ড্রেন কাটুন।',
        status: isOfflineMode ? 'QUEUED_OFFLINE' : 'DELIVERED',
        retryCount: 0,
        timestamp: nowIso,
      };

      if (isOfflineMode) {
        setSyncQueue((q) => [surgeAlert, ...q]);
      } else {
        setAlerts((prev) => [surgeAlert, ...prev]);
      }
      setCommLogs((prev) => [surgeCommLog, ...prev]);
    }

    // 2. Downstream river surge & backflow
    else if (scenarioNumber === 2) {
      setActiveScenarioName('Scenario 2: Downstream Estuary River Surge (Backflow)');

      setLocations((prev) =>
        prev.map((loc) => {
          if (loc.nodeCode === 'JN-001') {
            const farmVal = 63.5;
            const downVal = 76.2;
            const diff = -12.7;
            const updatedFarm = { ...loc.farmSideSensor, levelCm: farmVal };
            const updatedDown = { ...loc.downstreamSensor, levelCm: downVal };
            const updatedFlow = {
              ...loc.flowSensor,
              velocityMs: -0.16,
              dischargeLs: -240,
              dischargeM3s: -0.24,
              direction: 'REVERSED' as const,
            };

            return {
              ...loc,
              farmSideSensor: updatedFarm,
              downstreamSensor: updatedDown,
              flowSensor: updatedFlow,
              differentialLevelCm: diff,
              riskLevel: 'DANGER' as const,
              riskReason: 'High tidal river swell: Downstream river exceeds farm culvert by 12.7cm. Reverse backflow pushing saline water inland.',
              hydraulicState: 'BACKFLOWING' as const,
              hydraulicReason: 'Downstream tidal level (76.2 cm) exceeds farm intake (63.5 cm). Reverse gradient (-0.16 m/s).',
              beaconState: {
                isActive: true,
                mode: 'FLASHING_RED' as const,
                buzzerActive: true,
                activatedAt: nowIso,
                holdSecondsRemaining: 0,
              },
              sluiceGateStatus: 'CLOSED' as const,
              lastUpdated: nowIso,
            };
          }
          return loc;
        })
      );

      const backflowAlert: AlertItem = {
        id: `ALT-BCK-${Date.now().toString().slice(-4)}`,
        nodeCode: 'JN-001',
        locationId: 'LOC-JN-001',
        locationName: 'Diamond Harbour Outfall Sluice Gate S-01',
        localityName: 'Diamond Harbour South Basin',
        category: 'DANGER',
        severity: 'CRITICAL',
        triggerCondition: 'Downstream tidal river (76.2cm) exceeds farm culvert (63.5cm) by 12.7cm. Reverse flow -0.16 m/s.',
        readings: { farmLevel: 63.5, downstreamLevel: 76.2, differential: -12.7, rateOfRise: 2.8, flowVelocityMs: -0.16, dischargeLs: -240 },
        timestamp: nowIso,
        recommendedAction: 'Drop farm inlet flap gate immediately. Start axial pump to arrest saline backflow into Sarisha vegetable collector.',
        recommendedActionBengali: 'অবিলম্বে ইনলেট ফ্ল্যাপ গেট বন্ধ করুন। নোনা জলের ব্যাকফ্লো আটকাতে পাম্প চালান।',
        recommendedActionHindi: 'तुरंत इनलेट फ्लैप गेट बंद करें। खारे पानी के बैकफ्लो को रोकने के लिए पंप चलाएं।',
        acknowledged: false,
      };

      if (isOfflineMode) {
        setSyncQueue((q) => [backflowAlert, ...q]);
      } else {
        setAlerts((prev) => [backflowAlert, ...prev]);
      }
    }

    // 3. Drainage blockage detection & localisation
    else if (scenarioNumber === 3) {
      setActiveScenarioName('Scenario 3: Silt & Water Hyacinth Blockage Detection');

      setLocations((prev) =>
        prev.map((loc) => {
          if (loc.nodeCode === 'JN-004') {
            const farmVal = 103.5;
            const downVal = 78.0;
            const diff = 25.5;

            const updatedFarm = { ...loc.farmSideSensor, levelCm: farmVal };
            const updatedDown = { ...loc.downstreamSensor, levelCm: downVal };
            const updatedFlow = {
              ...loc.flowSensor,
              velocityMs: 0.12,
              dischargeLs: 140,
              dischargeM3s: 0.14,
              direction: 'REDUCED' as const,
            };

            const diag = diagnoseBlockage(
              'JN-004',
              'Kakdwip Island North Polder',
              'Channel Segment B1 (Polder Collector to Sluice J-05)',
              'Between JN-004 and JN-005',
              260,
              farmVal,
              downVal,
              diff,
              0.12,
              140,
              4.8,
              thresholds
            );

            return {
              ...loc,
              farmSideSensor: updatedFarm,
              downstreamSensor: updatedDown,
              flowSensor: updatedFlow,
              differentialLevelCm: diff,
              rateOfRiseCmHr: 4.8,
              riskLevel: 'DANGER' as const,
              riskReason: 'Severe drainage blockage detected at 260m downstream. Differential head is +25.5cm while velocity is only 0.12 m/s.',
              hydraulicState: 'RISING' as const,
              hydraulicReason: 'Water pooling upstream (+4.8 cm/hr) behind dense water hyacinth and silt mound.',
              blockageDiagnosis: diag,
              beaconState: {
                isActive: true,
                mode: 'FLASHING_RED' as const,
                buzzerActive: true,
                activatedAt: nowIso,
              },
              sluiceGateStatus: 'CHOKED' as const,
              lastUpdated: nowIso,
            };
          }
          return loc;
        })
      );

      const woId = `WO-BLK-${Date.now().toString().slice(-4)}`;
      const newWo: WorkOrder = {
        id: woId,
        nodeCode: 'JN-004',
        nodeName: 'Kakdwip Polder Outfall Canal J-05',
        localityId: 'LOC-KKD-B',
        localityName: 'Kakdwip Island North Polder',
        segment: 'Channel Segment B1 (Polder Collector to Sluice J-05)',
        severity: 'SEVERE_BLOCKAGE',
        suspectedLocation: '260 meters downstream of JN-004 culvert',
        supportingEvidence: [
          'Differential head expanded to +25.5cm while velocity collapsed to 0.12 m/s.',
          'Water accumulating upstream at +4.8 cm/hr behind constriction.',
        ],
        assignedPersonnel: 'Panchayat Emergency Drain Clearance Team (Lead: Bikash Gayen)',
        status: 'IN_PROGRESS',
        createdAt: nowIso,
        notes: 'JCB mini-excavator and bamboo rake crew mobilized.',
      };

      setWorkOrders((prev) => [newWo, ...prev]);

      const blkAlert: AlertItem = {
        id: `ALT-BLK-${Date.now().toString().slice(-4)}`,
        nodeCode: 'JN-004',
        locationId: 'LOC-JN-004',
        locationName: 'Kakdwip Polder Outfall Canal J-05',
        localityName: 'Kakdwip Island North Polder',
        category: 'DANGER',
        severity: 'CRITICAL',
        triggerCondition: 'Multi-node blockage correlation: Head +25.5cm, velocity 0.12 m/s (92% confidence)',
        readings: { farmLevel: 103.5, downstreamLevel: 78.0, differential: 25.5, rateOfRise: 4.8, flowVelocityMs: 0.12, dischargeLs: 140 },
        timestamp: nowIso,
        recommendedAction: 'Dispatch mechanical excavator to dredge sediment hump at 260m mark. Work order dispatched.',
        recommendedActionBengali: 'JN-004 এর ২৬০ মিটার ভাটিতে জরুরি ড্রেজিং প্রয়োজন। ওয়ার্ক অর্ডার পাঠানো হয়েছে।',
        recommendedActionHindi: 'JN-004 के 260 मीटर नीचे गाद हटाने के लिए जेसीबी भेजें। वर्क ऑर्डर जारी किया गया।',
        acknowledged: false,
        workOrderId: woId,
      };

      if (isOfflineMode) {
        setSyncQueue((q) => [blkAlert, ...q]);
      } else {
        setAlerts((prev) => [blkAlert, ...prev]);
      }
    }

    // 4. Critical waterlogging & beacon escalation
    else if (scenarioNumber === 4) {
      setActiveScenarioName('Scenario 4: Critical Waterlogging & Beacon Escalation');

      setLocations((prev) =>
        prev.map((loc) => {
          if (loc.nodeCode === 'JN-007') {
            const updatedFarm = { ...loc.farmSideSensor, levelCm: 111.5 };
            const updatedDown = { ...loc.downstreamSensor, levelCm: 89.0 };

            return {
              ...loc,
              farmSideSensor: updatedFarm,
              downstreamSensor: updatedDown,
              floatSwitch: { status: 'TRIPPED' as const, lastTrippedAt: nowIso },
              riskLevel: 'CRITICAL' as const,
              riskReason: 'CRITICAL SUBMERGENCE ALERT! Float switch tripped and water level reached 111.5cm. Immediate root inundation underway.',
              beaconState: {
                isActive: true,
                mode: 'FLASHING_RED' as const,
                buzzerActive: true,
                activatedAt: nowIso,
                holdSecondsRemaining: 0,
              },
              lastUpdated: nowIso,
            };
          }
          return loc;
        })
      );

      const critComm: CommunicationLogItem = {
        id: `LOG-IVR-${Date.now().toString().slice(-4)}`,
        recipientType: 'PANCHAYAT',
        recipientName: 'Pradhan Tapan Kumar Das (Itinda GP)',
        phone: '+91-00000-00018',
        nodeCode: 'JN-007',
        localityName: 'Basirhat Basin / Ichhamati Belt',
        channel: 'IVR',
        language: 'bn',
        messageType: 'DANGER_ALERT',
        messageContent: 'জরুরি ভয়েস কল: বসিরহাট নোড JN-007 এ ফ্লোট সুইচ ট্রিপ করেছে! লাল বীকন চালু হয়েছে। স্লুইস আর-০৩ অবিলম্বে খুলুন।',
        status: isOfflineMode ? 'QUEUED_OFFLINE' : 'DELIVERED',
        retryCount: 0,
        timestamp: nowIso,
      };

      setCommLogs((prev) => [critComm, ...prev]);
    }

    // 5. Blockage clearance & mitigation hold countdown
    else if (scenarioNumber === 5) {
      setActiveScenarioName('Scenario 5: Obstacle Clearance & Mitigation Hold Countdown');

      // Clear blockage at JN-004 & backflow at JN-001
      setLocations((prev) =>
        prev.map((loc) => {
          if (loc.nodeCode === 'JN-004' || loc.nodeCode === 'JN-001') {
            const restoredFarm = 48.0;
            const restoredDown = 38.0;
            const restoredVel = 0.65;
            const restoredDischarge = 520;

            return {
              ...loc,
              farmSideSensor: { ...loc.farmSideSensor, levelCm: restoredFarm },
              downstreamSensor: { ...loc.downstreamSensor, levelCm: restoredDown },
              flowSensor: {
                ...loc.flowSensor,
                velocityMs: restoredVel,
                dischargeLs: restoredDischarge,
                dischargeM3s: 0.52,
                direction: 'DOWNSTREAM' as const,
              },
              differentialLevelCm: 10.0,
              rateOfRiseCmHr: -2.5, // Actively receding
              riskLevel: 'NORMAL' as const,
              riskReason: 'Blockage dredged and cleared. Outflow velocity restored to 0.65 m/s. Clearance hold timer running before beacon deactivation.',
              hydraulicState: 'RECEDING' as const,
              hydraulicReason: 'Water level receding at -2.5 cm/hr with positive discharge (0.65 m/s).',
              beaconState: {
                ...loc.beaconState,
                isActive: true, // Remains active during hold countdown!
                holdSecondsRemaining: 25,
              },
              blockageDiagnosis: {
                ...loc.blockageDiagnosis,
                confidenceScore: 0,
                severity: 'NORMAL' as const,
                isCleared: true,
                recommendedAction: 'Clearance verified. Nominal gravitational outflow restored.',
              },
              sluiceGateStatus: 'OPEN' as const,
              lastUpdated: nowIso,
            };
          }
          return loc;
        })
      );

      // Resolve open work orders for JN-004 and JN-001
      setWorkOrders((prev) =>
        prev.map((w) =>
          w.nodeCode === 'JN-004' || w.nodeCode === 'JN-001'
            ? { ...w, status: 'CLEARED' as const, resolvedAt: nowIso, notes: 'Excavator completed dredging. Flow restored.' }
            : w
        )
      );

      // Start hold timer countdown: 25 seconds
      if (holdCountdownRef.current) clearInterval(holdCountdownRef.current);
      let remainingSec = 25;

      holdCountdownRef.current = setInterval(() => {
        remainingSec -= 1;
        if (remainingSec <= 0) {
          if (holdCountdownRef.current) clearInterval(holdCountdownRef.current);

          // Shut off beacon & buzzer
          setLocations((prev) =>
            prev.map((loc) =>
              loc.nodeCode === 'JN-004' || loc.nodeCode === 'JN-001'
                ? {
                    ...loc,
                    beaconState: {
                      isActive: false,
                      mode: 'OFF' as const,
                      buzzerActive: false,
                      holdSecondsRemaining: 0,
                      lastMitigatedAt: new Date().toISOString(),
                    },
                  }
                : loc
            )
          );

          // Add mitigation notification
          const mitComm: CommunicationLogItem = {
            id: `LOG-MIT-${Date.now().toString().slice(-4)}`,
            recipientType: 'FARMER',
            recipientName: 'Dulal Samanta',
            phone: '+91-00000-00001',
            nodeCode: 'JN-004',
            localityName: 'Kakdwip Island North Polder',
            channel: 'SMS',
            language: 'bn',
            messageType: 'MITIGATION_NOTICE',
            messageContent: 'জল-নিকাশ নোটিশ: JN-004 এ নালা পরিষ্কার সম্পন্ন হয়েছে। জলস্তর স্বাভাবিক (৪৮ সেমি), সতর্কতা বীকন বন্ধ করা হলো।',
            status: 'DELIVERED',
            retryCount: 0,
            timestamp: new Date().toISOString(),
          };
          setCommLogs((prev) => [mitComm, ...prev]);
        } else {
          setLocations((prev) =>
            prev.map((loc) =>
              loc.nodeCode === 'JN-004' || loc.nodeCode === 'JN-001'
                ? {
                    ...loc,
                    beaconState: {
                      ...loc.beaconState,
                      holdSecondsRemaining: remainingSec,
                    },
                  }
                : loc
            )
          );
        }
      }, 1000);
    }

    // 6. Cellular gateway outage (offline store-and-forward)
    else if (scenarioNumber === 6) {
      setActiveScenarioName('Scenario 6: Cellular Gateway Outage (Offline Buffer)');
      setIsOfflineMode(true);

      setLocations((prev) =>
        prev.map((loc) => ({
          ...loc,
          gsmState: {
            ...loc.gsmState,
            status: 'QUEUED_OFFLINE' as const,
            signalDbm: -115,
            signalBars: 0,
            simStatus: 'ERROR' as const,
            queuedCount: 3,
          },
        }))
      );
    }

    // 7. Sensor failure & fail-safe handling
    else if (scenarioNumber === 7) {
      setActiveScenarioName('Scenario 7: Transducer Sensor Fault & Fail-Safe');

      setLocations((prev) =>
        prev.map((loc) => {
          if (loc.nodeCode === 'JN-005') {
            return {
              ...loc,
              farmSideSensor: {
                ...loc.farmSideSensor,
                levelCm: null,
                status: 'FAULT' as const,
                batteryPct: 12,
                signalDbm: -110,
              },
              riskLevel: 'SENSOR_FAULT' as const,
              riskReason: 'Ultrasonic echo lost / transducer disconnected. Strict safety rule: missing telemetry cannot verify drainage safety.',
              lastUpdated: nowIso,
            };
          }
          return loc;
        })
      );
    }
  };

  // Reset simulation to nominal baseline
  const handleResetSimulation = () => {
    if (holdCountdownRef.current) clearInterval(holdCountdownRef.current);
    setActiveScenarioName(null);
    simTicksRef.current = 0;
    alertsBaselinedRef.current = false;
    demoTrendRef.current = startingTrends();
    benchLastAppliedRef.current = {};
    piLastAppliedRef.current = {};
    setToasts([]);
    setLocations(buildStartingLocations(INITIAL_LOCATIONS));
    setAlerts(INITIAL_ALERTS);
    setWorkOrders(INITIAL_WORK_ORDERS);
    setCommLogs(INITIAL_COMM_LOGS);
    setFarmers(REGISTERED_FARMERS);
    setPlots(AGRICULTURAL_PLOTS);
    setIsOfflineMode(false);
    setSyncQueue([]);
  };

  // Toggle offline mode (Store-and-forward sync)
  const handleToggleOfflineMode = () => {
    if (isOfflineMode) {
      // Reconnected! Flush queued alerts and notifications
      if (syncQueue.length > 0) {
        setAlerts((prev) => [...syncQueue, ...prev]);
        setSyncQueue([]);
      }
      setCommLogs((prev) =>
        prev.map((log) =>
          log.status === 'QUEUED_OFFLINE' ? { ...log, status: 'DELIVERED' as const } : log
        )
      );
      setLocations((prev) =>
        prev.map((loc) => ({
          ...loc,
          gsmState: {
            ...loc.gsmState,
            status: 'ONLINE' as const,
            signalDbm: -65,
            signalBars: 4,
            simStatus: 'INSERTED_ACTIVE' as const,
            queuedCount: 0,
          },
        }))
      );
      setIsOfflineMode(false);
    } else {
      setIsOfflineMode(true);
      setLocations((prev) =>
        prev.map((loc) => ({
          ...loc,
          gsmState: {
            ...loc.gsmState,
            status: 'QUEUED_OFFLINE' as const,
            signalBars: 0,
          },
        }))
      );
    }
  };

  // Toggle beacon manually on any node
  const handleToggleBeacon = (locationId: string) => {
    setLocations((prev) =>
      prev.map((loc) => {
        if (loc.id === locationId) {
          const nextActive = !loc.beaconState.isActive;
          return {
            ...loc,
            beaconState: {
              isActive: nextActive,
              mode: nextActive ? ('FLASHING_RED' as const) : ('OFF' as const),
              buzzerActive: nextActive,
              activatedAt: nextActive ? new Date().toISOString() : undefined,
              holdSecondsRemaining: 0,
            },
          };
        }
        return loc;
      })
    );
  };

  // Acknowledge alert
  const handleAcknowledgeAlert = (alertId: string, operatorName?: string, notes?: string) => {
    setAlerts((prev) =>
      prev.map((a) =>
        a.id === alertId
          ? {
              ...a,
              acknowledged: true,
              acknowledgedAt: new Date().toISOString(),
              acknowledgedBy: operatorName || 'Gram Panchayat Pradhan',
              notes: notes || 'Verified on site. Sluice inspected.',
            }
          : a
      )
    );
  };

  // Work order handlers
  const handleCreateWorkOrder = (wo: WorkOrder) => {
    setWorkOrders((prev) => [wo, ...prev]);
  };

  const handleResolveWorkOrder = (woId: string, notes?: string) => {
    setWorkOrders((prev) =>
      prev.map((w) =>
        w.id === woId
          ? {
              ...w,
              status: 'CLEARED' as const,
              resolvedAt: new Date().toISOString(),
              notes: notes || 'Obstruction dredged. Sluice clearance confirmed.',
            }
          : w
      )
    );
  };

  const handleResendNotification = (logId: string) => {
    setCommLogs((prev) =>
      prev.map((l) =>
        l.id === logId
          ? {
              ...l,
              status: 'DELIVERED' as const,
              retryCount: l.retryCount + 1,
              timestamp: new Date().toISOString(),
            }
          : l
      )
    );
  };

  // Farmer registration handlers
  const handleAddFarmer = (f: FarmerRecord) => {
    setFarmers((prev) => [f, ...prev]);
  };

  const handleUpdateFarmer = (f: FarmerRecord) => {
    setFarmers((prev) => prev.map((item) => (item.id === f.id ? f : item)));
  };

  const handleDispatchTestAlert = (f: FarmerRecord, channel: 'SMS' | 'IVR') => {
    const newLog: CommunicationLogItem = {
      id: `LOG-${channel}-${Date.now().toString().slice(-4)}`,
      recipientType: 'FARMER',
      recipientName: f.name,
      phone: f.phone,
      nodeCode: f.plotIds[0] || 'JN-001',
      localityName: f.localityName,
      channel,
      language: f.language,
      messageType: 'WARNING_ALERT',
      messageContent: `Test ${channel} alert sent to farmer ${f.name} for crop ${f.primaryCrop}.`,
      status: isOfflineMode ? 'QUEUED_OFFLINE' : 'DELIVERED',
      retryCount: 0,
      timestamp: new Date().toISOString(),
    };
    setCommLogs((prev) => [newLog, ...prev]);
  };

  const currentArea = areas.find((a) => a.id === selectedAreaId) || areas[0];
  const currentLocation = locations.find((l) => l.id === selectedLocationId) || locations[0];
  const currentRecommendation = recommendations.find((r) => r.areaId === currentArea.id);
  const currentIncidents = incidents.filter((i) => i.areaId === currentArea.id);

  const unreadAlertsCount = alerts.filter((a) => !a.acknowledged).length;
  const activeCriticalAlerts = alerts.filter(
    (a) => a.severity === 'CRITICAL' || a.category === 'DANGER' || a.category === 'CRITICAL'
  );

  const currentGeohash = encodeGeohash(
    currentLocation.coordinates.lat,
    currentLocation.coordinates.lng,
    7
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans">
      {/* 1. Global Role Selector Switcher */}
      <RoleSelector
        currentRole={role}
        onRoleChange={setRole}
        language={language}
      />

      {/* 2. Top Application Header */}
      <Header
        language={language}
        onLanguageChange={setLanguage}
        currentRole={role}
        currentGeohash={currentGeohash}
        onNavigateToCalamity={() => {
          if (role === 'officer') {
            setOfficerTab('calamity');
          } else {
            setFarmerTab('calamity');
          }
        }}
        isSimulating={isSimulating}
        onToggleSimulation={() => setIsSimulating(!isSimulating)}
        simulationSpeed={simulationSpeed}
        onSpeedChange={setSimulationSpeed}
        onTriggerStorm={() => handleTriggerScenario(1)}
        onTriggerBackflow={() => handleTriggerScenario(2)}
        onResetSimulation={handleResetSimulation}
        isOfflineMode={isOfflineMode}
        onToggleOfflineMode={handleToggleOfflineMode}
        pendingSyncCount={syncQueue.length}
        onOpenThresholdModal={() => setIsThresholdModalOpen(true)}
        benchModeEnabled={benchModeEnabled}
        onToggleBenchMode={handleToggleBenchMode}
        benchTargetNodeKey={benchTargetNodeKey}
        onSelectBenchTargetNode={handleSelectBenchTargetNode}
        benchStatus={benchTelemetryState?.nodes?.[benchTargetNodeKey] ?? null}
        benchAnyConnected={Boolean(benchTelemetryState?.anyConnected)}
      />

      {/* 3. Role-Based Navigation */}
      {role === 'farmer' ? (
        <FarmerNavigation
          activeTab={farmerTab}
          onTabChange={setFarmerTab}
          language={language}
          unreadAlertCount={unreadAlertsCount}
        />
      ) : (
        <Navigation
          activeTab={officerTab}
          onTabChange={setOfficerTab}
          language={language}
          unreadAlertCount={unreadAlertsCount}
          onSearchNodeKey={(key) => {
            setOfficerInitialKeySearch(key);
            setOfficerTab('maps');
          }}
        />
      )}

      {/* 4. Main Body Content */}
      <main className="mx-auto max-w-7xl px-3 sm:px-6 py-4 flex-1 w-full">
        {/* System & Critical Advisories Banner (Panchayat Officer mode) */}
        {role === 'officer' && (
          <SystemBanner
            language={language}
            activeCriticalAlerts={activeCriticalAlerts}
            isOfflineMode={isOfflineMode}
            pendingSyncCount={syncQueue.length}
            onSelectAlertLocation={(locId) => {
              handleSelectLocation(locId);
              setOfficerTab('monitoring');
            }}
            onSyncNow={handleToggleOfflineMode}
          />
        )}

        {/* ----------------- FARMER INTERFACE VIEWS ----------------- */}
        {role === 'farmer' && (
          <>
            {farmerTab === 'home' && (
              <FarmerHomeView
                areas={areas}
                selectedAreaId={currentArea.id}
                onSelectArea={handleSelectArea}
                location={currentLocation}
                alerts={alerts}
                crops={crops}
                plots={plots}
                recommendation={currentRecommendation}
                recentIncidents={currentIncidents}
                language={language}
                onNavigateTab={setFarmerTab}
                thresholds={thresholds}
                onLanguageChange={setLanguage}
                onSwitchToOfficer={() => setRole('officer')}
              />
            )}

            {farmerTab === 'monitoring' && (
              <LiveMonitoringView
                locations={[currentLocation]}
                selectedLocationId={currentLocation.id}
                onSelectLocation={handleSelectLocation}
                language={language}
                isSimulating={isSimulating}
                onToggleSimulation={() => setIsSimulating(!isSimulating)}
                onTriggerStorm={() => handleTriggerScenario(1)}
                onTriggerBackflow={() => handleTriggerScenario(2)}
                thresholds={thresholds}
                piReading={piTelemetry[currentLocation.nodeCode]}
                piTelemetryAvailable={piTelemetryAvailable}
                benchModeEnabled={benchModeEnabled}
                benchTargetNodeKey={benchTargetNodeKey}
                benchStatus={
                  benchTelemetryState?.nodes?.[nodeCodeToNodeKey(currentLocation.nodeCode)] ?? null
                }
                farmerMode
              />
            )}

            {farmerTab === 'field' && (
              <FarmerFieldStatusView
                area={currentArea}
                location={currentLocation}
                crops={crops}
                language={language}
              />
            )}

            {farmerTab === 'alerts' && (
              <FarmerAlertsView
                area={currentArea}
                alerts={alerts}
                language={language}
              />
            )}

            {farmerTab === 'recommendations' && (
              <FarmerRecommendationsView
                area={currentArea}
                recommendations={recommendations}
                crops={crops}
                language={language}
              />
            )}

            {farmerTab === 'map' && (
              <FarmerLocalMapView
                areas={areas}
                selectedAreaId={currentArea.id}
                onSelectArea={handleSelectArea}
                location={currentLocation}
                locations={locations}
                language={language}
              />
            )}

            {farmerTab === 'settings' && (
              <FarmerSettingsView
                language={language}
                onLanguageChange={setLanguage}
              />
            )}

            {farmerTab === 'calamity' && (
              <CalamityForecastView
                locations={locations}
                areas={areas}
                incidents={incidents}
                events={events}
                selectedLocationId={selectedLocationId}
                selectedAreaId={selectedAreaId}
                onSelectLocation={handleSelectLocation}
                onSelectArea={handleSelectArea}
                language={language}
              />
            )}
          </>
        )}

        {/* ----------------- PANCHAYAT OFFICER INTERFACE VIEWS ----------------- */}
        {role === 'officer' && (
          <>
            {officerTab === 'overview' && (
              <OverviewView
                locations={locations}
                alerts={alerts}
                workOrders={workOrders}
                commLogs={commLogs}
                selectedLocationId={selectedLocationId}
                onSelectLocation={handleSelectLocation}
                onNavigateToTab={setOfficerTab}
                language={language}
                onAcknowledgeAlert={handleAcknowledgeAlert}
                onTriggerScenario={handleTriggerScenario}
                isSimulating={isSimulating}
                onToggleSimulation={() => setIsSimulating(!isSimulating)}
                simulationSpeed={simulationSpeed}
                onSpeedChange={setSimulationSpeed}
                onResetSimulation={handleResetSimulation}
                isOfflineMode={isOfflineMode}
                activeScenarioName={activeScenarioName}
                thresholds={thresholds}
                benchModeEnabled={benchModeEnabled}
                onToggleBenchMode={handleToggleBenchMode}
                benchTargetNodeKey={benchTargetNodeKey}
                onSelectBenchTargetNode={handleSelectBenchTargetNode}
                benchStatus={benchTelemetryState?.nodes?.[benchTargetNodeKey] ?? null}
              />
            )}

            {officerTab === 'monitoring' && (
              <LiveMonitoringView
                locations={locations}
                selectedLocationId={selectedLocationId}
                onSelectLocation={handleSelectLocation}
                language={language}
                isSimulating={isSimulating}
                onToggleSimulation={() => setIsSimulating(!isSimulating)}
                onTriggerStorm={() => handleTriggerScenario(1)}
                onTriggerBackflow={() => handleTriggerScenario(2)}
                onOpenThresholdModal={() => setIsThresholdModalOpen(true)}
                onToggleBeacon={handleToggleBeacon}
                thresholds={thresholds}
                piReading={piTelemetry[currentLocation.nodeCode]}
                piTelemetryAvailable={piTelemetryAvailable}
                benchModeEnabled={benchModeEnabled}
                benchTargetNodeKey={benchTargetNodeKey}
                benchStatus={
                  benchTelemetryState?.nodes?.[nodeCodeToNodeKey(currentLocation.nodeCode)] ?? null
                }
                onToggleBenchForNode={(nodeKey) => {
                  const currentTarget = nodeCodeToNodeKey(nodeKey);
                  if (benchModeEnabled && currentTarget === benchTargetNodeKey) {
                    handleToggleBenchMode(false);
                  } else {
                    handleSelectBenchTargetNode(currentTarget);
                  }
                }}
              />
            )}

            {officerTab === 'gis' && (
              <GisDrainageMapView
                locations={locations}
                areas={areas}
                selectedAreaId={selectedAreaId}
                onSelectArea={handleSelectArea}
                selectedLocationId={selectedLocationId}
                onSelectLocation={handleSelectLocation}
                incidents={incidents}
                events={events}
                recommendations={recommendations}
                language={language}
                onNavigateToMonitoring={(locId) => {
                  handleSelectLocation(locId);
                  setOfficerTab('monitoring');
                }}
                onNavigateToAlerts={(locId) => {
                  handleSelectLocation(locId);
                  setOfficerTab('alerts');
                }}
                onToggleBeacon={handleToggleBeacon}
                onOpenGoogleMaps={() => setOfficerTab('maps')}
              />
            )}

            {officerTab === 'maps' && (
              <LeafletLiveView
                locations={locations}
                areas={areas}
                selectedLocationId={selectedLocationId}
                onSelectLocation={handleSelectLocation}
                language={language}
                initialKeySearch={officerInitialKeySearch}
              />
            )}

            {officerTab === 'alerts' && (
              <AlertCenterView
                alerts={alerts}
                workOrders={workOrders}
                commLogs={commLogs}
                language={language}
                onAcknowledgeAlert={handleAcknowledgeAlert}
                onSelectLocation={handleSelectLocation}
                onNavigateToMonitoring={(locId) => {
                  handleSelectLocation(locId);
                  setOfficerTab('monitoring');
                }}
                onCreateWorkOrder={handleCreateWorkOrder}
                onResolveWorkOrder={handleResolveWorkOrder}
                onResendNotification={handleResendNotification}
              />
            )}

            {officerTab === 'crops' && (
              <CropVulnerabilityView
                locations={locations}
                language={language}
                onSelectLocation={handleSelectLocation}
                onNavigateToMonitoring={(locId) => {
                  handleSelectLocation(locId);
                  setOfficerTab('monitoring');
                }}
              />
            )}

            {officerTab === 'farmers' && (
              <FarmersDirectoryView
                farmers={farmers}
                plots={plots}
                areas={areas}
                language={language}
                onAddFarmer={handleAddFarmer}
                onUpdateFarmer={handleUpdateFarmer}
                onDispatchTestAlert={handleDispatchTestAlert}
              />
            )}

            {officerTab === 'reports' && (
              <ReportsHistoryView
                locations={locations}
                alerts={alerts}
                language={language}
              />
            )}

            {officerTab === 'calamity' && (
              <CalamityForecastView
                locations={locations}
                areas={areas}
                incidents={incidents}
                events={events}
                selectedLocationId={selectedLocationId}
                selectedAreaId={selectedAreaId}
                onSelectLocation={handleSelectLocation}
                onSelectArea={handleSelectArea}
                language={language}
              />
            )}
          </>
        )}
      </main>

      {/* Presenter panel (demo only) and live alert pop-ups for the officer */}
      {demoMode && (
        <PresenterPanel
          areaName={currentArea.name}
          role={role}
          onRoleChange={setRole}
          onPreset={handleDemoPreset}
          onReset={handleResetSimulation}
          onClose={() => setDemoMode(false)}
        />
      )}
      {role === 'officer' && (
        <AlertToasts
          toasts={toasts}
          onOpen={() => setOfficerTab('alerts')}
          onDismiss={(id) => setToasts((t) => t.filter((x) => x.id !== id))}
        />
      )}

      {/* Threshold Configuration Drawer */}
      <ThresholdSettingsModal
        isOpen={isThresholdModalOpen}
        onClose={() => setIsThresholdModalOpen(false)}
        thresholds={thresholds}
        onSave={handleSaveThresholds}
        language={language}
      />

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white py-4 mt-8">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <span className="font-mono font-bold text-slate-800">JAL-NIKAAS</span>
            <span>•</span>
            <span>Agro-Drain Intelligence Platform (Eastern India)</span>
          </div>
          <div className="flex items-center gap-4 text-[11px]">
            <span>Active Role: {role === 'farmer' ? '🌾 Farmer Portal' : '🏛️ Panchayat Officer Dashboard'}</span>
            <span>•</span>
            <span className="font-medium text-slate-400">12 Nodes • 4 Localities • Radar &amp; Ultrasonic Telemetry</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
