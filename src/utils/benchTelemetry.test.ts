import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBenchTelemetryToLocation,
  applyPiTelemetryToLocation,
  nodeKeyToNodeCode,
  nodeCodeToNodeKey,
} from './benchTelemetry';
import { INITIAL_LOCATIONS } from '../data/seedData';
import { DEFAULT_THRESHOLDS } from './riskEngine';
import { BenchTelemetryReading, PiTelemetryReading } from '../types';

const baseNodeN1 = INITIAL_LOCATIONS.find((l) => l.nodeCode === 'JN-001')!;

test('nodeKeyToNodeCode and nodeCodeToNodeKey convert keys reliably', () => {
  assert.equal(nodeKeyToNodeCode('N1'), 'JN-001');
  assert.equal(nodeKeyToNodeCode('n12'), 'JN-012');
  assert.equal(nodeKeyToNodeCode('JN-004'), 'JN-004');
  assert.equal(nodeCodeToNodeKey('JN-001'), 'N1');
  assert.equal(nodeCodeToNodeKey('JN-012'), 'N12');
});

test('applyBenchTelemetryToLocation keeps unmeasured metrics out of the bench reading', () => {
  const cleanNode = {
    ...baseNodeN1,
    beaconState: { isActive: false, mode: 'OFF' as const, buzzerActive: false },
  };
  const reading: BenchTelemetryReading = {
    nodeKey: 'N1',
    nodeCode: 'JN-001',
    farmLevelCm: 32,
    downstreamLevelCm: 18,
    farmDistanceCm: 128,
    downstreamDistanceCm: 142,
    differentialCm: 14,
    rateOfRiseCmHr: 0,
    rateOfRiseFromHardware: false,
    floatTripped: false,
    timestamp: new Date().toISOString(),
    receivedAt: new Date().toISOString(),
  };

  const updated = applyBenchTelemetryToLocation(cleanNode, reading, DEFAULT_THRESHOLDS);
  assert.equal(updated.telemetrySource, 'PI_BENCH');
  assert.equal(updated.riskLevel, 'NORMAL');
  assert.equal(updated.differentialLevelCm, 14);
  assert.equal(updated.hydraulicState, 'STEADY');
  assert.equal(updated.beaconState.isActive, false);
  assert.equal(updated.flowSensor.velocityMs, 0);
  assert.equal(updated.flowSensor.isDirectlyMeasured, false);
  assert.equal(updated.flowSensor.status, 'FAULT');
  assert.deepEqual(updated.benchRawDistancesCm, { farmCm: 128, downstreamCm: 142 });
  assert.deepEqual(updated.benchHardwareState, {
    greenLedOn: false,
    redLedOn: false,
    buzzerOn: false,
    rateOfRiseFromHardware: false,
  });
});

test('applyBenchTelemetryToLocation applies per-box red thresholds over junction comparison', () => {
  const reading: BenchTelemetryReading = {
    nodeKey: 'N1',
    nodeCode: 'JN-001',
    farmLevelCm: 2.5,
    downstreamLevelCm: 4.0,
    differentialCm: -1.5,
    rateOfRiseCmHr: 1.5,
    rateOfRiseFromHardware: true,
    floatTripped: false,
    timestamp: new Date().toISOString(),
    receivedAt: new Date().toISOString(),
  };

  const updated = applyBenchTelemetryToLocation(baseNodeN1, reading, DEFAULT_THRESHOLDS);
  assert.equal(updated.riskLevel, 'DANGER');
  assert.equal(updated.hydraulicState, 'BACKFLOWING');
  assert.equal(updated.beaconState.isActive, true);
  assert.equal(updated.beaconState.buzzerActive, true);
  assert.equal(updated.benchHardwareState?.greenLedOn, false);
  assert.equal(updated.benchHardwareState?.redLedOn, true);
  assert.equal(updated.benchHardwareState?.buzzerOn, true);
  assert.equal(updated.benchHardwareState?.rateOfRiseFromHardware, true);
  assert.equal(updated.benchJunctionStatus?.boxAStatus, 'RED_ALERT (<3 cm)');
  assert.equal(updated.benchJunctionStatus?.boxBStatus, 'RED_ALERT (<4.5 cm)');
  assert.match(updated.benchJunctionStatus?.junctionDetail ?? '', /potential backflow/);
});

test('applyBenchTelemetryToLocation keeps LEDs off outside configured alert bands', () => {
  const reading: BenchTelemetryReading = {
    nodeKey: 'N1',
    nodeCode: 'JN-001',
    farmLevelCm: 80,
    downstreamLevelCm: 20,
    differentialCm: 60,
    rateOfRiseCmHr: 0.4,
    floatTripped: false,
    timestamp: new Date().toISOString(),
    receivedAt: new Date().toISOString(),
  };

  const updated = applyBenchTelemetryToLocation(baseNodeN1, reading, DEFAULT_THRESHOLDS);
  assert.equal(updated.riskLevel, 'NORMAL');
  assert.equal(updated.beaconState.isActive, false);
  assert.equal(updated.benchHardwareState?.greenLedOn, false);
  assert.equal(updated.benchHardwareState?.redLedOn, false);
  assert.equal(updated.benchHardwareState?.buzzerOn, false);
});

