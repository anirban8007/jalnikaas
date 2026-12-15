/**
 * Jal-Nikaas: Express Full-Stack Server & Backend Hash API
 * 
 * Provides:
 * 1. Backend hash function endpoints (/api/nodes/hash-lookup, /api/nodes/all, /api/nodes/relative/:key)
 * 2. Instant O(1) node access by key (N1, N2, ..., N12) or location (Area, District)
 * 3. Mounts Vite middleware in development and serves static assets from /dist in production
 * 4. Self-contained data and hash engine: no relative ESM dependency issues in Cloud Run
 */

import express from 'express';
import type { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { timingSafeEqual } from 'crypto';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const telemetryByNode = new Map<string, Record<string, unknown>>();
const validNodeCodes = new Set([
  'JN-001', 'JN-002', 'JN-003', 'JN-004', 'JN-005', 'JN-006',
  'JN-007', 'JN-008', 'JN-009', 'JN-010', 'JN-011', 'JN-012',
]);
const validTelemetryAlerts = new Set(['BACKFLOW', 'FAST_RISE', 'CRITICAL', 'SENSOR_FAULT']);

function isValidLevel(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1000);
}

function getPort(): number {
  // If --port passed in CLI args (e.g. --port 3000), prioritize it
  const portArgIndex = process.argv.indexOf('--port');
  if (portArgIndex !== -1 && process.argv[portArgIndex + 1]) {
    const parsed = parseInt(process.argv[portArgIndex + 1], 10);
    if (!isNaN(parsed)) return parsed;
  }
  // If in production on Cloud Run, use PORT env var
  if (process.env.NODE_ENV === 'production' && process.env.PORT) {
    const parsed = parseInt(process.env.PORT, 10);
    if (!isNaN(parsed)) return parsed;
  }
  // Otherwise in dev / AI Studio container, always bind to default port 3000
  return 3000;
}

const PORT = getPort();

app.use(express.json());

// ---------------- RASPBERRY PI TELEMETRY API ----------------

app.post('/api/telemetry', (req: Request, res: Response) => {
  const expectedKey = process.env.PI_TELEMETRY_API_KEY;
  const authorization = req.header('authorization') || '';
  const suppliedKey = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';

  if (!expectedKey) {
    return res.status(503).json({ success: false, message: 'Pi telemetry is not configured on this server.' });
  }
  const expected = Buffer.from(expectedKey);
  const supplied = Buffer.from(suppliedKey);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    return res.status(401).json({ success: false, message: 'Invalid telemetry credentials.' });
  }

  const { nodeCode, farm_cm, canal_cm, status, alerts, rate_farm, rate_canal } = req.body ?? {};
  if (
    typeof nodeCode !== 'string' ||
    !validNodeCodes.has(nodeCode) ||
    !isValidLevel(farm_cm) ||
    !isValidLevel(canal_cm) ||
    !['NORMAL', 'ALERT'].includes(status) ||
    !Array.isArray(alerts) ||
    alerts.length > validTelemetryAlerts.size ||
    !alerts.every((alert: unknown) => typeof alert === 'string' && validTelemetryAlerts.has(alert)) ||
    typeof rate_farm !== 'number' ||
    !Number.isFinite(rate_farm) ||
    typeof rate_canal !== 'number' ||
    !Number.isFinite(rate_canal)
  ) {
    return res.status(400).json({ success: false, message: 'Invalid telemetry payload.' });
  }

  const receivedAt = new Date().toISOString();
  telemetryByNode.set(nodeCode, {
    nodeCode,
    farm_cm,
    canal_cm,
    diff_cm: farm_cm === null || canal_cm === null ? null : Number((farm_cm - canal_cm).toFixed(1)),
    status,
    alerts,
    rate_farm,
    rate_canal,
    receivedAt,
  });

  return res.status(202).json({ success: true, receivedAt });
});

app.get('/api/telemetry', (_req: Request, res: Response) => {
  return res.json({ success: true, readings: Object.fromEntries(telemetryByNode) });
});

// ---------------- DETERMINISTIC 32-BIT FNV-1a HASH ENGINE ----------------

function computeFnv1aHash(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
  }
  return hash >>> 0;
}

function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371; // Earth's mean radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function getCompassDirection(lat1: number, lon1: number, lat2: number, lon2: number): 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW' {
  const dLat = lat2 - lat1;
  const dLon = lon2 - lon1;
  const angle = (Math.atan2(dLon, dLat) * 180) / Math.PI;
  const normalized = (angle + 360) % 360;

  if (normalized >= 337.5 || normalized < 22.5) return 'N';
  if (normalized >= 22.5 && normalized < 67.5) return 'NE';
  if (normalized >= 67.5 && normalized < 112.5) return 'E';
  if (normalized >= 112.5 && normalized < 157.5) return 'SE';
  if (normalized >= 157.5 && normalized < 202.5) return 'S';
  if (normalized >= 202.5 && normalized < 247.5) return 'SW';
  if (normalized >= 247.5 && normalized < 292.5) return 'W';
  return 'NW';
}

// ---------------- MASTER NODE REGISTRY DATASET (N1 - N12) ----------------

