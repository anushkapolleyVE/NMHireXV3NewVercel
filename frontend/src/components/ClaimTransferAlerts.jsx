import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { getUnseenClaimTransfers, markClaimTransferSeen } from '../utils/api';
import { CLAIMS_TRANSFERRED_EVENT, openCandidateOnDashboard, playAlertSound } from '../utils/claims';
import { PUBLIC_PATHS } from './ClaimAlerts';

const POLL_MS = 15000;
const PREVIEW_COUNT = 4;
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// Transfers this browser has already rung for, so a refresh doesn't ring again
const rungKey = (userId) => `hirex.claimTransfers.rung.${userId}`;
const loadRung = (userId) => {
  try {
    return new Set(JSON.parse(localStorage.getItem(rungKey(userId)) || '[]'));
  } catch {
    return new Set();
  }
};
const saveRung = (userId, ids) => localStorage.setItem(rungKey(userId), JSON.stringify([...ids].slice(-200)));

function TransferCard({ transfer, onOpenCandidate, onDismiss }) {
  const [showAll, setShowAll] = useState(false);
  const list = showAll ? transfer.candidates : transfer.candidates.slice(0, PREVIEW_COUNT);
  const more = transfer.candidates.length - PREVIEW_COUNT;

  return (
    <div className="pointer-events-auto relative overflow-hidden rounded-2xl border border-slate-700/70 bg-slate-900/95 shadow-[0_18px_45px_-12px_rgba(0,0,0,0.75)] ring-1 ring-amber-500/20 backdrop-blur animate-toast-in">
      <span className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-amber-400 to-brand" aria-hidden="true" />
      <div className="p-4 pl-5">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30">
            <svg className="size-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
            </svg>
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">Claims transferred to you</p>
            <p className="mt-1 text-[15px] font-semibold text-white">
              {plural(transfer.count, 'claimed candidate')} {transfer.count === 1 ? 'is' : 'are'} now yours
            </p>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss"
            className="grid size-6 shrink-0 place-items-center rounded-md text-slate-500 hover:bg-slate-800 hover:text-white transition-colors"
          >
            <svg className="size-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <ul className={`mt-3 space-y-1 ${showAll ? 'max-h-56 overflow-y-auto pr-1' : ''}`}>
          {list.map((candidate, index) => (
            <li key={candidate.job_candidate_id || index}>
              <button
                type="button"
                disabled={!candidate.job_candidate_id}
                onClick={() => onOpenCandidate(candidate)}
                title="Show this candidate on the dashboard"
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-slate-800 disabled:cursor-default disabled:hover:bg-transparent"
              >
                <span className="shrink-0 rounded-md bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-300 ring-1 ring-slate-700">
                  {candidate.requisition_id || '—'}
                </span>
                <span className="min-w-0 flex-1 truncate font-semibold text-white">{candidate.name}</span>
                {candidate.role && <span className="hidden max-w-[110px] truncate text-slate-500 sm:block">{candidate.role}</span>}
              </button>
            </li>
          ))}
        </ul>

        <div className="mt-3 flex items-center justify-between gap-2">
          {more > 0 ? (
            <button type="button" onClick={() => setShowAll(!showAll)} className="text-xs font-bold text-brand hover:underline">
              {showAll ? 'Show less' : `+${more} more`}
            </button>
          ) : <span />}
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-white hover:bg-brand/90"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}

// Runs for the whole site (mounted in App): tells a recruiter when an admin moved claims to them.
// It never says who held the claims before.
export default function ClaimTransferAlerts() {
  const location = useLocation();
  const navigate = useNavigate();
  const [transfers, setTransfers] = useState([]);
  const navigateRef = useRef(navigate);
  useEffect(() => { navigateRef.current = navigate; }, [navigate]);

  const userId = sessionStorage.getItem('userId');
  const signedInRecruiter = Boolean(sessionStorage.getItem('accessToken'))
    && sessionStorage.getItem('userRole') !== 'ADMIN'
    && !PUBLIC_PATHS.some((path) => path.test(location.pathname));

  useEffect(() => {
    if (!signedInRecruiter || !userId) {
      setTransfers([]);
      return undefined;
    }
    let active = true;
    const poll = async () => {
      try {
        const list = await getUnseenClaimTransfers();
        if (!active) return;
        setTransfers(list || []);

        const rung = loadRung(userId);
        const fresh = (list || []).filter((transfer) => !rung.has(transfer.id));
        if (!fresh.length) return;
        fresh.forEach((transfer) => rung.add(transfer.id));
        saveRung(userId, rung);
        playAlertSound();
        // The dashboard reloads so the new candidates show up straight away
        window.dispatchEvent(new CustomEvent(CLAIMS_TRANSFERRED_EVENT));

        if ((document.hidden || !document.hasFocus())
          && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          fresh.forEach((transfer) => {
            try {
              const notification = new Notification('Claims transferred to you', {
                body: `${plural(transfer.count, 'claimed candidate')} ${transfer.count === 1 ? 'is' : 'are'} now yours. Click to open NM-HireX.`,
                tag: `hirex-transfer-${transfer.id}`,
                icon: '/favicon.svg',
                requireInteraction: true,
              });
              notification.onclick = () => {
                window.focus();
                navigateRef.current('/dashboard');
                notification.close();
              };
            } catch {
              // Some browsers only allow notifications from a service worker; the in-page card still shows
            }
          });
        }
      } catch {
        // Keep the last list; the next poll tries again
      }
    };
    poll();
    const timer = setInterval(poll, POLL_MS);
    return () => { active = false; clearInterval(timer); };
  }, [signedInRecruiter, userId]);

  if (!signedInRecruiter || !transfers.length) return null;

  const dismiss = async (transfer) => {
    setTransfers((prev) => prev.filter((t) => t.id !== transfer.id));
    try {
      await markClaimTransferSeen(transfer.id);
    } catch {
      // Not saved: it comes back on the next poll and can be dismissed again
    }
  };

  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-[100] flex max-h-[calc(100vh-170px)] w-[360px] flex-col gap-3 overflow-y-auto p-1">
      {transfers.map((transfer) => (
        <TransferCard
          key={transfer.id}
          transfer={transfer}
          onOpenCandidate={(candidate) => openCandidateOnDashboard(navigate, candidate)}
          onDismiss={() => dismiss(transfer)}
        />
      ))}
    </div>
  );
}
