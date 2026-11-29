import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CircleHelp, Search, X, Lightbulb, GraduationCap, Presentation } from 'lucide-react';
import type { Language, User } from '../types';
import { helpUi, professorHelp, studentHelp, pick, type HelpSection } from '../help/content';

interface HelpModalProps {
  user: User;
  language: Language;
  onClose: () => void;
}

type Audience = 'professor' | 'student';

export const HelpModal: React.FC<HelpModalProps> = ({ user, language, onClose }) => {
  const isStaff = user.role !== 'STUDENT';
  const [audience, setAudience] = useState<Audience>(isStaff ? 'professor' : 'student');
  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const tr = (l: { en: string; ar: string; ur: string }) => pick(l, language);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const sections = useMemo<HelpSection[]>(() => {
    const all = audience === 'professor' ? professorHelp : studentHelp;
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter((s) =>
      [s.title, s.summary, ...s.steps, ...(s.tip ? [s.tip] : [])].some((l) => tr(l).toLowerCase().includes(q) || l.en.toLowerCase().includes(q)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audience, query, language]);

  // Highlight the topic currently in view.
  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const obs = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (visible) setActiveId(visible.target.id.replace('help-', ''));
      },
      { root, rootMargin: '0px 0px -65% 0px' },
    );
    root.querySelectorAll('[data-help-section]').forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [sections]);

  const jumpTo = (id: string) => {
    const el = scrollRef.current?.querySelector(`#help-${id}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setActiveId(id);
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="help-title"
        className="glass-panel-elevated w-full max-w-5xl h-[min(88vh,860px)] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-white/10">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-emerald-500/15 ring-1 ring-emerald-400/30 flex items-center justify-center shrink-0">
              <CircleHelp className="w-5 h-5 text-emerald-300" aria-hidden />
            </div>
            <div className="min-w-0">
              <h2 id="help-title" className="text-base font-semibold text-white">{tr(helpUi.title)}</h2>
              <p className="text-sm text-slate-400">{tr(helpUi.subtitle)}</p>
            </div>
          </div>
          <button onClick={onClose} className="btn-icon" title={tr(helpUi.close)} aria-label={tr(helpUi.close)}>
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2 px-5 py-3 border-b border-white/10">
          {isStaff && (
            <div className="segmented" role="tablist">
              <button type="button" role="tab" aria-selected={audience === 'professor'} onClick={() => { setAudience('professor'); setActiveId(null); }}>
                <Presentation className="w-3.5 h-3.5" aria-hidden />{tr(helpUi.forProfessor)}
              </button>
              <button type="button" role="tab" aria-selected={audience === 'student'} onClick={() => { setAudience('student'); setActiveId(null); }}>
                <GraduationCap className="w-3.5 h-3.5" aria-hidden />{tr(helpUi.forStudent)}
              </button>
            </div>
          )}
          <div className="relative flex-1 min-w-[200px] max-w-sm ms-auto">
            <Search className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" aria-hidden />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder={tr(helpUi.search)} aria-label={tr(helpUi.search)} className="input !ps-9" />
          </div>
        </div>

        {/* Body */}
        <div className="flex flex-1 min-h-0">
          {/* Topic list */}
          <nav className="hidden md:block w-64 shrink-0 border-e border-white/10 overflow-y-auto p-3" aria-label={tr(helpUi.topics)}>
            <div className="text-[11px] font-medium text-slate-500 uppercase tracking-wide px-2 mb-2">{tr(helpUi.topics)}</div>
            <ul className="space-y-0.5">
              {sections.map((s) => {
                const Icon = s.icon;
                const active = activeId === s.id;
                return (
                  <li key={s.id}>
                    <button type="button" onClick={() => jumpTo(s.id)} aria-current={active ? 'true' : undefined}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-start text-[13px] transition-colors ${active ? 'bg-white/[0.07] text-white' : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04]'}`}>
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-emerald-300' : 'text-slate-500'}`} aria-hidden />
                      <span className="truncate">{tr(s.title)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          {/* Content */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 md:px-8 py-6 space-y-5">
            {sections.length === 0 && (
              <p className="text-sm text-slate-400 text-center py-16">{tr(helpUi.noResults)}</p>
            )}
            {sections.map((s) => {
              const Icon = s.icon;
              return (
                <section key={s.id} id={`help-${s.id}`} data-help-section className="glass-panel p-5 scroll-mt-4">
                  <div className="flex items-start gap-3 mb-4">
                    <div className="w-9 h-9 rounded-lg bg-white/[0.05] ring-1 ring-white/10 flex items-center justify-center shrink-0">
                      <Icon className="w-[18px] h-[18px] text-emerald-300" aria-hidden />
                    </div>
                    <div>
                      <h3 className="text-[15px] font-semibold text-white">{tr(s.title)}</h3>
                      <p className="text-sm text-slate-400 mt-0.5">{tr(s.summary)}</p>
                    </div>
                  </div>

                  <ol className="space-y-3">
                    {s.steps.map((step, i) => (
                      <li key={i} className="flex gap-3">
                        <span className="w-6 h-6 rounded-full bg-emerald-500/15 text-emerald-300 text-xs font-semibold flex items-center justify-center shrink-0 tabular-nums mt-px">{i + 1}</span>
                        <span className="text-sm text-slate-200 leading-relaxed">{tr(step)}</span>
                      </li>
                    ))}
                  </ol>

                  {s.tip && (
                    <div className="mt-4 flex gap-2.5 rounded-lg bg-sky-500/[0.08] ring-1 ring-sky-400/20 px-3.5 py-3">
                      <Lightbulb className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" aria-hidden />
                      <p className="text-[13px] text-slate-300 leading-relaxed">
                        <span className="font-semibold text-sky-200">{tr(helpUi.tip)}: </span>{tr(s.tip)}
                      </p>
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