const RAW_NODE_HASH_RECORDS = [
  // LOCALITY A: Diamond Harbour (N1, N2, N3)
  {
    key: 'N1',
    nodeCode: 'JN-001',
    name: 'Diamond Harbour Outfall Sluice Gate S-01',
    localNameBengali: 'ডায়মন্ড হারবার আউটফল স্লুইস গেট এস-০১',
    localNameHindi: 'डायमंड हार्बर निकास स्लूस गेट एस-01',
    areaId: 'LOC-DHR-A',
    areaName: 'Diamond Harbour South Basin',
    district: 'South 24 Parganas',
    block: 'Diamond Harbour-II',
    coordinates: { lat: 22.1845, lng: 88.1924 },
    elevationMeters: 3.4,
    geohash: 'tgywnye',
    currentWaterDepthCm: 63.5,
    channelCapacityCm: 160,
    capacityUtilizationPct: 40,
    rateOfRiseCmHr: 1.2,
    differentialCm: 15.5,
    flowVelocityMs: 0.65,
    hydraulicState: 'SAFE' as const,
    sluiceStatus: 'OPEN' as const,
    reasonsOfWaterlogging: [
      'Estuary high-tide sea level rise generates back-pressure against tidal flap shutters, preventing gravity drainage for 4 to 6 hours twice daily.',
      'Accumulation of dense marine silt and estuarine drift at the outfall apron reducing effective canal clearance cross-section by 38%.',
      'Flat topographic slope (hydraulic gradient < 0.05%) slowing discharge rate from upstream agricultural ridge collectors.',
    ],
    widerConsequencesRecorded: [
      'Temporary inundation of the Sarisha-Kulpi rural transport artery, severing farmer access to Diamond Harbour Sub-divisional Market.',
      'Water ponding across 140 hectares of pointed gourd (potol) ridge farms, elevating soil saturation index to 96%.',
      'Backflow seepage into 18 local freshwater pisciculture ponds leading to salinity stress and fish mortality.',
    ],
    previousHistoryOfWaterlogging: [
      {
        id: 'EVT-N1-01',
        eventName: 'Cyclone Amphan High-Tide Surge Lock',
        date: 'May 20-22, 2020',
        peakDepthCm: 165,
        durationHours: 52,
        season: 'PRE_MONSOON' as const,
        consequenceSummary: 'Sluice flap choked; 140 hectares submerged up to 1.6m; road cut by floodwaters.',
      },
      {
        id: 'EVT-N1-02',
        eventName: 'Cyclone Yaas Saline Ingress Tide',
        date: 'May 26-28, 2021',
        peakDepthCm: 148,
        durationHours: 38,
        season: 'PRE_MONSOON' as const,
        consequenceSummary: 'Estuary water backflow through damaged seal; crop root rot in Sarisha.',
      },
      {
        id: 'EVT-N1-03',
        eventName: 'Monsoon Flash Cloudburst Surging',
        date: 'July 14-16, 2024',
        peakDepthCm: 118,
        durationHours: 26,
        season: 'MONSOON' as const,
        consequenceSummary: '135mm rain in 3 hours overwhelmed outfall capacity; required mobile de-watering.',
      },
    ],
    damageDueToPreviousCalamities: [
      {
        calamityName: 'Super Cyclone Amphan',
        year: 2020,
        peakSurgeLevelCm: 165,
        financialLossLakhs: 48.6,
        damagedCrops: ['Pointed Gourd (Potol)', 'Betel Vine', 'Aman Paddy Nurseries'],
        infrastructureImpact: 'Flap gate counterweight arm sheared; 180 meters earthen canal embankment washed out.',
        recoveryIntervention: 'Emergency sandbag cofferdam erected by Irrigation Department; hydraulic crane hoisted new shutter.',
      },
      {
        calamityName: 'Very Severe Cyclone Yaas',
        year: 2021,
        peakSurgeLevelCm: 148,
        financialLossLakhs: 32.4,
        damagedCrops: ['Pointed Gourd', 'Vegetable Seedlings'],
        infrastructureImpact: 'Sluice bed apron fractured under reverse pressure; electrical winch motor flooded.',
        recoveryIntervention: 'Reinforced concrete apron underpinning and installation of auxiliary high-discharge diesel pumps.',
      },
    ],
    immediateRecoverySteps: [
      'Deploy mini-excavator to clear 40 meters of outfall apron marine silt bar.',
      'Lubricate counterweight flap hinges and remove stuck drift timber.',
      'Activate auxiliary diesel drainage engine during estuary high-tide lock periods.',
    ],
    preventiveHydraulicMeasures: [
      'Install dual-stage non-return flap valves to eliminate reverse saline intrusion.',
      'Deepen Kulpi feeder confluence channel by 0.6 meters prior to monsoon onset.',
      'Construct a 1.2-meter concrete deflector wall along the vulnerable eastern agricultural bund.',
    ],
  },
  {
    key: 'N2',
    nodeCode: 'JN-002',
    name: 'Kulpi Branch Canal Junction J-02',
    localNameBengali: 'কুলপী শাখা খাল সংযোগ জে-০২',
    localNameHindi: 'कुलपी शाखा नहर संगम जे-02',
    areaId: 'LOC-DHR-A',
    areaName: 'Diamond Harbour South Basin',
    district: 'South 24 Parganas',
    block: 'Diamond Harbour-II',
    coordinates: { lat: 22.1620, lng: 88.2140 },
    elevationMeters: 3.7,
    geohash: 'tgywqq1',
    currentWaterDepthCm: 42.0,
    channelCapacityCm: 140,
    capacityUtilizationPct: 30,
    rateOfRiseCmHr: 0.4,
    differentialCm: 12.0,
    flowVelocityMs: 0.55,
    hydraulicState: 'SAFE' as const,
    sluiceStatus: 'OPEN' as const,
    reasonsOfWaterlogging: [
      'Confluence bottleneck where 3 secondary field collector furrows merge into a single 2.5-meter channel.',
      'Seasonal water hyacinth weed mats obstructing upstream flow velocity.',
    ],
    widerConsequencesRecorded: [
      'Localized ponding along Kulpi vegetable nursery plots delaying autumn transplanting by 12 days.',
    ],
    previousHistoryOfWaterlogging: [
      {
        id: 'EVT-N2-01',
        eventName: 'Monsoon Weed Mat Choke',
        date: 'August 10, 2024',
        peakDepthCm: 98,
        durationHours: 18,
        season: 'MONSOON' as const,
        consequenceSummary: 'Weed dam caused 42 cm upstream head build-up.',
      },
    ],
    damageDueToPreviousCalamities: [
      {
        calamityName: 'Cyclone Amphan',
        year: 2020,
        peakSurgeLevelCm: 132,
        financialLossLakhs: 21.0,
        damagedCrops: ['Pointed Gourd', 'Chilli'],
        infrastructureImpact: 'Culvert headwall damaged; masonry cracked.',
        recoveryIntervention: 'Reconstructed with reinforced concrete by Gram Panchayat.',
      },
    ],
    immediateRecoverySteps: ['Deploy manual bamboo rakes to clear weed mass at confluence.'],
    preventiveHydraulicMeasures: ['Widen canal transition zone from 2.5m to 4.0m.'],
  },
  {
    key: 'N3',
    nodeCode: 'JN-003',
    name: 'Kakdwip Road Culvert Syphon C-01',
    localNameBengali: 'কাকদ্বীপ রোড কালভার্ট সাইফন সি-০১',
    localNameHindi: 'काकद्वीप रोड पुलिया साइफन सी-01',
    areaId: 'LOC-DHR-A',
    areaName: 'Diamond Harbour South Basin',
    district: 'South 24 Parganas',
    block: 'Diamond Harbour-II',
    coordinates: { lat: 22.1480, lng: 88.2310 },
    elevationMeters: 3.2,
    geohash: 'tgywq8k',
    currentWaterDepthCm: 38.5,
    channelCapacityCm: 140,
    capacityUtilizationPct: 27,
    rateOfRiseCmHr: 0.2,
    differentialCm: 9.5,
    flowVelocityMs: 0.48,
    hydraulicState: 'SAFE' as const,
    sluiceStatus: 'OPEN' as const,
    reasonsOfWaterlogging: ['Culvert barrel diameter inadequate during peak rainfall runoff.'],
    widerConsequencesRecorded: ['Road shoulder erosion on Highway 117 during flash storms.'],
    previousHistoryOfWaterlogging: [
      {
        id: 'EVT-N3-01',
        eventName: 'Highway Culvert Backwater Event',
        date: 'September 2023',
        peakDepthCm: 89,
        durationHours: 14,
        season: 'MONSOON' as const,
        consequenceSummary: 'Flash runoff exceeded siphon flow capacity.',
      },
    ],
    damageDueToPreviousCalamities: [
      {
        calamityName: 'Cyclone Yaas',
        year: 2021,
        peakSurgeLevelCm: 125,
        financialLossLakhs: 14.5,
        damagedCrops: ['Paddy'],
        infrastructureImpact: 'Erosion of culvert wing-walls.',
        recoveryIntervention: 'Pitching with stone boulders.',
      },
    ],
    immediateRecoverySteps: ['Inspect siphon barrel for plastic trash and sediment build-up.'],
    preventiveHydraulicMeasures: ['Install twin-barrel culvert bypass.'],
  },

  // LOCALITY B: Kakdwip Island North Polder (N4, N5, N6)
  {
    key: 'N4',
    nodeCode: 'JN-004',
    name: 'Kakdwip Island North Polder J-05',
    localNameBengali: 'কাকদ্বীপ উত্তর পোল্ডার আউটফল জে-০৫',
    localNameHindi: 'काकद्वीप उत्तर पोल्डर निकास जे-05',
    areaId: 'LOC-KKD-B',
    areaName: 'Kakdwip Island North Polder',
    district: 'South 24 Parganas',
    block: 'Kakdwip',
    coordinates: { lat: 21.8744, lng: 88.1884 },
    elevationMeters: 1.9,
    geohash: 'tgvf1e7',
    currentWaterDepthCm: 85.0,
    channelCapacityCm: 150,
    capacityUtilizationPct: 57,
    rateOfRiseCmHr: 4.2,
    differentialCm: -12.5,
    flowVelocityMs: 0.12,
    hydraulicState: 'DANGER' as const,
    sluiceStatus: 'CLOSED' as const,
    reasonsOfWaterlogging: [
      'Low polder depression (only 1.9m above mean sea level) trapped behind Muriganga river dyke.',
      'Reverse hydraulic gradient (outfall canal water is 12.5 cm higher than field furrow), triggering reverse tidal ingress.',
      'Water hyacinth matting combined with canal silt throttled discharge velocity to near standstill (0.12 m/s).',
    ],
    widerConsequencesRecorded: [
      'Saline backwater ingress over 210 hectares of fragile green chilli and boro seed beds.',
      'Critical weakening of polder perimeter earthen dyke at chainage 2.4 km risking breach.',
      'Loss of root respiration in green chilli fields with emergency harvest directives issued.',
    ],
    previousHistoryOfWaterlogging: [
      {
        id: 'EVT-N4-01',
        eventName: 'Cyclone Yaas Catastrophic Dyke Breach',
        date: 'May 26-29, 2021',
        peakDepthCm: 178,
        durationHours: 68,
        season: 'PRE_MONSOON' as const,
        consequenceSummary: 'Muriganga river breached 65m dyke; entire north polder submerged in saline water for 4 days.',
      },
      {
        id: 'EVT-N4-02',
        eventName: 'Cyclone Bulbul Tidal Surge Overtopping',
        date: 'November 9-11, 2019',
        peakDepthCm: 135,
        durationHours: 44,
        season: 'POST_MONSOON' as const,
        consequenceSummary: 'Storm surge overtopped sluice gate; severe chilli crop destruction.',
      },
    ],
    damageDueToPreviousCalamities: [
      {
        calamityName: 'Very Severe Cyclone Yaas',
        year: 2021,
        peakSurgeLevelCm: 178,
        financialLossLakhs: 72.5,
        damagedCrops: ['Green Chilli (90% destroyed)', 'Betel Vine', 'Aman Paddy'],
        infrastructureImpact: '65-meter ring dyke failure; collapse of Rabindra Sluice Flap Chamber.',
        recoveryIntervention: 'Armed forces and Irrigation Dept deployed 25,000 geo-bags; 6 heavy diesel pumps ran for 96 hours.',
      },
    ],
    immediateRecoverySteps: [
      'Keep all polder inlet valves tightly shut to block reverse canal backflow.',
      'Mobilize Panchayat Emergency Drain Clearance Unit with mini-excavator to remove siphon weed block.',
      'Deploy 2x 15HP high-capacity diesel de-watering pumps to evacuate standing water into river.',
    ],
    preventiveHydraulicMeasures: [
      'Raise polder perimeter dyke crest by 1.1 meters with boulder-pitching.',
      'Install automated motorized radial sluice gates with solar telemetry backup.',
    ],
  },
  {
    key: 'N5',
    nodeCode: 'JN-005',
    name: 'Namkhana Inlet Regulator R-01',
    localNameBengali: 'নামখানা ইনলেট নিয়ন্ত্রক আর-০১',
    localNameHindi: 'नामखाना इनलेट नियामक आर-01',
    areaId: 'LOC-KKD-B',
    areaName: 'Kakdwip Island North Polder',
    district: 'South 24 Parganas',
    block: 'Kakdwip',
    coordinates: { lat: 21.7650, lng: 88.2340 },
    elevationMeters: 2.1,
    geohash: 'tgvcw5m',
    currentWaterDepthCm: 52.0,
    channelCapacityCm: 140,
    capacityUtilizationPct: 37,
    rateOfRiseCmHr: 0.8,
    differentialCm: 6.0,
    flowVelocityMs: 0.42,
    hydraulicState: 'SAFE' as const,
    sluiceStatus: 'OPEN' as const,
    reasonsOfWaterlogging: ['Slow gravity release into secondary tidal creek during neap tide.'],
    widerConsequencesRecorded: ['Delayed tillage in Namkhana chilli furrow fields.'],
    previousHistoryOfWaterlogging: [
      {
        id: 'EVT-N5-01',
        eventName: 'High Spring Tide Ponding',
        date: 'October 2023',
        peakDepthCm: 84,
        durationHours: 16,
        season: 'POST_MONSOON' as const,
        consequenceSummary: 'Spring tide slowed drainage into Hatania-Doania river.',
      },
    ],
    damageDueToPreviousCalamities: [
      {
        calamityName: 'Cyclone Yaas',
        year: 2021,
        peakSurgeLevelCm: 154,
        financialLossLakhs: 28.0,
        damagedCrops: ['Chilli', 'Paddy'],
        infrastructureImpact: 'Regulator spindle bent under hydraulic surge.',
        recoveryIntervention: 'Replaced with heavy-duty stainless steel spindle.',
      },
    ],
    immediateRecoverySteps: ['Monitor regulator gate seating during upcoming high tide.'],
    preventiveHydraulicMeasures: ['Install rubber flap seal to prevent leakage.'],
  },
  {
    key: 'N6',
    nodeCode: 'JN-006',
    name: 'Patharpratima High Canal Outfall S-03',
    localNameBengali: 'পাথরপ্রতিমা খাল আউটফল এস-০৩',
    localNameHindi: 'পাথরপ্রতিমা খাল আউটফল এস-০৩',
    areaId: 'LOC-KKD-B',
    areaName: 'Kakdwip Island North Polder',
    district: 'South 24 Parganas',
    block: 'Kakdwip',
    coordinates: { lat: 21.7920, lng: 88.3560 },
    elevationMeters: 2.6,
    geohash: 'tgvfj9q',
    currentWaterDepthCm: 36.0,
    channelCapacityCm: 140,
    capacityUtilizationPct: 25,
    rateOfRiseCmHr: 0.1,
    differentialCm: 8.5,
    flowVelocityMs: 0.52,
    hydraulicState: 'SAFE' as const,
    sluiceStatus: 'OPEN' as const,
    reasonsOfWaterlogging: ['Silt bar formation at mouth of Gobadia river confluence.'],
    widerConsequencesRecorded: ['Occasional marshland ponding near salt-marsh boundary.'],
    previousHistoryOfWaterlogging: [
      {
        id: 'EVT-N6-01',
        eventName: 'River Silt Choke Event',
        date: 'November 2023',
        peakDepthCm: 76,
        durationHours: 20,
        season: 'POST_MONSOON' as const,
        consequenceSummary: 'Heavy silt slowed canal discharge.',
      },
    ],
    damageDueToPreviousCalamities: [
      {
        calamityName: 'Cyclone Bulbul',
        year: 2019,
        peakSurgeLevelCm: 128,
        financialLossLakhs: 18.0,
        damagedCrops: ['Paddy'],
        infrastructureImpact: 'Brick masonry cracked.',
        recoveryIntervention: 'Repaired by Panchayat engineering wing.',
      },
    ],
    immediateRecoverySteps: ['Desilt outfall channel mouth.'],
    preventiveHydraulicMeasures: ['Construct silt settling basin upstream.'],
  },

  // LOCALITY C: Basirhat Basin / Ichhamati Belt (N7, N8, N9)
  {
    key: 'N7',
    nodeCode: 'JN-007',
    name: 'Itinda Sluice Gate S-04',
    localNameBengali: 'ইটিন্ডা স্লুইস গেট এস-০৪',
    localNameHindi: 'इटিंडा स्लूस गेट एस-04',
    areaId: 'LOC-BSR-C',
    areaName: 'Basirhat Basin / Ichhamati Belt',
    district: 'North 24 Parganas',
    block: 'Basirhat-I',
    coordinates: { lat: 22.6572, lng: 88.8672 },
    elevationMeters: 6.5,
    geohash: 'tgzye9h',
    currentWaterDepthCm: 78.0,
    channelCapacityCm: 150,
    capacityUtilizationPct: 52,
    rateOfRiseCmHr: 3.2,
    differentialCm: 14.0,
    flowVelocityMs: 0.85,
    hydraulicState: 'WARNING' as const,
    sluiceStatus: 'OPEN' as const,
    reasonsOfWaterlogging: [
      'High flood discharge stage in Ichhamati River throttling gravity drainage from vegetable plains.',
      'Silt accumulation and dense water hyacinth blockage choking the radial gate intake screen.',
    ],
    widerConsequencesRecorded: [
      'Submergence of pointed gourd (potol) and brinjal furrows across 125 hectares in Itinda.',
      'Waterlogging of village road connecting Itinda to Basirhat wholesale market.',
    ],
    previousHistoryOfWaterlogging: [
      {
        id: 'EVT-N7-01',
        eventName: 'July 2024 Flash Cloudburst',
        date: 'July 18, 2024',
        peakDepthCm: 122,
        durationHours: 36,
        season: 'MONSOON' as const,
        consequenceSummary: '135mm rainfall in 3.5 hrs; severe vegetable root rot.',
      },
    ],
    damageDueToPreviousCalamities: [
      {
        calamityName: 'Cyclone Amphan',
        year: 2020,
        peakSurgeLevelCm: 142,
        financialLossLakhs: 55.0,
        damagedCrops: ['Pointed Gourd', 'Brinjal', 'Jute'],
        infrastructureImpact: 'Radial gate winch motor damaged by lightning surge.',
        recoveryIntervention: 'Installed new motorized winch with surge protector.',
      },
    ],
    immediateRecoverySteps: ['Deploy weed harvester at radial gate screen; monitor Ichhamati river level.'],
    preventiveHydraulicMeasures: ['Desilt 4.2 km of Itinda collector drain.'],
  },
  {
    key: 'N8',
    nodeCode: 'JN-008',
    name: 'Ichhamati Riverbank Regulator R-03',
    localNameBengali: 'ইছামতী নদী তীর নিয়ন্ত্রক আর-০৩',
    localNameHindi: 'इच्छामती नदी तट नियामक आर-03',
    areaId: 'LOC-BSR-C',
    areaName: 'Basirhat Basin / Ichhamati Belt',
    district: 'North 24 Parganas',
    block: 'Basirhat-I',
    coordinates: { lat: 22.6480, lng: 88.8920 },
    elevationMeters: 6.2,
    geohash: 'tgzyss8',
    currentWaterDepthCm: 88.0,
    channelCapacityCm: 160,
    capacityUtilizationPct: 55,
    rateOfRiseCmHr: 3.5,
    differentialCm: 23.0,
    flowVelocityMs: 0.95,
    hydraulicState: 'WARNING' as const,
    sluiceStatus: 'OPEN' as const,
    reasonsOfWaterlogging: ['Upstream vegetable belt runoff surging toward river; regulator approaching capacity limit.'],
    widerConsequencesRecorded: ['Riverbank field lowlands flooded; urgent pump mobilization needed.'],
    previousHistoryOfWaterlogging: [
      {
        id: 'EVT-N8-01',
        eventName: 'Ichhamati Monsoonal Swell',
        date: 'August 2023',
        peakDepthCm: 115,
        durationHours: 30,
        season: 'MONSOON' as const,
        consequenceSummary: 'High river head slowed outfall discharge.',
      },
    ],
    damageDueToPreviousCalamities: [
      {
        calamityName: 'Monsoon Floods 2021',
        year: 2021,
        peakSurgeLevelCm: 138,
        financialLossLakhs: 42.0,
        damagedCrops: ['Brinjal', 'Potol'],
        infrastructureImpact: 'Riverbank revetment scouring.',
        recoveryIntervention: 'Repaired with cement-concrete blocks.',
      },
    ],
    immediateRecoverySteps: ['Keep all 3 radial gates lifted to maximum.'],
    preventiveHydraulicMeasures: ['Reinforce riverbank embankment with sheet piling.'],
  },
  {
    key: 'N9',
    nodeCode: 'JN-009',
    name: 'Hasnabad Sluice Bypass Junction B-01',
    localNameBengali: 'হাসনাবাদ স্লুইস বাইপাস সংযোগ বি-০১',
    localNameHindi: 'हासनाबाद स्लूस बाईपास जंक्शन बी-01',
    areaId: 'LOC-BSR-C',
    areaName: 'Basirhat Basin / Ichhamati Belt',
    district: 'North 24 Parganas',
    block: 'Basirhat-I',
    coordinates: { lat: 22.6712, lng: 88.8415 },
    elevationMeters: 7.0,
    geohash: 'tgzyf14',
    currentWaterDepthCm: 56.0,
    channelCapacityCm: 140,
    capacityUtilizationPct: 40,
    rateOfRiseCmHr: 0.6,
    differentialCm: 8.0,
    flowVelocityMs: 0.45,
    hydraulicState: 'SAFE' as const,
    sluiceStatus: 'OPEN' as const,
    reasonsOfWaterlogging: ['Stable bypass operation handling secondary runoff.'],
    widerConsequencesRecorded: ['Minor localized waterlogging on Hasnabad chilli plots.'],
    previousHistoryOfWaterlogging: [
      {
        id: 'EVT-N9-01',
        eventName: 'Secondary Runoff Surge',
        date: 'September 2023',
        peakDepthCm: 78,
        durationHours: 12,
        season: 'MONSOON' as const,
        consequenceSummary: 'Bypass channel safely absorbed excess runoff.',
      },
    ],
    damageDueToPreviousCalamities: [
      {
        calamityName: 'Cyclone Amphan',
        year: 2020,
        peakSurgeLevelCm: 110,
        financialLossLakhs: 16.0,
        damagedCrops: ['Vegetables'],
        infrastructureImpact: 'Bypass gate seal damaged.',
        recoveryIntervention: 'Replaced rubber seals.',
      },
    ],
    immediateRecoverySteps: ['Maintain routine inspection.'],
    preventiveHydraulicMeasures: ['Clear silt bar at tail channel confluence.'],
  },

  // LOCALITY D: Singur-Haripal / Damodar Basin (N10, N11, N12)
  {
    key: 'N10',
    nodeCode: 'JN-010',
    name: 'Singur-Haripal Sluice Gate S-02',
    localNameBengali: 'সিঙ্গুর-হরিপাল স্লুইস গেট এস-০২',
    localNameHindi: 'सिंगूर-हरिपाल स्लूस गेट एस-02',
    areaId: 'LOC-SNG-D',
    areaName: 'Singur-Haripal Plain / Damodar Basin',
    district: 'Hooghly',
    block: 'Singur',
    coordinates: { lat: 22.8105, lng: 88.2289 },
    elevationMeters: 13.5,
    geohash: 'tgyzt6r',
    currentWaterDepthCm: 72.0,
    channelCapacityCm: 150,
    capacityUtilizationPct: 48,
    rateOfRiseCmHr: 2.8,
    differentialCm: 16.0,
    flowVelocityMs: 0.72,
    hydraulicState: 'WARNING' as const,
    sluiceStatus: 'OPEN' as const,
    reasonsOfWaterlogging: [
      'Damodar Valley Corporation (DVC) dam flood release filling the Kana Damodar river outfall channel.',
      'High siltation in Haripal agricultural drain causing reverse gradient during peak discharge waves.',
    ],
    widerConsequencesRecorded: [
      'Inundation of premium betel vine (pan baroj) enclosures in Singur, where standing water destroys vine root systems within 8 hours.',
      'Flooding of village rural road C-04 preventing produce shipment to Kolkata markets.',
    ],
    previousHistoryOfWaterlogging: [
      {
        id: 'EVT-N10-01',
        eventName: 'August 2021 DVC Damodar Flood Release',
        date: 'August 2-5, 2021',
        peakDepthCm: 142,
        durationHours: 58,
        season: 'MONSOON' as const,
        consequenceSummary: '92,000 cusecs release overflowed Kana Damodar; 180 pan baroj enclosures wrecked.',
      },
      {
        id: 'EVT-N10-02',
        eventName: 'September 2023 Cloudburst',
        date: 'September 22, 2023',
        peakDepthCm: 112,
        durationHours: 32,
        season: 'MONSOON' as const,
        consequenceSummary: 'Heavy rain flooded brinjal furrows.',
      },
    ],
    damageDueToPreviousCalamities: [
      {
        calamityName: 'Damodar Floods August 2021',
        year: 2021,
        peakSurgeLevelCm: 142,
        financialLossLakhs: 84.0,
        damagedCrops: ['Betel Vine (Pan Baroj)', 'Brinjal', 'Pointed Gourd'],
        infrastructureImpact: 'Radial gate hoist cable snapped; 1.2 km earthen embankment breached.',
        recoveryIntervention: 'State Irrigation Dept mobilized wire-rope replacements and heavy boulder revetment.',
      },
    ],
    immediateRecoverySteps: [
      'Lift Kana Damodar radial gates to maximum elevation.',
      'Construct earthen diversion bund around low-lying betel vine enclosures.',
    ],
    preventiveHydraulicMeasures: [
      'Concrete lining of Haripal main feeder drain.',
      'Install automated water level telemetry linked to DVC discharge sirens.',
    ],
  },
  {
    key: 'N11',
    nodeCode: 'JN-011',
    name: 'DVC Canal Confluence C-04',
    localNameBengali: 'ডিভিসি খাল সংযোগ সি-০৪',
    localNameHindi: 'डीवीसी नहर संगम सी-04',
    areaId: 'LOC-SNG-D',
    areaName: 'Singur-Haripal Plain / Damodar Basin',
    district: 'Hooghly',
    block: 'Singur',
    coordinates: { lat: 22.8350, lng: 88.2040 },
    elevationMeters: 14.2,
    geohash: 'tgyzv72',
    currentWaterDepthCm: 48.0,
    channelCapacityCm: 140,
    capacityUtilizationPct: 34,
    rateOfRiseCmHr: 0.5,
    differentialCm: 11.0,
    flowVelocityMs: 0.62,
    hydraulicState: 'SAFE' as const,
    sluiceStatus: 'OPEN' as const,
    reasonsOfWaterlogging: ['Canal weed accumulation at siphon drop intake.'],
    widerConsequencesRecorded: ['Minor ponding on vegetable belt plots.'],
    previousHistoryOfWaterlogging: [
      {
        id: 'EVT-N11-01',
        eventName: 'Weed Siphon Blockage',
        date: 'July 2023',
        peakDepthCm: 86,
        durationHours: 15,
        season: 'MONSOON' as const,
        consequenceSummary: 'Weeds caused temporary head differential.',
      },
    ],
    damageDueToPreviousCalamities: [
      {
        calamityName: 'Damodar Floods 2021',
        year: 2021,
        peakSurgeLevelCm: 126,
        financialLossLakhs: 22.0,
        damagedCrops: ['Betel Vine', 'Brinjal'],
        infrastructureImpact: 'Culvert headwall damaged.',
        recoveryIntervention: 'Repaired by Singur Panchayat Samiti.',
      },
    ],
    immediateRecoverySteps: ['Clear weed debris from siphon entrance.'],
    preventiveHydraulicMeasures: ['Install trash barrier screen.'],
  },
  {
    key: 'N12',
    nodeCode: 'JN-012',
    name: 'Kana Damodar River Confluence J-06',
    localNameBengali: 'কানা দামোদর নদী সংযোগ জে-০৬',
    localNameHindi: 'काना दामोदर नदी संगम जे-06',
    areaId: 'LOC-SNG-D',
    areaName: 'Singur-Haripal Plain / Damodar Basin',
    district: 'Hooghly',
    block: 'Singur',
    coordinates: { lat: 22.7880, lng: 88.2560 },
    elevationMeters: 15.1,
    geohash: 'tgyzsn5',
    currentWaterDepthCm: 34.0,
    channelCapacityCm: 140,
    capacityUtilizationPct: 24,
    rateOfRiseCmHr: 0.1,
    differentialCm: 12.0,
    flowVelocityMs: 0.52,
    hydraulicState: 'SAFE' as const,
    sluiceStatus: 'OPEN' as const,
    reasonsOfWaterlogging: ['Stable low-water flow into Kana Damodar.'],
    widerConsequencesRecorded: ['Trench drainage safe; Betel vine plots dry.'],
    previousHistoryOfWaterlogging: [
      {
        id: 'EVT-N12-01',
        eventName: 'High River Backwater',
        date: 'August 2021',
        peakDepthCm: 92,
        durationHours: 24,
        season: 'MONSOON' as const,
        consequenceSummary: 'Kana Damodar backwater slowed drainage.',
      },
    ],
    damageDueToPreviousCalamities: [
      {
        calamityName: 'Damodar Floods 2021',
        year: 2021,
        peakSurgeLevelCm: 118,
        financialLossLakhs: 15.0,
        damagedCrops: ['Betel Vine'],
        infrastructureImpact: 'Erosion of branch drain mouth.',
        recoveryIntervention: 'Stone pitching.',
      },
    ],
    immediateRecoverySteps: ['Routine monitoring.'],
    preventiveHydraulicMeasures: ['Deepen confluence mouth.'],
  },
];