test('applyBenchTelemetryToLocation honors green boundaries and red priority', () => {
  const atUpperGreenBoundary: BenchTelemetryReading = {
    nodeKey: 'N1',
    nodeCode: 'JN-001',
    farmLevelCm: 4.5,
    downstreamLevelCm: 4.5,
    differentialCm: 0,
    rateOfRiseCmHr: 0,
    timestamp: new Date().toISOString(),
    receivedAt: new Date().toISOString(),
  };
  const green = applyBenchTelemetryToLocation(baseNodeN1, atUpperGreenBoundary);
  assert.equal(green.benchHardwareState?.greenLedOn, true);
  assert.equal(green.benchHardwareState?.redLedOn, false);
  assert.equal(green.benchJunctionStatus?.boxAStatus, 'GREEN_ALERT (3-4.5 cm)');
  assert.equal(green.benchJunctionStatus?.boxBStatus, 'GREEN_ALERT (3-7 cm)');

  const redPriority = applyBenchTelemetryToLocation(baseNodeN1, {
    ...atUpperGreenBoundary,
    farmLevelCm: 2.99,
    downstreamLevelCm: 7,
  });
  assert.equal(redPriority.benchHardwareState?.greenLedOn, false);
  assert.equal(redPriority.benchHardwareState?.redLedOn, true);
  assert.equal(redPriority.benchHardwareState?.buzzerOn, true);
});

test('applyBenchTelemetryToLocation flags SENSOR_FAULT on null, sensorFault, or out-of-range readings', () => {
  const nullReading: BenchTelemetryReading = {
    nodeKey: 'N1',
    nodeCode: 'JN-001',
    farmLevelCm: null,
    downstreamLevelCm: 20,
    differentialCm: null,
    rateOfRiseCmHr: 0,
    sensorFault: true,
    faultReason: 'Ultrasonic echo lost on S1',
    timestamp: new Date().toISOString(),
    receivedAt: new Date().toISOString(),
  };

  const faulted = applyBenchTelemetryToLocation(baseNodeN1, nullReading, DEFAULT_THRESHOLDS);
  assert.equal(faulted.riskLevel, 'SENSOR_FAULT');
  assert.equal(faulted.farmSideSensor.status, 'FAULT');
  assert.match(faulted.riskReason, /Ultrasonic echo lost on S1/);
  assert.equal(faulted.benchHardwareState?.redLedOn, false);

  const outOfRangeReading: BenchTelemetryReading = {
    nodeKey: 'N1',
    nodeCode: 'JN-001',
    farmLevelCm: 520,
    downstreamLevelCm: 20,
    differentialCm: 500,
    rateOfRiseCmHr: 0,
    timestamp: new Date().toISOString(),
    receivedAt: new Date().toISOString(),
  };

  const outOfRange = applyBenchTelemetryToLocation(baseNodeN1, outOfRangeReading, DEFAULT_THRESHOLDS);
  assert.equal(outOfRange.riskLevel, 'SENSOR_FAULT');
});

test('applyBenchTelemetryToLocation clears beacon once mitigation eligibility is satisfied', () => {
  const alarmedNode = {
    ...baseNodeN1,
    beaconState: { isActive: true, mode: 'FLASHING_RED' as const, buzzerActive: true, holdSecondsRemaining: 0 },
  };
  const safeReading: BenchTelemetryReading = {
    nodeKey: 'N1',
    nodeCode: 'JN-001',
    farmLevelCm: 30, // < 50 - 5 = 45
    downstreamLevelCm: 15, // diff = +15 > 4
    differentialCm: 15,
    rateOfRiseCmHr: -0.5, // <= 0.5
    floatTripped: false,
    timestamp: new Date().toISOString(),
    receivedAt: new Date().toISOString(),
  };

  const cleared = applyBenchTelemetryToLocation(alarmedNode, safeReading, DEFAULT_THRESHOLDS);
  assert.equal(cleared.riskLevel, 'NORMAL');
  assert.equal(cleared.beaconState.isActive, false);
  assert.equal(cleared.beaconState.mode, 'OFF');
  assert.equal(cleared.benchHardwareState?.greenLedOn, false);
  assert.equal(cleared.benchHardwareState?.buzzerOn, false);
});

test('applyPiTelemetryToLocation adapts /api/telemetry reading with honest Pi bench flags', () => {
  const piReading: PiTelemetryReading = {
    nodeCode: 'JN-001',
    farm_cm: 24.5,
    canal_cm: 31.0,
    diff_cm: -6.5,
    status: 'ALERT',
    alerts: ['BACKFLOW'],
    rate_farm: 0.02,
    rate_canal: 0.04,
    receivedAt: new Date().toISOString(),
  };

  const updated = applyPiTelemetryToLocation(baseNodeN1, piReading, DEFAULT_THRESHOLDS);
  assert.equal(updated.telemetrySource, 'PI_BENCH');
  assert.equal(updated.differentialLevelCm, -6.5);
  assert.equal(updated.flowSensor.isDirectlyMeasured, false);
  assert.equal(updated.flowSensor.velocityMs, 0);
  assert.equal(updated.benchHardwareState?.redLedOn, true);
  assert.equal(updated.benchHardwareState?.buzzerOn, true);
});
