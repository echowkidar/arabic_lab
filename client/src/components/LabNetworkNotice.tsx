import React, { useEffect, useState } from 'react';
import { RefreshCw, WifiOff, X } from 'lucide-react';
import type { Language } from '../types';
import { isRtl, t } from '../i18n';
import { moveOver, watchNetwork, type NetworkState } from '../services/labNetwork';

const language = (): Language => { try { const v = localStorage.getItem('arabic_lab_lang'); return v === 'ar' || v === 'ur' ? v : 'en'; } catch { return 'en'; } };

/** Desktop app: says that it changes to the lab network, or asks when that would cut something off. */
export const LabNetworkNotice: React.FC = () => {
  const [state, setState] = useState<NetworkState>('ok');
  const [going, setGoing] = useState(false);
  const [hidden, setHidden] = useState(false); // until the next time
  useEffect(() => watchNetwork((s) => { setState(s); if (s !== 'ask') setHidden(false); }), []);
  if (state === 'ok' || (state === 'ask' && hidden && !going)) return null;

  const lang = language();
  const moving = going || state === 'moving';
  const go = async () => { setGoing(true); if (!(await moveOver())) setGoing(false); };
  return (
    // Under the "no connection" badge of the professor, above every window.
    <div className="fixed top-14 inset-x-0 z-[1200] flex justify-center px-3 pointer-events-none" dir={isRtl(lang) ? 'rtl' : 'ltr'}>
      <div role="status" className="glass-panel-elevated pointer-events-auto flex flex-wrap items-center gap-3 max-w-xl px-4 py-3 shadow-lg text-sm text-slate-200">
        {moving ? <RefreshCw className="w-4 h-4 shrink-0 animate-spin text-emerald-400" aria-hidden /> : <WifiOff className="w-4 h-4 shrink-0 text-amber-300" aria-hidden />}
        <span className="flex-1 basis-56 leading-relaxed">{t(lang, moving ? 'core.netMoving' : 'core.netAsk')}</span>
        {!moving && <button type="button" onClick={() => void go()} className="btn-primary btn-sm">{t(lang, 'core.netSwitch')}</button>}
        {!moving && (
          <button type="button" onClick={() => setHidden(true)} className="btn-ghost btn-sm" title={t(lang, 'core.netLater')} aria-label={t(lang, 'core.netLater')}>
            <X className="w-4 h-4" aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
};