// Build master in-memory hash index
const NODE_HASH_REGISTRY: Record<string, any> = {};
const NODE_HASH_BUCKETS: Map<number, any[]> = new Map();

RAW_NODE_HASH_RECORDS.forEach((raw) => {
  const hashCode = computeFnv1aHash(raw.key);
  const hashBucketIndex = hashCode % 32;

  // Compute relative distances to all other nodes in the same catchment area
  const relativeNodes = RAW_NODE_HASH_RECORDS
    .filter((other) => other.key !== raw.key && other.areaId === raw.areaId)
    .map((other) => {
      const dist = haversineDistanceKm(
        raw.coordinates.lat,
        raw.coordinates.lng,
        other.coordinates.lat,
        other.coordinates.lng
      );
      const dir = getCompassDirection(
        raw.coordinates.lat,
        raw.coordinates.lng,
        other.coordinates.lat,
        other.coordinates.lng
      );
      const elevDiff = Number((raw.elevationMeters - other.elevationMeters).toFixed(1));
      const gradient = dist > 0 ? Number(((elevDiff / (dist * 1000)) * 100).toFixed(2)) : 0;

      return {
        targetKey: other.key,
        targetNodeCode: other.nodeCode,
        targetName: other.name,
        distanceKm: Number(dist.toFixed(2)),
        directionCompass: dir,
        relativeElevationDiffMeters: elevDiff,
        canalInterconnection: `${raw.areaName} Canal Network`,
        hydraulicGradientPct: gradient,
      };
    });

  const fullRecord = {
    ...raw,
    hashCode,
    hashBucketIndex,
    relativeNodes,
  };

  NODE_HASH_REGISTRY[raw.key] = fullRecord;
  NODE_HASH_REGISTRY[raw.nodeCode.toUpperCase()] = fullRecord;

  if (!NODE_HASH_BUCKETS.has(hashBucketIndex)) {
    NODE_HASH_BUCKETS.set(hashBucketIndex, []);
  }
  NODE_HASH_BUCKETS.get(hashBucketIndex)!.push(fullRecord);
});

