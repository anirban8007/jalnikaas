/**
 * Jal-Nikaas: Farmer Interface Navigation Bar
 * High-contrast, large touch-friendly tabs with minimal clutter
 */

import React from 'react';
import { FarmerTab, Language } from '../../types';
import { Home, Bell, Map, Activity } from 'lucide-react';

interface FarmerNavigationProps {
  activeTab: FarmerTab;
  onTabChange: (tab: FarmerTab) => void;
  language: Language;
  unreadAlertCount: number;
}

export const FarmerNavigation: React.FC<FarmerNavigationProps> = ({
  activeTab,
  onTabChange,
  language,
  unreadAlertCount,
}) => {
  // Labels are inline so this navigation stays localized without another i18n entry.
  const L = (bn: string, hi: string, en: string) => (language === 'bn' ? bn : language === 'hi' ? hi : en);
  const tabs = [
    { id: 'home' as FarmerTab, label: L('হোম', 'होम', 'Home'), icon: Home },
    { id: 'monitoring' as FarmerTab, label: L('লাইভ', 'लाइव', 'Live'), icon: Activity },
    { id: 'alerts' as FarmerTab, label: L('সতর্কতা', 'अलर्ट', 'Alerts'), icon: Bell, badge: unreadAlertCount },
    { id: 'map' as FarmerTab, label: L('মানচিত্র', 'नक्शा', 'Map'), icon: Map },
  ];

  return (
    <nav className="border-b border-emerald-100 bg-emerald-50/70 sticky top-0 z-30 shadow-xs backdrop-blur-sm">
      <div className="mx-auto max-w-7xl px-3 sm:px-6">
        <div className="grid grid-cols-4 gap-2 py-2">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => onTabChange(tab.id)}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl px-2 py-2.5 text-sm sm:text-base font-black transition-all ${
                  isActive
                    ? 'bg-emerald-700 text-white shadow-sm ring-1 ring-emerald-600'
                    : 'text-slate-700 hover:bg-emerald-100/70 hover:text-slate-900'
                }`}
              >
                <Icon className={`h-6 w-6 ${isActive ? 'text-emerald-200' : 'text-emerald-700'}`} />
                <span>{tab.label}</span>
                {tab.badge !== undefined && tab.badge > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] font-extrabold ${
                      isActive ? 'bg-red-500 text-white' : 'bg-red-100 text-red-700'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
};