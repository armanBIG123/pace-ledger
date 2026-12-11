// The Quoter's health side: conditions (each with its follow-up questions,
// one at a time) and medications, searched from the Quoter's lists.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, HeartPulse, Minus, Pencil, Pill, X } from 'lucide-react';
import { Modal } from '../../components/ui.jsx';
import { answeredCount, searchList, tidyAnswers, visibleQuestions } from '../../quoter/questions.js';

// A search box with a list under it (conditions or medications).
function Finder({ id, items, placeholder, Icon, onPick, empty }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrap = useRef(null);
  const hits = useMemo(() => searchList(items, q, 8), [items, q]);
  useEffect(() => {
    if (!open) return undefined;
    const down = e => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', down);
    return () => document.removeEventListener('pointerdown', down);
  }, [open]);
  function pick(it) { onPick(it); setQ(''); setOpen(false); setActive(0); }
  function key(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(a => Math.min(a + 1, hits.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { if (open && hits[active]) { e.preventDefault(); pick(hits[active]); } }
    else if (e.key === 'Escape') { if (open) { e.stopPropagation(); setOpen(false); } }
  }
  const showList = open && q.trim().length > 0;
  return (
    <div className="tr-q-finder" ref={wrap}>
      <Icon size={16} aria-hidden="true" className="tr-q-finder-icon" />
      <input id={id} type="search" value={q} placeholder={placeholder} autoComplete="off" role="combobox"
        aria-expanded={showList} aria-controls={`${id}-list`} aria-autocomplete="list"
        aria-activedescendant={showList && hits[active] ? `${id}-opt-${hits[active].id}` : undefined}
        onChange={e => { setQ(e.target.value); setOpen(true); setActive(0); }} onFocus={() => setOpen(true)} onKeyDown={key} />
      {showList ? (
        <ul className="tr-q-finder-list" id={`${id}-list`} role="listbox">
          {hits.length ? hits.map((it, i) => (
            <li key={it.id} id={`${id}-opt-${it.id}`} role="option" aria-selected={i === active} className={i === active ? 'tr-q-finder-on' : ''}
              onPointerDown={e => e.preventDefault()} onClick={() => pick(it)} onMouseEnter={() => setActive(i)}>
              <span>{it.name}</span>{it.matched ? <small>{it.matched}</small> : null}
            </li>
          )) : <li className="tr-q-finder-none" role="presentation">{empty}</li>}
        </ul>
      ) : null}
    </div>
  );
}

// The middle card: what the client has and takes.
export function HealthPanel({ catalog, conditions, medications, onConditions, onMedications, onAsk, impliedFor = () => ({}) }) {
  const condById = id => (catalog.conditions || []).find(c => c.id === id);
  const medById = id => (catalog.medications || []).find(m => m.id === id);
  const listsEmpty = !(catalog.conditions || []).length && !(catalog.medications || []).length;
  function addCondition(c) {
    if (!conditions.some(x => x.id === c.id)) onConditions([...conditions, { id: c.id, answers: {} }]);
    if ((c.questions || []).length) onAsk(c.id);
  }
  return (
    <section className="tr-card tr-q-card tr-q-health" aria-labelledby="tr-q-health-h">
      <h3 className="tr-h3" id="tr-q-health-h">Health and medications</h3>
      <label className="tr-sr-only" htmlFor="tr-q-cond">Add a health condition or personal history</label>
      <Finder id="tr-q-cond" items={catalog.conditions || []} Icon={HeartPulse} placeholder="Add a health condition or history"
        empty="Not on the list. Use Enhanced underwriting on a carrier." onPick={addCondition} />
      <label className="tr-sr-only" htmlFor="tr-q-med">Add a medication</label>
      <Finder id="tr-q-med" items={catalog.medications || []} Icon={Pill} placeholder="Add a medication"
        empty="Not on the list yet." onPick={m => { if (!medications.includes(m.id)) onMedications([...medications, m.id]); }} />
      {listsEmpty ? <p className="tr-field-hint">The conditions and medications lists load with the carrier data.</p> : null}
      {!conditions.length && !medications.length ? <p className="tr-empty tr-q-none">No health history added.</p> : (
        <ul className="tr-q-items">
          {conditions.map(c => {
            const cat = condById(c.id);
            const { answered, total } = answeredCount(cat, { ...impliedFor(c.id), ...c.answers });
            return (
              <li key={`c-${c.id}`} className="tr-q-item">
                <HeartPulse size={16} aria-hidden="true" className="tr-q-item-icon tr-q-item-cond" />
                <div className="tr-q-item-text">
                  <strong>{cat ? cat.name : c.id}</strong>
                  {total ? <small>{answered} of {total} answered</small> : null}
                </div>
                {total ? <button type="button" className="tr-icon-btn" onClick={() => onAsk(c.id)} aria-label={`Answer the questions about ${cat ? cat.name : c.id}`}><Pencil size={14} /></button> : null}
                <button type="button" className="tr-icon-btn" onClick={() => onConditions(conditions.filter(x => x.id !== c.id))} aria-label={`Remove ${cat ? cat.name : c.id}`}><X size={14} /></button>
              </li>
            );
          })}
          {medications.map(id => {
            const m = medById(id);
            const usual = ((m && m.conditions) || []).filter(cid => !conditions.some(x => x.id === cid)).map(condById).filter(Boolean);
            return (
              <li key={`m-${id}`} className="tr-q-item">
                <Pill size={16} aria-hidden="true" className="tr-q-item-icon tr-q-item-med" />
                <div className="tr-q-item-text">
                  <strong>{m ? m.name : id}</strong>
                  {usual.map(c => (
                    <small key={c.id}>Usually for {c.name} · <button type="button" className="tr-link-btn tr-q-inline" onClick={() => addCondition(c)}>Add it</button></small>
                  ))}
                </div>
                <button type="button" className="tr-icon-btn" onClick={() => onMedications(medications.filter(x => x !== id))} aria-label={`Remove ${m ? m.name : id}`}><X size={14} /></button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// A condition's follow-up questions, one at a time. Picking an answer moves
// on; "Not sure" and Skip leave it unknown (the carriers that care show
// Refer until it's answered).
export function ConditionQuestions({ condition, answers, startAt = null, onChange, onClose }) {
  const qs = visibleQuestions(condition, answers);
  const first = Math.max(0, startAt ? qs.findIndex(q => q.id === startAt) : 0);
  const [i, setI] = useState(first);
  const q = qs[Math.min(i, qs.length - 1)];
  const [draft, setDraft] = useState('');
  useEffect(() => { setDraft(q && answers[q.id] !== undefined && answers[q.id] !== 'unsure' ? String(answers[q.id]) : ''); }, [q && q.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!q) return null;
  const last = i >= qs.length - 1;
  function answer(v) {
    const next = tidyAnswers(condition, { ...answers, [q.id]: v });
    onChange(next);
    const nextQs = visibleQuestions(condition, next);
    const at = nextQs.findIndex(x => x.id === q.id);
    if (at >= 0 && at < nextQs.length - 1) setI(at + 1); else onClose();
  }
  const skip = () => (last ? onClose() : setI(i + 1));
  const opt = (v, label, wide = false) => (
    <button key={String(v)} type="button" className={`tr-q-opt ${answers[q.id] === v ? 'tr-q-opt-on' : ''} ${wide ? 'tr-q-opt-wide' : ''}`} onClick={() => answer(v)}>{label}</button>
  );
  return (
    <Modal onClose={onClose} labelledBy="tr-q-ask-h" className="tr-q-ask">
      <div className="tr-q-ask-top">
        <span className="tr-q-ask-name">{condition.name}</span>
        <button type="button" className="tr-btn tr-btn-ghost tr-btn-sm" onClick={onClose}><Minus size={14} aria-hidden="true" /> Minimize</button>
      </div>
      <div className="tr-q-ask-bar" aria-hidden="true"><span style={{ width: `${Math.round(((i + 1) / qs.length) * 100)}%` }} /></div>
      <h3 className="tr-q-ask-h" id="tr-q-ask-h">{q.text}</h3>
      <div className="tr-q-ask-opts">
        {q.type === 'choice' ? (q.options || []).map(o => opt(o.value, o.label, true)) : null}
        {q.type === 'yesno' ? <div className="tr-q-yesno">{opt(true, 'Yes')}{opt(false, 'No')}</div> : null}
        {q.type === 'date' || q.type === 'number' ? (
          <form className="tr-q-ask-input" onSubmit={e => { e.preventDefault(); if (draft !== '') answer(q.type === 'number' ? Number(draft) : draft); }}>
            <input type={q.type === 'date' ? 'date' : 'number'} inputMode={q.type === 'number' ? 'decimal' : undefined} value={draft}
              onChange={e => setDraft(e.target.value)} aria-label={q.text} autoFocus max={q.type === 'date' ? new Date().toISOString().slice(0, 10) : undefined} />
            <button type="submit" className="tr-btn tr-btn-brass tr-btn-sm" disabled={draft === ''}>{last ? 'Done' : 'Next'}</button>
          </form>
        ) : null}
        <div>{opt('unsure', 'Not sure')}</div>
      </div>
      <div className="tr-q-ask-foot">
        <span>{i + 1} of {qs.length}</span>
        {i > 0 ? <button type="button" className="tr-link-btn" onClick={() => setI(i - 1)}><ArrowLeft size={13} aria-hidden="true" /> Back</button> : null}
        <span className="tr-q-ask-spacer" />
        <button type="button" className="tr-btn tr-q-ink tr-btn-sm" onClick={skip}>{last ? 'Done' : 'Skip'}</button>
      </div>
    </Modal>
  );
}
