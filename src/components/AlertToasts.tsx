/**
 * Jal-Nikaas: live alert pop-ups for the Panchayat officer view.
 * Each new alert shows for a few seconds; clicking one opens the Alert Centre.
 */

import React from 'react';
import { BellRing, X } from 'lucide-react';

export interface AlertToast {
  id: string;
  nodeCode: string;
  locationName: string;
  severity: string;
  category: string;
  smsTo?: string;
}

interface AlertToastsProps {
  toasts: AlertToast[];
  onOpen: () => void;
  onDismiss: (id: string) => void;
}

export const AlertToasts: React.FC<AlertToastsProps> = ({ toasts, onOpen, onDismiss }) => {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed right-4 top-4 z-50 flex w-80 flex-col gap-2" role="status" aria-live="polite">
      {toasts.map((t) => {
        const critical = t.severity === 'CRITICAL';
        return (
          <div
            key={t.id}
            className={`flex items-start gap-3 rounded-2xl border-l-0 p-3 text-white shadow-2xl ${critical ? 'bg-[#A51D16]' : 'bg-[#8A5A00]'}`}
          >
            <BellRing className="mt-0.5 h-5 w-5 shrink-0 animate-pulse" aria-hidden="true" />
            <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
              <p className="text-sm font-extrabold">
                New {critical ? 'danger' : 'warning'} alert · {t.nodeCode}
              </p>
              <p className="truncate text-sm opacity-90">{t.locationName}</p>
              {t.smsTo && <p className="mt-0.5 text-xs opacity-80">SMS sent to {t.smsTo}</p>}
              <p className="mt-1 text-xs font-semibold underline">Open Alert Centre</p>
            </button>
            <button type="button" onClick={() => onDismiss(t.id)} aria-label="Dismiss" className="rounded-md p-0.5 opacity-80 hover:opacity-100">
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
