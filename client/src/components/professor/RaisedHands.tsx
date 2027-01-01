import React from 'react';
import { Check, Hand, Phone, Video } from 'lucide-react';
import { Language } from '../../types';
import { t, tf } from '../../i18n';

/** The students who have raised their hand. Calling one lowers the hand by itself as soon as the two
 *  talk; the tick lowers it without a call. Either way it goes down on the student's screen too. */
export const RaisedHands: React.FC<{
  hands: { cabinNumber: number; studentName: string }[];
  language: Language;
  /** In front of the broadcast studio or an open document (z 1040), below the calls. */
  floating?: boolean;
  onCall: (cabin: number) => void;
  onLower: (cabins: number[]) => void;
}> = ({ hands, language, floating = false, onCall, onLower }) => {
  const CallIcon = floating ? Phone : Video;
  return (
    <div className={floating ? 'fixed bottom-4 inset-x-0 z-[1045] px-4 flex justify-center pointer-events-none' : 'mb-4'}>
      <div className={`px-4 py-3 rounded-xl ring-1 flex flex-wrap items-center justify-between gap-3 pointer-events-auto ${floating ? 'glass-panel-elevated ring-orange-400/60 max-w-4xl' : 'bg-orange-500/10 ring-orange-400/40'}`} role="alert">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="flex items-center gap-2 text-sm font-semibold text-orange-200">
            <Hand className="w-4 h-4 text-orange-400" aria-hidden />
            {t(language, 'core.studentsNeedHelp')}
          </span>
          <div className="flex items-center gap-2 flex-wrap">
            {hands.map((h) => (
              <span key={h.cabinNumber} className="inline-flex items-stretch rounded-md overflow-hidden bg-orange-500 text-white">
                <button onClick={() => onCall(h.cabinNumber)} title={t(language, floating ? 'core.startVoiceWithStudentTip' : 'core.startVideoWithStudentTip')}
                  className="btn-sm inline-flex items-center gap-1.5 hover:bg-orange-400 text-xs font-semibold">
                  <CallIcon className="w-3.5 h-3.5" aria-hidden />
                  {tf(language, 'core.cabinN', { n: String(h.cabinNumber).padStart(2, '0') })} · {h.studentName}
                </button>
                <button onClick={() => onLower([h.cabinNumber])} title={t(language, 'core.handSeenTip')} aria-label={t(language, 'core.handSeenTip')}
                  className="px-2 border-s border-white/30 hover:bg-orange-400 inline-flex items-center">
                  <Check className="w-3.5 h-3.5" aria-hidden />
                </button>
              </span>
            ))}
          </div>
        </div>
        {hands.length > 1 && <button onClick={() => onLower(hands.map((h) => h.cabinNumber))} className="btn-ghost btn-sm">{t(language, 'core.lowerAllHands')}</button>}
      </div>
    </div>
  );
};