function lookupNode(params: {
  key?: string;
  query?: string;
  district?: string;
  area?: string;
}) {
  const cleanKey = (params.key || params.query || '').trim().toUpperCase();

  // 1. Direct O(1) key lookup
  if (cleanKey && NODE_HASH_REGISTRY[cleanKey]) {
    return NODE_HASH_REGISTRY[cleanKey];
  }

  // 2. Hash bucket probe
  const computedHash = computeFnv1aHash(cleanKey);
  const bucketIndex = computedHash % 32;
  const bucket = NODE_HASH_BUCKETS.get(bucketIndex);
  if (bucket) {
    const match = bucket.find((b: any) => b.key === cleanKey || b.nodeCode.toUpperCase() === cleanKey);
    if (match) return match;
  }

  // 3. Location / District / Area search fallback
  const searchLower = cleanKey.toLowerCase();
  const districtLower = (params.district || '').toLowerCase();
  const areaLower = (params.area || '').toLowerCase();

  const allRecords = Object.values(NODE_HASH_REGISTRY);

  if (districtLower || areaLower) {
    const locMatch = allRecords.find((r: any) => {
      const matchDist = !districtLower || r.district.toLowerCase().includes(districtLower);
      const matchArea = !areaLower || r.areaName.toLowerCase().includes(areaLower) || r.block.toLowerCase().includes(areaLower);
      return matchDist && matchArea;
    });
    if (locMatch) return locMatch;
  }

  const keywordMatch = allRecords.find((r: any) => {
    return (
      r.name.toLowerCase().includes(searchLower) ||
      r.district.toLowerCase().includes(searchLower) ||
      r.areaName.toLowerCase().includes(searchLower) ||
      r.block.toLowerCase().includes(searchLower) ||
      r.geohash.toLowerCase().includes(searchLower)
    );
  });

  return keywordMatch || null;
}

