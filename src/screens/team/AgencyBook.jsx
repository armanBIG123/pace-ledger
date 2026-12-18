// Team → Track Production → Agency book: the whole team over a month, a
// quarter or a year. Submitted vs. issued premium, placement, what's
// waiting on carriers, by agent and by carrier; who has gone quiet; and
// policies written with a carrier the agent has no writing number for.
// The numbers come from lib/production.js.
import { useState } from 'react';
import { AlertTriangle, Download } from 'lucide-react';
import { useLive, idsKey } from '../../data/live.js';
import { fetchSoldPolicies, isPolicyIssued } from '../../data/appointments.js';
import { systemCarriersFor } from '../../licensing.js';
import { agencyBook, PERIODS, periodRange, QUIET_DAYS } from '../../lib/production.js';
import { downloadCSV, fmtCurrency } from '../../lib/format.js';
import { SkeletonTable } from '../../components/ui.jsx';

const NONE = [];
const pct = x => (x == null ? '—' : `${Math.round(x * 100)}%`);
const longDate = d => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const shortDate = d => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export function AgencyBookView({ user, members }) {
  const [period, setPeriod] = useState('month');
  const live = useLive(['agency-book', user.id, idsKey(members)], () => fetchSoldPolicies(), { topics: ['appointments'] });
  if (!live.data) return <SkeletonTable rows={5} cols={5} />;
  const { from, to } = periodRange(period);
  const carriers = systemCarriersFor(null) || [];
  const book = agencyBook({ policies: live.data || NONE, members, from, to, isIssued: isPolicyIssued, carriers });
  const t = book.total;
  const label = (PERIODS.find(p => p.key === period) || {}).label;

  function exportCsv() {
    const rows = [['Agent', 'Policies submitted', 'Submitted premium', 'Issued premium', 'Pending premium', 'Declined / lapsed premium', 'Placement', 'Last sale']];
    book.agents.forEach(r => rows.push([r.name, r.submitted, r.submittedAp, r.issuedAp, r.pendingAp, r.closedAp, pct(r.placement), r.lastSale || '']));
    rows.push([]);
    rows.push(['Carrier', 'Policies submitted', 'Submitted premium', 'Issued premium', 'Pending premium', 'Declined / lapsed premium', 'Placement']);
    book.carriers.forEach(r => rows.push([r.carrier, r.submitted, r.submittedAp, r.issuedAp, r.pendingAp, r.closedAp, pct(r.placement)]));
    downloadCSV(`agency-book-${from}-to-${to}.csv`, rows);
  }

  return (
    <div className="tr-book">
      <div className="tr-book-bar">
        <label className="tr-field tr-book-period">
          <span>Period</span>
          <select value={period} onChange={e => setPeriod(e.target.value)}>{PERIODS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}</select>
        </label>
        <span className="tr-cl-muted">{longDate(from)} to {longDate(to)} · each policy counted on the day it was sold</span>
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={exportCsv}><Download size={14} aria-hidden="true" /> Export CSV</button>
      </div>
      <div className="tr-book-tiles">
        <div className="tr-card tr-book-tile"><span className="tr-cl-muted">Submitted</span><strong>{fmtCurrency(t.submittedAp)}</strong><span className="tr-cl-muted">{t.submitted} polic{t.submitted === 1 ? 'y' : 'ies'}</span></div>
        <div className="tr-card tr-book-tile"><span className="tr-cl-muted">Issued</span><strong>{fmtCurrency(t.issuedAp)}</strong><span className="tr-cl-muted">{t.issued} polic{t.issued === 1 ? 'y' : 'ies'}</span></div>
        <div className="tr-card tr-book-tile"><span className="tr-cl-muted">Waiting on carriers</span><strong>{fmtCurrency(t.pendingAp)}</strong><span className="tr-cl-muted">{t.pending} polic{t.pending === 1 ? 'y' : 'ies'}</span></div>
        <div className="tr-card tr-book-tile"><span className="tr-cl-muted">Placement</span><strong>{pct(t.placement)}</strong><span className="tr-cl-muted">{t.closed ? `${t.closed} declined, withdrawn or lapsed` : 'of the ones decided'}</span></div>
      </div>

      {book.canSell.length ? (
        <section className="tr-card tr-cl-card tr-book-warn" aria-labelledby="book-cansell">
          <h3 className="tr-cl-h" id="book-cansell"><AlertTriangle size={16} aria-hidden="true" /> Written without a writing number</h3>
          <p className="tr-cl-muted">These agents have no writing number on file for the carrier. Check they're appointed before the case goes further.</p>
          <ul className="tr-book-list">
            {book.canSell.map(x => <li key={x.id}><strong>{x.agent}</strong> · {x.carrier} · {x.client} · sold {shortDate(x.date)}</li>)}
          </ul>
        </section>
      ) : null}

      <section className="tr-card tr-cl-card" aria-labelledby="book-agents">
        <h3 className="tr-cl-h" id="book-agents">By agent · {label}</h3>
        <div className="tr-table-wrap">
          <table className="tr-table tr-book-table">
            <thead><tr><th>Agent</th><th>Submitted</th><th>Issued</th><th>Waiting</th><th>Placement</th><th>Last sale</th></tr></thead>
            <tbody>
              {book.agents.map(r => (
                <tr key={r.id}>
                  <td>{r.name}</td>
                  <td className={r.submitted ? '' : 'tr-zero'}>{r.submitted ? `${fmtCurrency(r.submittedAp)} · ${r.submitted}` : '—'}</td>
                  <td className={r.issued ? '' : 'tr-zero'}>{r.issued ? fmtCurrency(r.issuedAp) : '—'}</td>
                  <td className={r.pending ? '' : 'tr-zero'}>{r.pending ? `${fmtCurrency(r.pendingAp)} · ${r.pending}` : '—'}</td>
                  <td>{pct(r.placement)}</td>
                  <td className={r.quiet ? 'tr-count-warn' : ''}>{r.lastSale ? `${shortDate(r.lastSale)}${r.quiet ? ` · ${r.quietFor} days` : ''}` : 'No sales yet'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {book.quiet.length ? <p className="tr-cl-muted">{book.quiet.length} {book.quiet.length === 1 ? 'person hasn’t' : 'people haven’t'} written anything in {QUIET_DAYS}+ days. Worth a call.</p> : null}
      </section>

      <section className="tr-card tr-cl-card" aria-labelledby="book-carriers">
        <h3 className="tr-cl-h" id="book-carriers">By carrier · {label}</h3>
        {book.carriers.length ? (
          <div className="tr-table-wrap">
            <table className="tr-table tr-book-table">
              <thead><tr><th>Carrier</th><th>Submitted</th><th>Issued</th><th>Waiting</th><th>Declined / lapsed</th><th>Placement</th></tr></thead>
              <tbody>
                {book.carriers.map(r => (
                  <tr key={r.carrier}>
                    <td>{r.carrier}</td><td>{fmtCurrency(r.submittedAp)} · {r.submitted}</td><td>{r.issued ? fmtCurrency(r.issuedAp) : '—'}</td>
                    <td>{r.pending ? fmtCurrency(r.pendingAp) : '—'}</td><td>{r.closed ? fmtCurrency(r.closedAp) : '—'}</td><td>{pct(r.placement)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="tr-empty">No policies in this period.</p>}
        <p className="tr-cl-muted">Placement: of the policies a carrier has decided, how many were issued. Agents add the carrier on each policy in Clients.</p>
      </section>
    </div>
  );
}
