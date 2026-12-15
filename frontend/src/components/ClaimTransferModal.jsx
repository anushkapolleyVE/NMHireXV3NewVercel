import { useEffect, useMemo, useRef, useState } from 'react';
import {
  getClaimRecruiters, getRecentClaimTransfers, getRecruiterClaims, transferClaims,
} from '../utils/api';
import { formatUpdateTime } from '../utils/recruiterUpdates';

const initial = (name) => (name || '?').trim().charAt(0).toUpperCase() || '?';
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

function Avatar({ name, active = false }) {
  return (
    <span className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ${active ? 'bg-brand text-white' : 'bg-slate-700 text-slate-200'}`}>
      {initial(name)}
    </span>
  );
}

// Dropdown with a search box, like the one in the design: avatar, name and email per recruiter
function RecruiterPicker({ value, options, onChange, placeholder, disabled = false, emptyText = 'No recruiters match.' }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapperRef = useRef(null);
  const selected = options.find((option) => option.id === value);

  useEffect(() => {
    if (!open) return undefined;
    const onOutsideClick = (event) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, [open]);

  const q = query.trim().toLowerCase();
  const filtered = q
    ? options.filter((option) => option.name.toLowerCase().includes(q) || option.email.toLowerCase().includes(q))
    : options;

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => { setOpen((current) => !current); setQuery(''); }}
        className={`flex w-full items-center gap-3 rounded-xl bg-slate-950/80 px-4 py-3 text-left ring-1 transition-all disabled:cursor-not-allowed disabled:opacity-50 ${open ? 'ring-brand' : 'ring-slate-700 hover:ring-slate-500'}`}
      >
        {selected ? (
          <>
            <Avatar name={selected.name} active />
            <span className="min-w-0 flex-1 truncate">
              <span className="text-sm font-bold text-white">{selected.name}</span>
              <span className="ml-1.5 text-xs text-slate-400">{selected.email}</span>
            </span>
          </>
        ) : (
          <span className="flex-1 text-sm text-slate-400">{placeholder}</span>
        )}
        <svg className={`size-4 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-full z-30 mt-2 rounded-xl border border-brand/60 bg-slate-950 p-3 shadow-[0_18px_45px_-12px_rgba(0,0,0,0.85)]">
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search recruiters..."
            className="w-full rounded-lg bg-slate-900 px-3 py-2 text-sm text-white placeholder-slate-500 outline-none ring-1 ring-slate-700 focus:ring-brand"
          />
          <ul className="mt-2 max-h-60 overflow-y-auto">
            {filtered.length === 0 && (
              <li className="px-3 py-4 text-center text-xs text-slate-500">{q ? 'No recruiters match.' : emptyText}</li>
            )}
            {filtered.map((option) => (
              <li key={option.id}>
                <button
                  type="button"
                  onClick={() => { onChange(option.id); setOpen(false); }}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors ${option.id === value ? 'bg-brand/20' : 'hover:bg-slate-800'}`}
                >
                  <Avatar name={option.name} active={option.id === value} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-white">{option.name}</span>
                    <span className="block truncate text-xs text-slate-400">{option.email}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Checkbox({ checked, indeterminate = false, onChange, label }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      checked={checked}
      onChange={onChange}
      onClick={(event) => event.stopPropagation()}
      className="size-4 shrink-0 cursor-pointer rounded accent-brand"
    />
  );
}

function StepLabel({ step, children, hint }) {
  return (
    <p className="mb-2 text-xs font-bold text-slate-200">
      <span className="text-brand">{step}</span> · {children}
      {hint && <span className="font-normal text-slate-400"> {hint}</span>}
    </p>
  );
}

// One requisition: tick it to move all its claimed candidates, or open it and tick single candidates
function RequisitionCard({ requisition, selected, expanded, onToggleAll, onToggleOne, onExpand, visibleCandidates }) {
  const ids = requisition.candidates.map((c) => c.job_candidate_id);
  const chosen = ids.filter((id) => selected.has(id)).length;
  const all = chosen === ids.length && ids.length > 0;
  const some = chosen > 0 && !all;

  return (
    <div className={`rounded-xl ring-1 transition-all ${expanded ? 'sm:col-span-3' : ''} ${chosen ? 'bg-brand/10 ring-brand/60' : 'bg-slate-950/60 ring-slate-700/80 hover:ring-slate-500'}`}>
      <div
        role="button"
        tabIndex={0}
        onClick={onExpand}
        onKeyDown={(event) => { if (event.key === 'Enter') onExpand(); }}
        className="flex cursor-pointer items-center gap-3 px-3.5 py-3"
        title={expanded ? 'Hide candidates' : 'Show candidates to pick single ones'}
      >
        <Checkbox
          checked={all}
          indeterminate={some}
          onChange={() => onToggleAll(ids, !all)}
          label={`Select all claimed candidates in ${requisition.requisition_id}`}
        />
        <span className="min-w-0 flex-1 truncate text-sm font-bold text-white">{requisition.requisition_id}</span>
        <span className="shrink-0 rounded-md bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-300 ring-1 ring-amber-500/30">
          {some ? `${chosen}/${ids.length}` : requisition.claimed} claimed
        </span>
        <svg className={`size-3.5 shrink-0 text-slate-400 transition-transform ${expanded ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 9l-7 7-7-7" />
        </svg>
      </div>

      {expanded && (
        <ul className="grid gap-1.5 border-t border-slate-700/70 p-2.5 sm:grid-cols-2">
          {visibleCandidates.map((candidate) => (
            <li key={candidate.job_candidate_id}>
              <label className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 ring-1 transition-colors ${selected.has(candidate.job_candidate_id) ? 'bg-brand/15 ring-brand/40' : 'bg-slate-900/70 ring-slate-800 hover:bg-slate-800/80'}`}>
                <Checkbox
                  checked={selected.has(candidate.job_candidate_id)}
                  onChange={() => onToggleOne(candidate.job_candidate_id)}
                  label={`Select ${candidate.name}`}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-white">{candidate.name}</span>
                  <span className="block truncate text-[11px] text-slate-400">
                    {candidate.phone || 'No phone'} · {candidate.role}
                  </span>
                </span>
                {candidate.claimed_at && (
                  <span className="hidden shrink-0 text-[10px] text-slate-500 md:block">
                    claimed {formatUpdateTime(candidate.claimed_at)}
                  </span>
                )}
              </label>
            </li>
          ))}
          {visibleCandidates.length === 0 && (
            <li className="px-3 py-2 text-xs text-slate-500">No candidates in this requisition match the search.</li>
          )}
        </ul>
      )}
    </div>
  );
}

function TransferHistory() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(null);

  useEffect(() => {
    getRecentClaimTransfers().then(setRows).catch((err) => setError(err.message));
  }, []);

  if (error) return <p className="rounded-xl bg-rose-500/10 p-4 text-sm text-rose-300 ring-1 ring-rose-500/30">{error}</p>;
  if (!rows) return <p className="py-10 text-center text-sm text-slate-400">Loading transfer history…</p>;
  if (!rows.length) return <p className="py-10 text-center text-sm text-slate-400">No claims have been transferred yet.</p>;

  return (
    <ul className="space-y-2">
      {rows.map((row) => (
        <li key={row.id} className="rounded-xl bg-slate-950/60 ring-1 ring-slate-700/80">
          <button
            type="button"
            onClick={() => setOpenId(openId === row.id ? null : row.id)}
            className="flex w-full items-center gap-3 px-4 py-3 text-left"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm text-white">
                <span className="font-bold">{row.from}</span>
                <span className="mx-2 text-amber-400">⇄</span>
                <span className="font-bold">{row.to}</span>
              </span>
              <span className="block text-[11px] text-slate-400">
                {plural(row.count, 'candidate')} · by {row.admin} · {formatUpdateTime(row.created_at)}
                {row.seen_at ? ' · seen' : ' · not seen yet'}
              </span>
            </span>
            <svg className={`size-3.5 shrink-0 text-slate-400 transition-transform ${openId === row.id ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 9l-7 7-7-7" />
            </svg>
          </button>
          {openId === row.id && (
            <ul className="grid gap-1 border-t border-slate-700/70 p-3 text-xs sm:grid-cols-2">
              {row.candidates.map((candidate, index) => (
                <li key={candidate.job_candidate_id || index} className="truncate text-slate-300">
                  <span className="font-mono text-slate-500">{candidate.requisition_id || '—'}</span> · {candidate.name}
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

export default function ClaimTransferModal({ onClose }) {
  const [view, setView] = useState('transfer');
  const [recruiters, setRecruiters] = useState([]);
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [claims, setClaims] = useState(null);
  const [loadingClaims, setLoadingClaims] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [expanded, setExpanded] = useState(() => new Set());
  const [search, setSearch] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [recruitersError, setRecruitersError] = useState('');

  useEffect(() => {
    getClaimRecruiters()
      .then(setRecruiters)
      .catch((err) => setRecruitersError(`Couldn't load recruiters: ${err.message}`));
  }, []);

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape' && !submitting) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, submitting]);

  const loadClaims = async (userId) => {
    setClaims(null);
    setSelected(new Set());
    setExpanded(new Set());
    if (!userId) return;
    setLoadingClaims(true);
    try {
      setClaims(await getRecruiterClaims(userId));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingClaims(false);
    }
  };

  const pickFrom = (id) => {
    setFromId(id);
    if (id === toId) setToId('');
    setError('');
    setSuccess('');
    setSearch('');
    loadClaims(id);
  };

  const requisitions = claims?.requisitions || [];
  const q = search.trim().toLowerCase();

  // A requisition shows if its ID matches, or if any of its candidates match by name or phone
  const visible = useMemo(() => requisitions
    .map((req) => {
      const idMatch = !q || req.requisition_id.toLowerCase().includes(q);
      const candidates = idMatch
        ? req.candidates
        : req.candidates.filter((c) => c.name.toLowerCase().includes(q) || (c.phone || '').includes(q));
      return { req, candidates, show: idMatch || candidates.length > 0 };
    })
    .filter((item) => item.show), [requisitions, q]);

  const toggleMany = (ids, on) => setSelected((prev) => {
    const next = new Set(prev);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    return next;
  });
  const toggleOne = (id) => toggleMany([id], !selected.has(id));
  const toggleExpand = (reqId) => setExpanded((prev) => {
    const next = new Set(prev);
    if (next.has(reqId)) next.delete(reqId); else next.add(reqId);
    return next;
  });

  const visibleIds = visible.flatMap((item) => item.req.candidates.map((c) => c.job_candidate_id));
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));

  const selectedReqs = requisitions.filter((req) => req.candidates.some((c) => selected.has(c.job_candidate_id))).length;
  const count = selected.size;
  const fromUser = recruiters.find((r) => r.id === fromId);
  const toUser = recruiters.find((r) => r.id === toId);
  const canSubmit = fromId && toId && count > 0 && !submitting;

  const submit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setError('');
    setSuccess('');
    try {
      const result = await transferClaims({ fromUserId: fromId, toUserId: toId, jobCandidateIds: [...selected] });
      const skipped = result.skipped?.length
        ? ` ${plural(result.skipped.length, 'candidate')} had already changed and stayed as they were.`
        : '';
      setSuccess(`${plural(result.transferred, 'claimed candidate')} moved to ${result.to}.${skipped}`);
      await loadClaims(fromId);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="glass-dark relative flex max-h-[92vh] w-full max-w-3xl flex-col rounded-2xl border border-slate-700 animate-scale-in">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-700 px-6 pb-4 pt-6">
          <div>
            <h3 className="font-display text-2xl font-bold text-white">Claim Transfer</h3>
            <p className="mt-1 text-xs text-slate-400">
              {view === 'transfer'
                ? 'Move claimed candidates from one recruiter to another, a whole requisition or single candidates.'
                : 'Recent claim transfers, newest first.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setView(view === 'transfer' ? 'history' : 'transfer')}
              className="rounded-lg px-3 py-1.5 text-xs font-bold text-brand ring-1 ring-slate-700 hover:bg-slate-800"
            >
              {view === 'transfer' ? 'Recent transfers' : '← Back to transfer'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="grid size-9 place-items-center rounded-xl text-slate-300 ring-1 ring-slate-700 hover:bg-slate-800 hover:text-white"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 px-6 py-5">
          {view === 'history' ? <div className="max-h-[60vh] overflow-y-auto pr-1"><TransferHistory /></div> : (
            <>
              {recruitersError && (
                <p className="rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-300 ring-1 ring-rose-500/30">{recruitersError}</p>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <StepLabel step="1">Transfer from recruiter</StepLabel>
                  <RecruiterPicker value={fromId} options={recruiters} onChange={pickFrom} placeholder="Select a recruiter..." emptyText={recruitersError ? 'Recruiters could not be loaded.' : 'No active recruiters found.'} />
                </div>
                <div>
                  <StepLabel step="2">Transfer to recruiter</StepLabel>
                  <RecruiterPicker
                    value={toId}
                    options={recruiters.filter((r) => r.id !== fromId)}
                    onChange={(id) => { setToId(id); setSuccess(''); }}
                    placeholder="Select a recruiter..."
                    disabled={!fromId}
                  />
                </div>
              </div>

              {fromId && (
                <div>
                  <div className="mb-2 flex items-end justify-between gap-3">
                    <StepLabel step="3" hint="(open a requisition to pick single candidates)">Candidates to transfer</StepLabel>
                    {visibleIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => toggleMany(visibleIds, !allVisibleSelected)}
                        className="mb-2 shrink-0 text-xs font-bold text-brand hover:underline"
                      >
                        {allVisibleSelected ? 'Clear all' : 'Select all'}
                      </button>
                    )}
                  </div>

                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search requisition ID, candidate name or phone..."
                    className="mb-3 w-full rounded-xl bg-slate-950/80 px-4 py-2.5 text-sm text-white placeholder-slate-500 outline-none ring-1 ring-slate-700 focus:ring-brand"
                  />

                  {loadingClaims && <p className="py-8 text-center text-sm text-slate-400">Loading claimed candidates…</p>}
                  {!loadingClaims && claims && requisitions.length === 0 && (
                    <p className="rounded-xl bg-slate-950/60 py-8 text-center text-sm text-slate-400 ring-1 ring-slate-800">
                      {fromUser?.name || 'This recruiter'} has no claimed candidates right now.
                    </p>
                  )}
                  {!loadingClaims && requisitions.length > 0 && visible.length === 0 && (
                    <p className="py-6 text-center text-sm text-slate-400">Nothing matches “{search}”.</p>
                  )}

                  <div className="grid max-h-[40vh] gap-2.5 overflow-y-auto p-0.5 pr-1 sm:grid-cols-3">
                    {visible.map(({ req, candidates }) => (
                      <RequisitionCard
                        key={req.requisition_id}
                        requisition={req}
                        selected={selected}
                        // A search on a candidate name opens their requisition so the match is visible
                        expanded={expanded.has(req.requisition_id) || Boolean(q && candidates.length < req.candidates.length)}
                        visibleCandidates={candidates}
                        onToggleAll={toggleMany}
                        onToggleOne={toggleOne}
                        onExpand={() => toggleExpand(req.requisition_id)}
                      />
                    ))}
                  </div>
                </div>
              )}

              {count > 0 && (
                <div className="rounded-xl bg-brand/10 px-4 py-3 text-sm text-slate-200 ring-1 ring-brand/30">
                  <span className="font-bold">{plural(selectedReqs, 'requisition')}</span>
                  {' · '}
                  <span className="font-bold text-amber-300">{plural(count, 'claimed candidate')}</span>
                  {' will move to '}
                  <span className="font-bold text-brand">{toUser?.name || '…pick a recruiter in step 2'}</span>
                </div>
              )}

              {success && (
                <p className="rounded-xl bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-emerald-300 ring-1 ring-emerald-500/30">
                  ✓ {success}
                </p>
              )}
              {error && (
                <p className="rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-300 ring-1 ring-rose-500/30">{error}</p>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-700 px-6 py-4">
          <p className="text-xs text-slate-400">
            {view === 'transfer'
              ? 'Unticked candidates keep their recruiter. The new recruiter is notified.'
              : 'Every transfer is kept here for reference.'}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-slate-800 px-5 py-2.5 text-xs font-bold text-white ring-1 ring-slate-700 hover:bg-slate-700"
            >
              {view === 'transfer' ? 'Cancel' : 'Close'}
            </button>
            {view === 'transfer' && (
              <button
                type="button"
                onClick={submit}
                disabled={!canSubmit}
                className="rounded-xl bg-brand px-5 py-2.5 text-xs font-bold text-white shadow-[0_0_20px_rgba(59,130,246,0.4)] hover:bg-brand/90 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
              >
                {submitting ? 'Transferring…' : `Transfer ${count ? plural(count, 'claim') : 'claims'}`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
