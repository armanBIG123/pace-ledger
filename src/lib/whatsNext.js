// Home → What's next (screens/Home.jsx).
// What's next, most pressing first: a note from the contracting team on a
// carrier they don't have yet, a document the team just shared, their next
// licensing step, or, once appointed, the carriers they can write with.
export function whatsNext({ status, requests = {}, docs = [], me, tools = {}, now = Date.now() }) {
  const items = [];
  const carriers = (status && status.carriers) || [];
  const at = c => String((requests[c.carrier] || {}).at || '');
  carriers.filter(c => !c.number && requests[c.carrier] && requests[c.carrier].note)
    .sort((a, b) => at(b).localeCompare(at(a)))
    .forEach(c => items.push({ key: `note:${c.carrier}`, kind: 'note', title: `${c.carrier}: a note from the contracting team`, body: requests[c.carrier].note, go: 'contracting', label: 'See your carriers' }));
  docs.filter(d => d.shared && d.uploaded_by !== me && now - new Date(d.created_at).getTime() <= 14 * 864e5)
    .forEach(d => items.push({ key: `doc:${d.id}`, kind: 'doc', title: 'New from the contracting team', body: d.file_name, go: 'contracting', label: 'Open your documents' }));
  if (status && status.next) {
    items.push({ key: 'step', kind: 'step', title: status.next.title, body: `Step ${status.nextIndex + 1} of ${status.total} on your path to licensed and appointed.`, go: 'contracting', label: 'Open Contracting' });
  } else {
    const got = carriers.filter(c => c.number).map(c => c.carrier);
    if (got.length) items.push({ key: 'write', kind: 'write', title: `Write business with your ${got.length === 1 ? 'carrier' : `${got.length} carriers`}`, body: got.join(', '), go: tools.quoter ? 'quoter' : 'contracting', label: tools.quoter ? 'Quote a client' : 'See your carriers' });
  }
  return items;
}
