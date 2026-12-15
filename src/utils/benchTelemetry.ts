/**
 * Jal-Nikaas: Live Raspberry Pi Bench Telemetry Adapter
 *
 * Maps incoming bench hardware payloads (/api/telemetry/bench and /api/telemetry)
 * onto a LocationData record using riskEngine.ts helpers without fabricating
 * unmeasured flow/radar velocities, capacity estimates, or 72-hour history points.
 */

import {
  BenchTelemetryReading,
  FlowSensorData,
  LocationData,
  PiTelemetryReading,
  RiskThresholdConfig,
} from '../types';
import {
  DEFAULT_THRESHOLDS,
  checkMitigationEligibility,
  classifyHydraulicState,
  computeDifferential,
  diagnoseBlockage,
  evaluateLocationRisk,
} from './riskEngine';

export const BENCH_NODE_KEYS = [
  'N1',
  'N2',
  'N3',
  'N4',
  'N5',
  'N6',
  'N7',
  'N8',
  'N9',
  'N10',
  'N11',
  'N12',
] as const;

export function nodeKeyToNodeCode(nodeKey: string): string {
  const normalized = nodeKey.trim().toUpperCase();
  if (/^JN-\d{3}$/.test(normalized)) return normalized;
  const match = /^N(\d{1,2})$/.exec(normalized);
  if (!match) return 'JN-001';
  const num = Number(match[1]);
  return `JN-${String(num).padStart(3, '0')}`;
}

export function nodeCodeToNodeKey(nodeCode: string): string {
  const normalized = nodeCode.trim().toUpperCase();
  if (/^N\d{1,2}$/.test(normalized)) return normalized;
  const match = /^JN-(\d{3})$/.exec(normalized);
  if (!match) return 'N1';
  return `N${Number(match[1])}`;
}

function isValidPhysicalLevel(val: number | null | undefined): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= 450;
}

function getBenchBoxStatus(
  level: number | null,
  redBelow: number,
  greenMin: number,
  greenMax: number
): string {
  if (level === null) return 'FAULT';
  if (level < redBelow) return `RED_ALERT (<${redBelow} cm)`;
  if (level > greenMin && level <= greenMax) {
    return `GREEN_ALERT (${greenMin}-${greenMax} cm)`;
  }
  return 'NO_ALERT_BAND';
}

/**
 * Applies a live Raspberry Pi bench reading (/api/telemetry/bench) to a LocationData
 * object using the deterministic riskEngine.ts pipeline.
 */
