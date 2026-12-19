// Documents on an agent's card (data/agentDocs.js). On the Contracting
// desk (desk): every document, each one "Agent can see it" or "Office
// only", added, shared and deleted by the contracting team. On the
// agent's own Contracting tab: what's shared with them, and their own
// uploads (E&O, AML, license), which go straight to the contracting team.
import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, FileText, Image as ImageIcon, Paperclip, Trash2, Upload } from 'lucide-react';
import { askConfirm } from './confirm.jsx';
import { DOC_ACCEPT, DOC_KINDS, deleteAgentDoc, docKindLabel, docProblem, fetchAgentDocs, openAgentDoc, setAgentDocShared, uploadAgentDoc } from '../data/agentDocs.js';

const day = d => (d ? new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
const size = b => (!b ? '' : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

export function AgentDocuments({ userId, me, desk = false, carriers = [], agentName = '' }) {
  const [rows, setRows] = useState(null);
  const [missing, setMissing] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [file, setFile] = useState(null);
  const [kind, setKind] = useState(desk ? 'contract' : 'certificate');
  const [carrier, setCarrier] = useState('');
  const [shared, setShared] = useState(false);
  const [uploading, setUploading] = useState(false);
  const input = useRef(null);
  const first = String(agentName || '').split(' ')[0] || 'the agent';

  useEffect(() => {
    let off = false;
    setRows(null);
    fetchAgentDocs(userId).then(res => {
      if (off) return;
      if (!res.ok) { setErr(res.error); setRows([]); return; }
      setMissing(!!res.missing); setRows(res.rows);
    });
    return () => { off = true; };
  }, [userId]);

  function pick(e) {
    const f = e.target.files && e.target.files[0];
    setMsg(''); setErr('');
    if (!f) { setFile(null); return; }
    const problem = docProblem(f);
    if (problem) { setErr(problem); setFile(null); e.target.value = ''; return; }
    setFile(f);
    if (/\.(png|jpe?g|webp|heic|heif|gif)$/i.test(f.name) && desk) setKind('screenshot');
  }
  async function add(e) {
    e.preventDefault();
    if (!file) return;
    setUploading(true); setErr(''); setMsg('');
    const res = await uploadAgentDoc(userId, file, { kind, carrier: carrier || null, shared: desk ? shared : true });
    setUploading(false);
    if (!res.ok) { setErr(res.error); return; }
    setRows(list => [res.row, ...(list || [])]);
    setFile(null); setCarrier(''); setShared(false);
    if (input.current) input.current.value = '';
    setMsg(desk ? (res.row.shared ? `Added. ${first} can see it.` : 'Added. Office only.') : 'Added. The contracting team can see it now.');
  }
  async function open(doc) {
    setErr('');
    const res = await openAgentDoc(doc);
    if (!res.ok) setErr(res.error);
  }
  async function share(doc) {
    setBusyId(doc.id); setErr(''); setMsg('');
    const res = await setAgentDocShared(doc.id, !doc.shared);
    setBusyId(null);
    if (!res.ok) { setErr(res.error); return; }
    setRows(list => list.map(r => (r.id === doc.id ? res.row : r)));
    setMsg(res.row.shared ? `${first} can see ${res.row.file_name} now.` : `${res.row.file_name} is office only now.`);
  }
  async function remove(doc) {
    const okay = await askConfirm({ title: 'Delete this document?', body: `${doc.file_name} will be deleted for everyone. This can't be undone.`, confirmLabel: 'Delete', danger: true });
    if (!okay) return;
    setBusyId(doc.id); setErr(''); setMsg('');
    const res = await deleteAgentDoc(doc);
    setBusyId(null);
    if (!res.ok) { setErr(res.error); return; }
    setRows(list => list.filter(r => r.id !== doc.id));
    setMsg('Deleted.');
  }

  if (missing) return <p className="tr-empty tr-docs-empty">Documents arrive with the next database update.</p>;
  const list = rows || [];
  return (
    <div className="tr-docs">
      {rows === null ? <p className="tr-empty tr-docs-empty">Loading…</p> : list.length === 0 ? (
        <p className="tr-empty tr-docs-empty">{desk ? `No documents for ${first} yet.` : 'Nothing here yet.'}</p>
      ) : (
        <ul className="tr-docs-list">
          {list.map(d => {
            const Icon = /^image\//.test(d.content_type || '') ? ImageIcon : FileText;
            const mine = d.uploaded_by && d.uploaded_by === me;
            return (
              <li key={d.id} className="tr-docs-row">
                <button type="button" className="tr-docs-open" onClick={() => open(d)} title={`Open ${d.file_name}`}>
                  <Icon size={18} aria-hidden="true" />
                  <span className="tr-docs-text">
                    <strong>{d.file_name}</strong>
                    <small>{[docKindLabel(d.kind), d.carrier, day(d.created_at), d.uploaded_by_name ? `from ${d.uploaded_by_name}` : '', size(d.size_bytes)].filter(Boolean).join(' · ')}</small>
                  </span>
                </button>
                {desk ? (
                  <>
                    <button type="button" className={`tr-docs-pill ${d.shared ? 'tr-docs-pill-on' : ''}`} onClick={() => share(d)} disabled={busyId === d.id}
                      aria-pressed={d.shared} title={d.shared ? `${first} can see it. Tap to make it office only.` : `Office only. Tap so ${first} can see it.`}>
                      {d.shared ? <Eye size={13} aria-hidden="true" /> : <EyeOff size={13} aria-hidden="true" />}{d.shared ? 'Agent can see it' : 'Office only'}
                    </button>
                    <button type="button" className="tr-icon-btn" onClick={() => remove(d)} disabled={busyId === d.id} aria-label={`Delete ${d.file_name}`} title="Delete"><Trash2 size={14} /></button>
                  </>
                ) : mine ? (
                  <button type="button" className="tr-icon-btn" onClick={() => remove(d)} disabled={busyId === d.id} aria-label={`Delete ${d.file_name}`} title="Delete"><Trash2 size={14} /></button>
                ) : <span className="tr-docs-from">From contracting</span>}
              </li>
            );
          })}
        </ul>
      )}
      <form className="tr-docs-add" onSubmit={add}>
        <label className="tr-docs-file">
          <Paperclip size={14} aria-hidden="true" />
          <span>{file ? file.name : desk ? 'Choose a file' : 'Choose a file (E&O, AML certificate, license…)'}</span>
          <input ref={input} type="file" accept={DOC_ACCEPT} onChange={pick} aria-label="Choose a file to add" />
        </label>
        {file ? (
          <div className="tr-docs-opts">
            <label>
              <span>Kind</span>
              <select value={kind} onChange={e => setKind(e.target.value)}>{DOC_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            </label>
            {carriers.length ? (
              <label>
                <span>Carrier</span>
                <select value={carrier} onChange={e => setCarrier(e.target.value)}>
                  <option value="">None / all</option>
                  {carriers.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
            ) : null}
            {desk ? (
              <label className="tr-docs-share">
                <input type="checkbox" checked={shared} onChange={e => setShared(e.target.checked)} />
                <span>{first} can see it</span>
              </label>
            ) : null}
            <button type="submit" className="tr-btn tr-btn-brass tr-btn-sm" disabled={uploading}><Upload size={14} aria-hidden="true" /> {uploading ? 'Adding…' : 'Add document'}</button>
          </div>
        ) : null}
      </form>
      {err ? <p className="tr-error" role="alert">{err}</p> : null}
      {msg ? <p className="tr-desk-saved" role="status">{msg}</p> : null}
    </div>
  );
}
