import React from 'react';
import { createPortal } from 'react-dom';
import type { Language } from '../../types';
import { isRtl, t } from '../../i18n';
import type { LabLicense } from '../../services/licenseApi';
import { statusBadge } from '../../services/licenseText';
import { formatDateTime } from '../../services/recorder';

// Only mounted with the licence dialog, so other pages print as usual.
const css = `
.license-print { display: none; }
@media print {
  @page { size: A4; margin: 14mm; }
  html, body { background: #fff !important; background-image: none !important; min-height: 0 !important; }
  body > *:not(.license-print) { display: none !important; }
  .license-print { display: block; color: #000; background: #fff; font-size: 10pt; border: 2px solid #000; padding: 8mm; }
  .license-print h1 { font-size: 18pt; font-weight: 700; }
  .license-print h2 { font-size: 13pt; font-weight: 700; margin: 6mm 0 2mm; }
  .license-print table { width: 100%; border-collapse: collapse; }
  .license-print th, .license-print td { border: 1px solid #999; padding: 1.5mm 2mm; text-align: start; vertical-align: top; }
  .license-print tr { break-inside: avoid; }
}
`;

/** The one-page certificate that "Print licence" puts on paper. */
export const LicensePrint: React.FC<{ data: LabLicense; language: Language }> = ({ data, language }) => {
  const names = data.cabinUsernames;
  const rows: [string, React.ReactNode][] = [
    [t(language, 'license.labName'), data.lab.name],
    [t(language, 'license.department'), data.lab.department || '—'],
    [t(language, 'license.status'), t(language, data.status === 'ACTIVE' ? 'license.active' : 'license.inactive')],
    [t(language, 'license.cabins'), data.cabinLimit],
    [t(language, 'license.validity'), t(language, 'license.lifetime')],
    [t(language, 'license.signInNames'), names.length ? <span dir="ltr">{names[0]} – {names[names.length - 1]}</span> : '—'],
    [t(language, 'license.printedOn'), formatDateTime(new Date().toISOString()).date],
  ];
  return createPortal(
    <div className="license-print" dir={isRtl(language) ? 'rtl' : 'ltr'}>
      <style>{css}</style>
      <h1>{t(language, 'license.certificate')}</h1>
      <p>{t(language, 'core.appName')}</p>
      <table style={{ marginTop: '6mm' }}>
        <tbody>
          {rows.map(([label, value]) => <tr key={label}><th>{label}</th><td>{value}</td></tr>)}
        </tbody>
      </table>
      {data.licenses.length > 0 && (
        <>
          <h2>{t(language, 'license.yourKeys')}</h2>
          <table style={{ fontSize: '8pt' }}>
            <thead>
              <tr>
                {(['license.number', 'license.key', 'license.cabins', 'license.status', 'license.issuedOn', 'license.activatedOn', 'license.activatedBy'] as const)
                  .map((k) => <th key={k}>{t(language, k)}</th>)}
              </tr>
            </thead>
            <tbody>
              {data.licenses.map((l) => (
                <tr key={l.number}>
                  <td dir="ltr">{l.number}</td>
                  <td dir="ltr">{l.keyMasked}</td>
                  <td>{l.cabins}</td>
                  <td>{t(language, statusBadge[l.status].label)}{l.blockReason ? `: ${l.blockReason}` : ''}</td>
                  <td>{formatDateTime(l.issuedAt).date}</td>
                  <td>{formatDateTime(l.activatedAt).date}</td>
                  <td>{l.activatedBy || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>,
    document.body,
  );
};