// ---------------- BACKEND HASH API ROUTES ----------------

/**
 * GET /api/nodes/hash-lookup
 * Looks up node by hash key (N1, N2, ...) or location (area, district)
 */
app.get('/api/nodes/hash-lookup', (req: Request, res: Response) => {
  const key = req.query.key as string | undefined;
  const query = req.query.query as string | undefined;
  const district = req.query.district as string | undefined;
  const area = req.query.area as string | undefined;

  const result = lookupNode({ key, query, district, area });

  if (!result) {
    return res.status(404).json({
      success: false,
      message: `No telemetry node found matching key '${key || query || ''}' or location '${district || area || ''}'.`,
      availableKeys: ['N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'N8', 'N9', 'N10', 'N11', 'N12'],
    });
  }

  return res.json({
    success: true,
    node: result,
    queryMeta: {
      lookupKey: key || query,
      computedHashCode: result.hashCode,
      hashBucketIndex: result.hashBucketIndex,
      resolvedGeohash: result.geohash,
    },
  });
});

/**
 * GET /api/nodes/all
 * Returns all registered nodes indexed by keys N1 - N12
 */
app.get('/api/nodes/all', (_req: Request, res: Response) => {
  const keys = ['N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'N8', 'N9', 'N10', 'N11', 'N12'];
  const nodes = keys.map((k) => NODE_HASH_REGISTRY[k]).filter(Boolean);

  return res.json({
    success: true,
    count: nodes.length,
    nodes,
  });
});

/**
 * GET /api/nodes/relative/:key
 * Returns relative distances and vectors to all other nodes in that area
 */
app.get('/api/nodes/relative/:key', (req: Request, res: Response) => {
  const key = req.params.key.toUpperCase();
  const node = NODE_HASH_REGISTRY[key];

  if (!node) {
    return res.status(404).json({ success: false, message: `Node key '${key}' not found.` });
  }

  return res.json({
    success: true,
    originNode: {
      key: node.key,
      name: node.name,
      areaName: node.areaName,
      coordinates: node.coordinates,
    },
    relativeNodes: node.relativeNodes,
  });
});

/**
 * POST /api/panchayat/action
 * Records a Panchayat preventive or recovery action on a node
 */
app.post('/api/panchayat/action', (req: Request, res: Response) => {
  const { nodeKey, actionType, notes, dispatchedPersonnel } = req.body;

  return res.json({
    success: true,
    actionId: `ACT-${Date.now()}`,
    timestamp: new Date().toISOString(),
    nodeKey,
    actionType: actionType || 'EMERGENCY_CLEARANCE',
    status: 'DISPATCHED_TO_FIELD_CREW',
    notes: notes || 'Immediate Panchayat drainage mitigation dispatched.',
    dispatchedPersonnel: dispatchedPersonnel || 'Panchayat Drainage Unit',
  });
});

// ---------------- LIVE BENCH HARDWARE TELEMETRY BRIDGE ----------------

const BENCH_CONNECTION_WINDOW_MS = 15_000; // Connected if updated within 15 seconds
const BENCH_STALE_WINDOW_MS = 60_000;
const BENCH_HISTORY_LIMIT = 30;
const BENCH_NODE_KEYS = ['N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'N8', 'N9', 'N10', 'N11', 'N12'];

interface BenchStoredReading {
  nodeKey: string;
  nodeCode: string;
  farmLevelCm: number | null;
  downstreamLevelCm: number | null;
  farmDistanceCm?: number | null;
  downstreamDistanceCm?: number | null;
  differentialCm: number | null;
  rateOfRiseCmHr?: number;
  rateOfRiseFromHardware?: boolean;
  freeboardCm?: number;
  floatTripped?: boolean;
  velocityMs?: number;
  sensorFault?: boolean;
  faultReason?: string;
  greenLedOn: boolean;
  redLedOn: boolean;
  buzzerOn: boolean;
  boxAStatus: string;
  boxBStatus: string;
  junctionDetail?: string;
  timestamp: string;
  receivedAt: string;
}

interface BenchNodeEntry {
  reading: BenchStoredReading;
  receivedAtMs: number;
}

const benchLatestByNode = new Map<string, BenchNodeEntry>();
const benchHistoryByNode = new Map<string, Array<{ timestamp: string; farmLevel: number; downstreamLevel: number | null }>>();
let lastBenchNodeKey: string | null = null;

function resolveBenchNode(rawKey: unknown) {
  const keyStr =
    rawKey === undefined || rawKey === null || rawKey === ''
      ? 'N1'
      : typeof rawKey === 'string'
      ? rawKey.trim().toUpperCase()
      : null;

  if (!keyStr || keyStr.length > 16 || !/^[A-Z0-9-]+$/.test(keyStr)) {
    return null;
  }

  return NODE_HASH_REGISTRY[keyStr] || null;
}

function parseOptionalNullableNumber(value: unknown): { valid: boolean; value: number | null | undefined } {
  if (value === undefined) return { valid: true, value: undefined };
  if (value === null) return { valid: true, value: null };
  if (typeof value === 'number' && Number.isFinite(value)) {
    return { valid: true, value: Number(value.toFixed(2)) };
  }
  return { valid: false, value: undefined };
}

function computeBenchConnectionState(entry: BenchNodeEntry | undefined, nowMs: number) {
  if (!entry) {
    return {
      connected: false,
      status: 'disconnected' as const,
      ageMs: null,
    };
  }
  const ageMs = Math.max(0, nowMs - entry.receivedAtMs);
  if (ageMs <= BENCH_CONNECTION_WINDOW_MS) {
    return { connected: true, status: 'connected' as const, ageMs };
  }
  if (ageMs <= BENCH_STALE_WINDOW_MS) {
    return { connected: false, status: 'stale' as const, ageMs };
  }
  return { connected: false, status: 'disconnected' as const, ageMs };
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

function computeBenchRiskPreview(reading: {
  farmLevelCm: number | null;
  downstreamLevelCm: number | null;
  differentialCm: number | null;
  rateOfRiseCmHr: number;
  rateOfRiseFromHardware?: boolean;
  freeboardCm?: number;
  floatTripped?: boolean;
  velocityMs?: number;
  sensorFault?: boolean;
}) {
  const farm = reading.farmLevelCm;
  const down = reading.downstreamLevelCm;
  const fault =
    Boolean(reading.sensorFault) ||
    farm === null ||
    down === null ||
    farm < 0 ||
    farm > 450 ||
    down < 0 ||
    down > 450;
  const boxAStatus = getBenchBoxStatus(farm, 3.0, 3.0, 4.5);
  const boxBStatus = getBenchBoxStatus(down, 4.5, 3.0, 7.0);
  const redLedOn =
    boxAStatus.startsWith('RED_ALERT') || boxBStatus.startsWith('RED_ALERT');
  const greenLedOn =
    !redLedOn &&
    (boxAStatus.startsWith('GREEN_ALERT') || boxBStatus.startsWith('GREEN_ALERT'));
  return {
    riskLevel: fault ? 'SENSOR_FAULT' : redLedOn ? 'DANGER' : 'NORMAL',
    beaconActive: redLedOn,
    greenLedOn,
    redLedOn,
    buzzerOn: redLedOn,
  };
}

/**
 * POST /api/telemetry/bench
 * Accepts JSON payloads from a local Raspberry Pi bench rig.
 */
app.post('/api/telemetry/bench', (req: Request, res: Response) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ success: false, message: 'JSON object payload required.' });
  }

  const expectedKey = process.env.PI_TELEMETRY_API_KEY;
  const authorization = req.header('authorization') || '';
  const suppliedKey = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!expectedKey) {
    return res.status(503).json({
      success: false,
      message: 'Pi telemetry authentication is not configured on this server.',
    });
  }
  const expected = Buffer.from(expectedKey);
  const supplied = Buffer.from(suppliedKey);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    return res.status(401).json({ success: false, message: 'Invalid telemetry credentials.' });
  }

  const node = resolveBenchNode(body.nodeKey);
  if (!node) {
    return res.status(400).json({
      success: false,
      message: 'Unknown or invalid nodeKey. Expected N1..N12 or JN-001..JN-012.',
    });
  }

  const farmParsed = parseOptionalNullableNumber(body.farmLevelCm);
  const downParsed = parseOptionalNullableNumber(body.downstreamLevelCm);
  const farmDistParsed = parseOptionalNullableNumber(body.farmDistanceCm);
  const downDistParsed = parseOptionalNullableNumber(body.downstreamDistanceCm);
  const rateParsed = parseOptionalNullableNumber(body.rateOfRiseCmHr);
  const freeboardParsed = parseOptionalNullableNumber(body.freeboardCm);
  const velocityParsed = parseOptionalNullableNumber(body.velocityMs);

  if (
    !farmParsed.valid ||
    !downParsed.valid ||
    !farmDistParsed.valid ||
    !downDistParsed.valid ||
    !rateParsed.valid ||
    !freeboardParsed.valid ||
    !velocityParsed.valid
  ) {
    return res.status(400).json({
      success: false,
      message: 'Numeric telemetry fields must be finite numbers or null.',
    });
  }

  for (const boolField of [
    'floatTripped',
    'sensorFault',
    'greenLedOn',
    'redLedOn',
    'buzzerOn',
    'simulated',
  ] as const) {
    if (body[boolField] !== undefined && typeof body[boolField] !== 'boolean') {
      return res.status(400).json({ success: false, message: `${boolField} must be a boolean.` });
    }
  }
  const validBoxStatus = (value: unknown) =>
    typeof value === 'string' &&
    /^(FAULT|NO_ALERT_BAND|RED_ALERT|GREEN_ALERT)(?: \([^)]{1,48}\))?$/.test(value);
  if (
    (body.boxAStatus !== undefined && !validBoxStatus(body.boxAStatus)) ||
    (body.boxBStatus !== undefined && !validBoxStatus(body.boxBStatus)) ||
    (body.junctionDetail !== undefined &&
      (typeof body.junctionDetail !== 'string' || body.junctionDetail.length > 500)) ||
    (body.faultReason !== undefined &&
      body.faultReason !== null &&
      (typeof body.faultReason !== 'string' || body.faultReason.length > 500))
  ) {
    return res.status(400).json({ success: false, message: 'Invalid junction status details.' });
  }

  if (body.simulated === true) {
    return res.status(202).json({ success: true, accepted: false, simulated: true });
  }

  let timestampIso: string;
  if (body.timestamp === undefined || body.timestamp === null || body.timestamp === '') {
    timestampIso = new Date().toISOString();
  } else if (typeof body.timestamp === 'string' && !Number.isNaN(Date.parse(body.timestamp))) {
    timestampIso = new Date(body.timestamp).toISOString();
  } else {
    return res.status(400).json({ success: false, message: 'timestamp must be a valid ISO date string.' });
  }

  const nowMs = Date.now();
  const receivedAt = new Date(nowMs).toISOString();
  const farmLevelCm = farmParsed.value === undefined ? null : farmParsed.value;
  const downstreamLevelCm = downParsed.value === undefined ? null : downParsed.value;
  const farmDistanceCm = farmDistParsed.value;
  const downstreamDistanceCm = downDistParsed.value;
  const differentialCm =
    farmLevelCm !== null && downstreamLevelCm !== null
      ? Number((farmLevelCm - downstreamLevelCm).toFixed(1))
      : null;

  const existingHistory = benchHistoryByNode.get(node.key) || [];
  const isFarmInPhysicalRange =
    !body.sensorFault && farmLevelCm !== null && farmLevelCm >= 0 && farmLevelCm <= 450;

  const updatedHistory = isFarmInPhysicalRange
    ? [
        ...existingHistory.slice(-(BENCH_HISTORY_LIMIT - 1)),
        {
          timestamp: timestampIso,
          farmLevel: farmLevelCm,
          downstreamLevel: downstreamLevelCm,
        },
      ]
    : existingHistory;

  benchHistoryByNode.set(node.key, updatedHistory);

  const computedRateObj =
    rateParsed.value !== undefined && rateParsed.value !== null
      ? { rate: Number(rateParsed.value.toFixed(2)), fromHardware: true }
      : { rate: 0, fromHardware: false };

  const computedFreeboard =
    freeboardParsed.value !== undefined && freeboardParsed.value !== null
      ? Math.max(0, Number(freeboardParsed.value.toFixed(1)))
      : undefined;

  const faultReason =
    typeof body.faultReason === 'string' && body.faultReason.trim().length > 0
      ? body.faultReason.trim().slice(0, 240)
      : undefined;
  const boxAStatus =
    typeof body.boxAStatus === 'string'
      ? body.boxAStatus
      : getBenchBoxStatus(farmLevelCm, 3.0, 3.0, 4.5);
  const boxBStatus =
    typeof body.boxBStatus === 'string'
      ? body.boxBStatus
      : getBenchBoxStatus(downstreamLevelCm, 4.5, 3.0, 7.0);
  const flowNote =
    farmLevelCm === null || downstreamLevelCm === null
      ? 'Junction comparison unavailable because a sensor reading is missing.'
      : downstreamLevelCm > farmLevelCm
      ? `Canal (Box B) is higher than Farm (Box A) by ${Number((downstreamLevelCm - farmLevelCm).toFixed(2))} cm (potential backflow).`
      : farmLevelCm > downstreamLevelCm
      ? `Farm (Box A) is higher than Canal (Box B) by ${Number((farmLevelCm - downstreamLevelCm).toFixed(2))} cm.`
      : `Farm (Box A) and Canal (Box B) are equal at ${farmLevelCm} cm.`;
  const junctionDetail =
    typeof body.junctionDetail === 'string'
      ? body.junctionDetail.trim().slice(0, 500)
      : `Box A (Farm Side): ${farmLevelCm ?? 'FAULT'} cm [${boxAStatus}] | Box B (Canal): ${downstreamLevelCm ?? 'FAULT'} cm [${boxBStatus}] | ${flowNote}`;

  const previewBase = {
    farmLevelCm,
    downstreamLevelCm,
    differentialCm,
    rateOfRiseCmHr: computedRateObj.rate,
    rateOfRiseFromHardware: computedRateObj.fromHardware,
    freeboardCm: computedFreeboard,
    floatTripped: body.floatTripped,
    velocityMs: velocityParsed.value ?? undefined,
    sensorFault: body.sensorFault,
  };
  const riskPreview = computeBenchRiskPreview(previewBase);

  const reading: BenchStoredReading = {
    nodeKey: node.key,
    nodeCode: node.nodeCode,
    farmLevelCm,
    downstreamLevelCm,
    ...(farmDistanceCm !== undefined ? { farmDistanceCm } : {}),
    ...(downstreamDistanceCm !== undefined ? { downstreamDistanceCm } : {}),
    differentialCm,
    ...(computedRateObj.fromHardware
      ? {
          rateOfRiseCmHr: computedRateObj.rate,
          rateOfRiseFromHardware: true,
        }
      : {}),
    ...(computedFreeboard !== undefined ? { freeboardCm: computedFreeboard } : {}),
    ...(body.floatTripped !== undefined ? { floatTripped: body.floatTripped } : {}),
    ...(velocityParsed.value !== undefined && velocityParsed.value !== null
      ? { velocityMs: Number(velocityParsed.value.toFixed(2)) }
      : {}),
    ...(body.sensorFault !== undefined ? { sensorFault: body.sensorFault } : {}),
    ...(faultReason ? { faultReason } : {}),
    boxAStatus,
    boxBStatus,
    junctionDetail,
    greenLedOn: body.greenLedOn !== undefined ? body.greenLedOn : riskPreview.greenLedOn,
    redLedOn: body.redLedOn !== undefined ? body.redLedOn : riskPreview.redLedOn,
    buzzerOn: body.buzzerOn !== undefined ? body.buzzerOn : riskPreview.buzzerOn,
    timestamp: timestampIso,
    receivedAt,
  };

  benchLatestByNode.set(node.key, { reading, receivedAtMs: nowMs });
  lastBenchNodeKey = node.key;

  return res.json({
    success: true,
    connected: true,
    status: 'connected',
    reading,
    riskPreview,
  });
});

