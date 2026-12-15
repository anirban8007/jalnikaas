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

test('applyBenchTelemetryToLocation sets NORMAL, PI_BENCH source, and honest unequipped flow sensor on safe gravity drainage', () => {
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
    greenLedOn: true,
    redLedOn: false,
    buzzerOn: false,
    rateOfRiseFromHardware: false,
  });
});

test('applyBenchTelemetryToLocation triggers DANGER, BACKFLOWING, red LED, and buzzer when Box B exceeds Box A', () => {
  const reading: BenchTelemetryReading = {
    nodeKey: 'N1',
    nodeCode: 'JN-001',
    farmLevelCm: 55,
    downstreamLevelCm: 68,
    differentialCm: -13,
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
});

test('applyBenchTelemetryToLocation triggers CRITICAL when floatTripped or farm >= critical', () => {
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
  assert.equal(updated.riskLevel, 'CRITICAL');
  assert.equal(updated.beaconState.isActive, true);
  assert.equal(updated.benchHardwareState?.redLedOn, true);
  assert.equal(updated.benchHardwareState?.buzzerOn, true);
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
  assert.equal(faulted.benchHardwareState?.redLedOn, true);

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
  assert.equal(cleared.benchHardwareState?.greenLedOn, true);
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
