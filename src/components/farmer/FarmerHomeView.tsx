/**
 * Jal-Nikaas: Farmer Home (colour status + pull-up details sheet)
 *
 * Glance view: the whole card takes the colour of the current status
 * (green = all clear, amber = warning, red = danger, grey = no reading),
 * with one icon, one headline, one instruction and a big Listen button.
 * The white sheet at the bottom always shows field vs canal water levels;
 * pulling it up (tap or swipe) shows the full steps and the Panchayat call button.
 * Missing or faulty sensor data is never shown as safe.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  AgriculturalArea,
  LocationData,
  AlertItem,
  CropInfo,
  Language,
  AreaRecommendation,
  HistoricalIncident,
  AgriculturalPlot,
  FarmerTab,
  RiskThresholdConfig,
} from '../../types';
import { DEFAULT_THRESHOLDS } from '../../utils/riskEngine';
import { speechController, SpeechState } from '../../utils/speech';
import {
  ShieldCheck,
  AlertTriangle,
  AlertOctagon,
  WifiOff,
  MapPin,
  Volume2,
  Square,
  PhoneCall,
  ChevronUp,
  ChevronDown,
  Sprout,
  ArrowLeftRight,
} from 'lucide-react';

interface FarmerHomeViewProps {
  areas: AgriculturalArea[];
  selectedAreaId: string;
  onSelectArea: (areaId: string) => void;
  location: LocationData;
  alerts: AlertItem[];
  crops: CropInfo[];
  plots?: AgriculturalPlot[];
  recommendation?: AreaRecommendation;
  recentIncidents: HistoricalIncident[];
  language: Language;
  onNavigateTab: (tab: FarmerTab) => void;
  thresholds?: RiskThresholdConfig;
  onLanguageChange?: (lang: Language) => void;
  onSwitchToOfficer?: () => void;
}

type Tone = 'safe' | 'warn' | 'danger' | 'fault';

const TONES: Record<Tone, { bg: string; ink: string; disc: string; btnInk: string }> = {
  safe: { bg: '#1F7A4D', ink: '#FFFFFF', disc: '#2E9461', btnInk: '#1F7A4D' },
  warn: { bg: '#F5B83D', ink: '#2A1800', disc: '#FFD27A', btnInk: '#F5B83D' },
  danger: { bg: '#A51D16', ink: '#FFFFFF', disc: '#C2352C', btnInk: '#A51D16' },
  fault: { bg: '#475569', ink: '#FFFFFF', disc: '#64748B', btnInk: '#475569' },
};

export const FarmerHomeView: React.FC<FarmerHomeViewProps> = ({
  areas,
  selectedAreaId,
  onSelectArea,
  location,
  crops,
  recommendation,
  language,
  thresholds = DEFAULT_THRESHOLDS,
  onLanguageChange,
  onSwitchToOfficer,
}) => {
  const selectedArea = areas.find((a) => a.id === selectedAreaId) || areas[0];
  const tr = (bn: string, hi: string, en: string) => (language === 'bn' ? bn : language === 'hi' ? hi : en);

  const getLocalizedAreaName = (area: AgriculturalArea) => {
    if (language === 'bn') return area.localNameBengali || area.name;
    if (language === 'hi') return area.localNameHindi || area.name;
    return area.name;
  };

  // ---------- Status ----------
  const risk = location.riskLevel as string;
  const isFault = risk === 'SENSOR_FAULT' || location.farmSideSensor?.levelCm == null;
  const isCritical = risk === 'CRITICAL' || risk === 'SUBMERGENCE_ALERT';
  const isDanger = risk === 'DANGER' || risk === 'BACKFLOW_RISK';
  const isWarning = risk === 'WARNING';
  const tone: Tone = isFault ? 'fault' : isCritical || isDanger ? 'danger' : isWarning ? 'warn' : 'safe';
  const c = TONES[tone];

  const farmLevel = location.farmSideSensor?.levelCm ?? 0;
  const canalLevel = location.downstreamSensor?.levelCm ?? 0;
  const diff = location.differentialLevelCm;
  const isDrainingAway = diff > 0;
  const rate = location.rateOfRiseCmHr ?? 0;
  const dangerCm = thresholds.submergenceCriticalCm;
  const scaleMax = Math.max(100, Math.ceil(Math.max(farmLevel, canalLevel, dangerCm) / 25) * 25 + 25);
  const pct = (v: number) => `${Math.max(4, Math.min(100, (v / scaleMax) * 100))}%`;
  const isBackflow = !isFault && (!isDrainingAway || location.flowSensor?.direction === 'REVERSED');

  const tag = {
    safe: tr('সব ঠিক আছে', 'सब ठीक है', 'ALL CLEAR'),
    warn: tr('সতর্কতা', 'चेतावनी', 'WARNING'),
    danger: tr('বিপদ', 'खतरा', 'DANGER'),
    fault: tr('রিডিং নেই', 'रीडिंग नहीं', 'NO READING'),
  }[tone];

  let head: string;
  let sub: string;
  if (tone === 'fault') {
    head = tr('সেন্সর থেকে তথ্য আসছে না', 'सेंसर से डेटा नहीं आ रहा', 'Sensor is not reporting');
    sub = tr('জমি নিজে দেখে নিন। পঞ্চায়েতকে জানান।', 'खेत खुद देख लें। पंचायत को बताएँ।', 'Check your field yourself and tell the Panchayat.');
  } else if (tone === 'safe') {
    head = tr('আপনার জমির জল ঠিকমতো বেরোচ্ছে', 'आपके खेत से पानी ठीक से निकल रहा है', 'Your field is draining well');
    sub = tr('আজ কিছু করতে হবে না।', 'आज कुछ करने की ज़रूरत नहीं।', 'No action needed today.');
  } else if (isBackflow) {
    head = tr('খালের জল জমিতে ঢুকছে', 'नहर का पानी खेत में आ रहा है', 'Canal water is coming in');
    sub = tr('এখনই জল ঢোকার গেট বন্ধ করুন।', 'अभी इनलेट गेट बंद करें।', 'Close your inlet gate now.');
  } else if (tone === 'danger') {
    head = tr('জমি ডুবে যাচ্ছে', 'खेत में पानी भर रहा है', 'Field is flooding');
    sub = tr('এখনই ব্যবস্থা নিন। চারা ও যন্ত্রপাতি উঁচু জায়গায় সরান।', 'अभी कदम उठाएँ। पौधे और औज़ार ऊँची जगह पर ले जाएँ।', 'Act now. Move seedlings and tools to high ground.');
  } else {
    head =
      rate >= 0.5
        ? tr('জমিতে জল বাড়ছে', 'खेत में पानी बढ़ रहा है', 'Water is rising in your field')
        : tr('জমিতে জল বেশি জমেছে', 'खेत में पानी ज़्यादा भरा है', 'Water is high in your field');
    sub = tr('নিকাশী নালা পরিষ্কার রাখুন।', 'निकासी नालियाँ साफ़ रखें।', 'Keep your drains clear.');
  }

  const cm = tr('সেমি', 'सेमी', 'cm');
  const trendText =
    rate >= 0.5
      ? tr(`বাড়ছে +${rate.toFixed(1)} ${cm}/ঘণ্টা`, `बढ़ रहा है +${rate.toFixed(1)} ${cm}/घंटा`, `Rising +${rate.toFixed(1)} cm/h`)
      : rate <= -0.5
      ? tr(`কমছে ${rate.toFixed(1)} ${cm}/ঘণ্টা`, `घट रहा है ${rate.toFixed(1)} ${cm}/घंटा`, `Falling ${rate.toFixed(1)} cm/h`)
      : tr('স্থির', 'स्थिर', 'Steady');
  const trendColor = rate >= 0.5 ? '#B3261E' : '#0B5D43';

  const caption = isFault
    ? tr('শেষ সঠিক রিডিং দেখানো হচ্ছে।', 'आख़िरी सही रीडिंग दिखाई जा रही है।', 'Showing the last good reading.')
    : isDrainingAway
    ? tr(
        `আপনার জমি খালের চেয়ে ${Math.abs(diff).toFixed(1)} ${cm} উঁচুতে, তাই জল বেরিয়ে যাচ্ছে।`,
        `आपका खेत नहर से ${Math.abs(diff).toFixed(1)} ${cm} ऊँचा है, इसलिए पानी निकल रहा है।`,
        `Your field is ${Math.abs(diff).toFixed(1)} cm higher than the canal, so water drains out.`
      )
    : tr(
        `খালের জল আপনার জমির চেয়ে ${Math.abs(diff).toFixed(1)} ${cm} উঁচুতে, তাই জল ঢুকছে।`,
        `नहर का पानी आपके खेत से ${Math.abs(diff).toFixed(1)} ${cm} ऊँचा है, इसलिए पानी अंदर आ रहा है।`,
        `The canal is ${Math.abs(diff).toFixed(1)} cm higher than your field, so water flows in, not out.`
      );

  // Advisory text for voice
  const advisoryText =
    `${head}. ${sub} ` +
    (language === 'bn'
      ? recommendation?.farmerAdvisoryBengali || ''
      : language === 'hi'
      ? recommendation?.farmerAdvisoryHindi || ''
      : recommendation?.farmerAdvisory || '');

  // Immediate Action 1
  const getAction1 = () => {
    if (!isDrainingAway || isDanger || isCritical) {
      if (language === 'bn') {
        return {
          title: '১. ইনলেট গেট অবিলম্বে বন্ধ করুন',
          desc: 'খালের জলস্তর আপনার জমির চেয়ে বেশি। খালের জল যাতে জমিতে উল্টো না ঢোকে সেজন্য মাঠের মুখের গেট শক্ত করে বন্ধ রাখুন।',
          urgency: 'জরুরি পদক্ষেপ',
        };
      }
      if (language === 'hi') {
        return {
          title: '1. इनलेट गेट तुरंत बंद रखें',
          desc: 'नहर का पानी खेत से ऊंचा है। खेत में पानी घुसने से रोकने के लिए इनलेट गेट कसकर बंद करें।',
          urgency: 'तुरंत कार्रवाई',
        };
      }
      return {
        title: '1. Close Inlet Gate Immediately',
        desc: 'Canal water is higher than your field. Keep the field intake gate tightly shut to prevent backflow into crops.',
        urgency: 'Immediate Action',
      };
    }
    if (language === 'bn') {
      return {
        title: '১. নিকাশী মুখ খোলা রাখুন',
        desc: 'জমির জল স্বাভাবিকভাবে নেমে যাচ্ছে। নিকাশী নালার মুখে কোনো আবর্জনা থাকলে পরিষ্কার করে দিন।',
        urgency: 'স্বাভাবিক',
      };
    }
    if (language === 'hi') {
      return {
        title: '1. निकास मुख खुला रखें',
        desc: 'पानी खेत से बाहर निकल रहा है। नाली के मुहाने पर कचरा न जमने दें।',
        urgency: 'सामान्य',
      };
    }
    return {
      title: '1. Keep Outlet Ditch Clear',
      desc: 'Water is draining out smoothly toward the canal. Ensure the exit furrow is free of weed debris.',
      urgency: 'Normal',
    };
  };

  // Immediate Action 2
  const getAction2 = () => {
    if (farmLevel > 40 || isWarning || isCritical) {
      if (language === 'bn') {
        return {
          title: '২. জমির কোণায় কোদাল দিয়ে নালা কাটুন',
          desc: 'যেখানে জল জমে আছে সেখান থেকে খালের দিকে অতিরিক্ত পার্শ্ব-নালা কেটে দিন যাতে জল আটকে না থাকে।',
        };
      }
      if (language === 'hi') {
        return {
          title: '2. खेत के कोनों पर निकासी नाली काटें',
          desc: 'जमे हुए पानी को निकालने के लिए मेड़ के किनारे छोटी नालियां बनाएं ताकि पानी तुरंत निकल सके।',
        };
      }
      return {
        title: '2. Dig Side Furrows to Drain Water',
        desc: 'Cut drainage trenches along low spots to allow ponded water to quickly run off into secondary ditches.',
      };
    }
    if (language === 'bn') {
      return {
        title: '২. মাচার ফসল ও আইল পর্যবেক্ষণ করুন',
        desc: 'পটল বা লঙ্কা গাছের গোড়ার মাটি পরীক্ষা করুন। জমিতে অতিরিক্ত আর্দ্রতা যেন শিকড় নষ্ট না করে।',
      };
    }
    if (language === 'hi') {
      return {
        title: '2. मचान की फसलों व मेड़ का निरीक्षण करें',
        desc: 'परवल या मिर्च की जड़ों की नमी जांचें। जड़ों में अत्यधिक पानी न टिकने दें।',
      };
    }
    return {
      title: '2. Inspect Crop Roots and Bunds',
      desc: 'Verify soil aeration around sensitive vegetable roots (pointed gourd, chilli) to avoid stagnation.',
    };
  };

  // Immediate Action 3
  const getAction3 = () => {
    if (language === 'bn') {
      return {
        title: '৩. পাকা সবজি দ্রুত তুলে উঁচু স্থানে রাখুন',
        desc: 'বৃষ্টি বাড়ার আগেই পাকা পটল, বেগুন বা লঙ্কা তুলে নিরাপদ উঁচু মাচায় বা ঘরে সংরক্ষণ করুন।',
      };
    }
    if (language === 'hi') {
      return {
        title: '3. पकी सब्जी तुरंत सुरक्षित स्थान पर रखें',
        desc: 'भारी बारिश या जलभराव से पहले पकी हुई फसल तोड़कर सुरक्षित ऊंचे स्थान पर रखें।',
      };
    }
    return {
      title: '3. Harvest Ready Vegetables Early',
      desc: 'Pick mature crops before standing water causes root asphyxiation or fungal fruit rot.',
    };
  };

  const action1 = getAction1();
  const action2 = getAction2();
  const action3 = getAction3();
  const actions = tone === 'safe' ? [action1, action2] : [action1, action2, action3];
  const stripNum = (s: string) => s.replace(/^[0-9১২৩]\.\s*/, '');

  const areaCrops = crops.filter((cr) => selectedArea.primaryCropIds.includes(cr.id));

  // ---------- Voice ----------
  const [speech, setSpeech] = useState<SpeechState | null>(null);
  useEffect(() => speechController.subscribe(setSpeech), []);
  const speaking = !!speech?.speaking;
  const toggleSpeech = () => {
    if (speaking) speechController.stop();
    else speechController.speak(advisoryText, language);
  };

  // ---------- Sheet ----------
  const [open, setOpen] = useState(false);
  const touchY = useRef<number | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    touchY.current = e.touches[0].clientY;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (touchY.current == null) return;
    const dy = e.changedTouches[0].clientY - touchY.current;
    if (dy < -40) setOpen(true);
    if (dy > 40) setOpen(false);
    touchY.current = null;
  };

  // During an amber or red alert the farmer sees only this screen, full-screen (no app header, tabs or footer).
  const fullScreen = tone === 'warn' || tone === 'danger';

  const StatusIcon = tone === 'safe' ? ShieldCheck : tone === 'fault' ? WifiOff : tone === 'danger' ? AlertOctagon : AlertTriangle;
  const phone = selectedArea.panchayat?.contactPhone;

  return (
    <div
      className={fullScreen ? 'fixed inset-0 z-40 overflow-y-auto' : 'mx-auto w-full max-w-md'}
      style={fullScreen ? { background: c.bg } : undefined}
    >
      <div
        className={`relative mx-auto w-full max-w-md overflow-hidden ${fullScreen ? '' : 'rounded-[2rem] shadow-lg'}`}
        style={{
          background: c.bg,
          color: c.ink,
          height: fullScreen ? 'max(780px, 100svh)' : 'max(720px, calc(100svh - 190px))',
        }}
      >
        {/* Area picker */}
        <div className="flex items-center gap-2 px-4 pt-4">
          <MapPin className="h-5 w-5 shrink-0" aria-hidden="true" />
          <label className="sr-only" htmlFor="farmer-area">
            {tr('এলাকা', 'क्षेत्र', 'Area')}
          </label>
          <select
            id="farmer-area"
            value={selectedArea.id}
            onChange={(e) => onSelectArea(e.target.value)}
            className="min-h-11 w-full cursor-pointer rounded-full border-2 bg-transparent px-3 text-base font-bold outline-none"
            style={{ borderColor: c.ink, color: c.ink }}
          >
            {areas.map((a) => (
              <option key={a.id} value={a.id} style={{ color: '#10201A' }}>
                {getLocalizedAreaName(a)}
              </option>
            ))}
          </select>
          {location.telemetrySource === 'PI_BENCH' && (
            <span
              className="shrink-0 rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wide"
              style={{ borderColor: c.ink, color: c.ink }}
              title="Live Raspberry Pi bench sensor reading"
            >
              LIVE PI
            </span>
          )}
        </div>

        {fullScreen && onLanguageChange && (
          <div className="flex items-center justify-between gap-2 px-4 pt-2">
            {onSwitchToOfficer ? (
              <button
                type="button"
                onClick={onSwitchToOfficer}
                title="Prototype only: switch to the Panchayat officer view"
                className="flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-bold opacity-70 hover:opacity-100"
                style={{ color: c.ink, border: `1.5px solid ${c.ink}` }}
              >
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                {tr('অফিসার', 'अधिकारी', 'Officer')}
              </button>
            ) : (
              <span />
            )}
          <div role="group" aria-label="Language">
            <div className="flex gap-0.5 rounded-full border-2 p-0.5" style={{ borderColor: c.ink }}>
              {(['en', 'bn', 'hi'] as Language[]).map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => onLanguageChange(l)}
                  aria-pressed={language === l}
                  className="h-9 min-w-11 rounded-full px-2 text-sm font-bold"
                  style={language === l ? { background: c.ink, color: c.btnInk } : { color: c.ink }}
                >
                  {l === 'en' ? 'EN' : l === 'bn' ? 'বাং' : 'हिं'}
                </button>
              ))}
            </div>
          </div>
          </div>
        )}

        {/* Hero: full when sheet is down, compact when pulled up */}
        {!open ? (
          <div className="flex flex-col items-center gap-3 px-6 pt-6 text-center">
            <div className="flex h-24 w-24 items-center justify-center rounded-full" style={{ background: c.disc }}>
              <StatusIcon className="h-12 w-12" strokeWidth={2.2} aria-hidden="true" />
            </div>
            <p className="text-sm font-extrabold tracking-[0.12em]">{tag}</p>
            <h2 className="text-3xl font-black leading-tight">{head}</h2>
            <p className="text-lg font-semibold leading-snug">{sub}</p>
            <button
              type="button"
              onClick={toggleSpeech}
              aria-label={speaking ? tr('থামান', 'रोकें', 'Stop') : tr('শুনুন', 'सुनें', 'Listen')}
              className="mt-1 flex h-24 w-24 flex-col items-center justify-center gap-1 rounded-full text-sm font-extrabold active:scale-95"
              style={{ background: c.ink, color: c.btnInk }}
            >
              {speaking ? <Square className="h-8 w-8" aria-hidden="true" /> : <Volume2 className="h-9 w-9" aria-hidden="true" />}
              {speaking ? tr('থামান', 'रोकें', 'Stop') : tr('শুনুন', 'सुनें', 'Listen')}
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-3 px-4 pt-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full" style={{ background: c.disc }}>
              <StatusIcon className="h-7 w-7" strokeWidth={2.4} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-extrabold tracking-[0.1em]">{tag}</p>
              <h2 className="text-xl font-black leading-tight">{head}</h2>
            </div>
            <button
              type="button"
              onClick={toggleSpeech}
              aria-label={speaking ? tr('থামান', 'रोकें', 'Stop') : tr('শুনুন', 'सुनें', 'Listen')}
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full active:scale-95"
              style={{ background: c.ink, color: c.btnInk }}
            >
              {speaking ? <Square className="h-5 w-5" aria-hidden="true" /> : <Volume2 className="h-6 w-6" aria-hidden="true" />}
            </button>
          </div>
        )}

        {/* Pull-up sheet */}
        <section
          className="absolute inset-x-0 bottom-0 flex flex-col rounded-t-[1.75rem] bg-white text-[#10201A] shadow-[0_-6px_24px_rgba(0,0,0,0.18)] transition-[height] duration-300 ease-out"
          style={{ height: open ? `calc(100% - ${fullScreen && onLanguageChange ? 210 : 164}px)` : '268px' }}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
          aria-label={tr('বিস্তারিত', 'विवरण', 'Details')}
        >
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            className="flex flex-col items-center gap-1.5 px-5 pb-1 pt-2.5 text-sm font-bold text-slate-600"
          >
            <span className="h-1.5 w-11 rounded-full bg-slate-300" aria-hidden="true" />
            <span className="flex items-center gap-1">
              {open ? <ChevronDown className="h-4 w-4" aria-hidden="true" /> : <ChevronUp className="h-4 w-4" aria-hidden="true" />}
              {open
                ? tr('বিস্তারিত লুকান', 'विवरण छिपाएँ', 'Hide details')
                : tr('বিস্তারিত দেখতে উপরে টানুন', 'विवरण के लिए ऊपर खींचें', 'Swipe up for details and steps')}
            </span>
          </button>

          <div className="flex-1 overflow-y-auto px-5 pb-5">
            {/* Water levels: always visible */}
            <div className="space-y-2.5 pt-1">
              <div>
                <div className="flex justify-between text-[15px] font-semibold text-slate-600">
                  <span>{tr('আপনার জমির জল', 'आपके खेत का पानी', 'Water in your field')}</span>
                  <span className="font-bold" style={{ color: trendColor }}>{trendText}</span>
                </div>
                <div className="relative mt-1 h-8 overflow-hidden rounded-lg bg-slate-100">
                  <div className="flex h-full items-center rounded-lg bg-[#0B5D43] pl-2.5 text-[15px] font-extrabold text-white" style={{ width: pct(farmLevel) }}>
                    {farmLevel.toFixed(1)} {cm}
                  </div>
                  <div className="absolute inset-y-0 border-l-2 border-dashed border-red-700" style={{ left: pct(dangerCm) }} aria-hidden="true" />
                </div>
              </div>
              <div>
                <div className="flex justify-between text-[15px] font-semibold text-slate-600">
                  <span>{tr('খালের জল', 'नहर का पानी', 'Water in canal')}</span>
                  <span className="text-sm font-bold text-red-700">{tr(`বিপদসীমা ${dangerCm} ${cm}`, `खतरा ${dangerCm} ${cm}`, `Danger at ${dangerCm} cm`)}</span>
                </div>
                <div className="relative mt-1 h-8 overflow-hidden rounded-lg bg-slate-100">
                  <div className="flex h-full items-center rounded-lg bg-[#1E5AA8] pl-2.5 text-[15px] font-extrabold text-white" style={{ width: pct(canalLevel) }}>
                    {canalLevel.toFixed(1)} {cm}
                  </div>
                  <div className="absolute inset-y-0 border-l-2 border-dashed border-red-700" style={{ left: pct(dangerCm) }} aria-hidden="true" />
                </div>
              </div>
              <p className="text-[15px] leading-snug text-slate-600">{caption}</p>
            </div>

            {open && (
              <>
                <h3 className="mt-5 text-lg font-extrabold">{tr('এখন কী করবেন', 'अभी क्या करें', 'What to do now')}</h3>
                <ol className="mt-2 space-y-2">
                  {actions.map((a, i) => (
                    <li key={i} className="flex gap-3 rounded-xl border border-slate-200 p-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0B5D43] font-extrabold text-white">{i + 1}</span>
                      <div className="min-w-0">
                        <p className="text-base font-bold leading-snug">{stripNum(a.title)}</p>
                        <p className="text-sm text-slate-600">{a.desc}</p>
                      </div>
                    </li>
                  ))}
                </ol>

                {areaCrops.length > 0 && (
                  <div className="mt-4">
                    <h3 className="flex items-center gap-1.5 text-base font-extrabold">
                      <Sprout className="h-5 w-5 text-[#0B5D43]" aria-hidden="true" />
                      {tr('আপনার ফসল', 'आपकी फसल', 'Your crops')}
                    </h3>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {areaCrops.map((cr) => {
                        const atRisk = farmLevel > cr.maxStandingWaterCm;
                        return (
                          <span
                            key={cr.id}
                            className={`rounded-full border-2 px-3 py-1 text-sm font-bold ${atRisk ? 'border-red-300 bg-red-50 text-red-800' : 'border-emerald-300 bg-emerald-50 text-emerald-800'}`}
                          >
                            {atRisk ? tr('ঝুঁকি: ', 'खतरा: ', 'At risk: ') : '✓ '}
                            {tr(cr.localNameBengali, cr.localNameHindi, cr.name)}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}

                {phone && (
                  <a
                    href={`tel:${phone}`}
                    className="mt-5 flex min-h-14 items-center justify-center gap-3 rounded-2xl bg-[#0B5D43] px-4 text-white active:scale-95"
                  >
                    <PhoneCall className="h-6 w-6" aria-hidden="true" />
                    <span className="text-left">
                      <span className="block text-base font-extrabold">{tr('গ্রাম পঞ্চায়েতকে ফোন করুন', 'ग्राम पंचायत को फ़ोन करें', 'Call Gram Panchayat')}</span>
                      <span className="block font-mono text-sm">{phone}</span>
                    </span>
                  </a>
                )}
                <p className="mt-3 text-center text-sm text-slate-500">
                  {tr('ডেমো ডেটা, আসল রিডিং নয়', 'डेमो डेटा, असली रीडिंग नहीं', 'Demo data, not live readings')}
                </p>
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