export function applyBenchTelemetryToLocation(
  loc: LocationData,
  reading: BenchTelemetryReading,
  thresholds: RiskThresholdConfig = DEFAULT_THRESHOLDS
): LocationData {
  const readingTimestamp = reading.timestamp || new Date().toISOString();
  const explicitFault = Boolean(reading.sensorFault);

  const rawFarm = reading.farmLevelCm;
  const rawDown = reading.downstreamLevelCm;

  const farmValid = isValidPhysicalLevel(rawFarm);
  const downValid = isValidPhysicalLevel(rawDown);

  const farmLevelNumber =
    typeof rawFarm === 'number' && Number.isFinite(rawFarm) ? Number(rawFarm.toFixed(2)) : null;
  const downLevelNumber =
    typeof rawDown === 'number' && Number.isFinite(rawDown) ? Number(rawDown.toFixed(2)) : null;

  const updatedFarmSensor = {
    ...loc.farmSideSensor,
    levelCm: farmLevelNumber,
    status:
      farmLevelNumber === null || !isValidPhysicalLevel(farmLevelNumber)
        ? ('FAULT' as const)
        : ('OK' as const),
    lastReadingTime: readingTimestamp,
  };

  const updatedDownstreamSensor = {
    ...loc.downstreamSensor,
    levelCm: downLevelNumber,
    status:
      downLevelNumber === null || !isValidPhysicalLevel(downLevelNumber)
        ? ('FAULT' as const)
        : ('OK' as const),
    lastReadingTime: readingTimestamp,
  };

  const differential = computeDifferential(
    updatedFarmSensor.levelCm,
    updatedDownstreamSensor.levelCm
  );

  // The two-box Raspberry Pi bench rig does NOT have a 24GHz radar / open-channel flow sensor.
  // Only populate measured velocity if a caller explicitly supplies reading.velocityMs.
  const hasDirectFlow =
    typeof reading.velocityMs === 'number' && Number.isFinite(reading.velocityMs);

  let updatedFlowSensor: FlowSensorData;
  let evalFlowSensor: FlowSensorData;

  if (hasDirectFlow) {
    const vel = Number(reading.velocityMs!.toFixed(2));
    const direction =
      vel < 0 || (differential !== null && differential <= 0 && vel <= 0)
        ? ('REVERSED' as const)
        : vel < thresholds.flowVelocityMinThresholdMs
        ? ('REDUCED' as const)
        : ('DOWNSTREAM' as const);
    const dischargeLs = Math.round(vel * 1000);
    updatedFlowSensor = {
      ...loc.flowSensor,
      velocityMs: vel,
      dischargeLs,
      dischargeM3s: Number((dischargeLs / 1000).toFixed(2)),
      direction,
      isDirectlyMeasured: true,
      status: explicitFault ? ('FAULT' as const) : ('OK' as const),
    };
    evalFlowSensor = updatedFlowSensor;
  } else {
    updatedFlowSensor = {
      ...loc.flowSensor,
      velocityMs: 0,
      dischargeLs: 0,
      dischargeM3s: 0,
      direction: 'UNKNOWN',
      rateOfChangeVelocity: 0,
      isDirectlyMeasured: false,
      sensorTechnology: 'Not equipped on 2-box Pi bench rig',
      status: 'FAULT',
    };
    // Virtual evaluation flow state derived purely from two-sensor head direction so
    // evaluateLocationRisk does not misclassify a 2-sensor rig as a missing radar fault
    // or trigger velocity-based blockage rules when no velocity sensor exists.
    evalFlowSensor = {
      ...loc.flowSensor,
      velocityMs: Math.max(thresholds.flowVelocityMinThresholdMs, 0.3),
      dischargeLs: 0,
      dischargeM3s: 0,
      direction:
        differential !== null && differential <= 0
          ? ('REVERSED' as const)
          : ('DOWNSTREAM' as const),
      isDirectlyMeasured: false,
      sensorTechnology: 'Not equipped on 2-box Pi bench rig',
      status: explicitFault ? ('FAULT' as const) : ('OK' as const),
    };
  }

  const updatedFloatSwitch = reading.floatTripped
    ? {
        status: 'TRIPPED' as const,
        lastTrippedAt: readingTimestamp,
      }
    : {
        status: 'NORMAL' as const,
      };

  const freeboardCm =
    typeof reading.freeboardCm === 'number' && Number.isFinite(reading.freeboardCm)
      ? Math.max(0, Number(reading.freeboardCm.toFixed(1)))
      : loc.freeboardCm;

  // Rate of rise is only treated as active when genuinely supplied or computed from real timestamps
  const rateOfRiseFromHardware =
    reading.rateOfRiseFromHardware !== undefined
      ? Boolean(reading.rateOfRiseFromHardware)
      : typeof reading.rateOfRiseCmHr === 'number' && Number.isFinite(reading.rateOfRiseCmHr);

  const rateOfRiseCmHr =
    rateOfRiseFromHardware &&
    typeof reading.rateOfRiseCmHr === 'number' &&
    Number.isFinite(reading.rateOfRiseCmHr)
      ? Number(reading.rateOfRiseCmHr.toFixed(2))
      : 0;

  // Run riskEngine.ts evaluation pipeline
  const evalResult = evaluateLocationRisk(
    updatedFarmSensor,
    updatedDownstreamSensor,
    evalFlowSensor,
    rateOfRiseCmHr,
    updatedFloatSwitch,
    freeboardCm,
    thresholds
  );

  const boxAStatus = reading.boxAStatus || getBenchBoxStatus(farmLevelNumber, 3.0, 3.0, 4.5);
  const boxBStatus = reading.boxBStatus || getBenchBoxStatus(downLevelNumber, 4.5, 3.0, 7.0);
  const hasRedAlert =
    boxAStatus.startsWith('RED_ALERT') || boxBStatus.startsWith('RED_ALERT');
  const hasGreenAlert =
    boxAStatus.startsWith('GREEN_ALERT') || boxBStatus.startsWith('GREEN_ALERT');
  const greenLedOn =
    typeof reading.greenLedOn === 'boolean'
      ? reading.greenLedOn
      : !hasRedAlert && hasGreenAlert;
  const redLedOn =
    typeof reading.redLedOn === 'boolean' ? reading.redLedOn : hasRedAlert;
  const buzzerOn =
    typeof reading.buzzerOn === 'boolean' ? reading.buzzerOn : hasRedAlert;
  const junctionDetail =
    reading.junctionDetail ||
    (farmLevelNumber === null || downLevelNumber === null
      ? `Box A (Farm Side): ${farmLevelNumber ?? 'FAULT'} cm [${boxAStatus}] | Box B (Canal): ${downLevelNumber ?? 'FAULT'} cm [${boxBStatus}] | Junction comparison unavailable because a sensor reading is missing.`
      : `Box A (Farm Side): ${farmLevelNumber} cm [${boxAStatus}] | Box B (Canal): ${downLevelNumber} cm [${boxBStatus}] | ${
          downLevelNumber > farmLevelNumber
            ? `Canal (Box B) is higher than Farm (Box A) by ${Number((downLevelNumber - farmLevelNumber).toFixed(2))} cm (potential backflow).`
            : farmLevelNumber > downLevelNumber
            ? `Farm (Box A) is higher than Canal (Box B) by ${Number((farmLevelNumber - downLevelNumber).toFixed(2))} cm.`
            : `Farm (Box A) and Canal (Box B) are equal at ${farmLevelNumber} cm.`
        }`);

  let riskReason = evalResult.reason;
  if (evalResult.riskLevel === 'SENSOR_FAULT' && reading.faultReason) {
    riskReason = `${evalResult.reason} (${reading.faultReason})`;
  } else if (!hasDirectFlow && evalResult.riskLevel === 'NORMAL' && farmValid && downValid) {
    riskReason = `Box A (Farm Side) level (${farmLevelNumber} cm) is +${differential} cm above Box B (Canal) (${downLevelNumber} cm). Normal gravity drainage condition.`;
  } else if (!hasDirectFlow && evalResult.riskLevel === 'DANGER' && differential !== null && differential <= 0) {
    riskReason = `Box B (Canal) level (${downLevelNumber} cm) meets or exceeds Box A (Farm Side) (${farmLevelNumber} cm) by ${Math.abs(differential)} cm. Backflow risk through connecting sluice tube.`;
  }

  const hydraulicResult =
    farmValid && downValid
      ? classifyHydraulicState(
          farmLevelNumber!,
          downLevelNumber!,
          rateOfRiseCmHr,
          evalFlowSensor.velocityMs,
          evalFlowSensor.direction,
          freeboardCm
        )
      : {
          hydraulicState: loc.hydraulicState,
          hydraulicReason:
            reading.faultReason ||
            'Live Pi bench sensor fault or out-of-range reading; hydraulic state unverified.',
        };

  let hydraulicReason = hydraulicResult.hydraulicReason;
  if (!hasDirectFlow && farmValid && downValid && differential !== null) {
    if (hydraulicResult.hydraulicState === 'BACKFLOWING') {
      hydraulicReason = `Box B (Canal: ${downLevelNumber} cm) ≥ Box A (Farm Side: ${farmLevelNumber} cm). Backflow gradient (${differential} cm).`;
    } else if (hydraulicResult.hydraulicState === 'STEADY') {
      hydraulicReason = `Box A (Farm Side: ${farmLevelNumber} cm) > Box B (Canal: ${downLevelNumber} cm) by +${differential} cm; gravity drainage condition.`;
    }
  }

  const diag =
    hasDirectFlow && farmValid && downValid && differential !== null
      ? diagnoseBlockage(
          loc.nodeCode,
          loc.localityName,
          loc.blockageDiagnosis.affectedSegment,
          loc.blockageDiagnosis.segmentInterval,
          loc.blockageDiagnosis.estimatedDistanceMeters,
          farmLevelNumber!,
          downLevelNumber!,
          differential,
          updatedFlowSensor.velocityMs,
          updatedFlowSensor.dischargeLs,
          rateOfRiseCmHr,
          thresholds
        )
      : loc.blockageDiagnosis;

  const mitigationMet =
    farmValid && differential !== null
      ? checkMitigationEligibility(
          farmLevelNumber!,
          differential,
          evalFlowSensor.velocityMs,
          rateOfRiseCmHr,
          thresholds
        )
      : false;

  const shouldBeaconBeOn =
    hasDirectFlow &&
    evalResult.riskLevel !== 'SENSOR_FAULT' &&
    (evalResult.shouldActivateBeacon ||
      (loc.beaconState.isActive &&
        ((loc.beaconState.holdSecondsRemaining ?? 0) > 0 || !mitigationMet)));

  const channelCapacityPct = loc.channelCapacityPct;

  const farmDistRaw =
    typeof reading.farmDistanceCm === 'number' && Number.isFinite(reading.farmDistanceCm)
      ? Number(reading.farmDistanceCm.toFixed(1))
      : null;
  const downDistRaw =
    typeof reading.downstreamDistanceCm === 'number' && Number.isFinite(reading.downstreamDistanceCm)
      ? Number(reading.downstreamDistanceCm.toFixed(1))
      : null;

  const rawSensorDistanceCm =
    farmDistRaw !== null
      ? farmDistRaw
      : loc.rawSensorDistanceCm;

  const sluiceGateStatus =
    differential !== null && differential <= 0
      ? ('CLOSED' as const)
      : ('OPEN' as const);

  const benchRiskLevel =
    explicitFault || !farmValid || !downValid
      ? 'SENSOR_FAULT'
      : redLedOn
      ? 'DANGER'
      : 'NORMAL';

  return {
    ...loc,
    telemetrySource: 'PI_BENCH',
    rawSensorDistanceCm,
    benchRawDistancesCm: {
      farmCm: farmDistRaw,
      downstreamCm: downDistRaw,
    },
    benchHardwareState: {
      greenLedOn,
      redLedOn,
      buzzerOn,
      rateOfRiseFromHardware,
    },
    benchJunctionStatus: {
      boxAStatus,
      boxBStatus,
      junctionDetail,
    },
    freeboardCm,
    channelCapacityPct,
    farmSideSensor: updatedFarmSensor,
    downstreamSensor: updatedDownstreamSensor,
    flowSensor: updatedFlowSensor,
    floatSwitch: updatedFloatSwitch,
    differentialLevelCm: differential ?? 0,
    rateOfRiseCmHr,
    riskLevel: hasDirectFlow ? evalResult.riskLevel : benchRiskLevel,
    riskReason: hasDirectFlow
      ? riskReason
      : explicitFault && reading.faultReason
      ? `${junctionDetail} (${reading.faultReason})`
      : junctionDetail,
    hydraulicState: hydraulicResult.hydraulicState,
    hydraulicReason,
    blockageDiagnosis: diag,
    sluiceGateStatus,
    beaconState: {
      ...loc.beaconState,
      isActive: hasDirectFlow ? shouldBeaconBeOn : buzzerOn,
      mode: (hasDirectFlow ? shouldBeaconBeOn : buzzerOn) ? 'FLASHING_RED' : 'OFF',
      buzzerActive: buzzerOn,
      activatedAt:
        (hasDirectFlow ? shouldBeaconBeOn : buzzerOn)
          ? loc.beaconState.activatedAt || readingTimestamp
          : undefined,
      lastMitigatedAt:
        !(hasDirectFlow ? shouldBeaconBeOn : buzzerOn) && loc.beaconState.isActive
          ? readingTimestamp
          : loc.beaconState.lastMitigatedAt,
    },
    lastUpdated: reading.receivedAt || readingTimestamp,
    // Keep historical array untouched rather than appending bench samples into the 72h simulated curve.
    history: loc.history,
  };
}

