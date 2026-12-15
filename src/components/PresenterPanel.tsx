/**
 * Jal-Nikaas: Presenter panel (demo only)
 *
 * Hidden by default. Open with ?demo=1 in the address or Shift + D.
 * Sets the selected area's readings so the farmer screen changes live on stage.
 * Keys 1-4 and 0 work while the panel is open.
 */

import React, { useState } from 'react';
import { UserRole } from '../types';
import { CheckCircle2, TrendingUp, Undo2, Waves, RotateCcw, X, Presentation, Minus } from 'lucide-react';

import { DemoPreset } from '../utils/demoPresets';
export type { DemoPreset };

interface PresenterPanelProps {
  areaName: string;
  role: UserRole;
  onRoleChange: (role: UserRole) => void;
  onPreset: (preset: DemoPreset) => void;
  onReset: () => void;
  onClose: () => void;
}

const BUTTONS: Array<{ key: string; preset: DemoPreset; label: string; icon: React.ElementType; cls: string }> = [
  { key: '1', preset: 'clear', label: 'All clear', icon: CheckCircle2, cls: 'bg-[#1F7A4D] text-white' },
  { key: '2', preset: 'rising', label: 'Rising water', icon: TrendingUp, cls: 'bg-[#F5B83D] text-[#2A1800]' },
  { key: '3', preset: 'backflow', label: 'Backflow', icon: Undo2, cls: 'bg-[#A51D16] text-white' },
  { key: '4', preset: 'flood', label: 'Flood', icon: Waves, cls: 'bg-[#7A1410] text-white' },
];

export const PresenterPanel: React.FC<PresenterPanelProps> = ({ areaName, role, onRoleChange, onPreset, onReset, onClose }) => {
  const [small, setSmall] = useState(false);
  if (small) {
    return (
      <button
        type="button"
        onClick={() => setSmall(false)}
        aria-label="Open presenter panel"
        className="fixed bottom-4 left-4 z-50 flex h-12 w-12 items-center justify-center rounded-full bg-slate-900/90 text-white shadow-2xl"
      >
        <Presentation className="h-5 w-5" aria-hidden="true" />
      </button>
    );
  }
  return (
  <aside
    aria-label="Presenter panel"
    className="fixed bottom-4 right-4 z-50 w-64 rounded-2xl border border-slate-700 bg-slate-900/95 p-3 text-slate-100 shadow-2xl backdrop-blur"
  >
    <div className="mb-2 flex items-center justify-between">
      <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-300">
        <Presentation className="h-4 w-4" aria-hidden="true" />
        Presenter
      </span>
      <span className="flex gap-1">
        <button type="button" onClick={() => setSmall(true)} aria-label="Shrink presenter panel" className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white">
          <Minus className="h-4 w-4" />
        </button>
        <button type="button" onClick={onClose} aria-label="Hide presenter panel" className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white">
          <X className="h-4 w-4" />
        </button>
      </span>
    </div>
    <div className="mb-2 grid grid-cols-2 gap-1 rounded-xl bg-slate-800 p-1" role="group" aria-label="Screen">
      {(['farmer', 'officer'] as UserRole[]).map((r) => (
        <button
          key={r}
          type="button"
          onClick={() => onRoleChange(r)}
          aria-pressed={role === r}
          className={`min-h-9 rounded-lg text-sm font-bold ${role === r ? 'bg-white text-slate-900' : 'text-slate-300 hover:text-white'}`}
        >
          {r === 'farmer' ? 'Farmer' : 'Officer'}
        </button>
      ))}
    </div>
    <p className="mb-2 truncate text-xs text-slate-400">Area: {areaName}</p>
    <div className="grid grid-cols-2 gap-2">
      {BUTTONS.map((b) => {
        const Icon = b.icon;
        return (
          <button
            key={b.preset}
            type="button"
            onClick={() => onPreset(b.preset)}
            className={`flex min-h-11 items-center gap-1.5 rounded-xl px-2.5 text-sm font-bold active:scale-95 ${b.cls}`}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="flex-1 text-left">{b.label}</span>
            <kbd className="rounded bg-black/20 px-1 text-[11px] font-mono">{b.key}</kbd>
          </button>
        );
      })}
    </div>
    <button
      type="button"
      onClick={onReset}
      className="mt-2 flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-slate-600 text-sm font-semibold text-slate-200 hover:bg-slate-800"
    >
      <RotateCcw className="h-4 w-4" aria-hidden="true" />
      Reset sample data <kbd className="rounded bg-black/30 px-1 text-[11px] font-mono">0</kbd>
    </button>
    <p className="mt-2 text-[11px] text-slate-500">Shift + D hides this panel</p>
  </aside>
  );
};
