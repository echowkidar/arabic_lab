import React from 'react';
import { CircleCheck, TriangleAlert } from 'lucide-react';

const tones = {
  error: 'bg-red-500/10 border-red-500/30 text-red-200',
  success: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-200',
  warning: 'bg-amber-500/10 border-amber-500/30 text-amber-200',
};

export const Notice: React.FC<{ tone?: keyof typeof tones; children: React.ReactNode }> = ({ tone = 'error', children }) => (
  <div role={tone === 'error' ? 'alert' : 'status'} className={`flex items-start gap-2 text-sm border rounded-lg px-3 py-2 ${tones[tone]}`}>
    {tone === 'success'
      ? <CircleCheck className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
      : <TriangleAlert className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />}
    <div className="min-w-0 flex-1">{children}</div>
  </div>
);
