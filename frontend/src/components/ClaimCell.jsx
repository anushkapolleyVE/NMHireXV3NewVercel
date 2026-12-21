import { useState } from 'react';
import { claimAndAnnounce } from '../utils/claims';
import { formatUpdateTime } from '../utils/recruiterUpdates';
import { getUserId } from '../utils/session';

// "Claimed By" cell: the recruiter who claimed the candidate, or a Claim button for
// interested candidates nobody has claimed yet (recruiters only).
export default function ClaimCell({ jobCandidateId, claim, claimable, canClaim }) {
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState('');
  const myId = getUserId();

  if (claim) {
    const mine = claim.claimed_by_id && claim.claimed_by_id === myId;
    return (
      <div className="text-xs whitespace-nowrap">
        <p className={`font-bold ${mine ? 'text-emerald-300' : 'text-white'}`} title={mine ? 'Claimed by you' : undefined}>{claim.claimed_by}</p>
        <p className="mt-0.5 text-[11px] text-slate-500">{formatUpdateTime(claim.claimed_at)}</p>
      </div>
    );
  }

  if (!claimable || !canClaim) {
    return <span className="text-xs text-slate-500">{claimable ? 'Not claimed' : '—'}</span>;
  }

  const handleClaim = async () => {
    setClaiming(true);
    setError('');
    try {
      await claimAndAnnounce(jobCandidateId);
    } catch (err) {
      // If another recruiter was first, the page shows their name instead of this error
      if (!err.claim) setError(err.message || 'Failed to claim.');
    } finally {
      setClaiming(false);
    }
  };

  return (
    <div>
      <button
        type="button"
        onClick={handleClaim}
        disabled={claiming}
        className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 transition-all"
      >
        {claiming ? 'Claiming…' : 'Claim'}
      </button>
      {error && <p className="mt-1 text-[11px] text-rose-400">{error}</p>}
    </div>
  );
}
