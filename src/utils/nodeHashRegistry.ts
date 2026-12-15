/**
 * Jal-Nikaas: Node Hash Registry & Backend Hash Functions
 * 
 * Implements:
 * 1. Cryptographic and discrete Hash Functions for Node organization and indexing
 * 2. Key-based node mapping (N1, N2, ..., N12) with O(1) hash bucket lookup
 * 3. Detailed node dossier: depth, reasons, history, wider consequences, and calamity damage
 * 4. Spatial relative distance and flow vector matrix between nodes in each district/area
 */

import { encodeGeohash, haversineDistanceKm } from './geohashEngine';

export interface NodePreviousWaterloggingEvent {
  id: string;
  eventName: string;
  date: string;
  peakDepthCm: number;
  durationHours: number;
  season: 'MONSOON' | 'POST_MONSOON' | 'PRE_MONSOON';
  consequenceSummary: string;
}

export interface NodeCalamityDamageRecord {
  calamityName: string;
  year: number;
  peakSurgeLevelCm: number;
  financialLossLakhs: number;
  damagedCrops: string[];
  infrastructureImpact: string;
  recoveryIntervention: string;
}

export interface RelativeNodeVector {
  targetKey: string;
  targetNodeCode: string;
  targetName: string;
  distanceKm: number;
  directionCompass: 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';
  relativeElevationDiffMeters: number;
  canalInterconnection: string;
  hydraulicGradientPct: number;
}

export interface NodeHashRecord {
  key: string; // N1, N2, ..., N12
  nodeCode: string; // JN-001, ..., JN-012
  name: string;
  localNameBengali: string;
  localNameHindi: string;
  areaId: string;
  areaName: string;
  district: string;
  block: string;
  coordinates: {
    lat: number;
    lng: number;
  };
  elevationMeters: number;
  geohash: string; // 7-char Base32 Geohash
  hashCode: number; // 32-bit FNV-1a Hash integer
  hashBucketIndex: number; // Hash table slot index (0 - 31)

  // Live and physical telemetry
  currentWaterDepthCm: number;
  channelCapacityCm: number;
  capacityUtilizationPct: number;
  rateOfRiseCmHr: number;
  differentialCm: number;
  flowVelocityMs: number;
  hydraulicState: 'SAFE' | 'ELEVATED' | 'WARNING' | 'DANGER' | 'CRITICAL';
  sluiceStatus: 'OPEN' | 'PARTIAL' | 'CLOSED' | 'CHOKED';

  // Explicit requirements requested by user
  reasonsOfWaterlogging: string[];
  widerConsequencesRecorded: string[];
  previousHistoryOfWaterlogging: NodePreviousWaterloggingEvent[];
  damageDueToPreviousCalamities: NodeCalamityDamageRecord[];

  // Immediate and preventive action protocols for Panchayat
  immediateRecoverySteps: string[];
  preventiveHydraulicMeasures: string[];

  // Relative positions to other nodes in the catchment
  relativeNodes: RelativeNodeVector[];
}

/**
 * 32-bit FNV-1a Hash Function for String Keys
 * Used for deterministic backend hash table bucket distribution
 */
export function computeFnv1aHash(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
  }
  return hash >>> 0;
}

/**
 * Primary Master Node Hash Dataset
 * Keys: N1, N2, ..., N12
 */
