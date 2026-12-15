import test from 'node:test';
import assert from 'node:assert';
import {
  encodeGeohash,
  decodeGeohash,
  getMortonBitmask,
  detectNodeByLocation,
  getHistoricalLedgerByHash,
  generateCalamityForecast,
  haversineDistanceKm,
} from './geohashEngine';
import {
  INITIAL_LOCATIONS,
  AGRICULTURAL_AREAS,
  HISTORICAL_INCIDENTS,
  HISTORICAL_EVENTS,
} from '../data/seedData';

test('encodeGeohash produces expected Base32 geohash strings', () => {
  // Diamond Harbour (approx 22.1845, 88.1924)
  const hash = encodeGeohash(22.1845, 88.1924, 7);
  assert.strictEqual(hash.length, 7);
  assert.ok(hash.startsWith('tg'), `Expected prefix tg, got ${hash}`);

  // Singur (approx 22.8105, 88.2289)
  const singurHash = encodeGeohash(22.8105, 88.2289, 7);
  assert.strictEqual(singurHash.length, 7);
  assert.ok(singurHash.startsWith('tu'), `Expected prefix tu, got ${singurHash}`);
});

test('decodeGeohash accurately restores coordinates within precision limits', () => {
  const originalLat = 22.1845;
  const originalLng = 88.1924;
  const hash = encodeGeohash(originalLat, originalLng, 7);
  const decoded = decodeGeohash(hash);

  const latDiff = Math.abs(decoded.lat - originalLat);
  const lngDiff = Math.abs(decoded.lng - originalLng);

  assert.ok(latDiff < 0.01, `Latitude difference ${latDiff} too large`);
  assert.ok(lngDiff < 0.01, `Longitude difference ${lngDiff} too large`);
});

test('getMortonBitmask formats binary bit representation', () => {
  const bitmask = getMortonBitmask('tu0s1b');
  assert.ok(bitmask.length > 20);
  assert.ok(bitmask.includes(' '));
});

test('detectNodeByLocation detects nearest telemetry node and catchment basin', () => {
  // Coordinates right next to Diamond Harbour JN-001 (22.1845, 88.1924)
  const match = detectNodeByLocation(
    { lat: 22.185, lng: 88.193 },
    INITIAL_LOCATIONS,
    AGRICULTURAL_AREAS
  );

  assert.strictEqual(match.nearestNode.nodeCode, 'JN-001');
  assert.strictEqual(match.matchedArea.id, 'LOC-DHR-A');
  assert.ok(match.distanceMeters < 500);
  assert.ok(match.geohash.length === 7);
  assert.ok(match.mortonBitmask.length > 0);
});

test('detectNodeByLocation works when passed a geohash string directly', () => {
  const hash = encodeGeohash(22.8105, 88.2289, 7);
  const match = detectNodeByLocation(
    { geohash: hash },
    INITIAL_LOCATIONS,
    AGRICULTURAL_AREAS
  );

  assert.ok(match.nearestNode.localityId === 'LOC-SNG-D');
  assert.strictEqual(match.matchedArea.id, 'LOC-SNG-D');
});

test('getHistoricalLedgerByHash accesses past calamity records and flood marks', () => {
  const hash = encodeGeohash(22.1845, 88.1924, 7);
  const ledger = getHistoricalLedgerByHash(
    hash,
    HISTORICAL_INCIDENTS,
    HISTORICAL_EVENTS,
    AGRICULTURAL_AREAS
  );

  assert.strictEqual(ledger.areaId, 'LOC-DHR-A');
  assert.ok(ledger.records.length > 0);
  assert.ok(ledger.worstRecordedPeakLevelCm > 0);
  assert.ok(ledger.fiveYearFloodMarkCm > 0);
});

test('generateCalamityForecast produces hydrographs and economic consequence predictions', () => {
  const area = AGRICULTURAL_AREAS[0];
  const location = INITIAL_LOCATIONS[0];
  const geohash = encodeGeohash(area.coordinates.lat, area.coordinates.lng, 7);

  const forecast = generateCalamityForecast('CYCLONE_STORM_SURGE', geohash, area, location);

  assert.strictEqual(forecast.scenarioType, 'CYCLONE_STORM_SURGE');
  assert.strictEqual(forecast.urgencyLevel, 'EXTREME_DANGER');
  assert.ok(forecast.hydrographPoints.length >= 5);
  assert.ok(forecast.peakPredictedWaterLevelCm >= 170);
  assert.ok(forecast.affectedAcreageHectares > 0);
  assert.ok(forecast.estimatedFinancialLossLakhs > 0);
  assert.ok(forecast.impactedCrops.length > 0);
  assert.ok(forecast.vulnerableInfrastructure.length > 0);
  assert.ok(forecast.emergencyDirectives.length > 0);
});
