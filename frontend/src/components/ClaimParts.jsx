import { useState } from 'react';
import { claimAndAnnounce } from '../utils/claims';
import { showNotice } from '../utils/claimStore';
import { formatUpdateTime } from '../utils/recruiterUpdates';

const STATUS_TEXT = {
  INTERESTED: 'Replied interested',
  INTERVIEW_LINK_SENT: 'Interested · link sent',
  INTERVIEW_SCHEDULED: 'Interview scheduled',
  INTERVIEW: 'Interview scheduled',
};

// "just now", "5 min ago", "2 hr ago", otherwise the date and time
const timeAgo = (iso) => {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const minutes = Math.round((Date.now() - date.getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 360) return `${Math.floor(minutes / 60)} hr ago`;
  return formatUpdateTime(iso);
};

const initials = (name) => (name || '?')
  .split(/\s+/)
  .filter(Boolean)
  .slice(0, 2)
  .map((part) => part[0].toUpperCase())
  .join('');

export function CandidateLine({ candidate }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-sm font-bold text-white">{candidate.name}</p>
      <p className="truncate text-[11px] text-slate-400">
        {candidate.requisition_id ? `Req ${candidate.requisition_id} · ` : ''}{candidate.role}
      </p>
      <p className="mt-0.5 text-[11px] text-emerald-300">
        {STATUS_TEXT[candidate.status] || 'Interested'}
        {candidate.updated_at ? <span className="text-slate-500"> · {formatUpdateTime(candidate.updated_at)}</span> : null}
      </p>
    </div>
  );
}

export function ClaimButton({ candidate, className = '' }) {
  const [claiming, setClaiming] = useState(false);

  const handleClaim = async (event) => {
    // The button sits inside clickable cards; claiming should not also open the dashboard
    event.stopPropagation();
    setClaiming(true);
    try {
      await claimAndAnnounce(candidate.job_candidate_id);
      showNotice('success', `You claimed ${candidate.name}.`);
    } catch (error) {
      showNotice('error', error.claim ? `${candidate.name} was already claimed by ${error.claim.claimed_by}.` : error.message);
    } finally {
      setClaiming(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleClaim}
      disabled={claiming}
      className={`shrink-0 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 shadow-sm hover:bg-emerald-400 disabled:opacity-50 transition-all ${className}`}
    >
      {claiming ? 'Claiming…' : 'Claim'}
    </button>
  );
}

// The pop-up card for a new interested reply. Clicking the card opens the candidate on the dashboard.
export function AlertCard({ candidate, onOpen, onClose }) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(event) => { if (event.key === 'Enter') onOpen(); }}
      title="Show this candidate on the dashboard"
      className="group pointer-events-auto relative cursor-pointer overflow-hidden rounded-2xl border border-slate-700/70 bg-slate-900/95 shadow-[0_18px_45px_-12px_rgba(0,0,0,0.75)] ring-1 ring-emerald-500/15 backdrop-blur transition-all hover:border-emerald-500/40 hover:ring-emerald-500/30 animate-toast-in"
    >
      <span className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-emerald-400 to-teal-500" aria-hidden="true" />

      <div className="flex gap-3 p-4 pl-5">
        <span className="relative grid size-10 shrink-0 place-items-center rounded-full bg-emerald-500/15 text-sm font-bold text-emerald-300 ring-1 ring-emerald-500/30">
          {initials(candidate.name)}
          <span className="absolute -right-0.5 -top-0.5 flex size-3">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex size-3 rounded-full border-2 border-slate-900 bg-emerald-400"></span>
          </span>
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
              {STATUS_TEXT[candidate.status] || 'Replied interested'}
            </p>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-500">{timeAgo(candidate.updated_at)}</span>
              <button
                type="button"
                onClick={(event) => { event.stopPropagation(); onClose(); }}
                aria-label="Dismiss"
                className="grid size-6 place-items-center rounded-md text-slate-500 hover:bg-slate-800 hover:text-white transition-colors"
              >
                <svg className="size-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
          <p className="mt-1 truncate text-[15px] font-semibold text-white">{candidate.name}</p>
          <div className="mt-1 flex min-w-0 items-center gap-2 text-xs text-slate-400">
            {candidate.requisition_id && (
              <span className="shrink-0 rounded-md bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-300 ring-1 ring-slate-700">
                Req {candidate.requisition_id}
              </span>
            )}
            <span className="truncate">{candidate.role}</span>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-slate-800/80 bg-slate-950/40 px-4 py-2.5">
        <span className="mr-auto text-[11px] font-medium text-slate-500 group-hover:text-slate-300 transition-colors">
          View on dashboard →
        </span>
        <ClaimButton candidate={candidate} className="px-4" />
      </div>
    </div>
  );
}