export const RAW_NODE_HASH_RECORDS: Omit<NodeHashRecord, 'hashCode' | 'hashBucketIndex' | 'relativeNodes'>[] = [
  // ---------------- LOCALITY A: Diamond Harbour (N1, N2, N3) ----------------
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
    hydraulicState: 'SAFE',
    sluiceStatus: 'OPEN',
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
        season: 'PRE_MONSOON',
        consequenceSummary: 'Sluice flap choked; 140 hectares submerged up to 1.6m; road cut by floodwaters.',
      },
      {
        id: 'EVT-N1-02',
        eventName: 'Cyclone Yaas Saline Ingress Tide',
        date: 'May 26-28, 2021',
        peakDepthCm: 148,
        durationHours: 38,
        season: 'PRE_MONSOON',
        consequenceSummary: 'Estuary water backflow through damaged seal; crop root rot in Sarisha.',
      },
      {
        id: 'EVT-N1-03',
        eventName: 'Monsoon Flash Cloudburst Surging',
        date: 'July 14-16, 2024',
        peakDepthCm: 118,
        durationHours: 26,
        season: 'MONSOON',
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
    hydraulicState: 'SAFE',
    sluiceStatus: 'OPEN',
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
        season: 'MONSOON',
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
    hydraulicState: 'SAFE',
    sluiceStatus: 'OPEN',
    reasonsOfWaterlogging: ['Culvert barrel diameter inadequate during peak rainfall runoff.'],
    widerConsequencesRecorded: ['Road shoulder erosion on Highway 117 during flash storms.'],
    previousHistoryOfWaterlogging: [
      {
        id: 'EVT-N3-01',
        eventName: 'Highway Culvert Backwater Event',
        date: 'September 2023',
        peakDepthCm: 89,
        durationHours: 14,
        season: 'MONSOON',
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

  // ---------------- LOCALITY B: Kakdwip Island North Polder (N4, N5, N6) ----------------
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
    hydraulicState: 'DANGER',
    sluiceStatus: 'CLOSED',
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
        season: 'PRE_MONSOON',
        consequenceSummary: 'Muriganga river breached 65m dyke; entire north polder submerged in saline water for 4 days.',
      },
      {
        id: 'EVT-N4-02',
        eventName: 'Cyclone Bulbul Tidal Surge Overtopping',
        date: 'November 9-11, 2019',
        peakDepthCm: 135,
        durationHours: 44,
        season: 'POST_MONSOON',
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
    hydraulicState: 'SAFE',
    sluiceStatus: 'OPEN',
    reasonsOfWaterlogging: ['Slow gravity release into secondary tidal creek during neap tide.'],
    widerConsequencesRecorded: ['Delayed tillage in Namkhana chilli furrow fields.'],
    previousHistoryOfWaterlogging: [
      {
        id: 'EVT-N5-01',
        eventName: 'High Spring Tide Ponding',
        date: 'October 2023',
        peakDepthCm: 84,
        durationHours: 16,
        season: 'POST_MONSOON',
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
    localNameHindi: 'पाथरप्रतिमा नहर निकास एस-03',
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
    hydraulicState: 'SAFE',
    sluiceStatus: 'OPEN',
    reasonsOfWaterlogging: ['Silt bar formation at mouth of Gobadia river confluence.'],
    widerConsequencesRecorded: ['Occasional marshland ponding near salt-marsh boundary.'],
    previousHistoryOfWaterlogging: [
      {
        id: 'EVT-N6-01',
        eventName: 'River Silt Choke Event',
        date: 'November 2023',
        peakDepthCm: 76,
        durationHours: 20,
        season: 'POST_MONSOON',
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

  // ---------------- LOCALITY C: Basirhat Basin / Ichhamati Belt (N7, N8, N9) ----------------
  {
    key: 'N7',
    nodeCode: 'JN-007',
    name: 'Itinda Sluice Gate S-04',
    localNameBengali: 'ইটিন্ডা স্লুইস গেট এস-০৪',
    localNameHindi: 'इटिंडा स्लूस गेट एस-04',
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
    hydraulicState: 'WARNING',
    sluiceStatus: 'OPEN',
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
        season: 'MONSOON',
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
    hydraulicState: 'WARNING',
    sluiceStatus: 'OPEN',
    reasonsOfWaterlogging: ['Upstream vegetable belt runoff surging toward river; regulator approaching capacity limit.'],
    widerConsequencesRecorded: ['Riverbank field lowlands flooded; urgent pump mobilization needed.'],
    previousHistoryOfWaterlogging: [
      {
        id: 'EVT-N8-01',
        eventName: 'Ichhamati Monsoonal Swell',
        date: 'August 2023',
        peakDepthCm: 115,
        durationHours: 30,
        season: 'MONSOON',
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
    hydraulicState: 'SAFE',
    sluiceStatus: 'OPEN',
    reasonsOfWaterlogging: ['Stable bypass operation handling secondary runoff.'],
    widerConsequencesRecorded: ['Minor localized waterlogging on Hasnabad chilli plots.'],
    previousHistoryOfWaterlogging: [
      {
        id: 'EVT-N9-01',
        eventName: 'Secondary Runoff Surge',
        date: 'September 2023',
        peakDepthCm: 78,
        durationHours: 12,
        season: 'MONSOON',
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

  // ---------------- LOCALITY D: Singur-Haripal / Damodar Basin (N10, N11, N12) ----------------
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
    hydraulicState: 'WARNING',
    sluiceStatus: 'OPEN',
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
        season: 'MONSOON',
        consequenceSummary: '92,000 cusecs release overflowed Kana Damodar; 180 pan baroj enclosures wrecked.',
      },
      {
        id: 'EVT-N10-02',
        eventName: 'September 2023 Cloudburst',
        date: 'September 22, 2023',
        peakDepthCm: 112,
        durationHours: 32,
        season: 'MONSOON',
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
    hydraulicState: 'SAFE',
    sluiceStatus: 'OPEN',
    reasonsOfWaterlogging: ['Canal weed accumulation at siphon drop intake.'],
    widerConsequencesRecorded: ['Minor ponding on vegetable belt plots.'],
    previousHistoryOfWaterlogging: [
      {
        id: 'EVT-N11-01',
        eventName: 'Weed Siphon Blockage',
        date: 'July 2023',
        peakDepthCm: 86,
        durationHours: 15,
        season: 'MONSOON',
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
    hydraulicState: 'SAFE',
    sluiceStatus: 'OPEN',
    reasonsOfWaterlogging: ['Stable low-water flow into Kana Damodar.'],
    widerConsequencesRecorded: ['Trench drainage safe; Betel vine plots dry.'],
    previousHistoryOfWaterlogging: [
      {
        id: 'EVT-N12-01',
        eventName: 'High River Backwater',
        date: 'August 2021',
        peakDepthCm: 92,
        durationHours: 24,
        season: 'MONSOON',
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

/**
 * Computes compass direction from point 1 to point 2
 */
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

/**
 * Build Master Node Registry with Hash Codes and Relative Position Vectors
 */
export const NODE_HASH_REGISTRY: Record<string, NodeHashRecord> = {};
export const NODE_HASH_BUCKETS: Map<number, NodeHashRecord[]> = new Map();

// Initialize Hash Table
RAW_NODE_HASH_RECORDS.forEach((raw) => {
  const hashCode = computeFnv1aHash(raw.key);
  const hashBucketIndex = hashCode % 32;

  // Compute relative distances to all other nodes
  const relativeNodes: RelativeNodeVector[] = RAW_NODE_HASH_RECORDS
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

  const fullRecord: NodeHashRecord = {
    ...raw,
    hashCode,
    hashBucketIndex,
    relativeNodes,
  };

  NODE_HASH_REGISTRY[raw.key] = fullRecord;
  // Also index by nodeCode (e.g. JN-001)
  NODE_HASH_REGISTRY[raw.nodeCode.toUpperCase()] = fullRecord;

  // Add to hash bucket
  if (!NODE_HASH_BUCKETS.has(hashBucketIndex)) {
    NODE_HASH_BUCKETS.set(hashBucketIndex, []);
  }
  NODE_HASH_BUCKETS.get(hashBucketIndex)!.push(fullRecord);
});

/**
 * Backend Node Lookup using Hash Key (N1, N2, ...) or Location (Area, District)
 * O(1) performance via Hash Map
 */
export function lookupNodeByHashOrLocation(params: {
  key?: string; // e.g. "N1", "N4", "JN-001"
  query?: string; // generic text: "N1", "Diamond Harbour", "South 24 Parganas"
  district?: string;
  area?: string;
}): NodeHashRecord | null {
  const cleanKey = (params.key || params.query || '').trim().toUpperCase();

  // 1. Direct O(1) key lookup (N1, N2, JN-001, etc.)
  if (cleanKey && NODE_HASH_REGISTRY[cleanKey]) {
    return NODE_HASH_REGISTRY[cleanKey];
  }

  // 2. Hash code calculation and bucket probe
  const computedHash = computeFnv1aHash(cleanKey);
  const bucketIndex = computedHash % 32;
  const bucket = NODE_HASH_BUCKETS.get(bucketIndex);
  if (bucket) {
    const match = bucket.find((b) => b.key === cleanKey || b.nodeCode.toUpperCase() === cleanKey);
    if (match) return match;
  }

  // 3. Location / District / Area search fallback
  const searchLower = cleanKey.toLowerCase();
  const districtLower = (params.district || '').toLowerCase();
  const areaLower = (params.area || '').toLowerCase();

  const allRecords = Object.values(NODE_HASH_REGISTRY);

  // Exact district + area match
  if (districtLower || areaLower) {
    const locMatch = allRecords.find((r) => {
      const matchDist = !districtLower || r.district.toLowerCase().includes(districtLower);
      const matchArea = !areaLower || r.areaName.toLowerCase().includes(areaLower) || r.block.toLowerCase().includes(areaLower);
      return matchDist && matchArea;
    });
    if (locMatch) return locMatch;
  }

  // Name or keyword match
  const keywordMatch = allRecords.find((r) => {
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
