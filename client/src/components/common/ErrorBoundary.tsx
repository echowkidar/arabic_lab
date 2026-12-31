import React from 'react';
import { RefreshCw, TriangleAlert } from 'lucide-react';
import { reloadQuietly } from '../../services/ownReload';

const TEXT = {
  en: { title: 'Something went wrong on this screen', body: 'The rest of the lab keeps working. Reload to continue.', reload: 'Reload', back: 'Try again', close: 'Close' },
  ar: { title: 'حدث خطأ في هذه الشاشة', body: 'يستمر باقي المختبر في العمل. أعد التحميل للمتابعة.', reload: 'إعادة التحميل', back: 'حاول مرة أخرى', close: 'إغلاق' },
  ur: { title: 'اس اسکرین پر کوئی خرابی ہو گئی', body: 'لیب کا باقی کام چلتا رہے گا۔ جاری رکھنے کے لیے دوبارہ لوڈ کریں۔', reload: 'دوبارہ لوڈ کریں', back: 'دوبارہ کوشش کریں', close: 'بند کریں' },
};

/**
 * Catches render errors so a bug shows a friendly message instead of a blank
 * white/black window (the desktop app has no browser UI to recover from that).
 */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode; onReset?: () => void; variant?: 'page' | 'dialog' }, { error: Error | null; resetKey: number }> {
  state: { error: Error | null; resetKey: number } = { error: null, resetKey: 0 };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('UI error:', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return <React.Fragment key={this.state.resetKey}>{this.props.children}</React.Fragment>;
    let lang: keyof typeof TEXT = 'en';
    try { const v = localStorage.getItem('arabic_lab_lang'); if (v === 'ar' || v === 'ur') lang = v; } catch { /* noop */ }
    const tx = TEXT[lang];
    if (this.props.variant === 'dialog') {
      return (
        <div className="modal-backdrop" dir={lang === 'en' ? 'ltr' : 'rtl'}>
          <div className="glass-panel-elevated max-w-sm w-full p-6 text-center" role="alert">
            <span className="media-empty-icon mb-4 !text-amber-500"><TriangleAlert className="w-6 h-6" aria-hidden /></span>
            <h1 className="text-base font-semibold text-white">{tx.title}</h1>
            <p className="text-sm text-slate-400 mt-1.5">{tx.body}</p>
            <div className="flex items-center justify-center mt-5">
              <button type="button" className="btn-primary" onClick={() => { this.setState({ error: null }); this.props.onReset?.(); }}>{tx.close}</button>
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className="min-h-screen flex items-center justify-center p-6" dir={lang === 'en' ? 'ltr' : 'rtl'}>
        <div className="glass-panel-elevated max-w-md w-full p-6 text-center" role="alert">
          <span className="media-empty-icon mb-4 !text-amber-500"><TriangleAlert className="w-6 h-6" aria-hidden /></span>
          <h1 className="text-base font-semibold text-white">{tx.title}</h1>
          <p className="text-sm text-slate-400 mt-1.5">{tx.body}</p>
          <div className="flex items-center justify-center gap-2 mt-5">
            <button type="button" className="btn-outline" onClick={() => this.setState((s) => ({ error: null, resetKey: s.resetKey + 1 }))}>{tx.back}</button>
            <button type="button" className="btn-primary" onClick={reloadQuietly}>
              <RefreshCw className="w-4 h-4" aria-hidden />{tx.reload}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
