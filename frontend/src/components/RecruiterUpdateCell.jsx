import { useState } from 'react';
import { saveRecruiterUpdate } from '../utils/api';
import { RECRUITER_UPDATE_OPTIONS, formatUpdateTime } from '../utils/recruiterUpdates';

// Earlier updates (everything except the latest), newest first, each with who made it and when.
// Folded away behind a toggle so table rows stay short; the count shows how many are hidden.
export function PreviousUpdates({ history }) {
  const [open, setOpen] = useState(false);
  const previous = (history || []).slice(1);
  if (!previous.length) return null;
  const count = `${previous.length} earlier update${previous.length === 1 ? '' : 's'}`;
  return (
    <div className="mt-2 min-w-[220px] max-w-[280px] whitespace-normal text-xs leading-snug">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 -ml-1.5 text-[11px] font-semibold text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
      >
        <svg
          className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`}
          fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 9l-7 7-7-7" />
        </svg>
        {open ? `Hide ${count}` : `Show ${count}`}
      </button>
      {open && (
      <ul className="mt-1.5 max-h-48 space-y-2 overflow-y-auto border-t border-slate-700/60 pt-2 pr-1">
        {previous.map((item, idx) => (
          <li
            key={`${item.updated_at}-${idx}`}
            className="rounded-lg border border-slate-700/70 bg-slate-800/50 px-2.5 py-2"
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-bold text-white truncate">{item.updated_by}</span>
              <span className="shrink-0 text-[10px] text-slate-500">{formatUpdateTime(item.updated_at)}</span>
            </div>
            {item.status && (
              <p className="mt-1">
                <span className="text-slate-500">Update: </span>
                <span className="font-semibold text-amber-300">{item.status}</span>
              </p>
            )}
            {item.note && (
              <p className="mt-0.5 whitespace-pre-wrap break-words">
                <span className="text-slate-500">Comment: </span>
                <span className="text-slate-200">{item.note}</span>
              </p>
            )}
          </li>
        ))}
      </ul>
      )}
    </div>
  );
}

// Pass `history` to list earlier updates inline; leave it out when another column shows them.
export function RecruiterUpdateText({ update, history, showAuthor = true }) {
  if (!update) return <span className="text-xs text-slate-500">No update yet</span>;
  return (
    <div className="text-xs leading-snug">
      {update.status && <p className="font-bold text-amber-300">{update.status}</p>}
      {update.note && <p className="mt-0.5 text-slate-300 whitespace-pre-wrap break-words">{update.note}</p>}
      {showAuthor && (
        <p className="mt-1 text-[11px] text-slate-500">
          {update.updated_by} · {formatUpdateTime(update.updated_at)}
        </p>
      )}
      <PreviousUpdates history={history} />
    </div>
  );
}

// Recruiter's editable cell: shows the latest update, earlier ones, and lets them add a new one.
export default function RecruiterUpdateCell({ jobCandidateId, update, history, onSaved, showAuthor = true }) {
  const [status, setStatus] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const canSave = !saving && (status || note.trim());

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    setError('');
    try {
      const saved = await saveRecruiterUpdate(jobCandidateId, { status, note: note.trim() });
      onSaved(jobCandidateId, saved);
      setStatus('');
      setNote('');
    } catch (err) {
      setError(err.message || 'Failed to save update.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-1.5 min-w-[210px]">
      <RecruiterUpdateText update={update} history={history} showAuthor={showAuthor} />
      <select
        value={status}
        onChange={(e) => setStatus(e.target.value)}
        aria-label="Choose an update"
        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white focus:outline-none focus:ring-2 focus:ring-brand/50"
      >
        <option value="">Choose update…</option>
        {RECRUITER_UPDATE_OPTIONS.map((option) => (
          <option key={option} value={option}>{option}</option>
        ))}
      </select>
      <div className="flex gap-1.5">
        <input
          type="text"
          value={note}
          maxLength={1000}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') handleSave(); }}
          placeholder="Or write your own update"
          aria-label="Write your own update"
          className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-brand/50"
        />
        <button
          type="button"
          onClick={handleSave}
          disabled={!canSave}
          className="rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-white hover:bg-brand/90 disabled:opacity-40 transition-all"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
      {error && <p className="text-[11px] text-rose-400">{error}</p>}
    </div>
  );
}