/**
 * GET /api/telemetry/bench
 * Returns latest stored bench readings and connection statuses across nodes.
 */
app.get('/api/telemetry/bench', (_req: Request, res: Response) => {
  const nowMs = Date.now();
  const nodes: Record<string, any> = {};
  const activeNodeKeys: string[] = [];

  for (const key of BENCH_NODE_KEYS) {
    const nodeMeta = NODE_HASH_REGISTRY[key];
    const entry = benchLatestByNode.get(key);
    const conn = computeBenchConnectionState(entry, nowMs);
    if (conn.connected) activeNodeKeys.push(key);
    nodes[key] = {
      nodeKey: key,
      nodeCode: nodeMeta.nodeCode,
      connected: conn.connected,
      status: conn.status,
      ageMs: conn.ageMs,
      reading: entry ? entry.reading : null,
      historyCount: (benchHistoryByNode.get(key) || []).length,
    };
  }

  const latestEntry = lastBenchNodeKey ? benchLatestByNode.get(lastBenchNodeKey) : undefined;

  return res.json({
    success: true,
    connectionWindowMs: BENCH_CONNECTION_WINDOW_MS,
    serverTime: new Date(nowMs).toISOString(),
    anyConnected: activeNodeKeys.length > 0,
    activeNodeKeys,
    latestNodeKey: lastBenchNodeKey,
    latest: latestEntry ? latestEntry.reading : null,
    nodes,
  });
});

