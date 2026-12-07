import { useState } from 'react';
import { saveRecruiterUpdate } from '../utils/api';
import { RECRUITER_UPDATE_OPTIONS, formatUpdateTime } from '../utils/recruiterUpdates';

export function RecruiterUpdateText({ update, showAuthor = true }) {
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
    </div>
  );
}

// Recruiter's editable cell: shows the latest update and lets them add a new one.
export default function RecruiterUpdateCell({ jobCandidateId, update, onSaved, showAuthor = true }) {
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
    <div className="space-y-1.5 min-w-[230px]">
      <RecruiterUpdateText update={update} showAuthor={showAuthor} />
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
