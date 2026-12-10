// A condition's follow-up questions (from the Quoter's conditions list):
// which ones show, given the answers so far, and how many are answered.

const isUnsure = v => v === undefined || v === null || v === '' || v === 'unsure';

// showIf: { q, eq | ne | in | notIn }, or { all: [...] } / { any: [...] }.
function shows(showIf, answers) {
  if (!showIf || typeof showIf !== 'object') return true;
  if (Array.isArray(showIf.all)) return showIf.all.every(x => shows(x, answers));
  if (Array.isArray(showIf.any)) return showIf.any.some(x => shows(x, answers));
  const v = answers[showIf.q];
  if ('eq' in showIf) return v === showIf.eq;
  if ('ne' in showIf) return !isUnsure(v) && v !== showIf.ne;
  if (Array.isArray(showIf.in)) return showIf.in.includes(v);
  if (Array.isArray(showIf.notIn)) return !isUnsure(v) && !showIf.notIn.includes(v);
  return !isUnsure(v);
}

export function visibleQuestions(condition, answers = {}) {
  return ((condition && condition.questions) || []).filter(q => shows(q.showIf, answers));
}

// { answered, total } over the questions that show.
export function answeredCount(condition, answers = {}) {
  const qs = visibleQuestions(condition, answers);
  return { answered: qs.filter(q => !isUnsure(answers[q.id])).length, total: qs.length };
}

// Answers without the ones to questions that no longer show.
export function tidyAnswers(condition, answers = {}) {
  const keep = new Set(visibleQuestions(condition, answers).map(q => q.id));
  return Object.fromEntries(Object.entries(answers).filter(([k]) => keep.has(k)));
}

// Search a list (conditions or medications) by name, aliases and brands:
// names that start with what's typed first.
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
export function searchList(items, q, limit = 8) {
  const t = norm(q);
  if (!t) return [];
  const scored = [];
  (items || []).forEach(it => {
    const names = [it.name, ...(it.aliases || []), ...(it.brands || [])].map(norm).filter(Boolean);
    let best = null;
    names.forEach((n, i) => {
      const s = n === t ? 0 : n.startsWith(t) ? 1 : n.split(' ').some(w => w.startsWith(t)) ? 2 : n.includes(t) ? 3 : null;
      if (s !== null && (best === null || s < best.s)) best = { s, i };
    });
    if (best) scored.push({ it, s: best.s, alias: best.i > 0 ? [it.name, ...(it.aliases || []), ...(it.brands || [])][best.i] : '' });
  });
  scored.sort((a, b) => a.s - b.s || a.it.name.localeCompare(b.it.name));
  return scored.slice(0, limit).map(x => ({ ...x.it, matched: x.alias }));
}
