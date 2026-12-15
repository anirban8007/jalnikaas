import test from 'node:test';
import assert from 'node:assert';
import {
  computeFnv1aHash,
  lookupNodeByHashOrLocation,
  NODE_HASH_REGISTRY,
} from './nodeHashRegistry';

test('computeFnv1aHash returns deterministic 32-bit integer', () => {
  const hash1 = computeFnv1aHash('N1');
  const hash2 = computeFnv1aHash('N1');
  assert.strictEqual(hash1, hash2);
  assert.ok(hash1 > 0);
  assert.notStrictEqual(computeFnv1aHash('N1'), computeFnv1aHash('N2'));
});

test('lookupNodeByHashOrLocation retrieves node by key N1, N4, N10', () => {
  const n1 = lookupNodeByHashOrLocation({ key: 'N1' });
  assert.ok(n1);
  assert.strictEqual(n1?.nodeCode, 'JN-001');
  assert.strictEqual(n1?.district, 'South 24 Parganas');
  assert.ok(n1?.reasonsOfWaterlogging.length > 0);
  assert.ok(n1?.widerConsequencesRecorded.length > 0);
  assert.ok(n1?.previousHistoryOfWaterlogging.length > 0);
  assert.ok(n1?.damageDueToPreviousCalamities.length > 0);
  assert.ok(n1?.immediateRecoverySteps.length > 0);

  const n4 = lookupNodeByHashOrLocation({ key: 'N4' });
  assert.ok(n4);
  assert.strictEqual(n4?.nodeCode, 'JN-004');
  assert.strictEqual(n4?.hydraulicState, 'DANGER');

  const n10 = lookupNodeByHashOrLocation({ key: 'n10' }); // Case-insensitive
  assert.ok(n10);
  assert.strictEqual(n10?.nodeCode, 'JN-010');
  assert.strictEqual(n10?.district, 'Hooghly');
});

test('lookupNodeByHashOrLocation retrieves node by location (district / area)', () => {
  const match = lookupNodeByHashOrLocation({ district: 'Hooghly', area: 'Singur' });
  assert.ok(match);
  assert.strictEqual(match?.district, 'Hooghly');
  assert.ok(match?.areaName.includes('Singur'));
});

test('Node records contain relative node vectors to neighboring nodes in the area', () => {
  const n1 = NODE_HASH_REGISTRY['N1'];
  assert.ok(n1.relativeNodes.length >= 2);
  const toN2 = n1.relativeNodes.find((r) => r.targetKey === 'N2');
  assert.ok(toN2);
  assert.ok(toN2.distanceKm > 0 && toN2.distanceKm < 10);
  assert.ok(toN2.directionCompass.length >= 1);
});
