import React from 'react';
import { WifiOff } from 'lucide-react';
import { Language } from '../../types';
import { t } from '../../i18n';
import { useConnected } from '../../services/socket';

/** Connected to the lab server, or trying again. Text and sign say it, not only the colour.
 *  "No connection" shows after a second, so it does not flash up while a page is only just loading. */
export const ConnectionBadge: React.FC<{ language: Language }> = ({ language }) => {
  const connected = useConnected();
  return (
    <span role="status" className={`status-badge ${connected ? 'status-online' : 'status-in-call animate-[fadeIn_0.3s_ease_1s_both]'}`}>
      {connected ? <span className="pulse-dot" /> : <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden />}
      <span>{t(language, connected ? 'student.connected' : 'student.reconnecting')}</span>
    </span>
  );
};