/**
 * Adapts a PiTelemetryReading (from GET /api/telemetry via raspberry_pi/website_telemetry.py)
 * through the unified bench telemetry model so both Pi pipelines drive identical strict UI state.
 */
export function applyPiTelemetryToLocation(
  loc: LocationData,
  piReading: PiTelemetryReading,
  thresholds: RiskThresholdConfig = DEFAULT_THRESHOLDS
): LocationData {
  const rateCmHr = Number((piReading.rate_farm * 60).toFixed(2));
  const sensorFault =
    piReading.alerts.includes('SENSOR_FAULT') ||
    piReading.farm_cm === null ||
    piReading.canal_cm === null;

  const benchAdapted: BenchTelemetryReading = {
    nodeKey: nodeCodeToNodeKey(piReading.nodeCode),
    nodeCode: piReading.nodeCode,
    farmLevelCm: piReading.farm_cm,
    downstreamLevelCm: piReading.canal_cm,
    differentialCm: piReading.diff_cm,
    rateOfRiseCmHr: rateCmHr,
    rateOfRiseFromHardware: true,
    sensorFault,
    faultReason: sensorFault ? 'Pi ultrasonic sensor fault reported' : undefined,
    timestamp: piReading.receivedAt,
    receivedAt: piReading.receivedAt,
  };

  const base = applyBenchTelemetryToLocation(loc, benchAdapted, thresholds);

  // Honor explicit alert flags sent by the Pi monitor script if stricter than threshold preview
  let riskLevel = base.riskLevel;
  if (piReading.alerts.includes('SENSOR_FAULT') || sensorFault) {
    riskLevel = 'SENSOR_FAULT';
  } else if (piReading.alerts.includes('CRITICAL') && riskLevel !== 'CRITICAL') {
    riskLevel = 'CRITICAL';
  } else if (
    piReading.alerts.includes('BACKFLOW') &&
    riskLevel !== 'CRITICAL' &&
    riskLevel !== 'DANGER'
  ) {
    riskLevel = 'BACKFLOW_RISK';
  } else if (
    piReading.alerts.includes('FAST_RISE') &&
    riskLevel === 'NORMAL'
  ) {
    riskLevel = 'WARNING';
  }

  const alertActive = riskLevel !== 'NORMAL';
  const buzzerActive =
    riskLevel === 'CRITICAL' ||
    riskLevel === 'DANGER' ||
    riskLevel === 'BACKFLOW_RISK' ||
    base.beaconState.buzzerActive;

  return {
    ...base,
    riskLevel,
    riskReason:
      piReading.alerts.length > 0
        ? `Raspberry Pi alerts: ${piReading.alerts.join(', ')}`
        : base.riskReason,
    benchHardwareState: {
      greenLedOn: !alertActive,
      redLedOn: alertActive,
      buzzerOn: buzzerActive,
      rateOfRiseFromHardware: true,
    },
    beaconState: {
      ...base.beaconState,
      isActive: buzzerActive,
      mode: buzzerActive ? 'FLASHING_RED' : 'OFF',
      buzzerActive,
    },
  };
}
