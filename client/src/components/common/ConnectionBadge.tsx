import React, { useEffect, useRef, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { Language } from '../../types';
import { t } from '../../i18n';
import { useConnected } from '../../services/socket';

/** Connected to the lab server, or trying again. Text and sign say it, not only the colour.
 *  "No connection" shows after a second, so it does not flash up while a page is only just loading.
 *  `staff`: nothing while all is well. When the server is lost it comes up over the page, where it
 *  stays in view (the grid of cabins is old news then), and "Connected" stays a moment after the return. */
export const ConnectionBadge: React.FC<{ language: Language; staff?: boolean }> = ({ language, staff }) => {
  const connected = useConnected();
  // Staff only: from a second after the server is lost until four seconds after it is back.
  const [outage, setOutage] = useState(false);
  // Until the first connection the page is only loading, and a busy server (a whole class signing in)
  // can take several seconds: wait longer before calling that a lost server.
  const hadServer = useRef(false);
  useEffect(() => {
    if (!staff) return;
    if (connected) hadServer.current = true;
    const id = window.setTimeout(() => setOutage(!connected), connected ? 4000 : hadServer.current ? 1000 : 10000);
    return () => clearTimeout(id);
  }, [staff, connected]);
  if (staff && !outage) return null;

  const badge = (
    <span role="status" className={`status-badge ${connected ? 'status-online' : 'status-in-call'} ${staff ? '!text-sm !whitespace-normal text-center !px-4 !py-2' : connected ? '' : 'animate-[fadeIn_0.3s_ease_1s_both]'}`}>
      {connected ? <span className="pulse-dot" /> : <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden />}
      <span>{t(language, connected ? 'student.connected' : staff ? 'staff.noConnection' : 'student.reconnecting')}</span>
    </span>
  );
  if (!staff) return badge;
  return (
    // Above open windows too (their backdrop is 999), and never in the way of a click.
    <div className="fixed top-2 inset-x-0 z-[1050] flex justify-center px-2 pointer-events-none">
      <div className="rounded-full bg-[var(--bg-surface-elevated)] shadow-lg">{badge}</div>
    </div>
  );
};