/**
 * GET /api/telemetry/bench/:nodeKey
 * Returns the latest stored bench reading and connection status for a specific node.
 */
app.get('/api/telemetry/bench/:nodeKey', (req: Request, res: Response) => {
  const node = resolveBenchNode(req.params.nodeKey);
  if (!node) {
    return res.status(404).json({
      success: false,
      message: `Node key '${req.params.nodeKey}' not found.`,
    });
  }

  const nowMs = Date.now();
  const entry = benchLatestByNode.get(node.key);
  const conn = computeBenchConnectionState(entry, nowMs);
  const history = benchHistoryByNode.get(node.key) || [];

  return res.json({
    success: true,
    connectionWindowMs: BENCH_CONNECTION_WINDOW_MS,
    nodeKey: node.key,
    nodeCode: node.nodeCode,
    connected: conn.connected,
    status: conn.status,
    ageMs: conn.ageMs,
    reading: entry ? entry.reading : null,
    history,
  });
});

// ---------------- VITE MIDDLEWARE & STATIC ASSETS ----------------

async function startServer() {
  const distPath = path.resolve(__dirname, 'dist');
  const isProduction = process.env.NODE_ENV === 'production' && fs.existsSync(distPath);

  if (isProduction) {
    console.log(`[Jal-Nikaas Server] Production mode: serving static build from ${distPath}`);
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  } else {
    console.log(`[Jal-Nikaas Server] Development mode: attaching Vite middlewares`);
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);

    // Serve index.html transformed by Vite for non-API requests
    app.use('*', async (req: Request, res: Response, next) => {
      if (req.originalUrl.startsWith('/api')) {
        return next();
      }
      try {
        const url = req.originalUrl;
        const indexPath = path.resolve(__dirname, 'index.html');
        let template = fs.readFileSync(indexPath, 'utf-8');
        template = await vite.transformIndexHtml(url, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (e) {
        next(e);
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Jal-Nikaas Server] Running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[Jal-Nikaas Server Error]', err);
  process.exit(1);
});
