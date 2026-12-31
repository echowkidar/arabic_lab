import React, { useState, useEffect } from 'react';
import { User, MonitoringLog, Language } from '../types';
import { X, KeyRound, Power, History, CircleCheck, RefreshCw, Eye, Headphones, Video, Download, MonitorDown, Laptop, Info } from 'lucide-react';
import { fetchUsers, fetchCabins, updateCabinPermissions, resetPassword, toggleUserActive, fetchAuditLogs, SERVER_URL, listLearners, resetLearnerPin, changeOwnPassword, emitAuthFailure } from '../services/api';
import { t, tf } from '../i18n';
import { formatDateTime } from '../services/recorder';
import { socket } from '../services/socket';
import { CabinPasswordForm } from './CabinPasswordForm';

type Perm = { allowPeerCalls: boolean; allowLogout: boolean };

const Toggle: React.FC<{ on: boolean; onChange: (v: boolean) => void; label: string }> = ({ on, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={on}
    aria-label={label}
    title={label}
    onClick={() => onChange(!on)}
    className="switch"
  >
    <span className="switch-knob" />
  </button>
);

// The signed-in professor / admin changes their own password.
const OwnPasswordForm: React.FC<{ language: Language; onCancel: () => void }> = ({ language, onCancel }) => {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next !== again) { setErr(t(language, 'staff.pwMismatch')); return; }
    setErr(null); setSaving(true);
    try {
      await changeOwnPassword(current, next);
      emitAuthFailure('PASSWORD_CHANGED'); // to the sign-in page, even if the live connection is down
    } catch (e: any) { setErr(e.message); setSaving(false); }
  };

  const fields = [
    { id: 'own-current', label: t(language, 'staff.currentPassword'), value: current, set: setCurrent, autoComplete: 'current-password' },
    { id: 'own-new', label: t(language, 'staff.newPasswordPh'), value: next, set: setNext, autoComplete: 'new-password' },
    { id: 'own-again', label: t(language, 'staff.repeatPassword'), value: again, set: setAgain, autoComplete: 'new-password' },
  ];

  return (
    <form onSubmit={save} className="glass-panel p-4 mb-4 space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-slate-400" aria-hidden="true" />{t(language, 'staff.changeMine')}
        </h3>
        <p className="text-xs text-slate-400 mt-1">{t(language, 'staff.changeMineNote')}</p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {fields.map((f, i) => (
          <div key={f.id}>
            <label htmlFor={f.id} className="field-label">{f.label}</label>
            <input id={f.id} type="password" value={f.value} onChange={(e) => f.set(e.target.value)} required
              minLength={i === 0 ? undefined : 6} autoComplete={f.autoComplete} autoFocus={i === 0} className="input w-full" />
          </div>
        ))}
      </div>
      {err && <div className="text-sm text-red-300 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2" role="alert">{err}</div>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="btn-ghost">{t(language, 'cancel')}</button>
        <button type="submit" disabled={saving} className="btn-primary">{t(language, 'staff.savePassword')}</button>
      </div>
    </form>
  );
};

