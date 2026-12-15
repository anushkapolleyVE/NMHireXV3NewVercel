import { useEffect, useState } from 'react';
import { getClaimTransferOptions, transferClaims } from '../utils/api';

// Admin window: move claimed candidates from one recruiter to another.
// Pick who has them, tick some (or none for all), pick who gets them, then Move.
export default function ClaimTransferModal({ onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [picked, setPicked] = useState(() => new Set());
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState('');

  const load = () => getClaimTransferOptions()
    .then(setData)
    .catch(err => setError(err.message));

  useEffect(() => {
    load();
    const onKey = event => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const recruiters = data?.recruiters || [];
  const query = search.trim().toLowerCase();
  const fromClaims = (data?.claims || []).filter(c => c.claimed_by_id === fromId);
  const shownClaims = fromClaims.filter(c => !query
    || [c.candidate_name, c.phone, c.requisition_id, c.role].some(v => String(v ?? '').toLowerCase().includes(query)));
  const moveCount = picked.size || fromClaims.length;
  const toName = recruiters.find(r => r.id === toId)?.name;

  const chooseFrom = id => {
    setFromId(id);
    setPicked(new Set());
    setSearch('');
    setDone('');
    if (id === toId) setToId('');
  };

  const toggle = id => setPicked(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const allShownPicked = shownClaims.length > 0 && shownClaims.every(c => picked.has(c.job_candidate_id));
  const toggleAllShown = () => setPicked(prev => {
    const next = new Set(prev);
    shownClaims.forEach(c => (allShownPicked ? next.delete(c.job_candidate_id) : next.add(c.job_candidate_id)));
    return next;
  });

  const move = async () => {
    setSaving(true);
    setError('');
    try {
      const result = await transferClaims(fromId, toId, [...picked]);
      setDone(`Moved ${result.moved} candidate${result.moved === 1 ? '' : 's'} to ${result.to}.`);
      setPicked(new Set());
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const select = 'w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-white focus:border-brand focus:outline-none';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="claim-transfer-title"
        className="glass-dark border border-slate-700 rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col animate-scale-in"
        onClick={event => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-700 p-5">
          <div>
            <h3 id="claim-transfer-title" className="font-display text-xl font-bold text-white">Claim Transfer</h3>
            <p className="mt-1 text-xs text-slate-400">Move claimed candidates from one recruiter to another. Tick candidates to move only those; tick none to move all.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {!data && !error && <p className="p-6 text-sm text-slate-400">Loading claims…</p>}

        {data && (
          <div className="flex min-h-0 flex-1 flex-col gap-4 p-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                From recruiter
                <select value={fromId} onChange={event => chooseFrom(event.target.value)} className={`${select} mt-1.5 normal-case tracking-normal`}>
                  <option value="">Choose who has the claims</option>
                  {recruiters.map(r => (
                    <option key={r.id} value={r.id} disabled={!r.claimed}>{r.name} ({r.claimed} claimed)</option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                To recruiter
                <select value={toId} onChange={event => { setToId(event.target.value); setDone(''); }} className={`${select} mt-1.5 normal-case tracking-normal`}>
                  <option value="">Choose who gets them</option>
                  {recruiters.filter(r => r.id !== fromId).map(r => (
                    <option key={r.id} value={r.id}>{r.name} ({r.claimed} claimed)</option>
                  ))}
                </select>
              </label>
            </div>

            {fromId && (
              <div className="flex min-h-0 flex-1 flex-col rounded-xl border border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-3 py-2.5">
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-300">
                    <input type="checkbox" checked={allShownPicked} onChange={toggleAllShown} disabled={!shownClaims.length} className="accent-brand" />
                    Tick all shown ({shownClaims.length})
                  </label>
                  <input
                    type="search"
                    value={search}
                    onChange={event => setSearch(event.target.value)}
                    placeholder="Search name, phone, Req ID"
                    aria-label="Search claimed candidates"
                    className="w-56 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-brand focus:outline-none"
                  />
                </div>
                <ul className="min-h-0 flex-1 overflow-y-auto divide-y divide-slate-800 max-h-[40vh]">
                  {shownClaims.map(c => (
                    <li key={c.job_candidate_id}>
                      <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-slate-800/60">
                        <input type="checkbox" checked={picked.has(c.job_candidate_id)} onChange={() => toggle(c.job_candidate_id)} className="accent-brand" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-white">{c.candidate_name || 'Unnamed candidate'}</span>
                          <span className="block truncate text-xs text-slate-400">
                            {c.requisition_id ? `Req ${c.requisition_id}` : 'No Req ID'}{c.role ? ` · ${c.role}` : ''}{c.phone ? ` · ${c.phone}` : ''}
                          </span>
                        </span>
                        <span className="shrink-0 text-[11px] text-slate-500">{c.claimed_at ? new Date(c.claimed_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''}</span>
                      </label>
                    </li>
                  ))}
                  {!shownClaims.length && (
                    <li className="px-3 py-6 text-center text-sm text-slate-400">
                      {fromClaims.length ? 'No claimed candidate matches this search.' : 'This recruiter has no claimed candidates.'}
                    </li>
                  )}
                </ul>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-700 p-5">
          <p className="text-sm" role="status">
            {error && <span className="text-rose-400">{error}</span>}
            {!error && done && <span className="text-emerald-400">{done}</span>}
          </p>
          <div className="flex gap-2.5">
            <button type="button" onClick={onClose} className="rounded-xl border border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-200 hover:bg-slate-800">
              Close
            </button>
            <button
              type="button"
              onClick={move}
              disabled={!fromId || !toId || !fromClaims.length || saving}
              className="rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand/90 disabled:opacity-40"
            >
              {saving ? 'Moving…' : fromId && toId && fromClaims.length
                ? `Move ${picked.size ? moveCount : `all ${moveCount}`} to ${toName}`
                : 'Move'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
