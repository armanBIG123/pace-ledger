// PaceLedger's wordmark, or the solar system's own logo and name (brand.js):
// in the header, and on the sign-in page of a solar system's own address.
import { ShieldCheck } from 'lucide-react';
import { brand } from '../lib/brand.js';

export function BrandMark({ center = false, size = 20 }) {
  const b = brand();
  const cls = `tr-brand${center ? ' tr-brand-center' : ''}`;
  if (!b) return <div className={cls}><ShieldCheck size={size} /> <span>Pace<em>Ledger</em></span></div>;
  return (
    <div className={`${cls} tr-brand-own`} role="img" aria-label={b.title}>
      <img className="tr-brand-logo" src={b.logo} alt="" aria-hidden="true" />
      <span className="tr-brand-name" aria-hidden="true"><b>{b.name.toUpperCase()}</b><small>{b.sub}</small></span>
    </div>
  );
}