// Roll No + PIN student profiles (used for voice recordings on shared cabins).
const LearnersPanel: React.FC<{ language: Language }> = ({ language }) => {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof listLearners>>>([]);
  const [query, setQuery] = useState('');
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { listLearners().then(setRows).catch((e) => setErr(e.message)); }, []);

  const doReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetFor) return;
    try {
      await resetLearnerPin(resetFor, pin);
      setMsg(t(language, 'pinReset'));
      setResetFor(null); setPin('');
      setTimeout(() => setMsg(null), 3000);
    } catch (e: any) { setErr(e.message); }
  };

  const q = query.trim().toLowerCase();
  const visible = rows.filter((r) => !q || (r.name || '').toLowerCase().includes(q) || (r.rollNo || '').toLowerCase().includes(q));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t(language, 'searchStudent')}
          className="input w-64" />
        {msg && <span className="text-xs text-emerald-300 flex items-center gap-1"><CircleCheck className="w-4 h-4" aria-hidden="true" />{msg}</span>}
      </div>
      {err && <div className="text-sm text-red-300 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{err}</div>}
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-white/10 text-slate-400 text-xs">
            <th className="pb-3 px-3">{t(language, 'rollNo')}</th>
            <th className="pb-3 px-3">{t(language, 'fullName')}</th>
            <th className="pb-3 px-3">{t(language, 'myRecordings')}</th>
            <th className="pb-3 px-3">{t(language, 'date')}</th>
            <th className="pb-3 px-3 text-right" />
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {visible.length === 0 && <tr><td colSpan={5} className="py-8 text-center text-slate-500">—</td></tr>}
          {visible.map((r) => (
            <tr key={r.id} className="hover:bg-white/[0.03]">
              <td className="py-2.5 px-3 font-medium text-slate-300">{r.rollNo}</td>
              <td className="py-2.5 px-3 text-slate-100">{r.name}</td>
              <td className="py-2.5 px-3 text-slate-300">{r._count.recordings}</td>
              <td className="py-2.5 px-3 text-slate-400">{formatDateTime(r.createdAt).date}</td>
              <td className="py-2.5 px-3 text-right">
                {resetFor === r.id ? (
                  <form onSubmit={doReset} className="inline-flex items-center gap-2">
                    <input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} required minLength={4} maxLength={6} inputMode="numeric"
                      placeholder={t(language, 'staff.newPin')} aria-label={t(language, 'staff.newPin')} className="input w-28 font-mono tracking-widest" autoFocus />
                    <button type="submit" className="btn-primary btn-sm">{t(language, 'save')}</button>
                    <button type="button" onClick={() => { setResetFor(null); setPin(''); }} className="btn-ghost btn-sm">{t(language, 'cancel')}</button>
                  </form>
                ) : (
                  <button onClick={() => { setResetFor(r.id); setPin(''); }} className="btn-outline btn-sm">
                    <KeyRound className="w-3.5 h-3.5" aria-hidden="true" /><span>{t(language, 'resetPin')}</span>
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

interface AdminModalProps {
  /** Cabins 1..cabinLimit are active. */
  cabinLimit: number;
  /** Cabin PCs signed in at the moment. */
  online: number;
  onClose: () => void;
  onChanged?: () => void;
  language: Language;
}

export const AdminModal: React.FC<AdminModalProps> = ({ cabinLimit, online, onClose, onChanged, language }) => {
  const [activeTab, setActiveTab] = useState<'users' | 'learners' | 'audit' | 'deployment'>('users');
  const [users, setUsers] = useState<User[]>([]);
  const [auditLogs, setAuditLogs] = useState<MonitoringLog[]>([]);
  const [loading, setLoading] = useState(true);

  // Password reset state
  const [resettingUser, setResettingUser] = useState<User | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [perms, setPerms] = useState<Record<number, Perm>>({});
  const [changingOwn, setChangingOwn] = useState(false);
  const [changingAll, setChangingAll] = useState(false);

  // Again when a licence key changes the number of active cabins.
  useEffect(() => {
    loadData();
  }, [cabinLimit]);

  useEffect(() => {
    const onUpdated = (d: { cabins: { cabinNumber: number; allowPeerCalls: boolean; allowLogout: boolean }[] }) => {
      setPerms((prev) => {
        const next = { ...prev };
        for (const c of d.cabins || []) next[c.cabinNumber] = { allowPeerCalls: c.allowPeerCalls, allowLogout: c.allowLogout };
        return next;
      });
    };
    socket.on('cabin:permissions-updated', onUpdated);
    return () => { socket.off('cabin:permissions-updated', onUpdated); };
  }, []);

  const setPermission = async (cabins: number[] | 'ALL', patch: Partial<Perm>) => {
    const targets = cabins === 'ALL' ? users.flatMap((u) => (u.role === 'STUDENT' && u.cabinNumber ? [u.cabinNumber] : [])) : cabins;
    const snapshot = perms;
    setPerms((prev) => {
      const next = { ...prev };
      for (const n of targets) next[n] = { ...next[n], ...patch } as Perm;
      return next;
    });
    try {
      await updateCabinPermissions(cabins, patch);
    } catch (e: any) {
      setPerms(snapshot);
      alert(e?.message || t(language, 'staff.permsFail'));
    }
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [u, a, cb] = await Promise.all([fetchUsers(), fetchAuditLogs(), fetchCabins().catch(() => [])]);
      setUsers(u);
      const pm: Record<number, Perm> = {};
      for (const c of cb) if (c.student) pm[c.cabinNumber] = { allowPeerCalls: !!c.student.allowPeerCalls, allowLogout: !!c.student.allowLogout };
      setPerms(pm);
      setAuditLogs(a);
    } catch (err) {
      console.error('Failed to load admin data:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleToggleActive = async (userId: string) => {
    try {
      setErrorMsg(null);
      await toggleUserActive(userId);
      setUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, isActive: !u.isActive } : u))
      );
      onChanged?.();
    } catch (e: any) {
      console.error(e);
      setErrorMsg(e?.message || t(language, 'staff.resetFail'));
      setTimeout(() => setErrorMsg(null), 6000);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resettingUser || !newPassword) return;

    try {
      await resetPassword(resettingUser.id, newPassword);
      setFeedback(tf(language, 'staff.resetOk', { user: resettingUser.username }));
      setNewPassword('');
      setResettingUser(null);
      setTimeout(() => setFeedback(null), 3500);
    } catch (err: any) {
      alert(err.message || t(language, 'staff.resetFail'));
    }
  };

  const tabs: { id: 'users' | 'learners' | 'audit' | 'deployment'; label: string }[] = [
    { id: 'users', label: t(language, 'staff.tabCabins') },
    { id: 'learners', label: t(language, 'staff.tabLearners') },
    { id: 'audit', label: t(language, 'staff.tabAudit') },
    { id: 'deployment', label: t(language, 'staff.tabInstall') },
  ];

  return (
    <div className="modal-backdrop">
      <div className="glass-panel-elevated w-full max-w-6xl max-h-[90vh] flex flex-col overflow-hidden relative">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white font-arabic">
              {t(language, 'staff.adminTitle')}
            </h2>
            <p className="text-sm text-slate-400">
              {t(language, 'staff.adminSub')}
            </p>
          </div>

          <button onClick={onClose} className="btn-icon" title={t(language, 'close')} aria-label={t(language, 'close')}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-5 py-3 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div className="segmented flex-wrap" role="tablist">
            {tabs.map((tab) => (
              <button key={tab.id} role="tab" aria-selected={activeTab === tab.id} onClick={() => setActiveTab(tab.id)}>
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button onClick={() => setChangingOwn(true)} className="btn-outline btn-sm">
              <KeyRound className="w-3.5 h-3.5" aria-hidden="true" /><span>{t(language, 'staff.changeMine')}</span>
            </button>
            <button onClick={loadData} className="btn-icon" title={t(language, 'staff.refresh')} aria-label={t(language, 'staff.refresh')}>
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          </div>
        </div>

        {feedback && (
          <div className="mx-5 mt-4 px-3 py-2 bg-emerald-500/10 border border-emerald-500/20 rounded-lg text-sm text-emerald-200 flex items-center gap-2">
            <CircleCheck className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            <span>{feedback}</span>
          </div>
        )}

        {errorMsg && (
          <div className="mx-5 mt-4 px-3 py-2 bg-red-500/10 border border-red-500/30 rounded-lg text-sm text-red-200" role="alert">
            {errorMsg}
          </div>
        )}

        {/* Content Area */}
        <div className="p-5 overflow-y-auto flex-1 max-h-[65vh]">
          {changingOwn && <OwnPasswordForm language={language} onCancel={() => setChangingOwn(false)} />}
          {activeTab === 'users' ? (
            <div className="flex flex-col gap-4">
              {/* Password reset panel */}
              {resettingUser && (
                <form onSubmit={handleResetPassword} className="glass-panel p-4">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-slate-400" aria-hidden="true" />
                      <span>{tf(language, 'staff.resetPasswordFor', { name: resettingUser.name })}</span>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      type="password"
                      placeholder={t(language, 'staff.newPasswordPh')}
                      aria-label={t(language, 'staff.newPassword')}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                      minLength={6}
                      className="input flex-1 min-w-[200px]"
                    />
                    <button type="button" onClick={() => setResettingUser(null)} className="btn-ghost">
                      {t(language, 'cancel')}
                    </button>
                    <button type="submit" className="btn-primary">
                      {t(language, 'staff.savePassword')}
                    </button>
                  </div>
                </form>
              )}

              {changingAll && (
                <CabinPasswordForm accounts={users.filter((u) => u.role === 'STUDENT').length} online={online} language={language}
                  onCancel={() => setChangingAll(false)}
                  onDone={(n) => {
                    setChangingAll(false);
                    setFeedback(tf(language, 'staff.allCabinsPwDone', { n }));
                    setTimeout(() => setFeedback(null), 12000);
                  }} />
              )}

              {/* Per-cabin permission bulk actions */}
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className="btn-outline btn-sm" onClick={() => setPermission('ALL', { allowPeerCalls: true })}>{t(language, 'staff.allowPeerAll')}</button>
                <button type="button" className="btn-outline btn-sm" onClick={() => setPermission('ALL', { allowPeerCalls: false })}>{t(language, 'staff.blockPeerAll')}</button>
                <span className="w-px h-5 bg-white/10 mx-1" aria-hidden="true" />
                <button type="button" className="btn-outline btn-sm" onClick={() => setPermission('ALL', { allowLogout: true })}>{t(language, 'staff.allowLogoutAll')}</button>
                <button type="button" className="btn-outline btn-sm" onClick={() => setPermission('ALL', { allowLogout: false })}>{t(language, 'staff.blockLogoutAll')}</button>
                <button type="button" className="btn-outline btn-sm ms-auto" onClick={() => { setResettingUser(null); setChangingAll(true); }}>
                  <KeyRound className="w-3.5 h-3.5" aria-hidden="true" /><span>{t(language, 'staff.allCabinsPw')}</span>
                </button>
              </div>

              {/* Users Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/10 text-slate-400 text-xs">
                      <th className="pb-3 px-3 font-medium whitespace-nowrap">{t(language, 'cabin')}</th>
                      <th className="pb-3 px-3 font-medium whitespace-nowrap">{t(language, 'staff.thStudentName')}</th>
                      <th className="pb-3 px-3 font-medium whitespace-nowrap">{t(language, 'staff.thUsername')}</th>
                      <th className="pb-3 px-3 font-medium whitespace-nowrap">{t(language, 'staff.thPolicy')}</th>
                      <th className="pb-3 px-3 font-medium whitespace-nowrap">{t(language, 'staff.thStatus')}</th>
                      <th className="pb-3 px-3 font-medium whitespace-nowrap">{t(language, 'staff.thPeerCalls')}</th>
                      <th className="pb-3 px-3 font-medium whitespace-nowrap">{t(language, 'staff.thSignOut')}</th>
                      <th className="pb-3 px-3 font-medium whitespace-nowrap text-right">{t(language, 'staff.thActions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {users
                      .filter((u) => u.role === 'STUDENT')
                      .map((student) => {
                        const covered = (student.cabinNumber || 0) <= cabinLimit;
                        return (
                        <tr key={student.id} className="hover:bg-white/[0.03]">
                          <td className="py-2.5 px-3 font-medium text-slate-300 whitespace-nowrap">
                            {tf(language, 'staff.cabinN', { n: String(student.cabinNumber || 0).padStart(2, '0') })}
                          </td>
                          <td className="py-2.5 px-3 text-slate-100">
                            {student.name}
                          </td>
                          <td className="py-2.5 px-3 text-slate-400">
                            {student.username}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="status-badge status-online">{t(language, 'staff.agreed')}</span>
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`status-badge ${
                                !student.isActive ? 'status-disabled' : covered ? 'status-online' : 'status-offline'
                              }`}
                            >
                              <span className="pulse-dot" />
                              <span>{!student.isActive ? t(language, 'staff.disabled') : covered ? t(language, 'staff.active') : t(language, 'core.notActive')}</span>
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            {student.cabinNumber && covered ? <Toggle on={!!perms[student.cabinNumber]?.allowPeerCalls} onChange={(v) => setPermission([student.cabinNumber as number], { allowPeerCalls: v })} label={t(language, 'staff.thPeerCalls')} /> : null}
                          </td>
                          <td className="py-2.5 px-3">
                            {student.cabinNumber && covered ? <Toggle on={!!perms[student.cabinNumber]?.allowLogout} onChange={(v) => setPermission([student.cabinNumber as number], { allowLogout: v })} label={t(language, 'staff.thSignOut')} /> : null}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="flex items-center justify-end gap-2 whitespace-nowrap">
                              <button
                                onClick={() => { setChangingAll(false); setResettingUser(student); }}
                                className="btn-outline btn-sm"
                                title={t(language, 'staff.resetPasswordTitle')}
                              >
                                <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{t(language, 'staff.resetPassword')}</span>
                              </button>
                              <button
                                onClick={() => handleToggleActive(student.id)}
                                className={`${student.isActive ? 'btn-danger-soft' : 'btn-outline'} btn-sm`}
                                title={student.isActive ? t(language, 'staff.disableAccount') : t(language, 'staff.enableAccount')}
                              >
                                <Power className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{student.isActive ? t(language, 'staff.disable') : t(language, 'staff.enable')}</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                      })}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-slate-400">{t(language, 'staff.permsNote')}</p>
            </div>
          ) : activeTab === 'learners' ? (
            <LearnersPanel language={language} />
          ) : activeTab === 'audit' ? (
            /* Audit Log View */
            <div className="flex flex-col gap-4">
              <div className="glass-panel p-4 flex items-center gap-3 text-sm text-slate-300">
                <History className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                <p>{t(language, 'staff.auditNote')}</p>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/10 text-slate-400 text-xs">
                      <th className="pb-3 px-3 font-medium">{t(language, 'staff.thTime')}</th>
                      <th className="pb-3 px-3 font-medium">{t(language, 'staff.thProfessor')}</th>
                      <th className="pb-3 px-3 font-medium">{t(language, 'cabin')}</th>
                      <th className="pb-3 px-3 font-medium">{t(language, 'staff.thWhat')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {auditLogs.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-slate-500">
                          {t(language, 'staff.auditEmpty')}
                        </td>
                      </tr>
                    ) : (
                      auditLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-white/[0.03]">
                          <td className="py-2.5 px-3 text-slate-400">
                            {new Date(log.startedAt).toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 text-slate-100">
                            {log.professor?.name}
                          </td>
                          <td className="py-2.5 px-3 text-slate-100">
                            {tf(language, 'staff.cabinN', { n: String(log.student?.cabinNumber || 0).padStart(2, '0') })} ({log.student?.name})
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="status-badge status-offline">
                              {log.action === 'SCREEN_VIEW' && <Eye className="w-3 h-3" aria-hidden="true" />}
                              {log.action === 'AUDIO_LISTEN' && <Headphones className="w-3 h-3" aria-hidden="true" />}
                              {log.action === 'WEBCAM_VIEW' && <Video className="w-3 h-3" aria-hidden="true" />}
                              <span>{log.action === 'SCREEN_VIEW' ? t(language, 'staff.actScreen') : log.action === 'AUDIO_LISTEN' ? t(language, 'staff.actAudio') : log.action === 'WEBCAM_VIEW' ? t(language, 'staff.actWebcam') : log.action}</span>
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {/* Deployment Tab */}
          {activeTab === 'deployment' && (
            <div className="space-y-5">
              <div className="glass-panel p-4">
                <h3 className="text-base font-semibold text-white">
                  {t(language, 'staff.depTitle')}
                </h3>
                <p className="text-sm text-slate-400 mt-1 leading-relaxed">
                  {t(language, 'staff.depSub')}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Method 1 */}
                <div className="glass-panel p-4 space-y-4">
                  <div className="flex items-center gap-2.5">
                    <MonitorDown className="w-4 h-4 text-slate-400" aria-hidden="true" />
                    <div>
                      <h4 className="text-sm font-semibold text-white">{t(language, 'staff.batTitle')}</h4>
                      <p className="text-xs text-slate-400">{t(language, 'staff.batSub')}</p>
                    </div>
                  </div>

                  <p className="text-sm text-slate-400 leading-relaxed">
                    {t(language, 'staff.batDesc')}
                  </p>

                  <a
                    href={`${SERVER_URL}/api/download/cabin-setup?clientUrl=${encodeURIComponent(typeof window !== 'undefined' ? window.location.origin : '')}`}
                    download="Setup-ArabicLab-Cabin.bat"
                    className="btn-primary w-full"
                  >
                    <Download className="w-4 h-4" aria-hidden="true" />
                    <span>{t(language, 'staff.batBtn')}</span>
                  </a>
                </div>

                {/* Method 2 */}
                <div className="glass-panel p-4 space-y-4">
                  <div className="flex items-center gap-2.5">
                    <Laptop className="w-4 h-4 text-slate-400" aria-hidden="true" />
                    <div>
                      <h4 className="text-sm font-semibold text-white">{t(language, 'staff.exeTitle')}</h4>
                      <p className="text-xs text-slate-400">{t(language, 'staff.exeSub')}</p>
                    </div>
                  </div>

                  <p className="text-sm text-slate-400 leading-relaxed">
                    {t(language, 'staff.exeDesc')}
                  </p>

                  <a
                    href={`${SERVER_URL}/api/download/electron-installer`}
                    download="ArabicLab-Setup.exe"
                    className="btn-outline w-full"
                  >
                    <Download className="w-4 h-4" aria-hidden="true" />
                    <span>{t(language, 'staff.exeBtn')}</span>
                  </a>
                </div>
              </div>

              {/* Step-by-step guide */}
              <div className="glass-panel p-4 space-y-3">
                <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Info className="w-4 h-4 text-slate-400" aria-hidden="true" />
                  <span>{t(language, 'staff.howTitle')}</span>
                </h4>
                <ol className="list-decimal list-inside space-y-2 text-sm text-slate-400">
                  <li>
                    <strong className="text-slate-200">{t(language, 'staff.step1Bold')}</strong> {t(language, 'staff.step1Rest')}{' '}
                    <code className="text-slate-200 bg-black/40 px-1.5 py-0.5 rounded text-xs">
                      {window.location.origin}
                    </code>
                  </li>
                  <li>
                    <strong className="text-slate-200">{t(language, 'staff.step2Bold')}</strong> {t(language, 'staff.step2Rest')}
                  </li>
                  <li>
                    <strong className="text-slate-200">{t(language, 'staff.step3Bold')}</strong> {t(language, 'staff.step3Rest')}
                  </li>
                </ol>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
