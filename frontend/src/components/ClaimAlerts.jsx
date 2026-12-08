import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { getUnclaimedCandidates } from '../utils/api';
import { openCandidateOnDashboard, playAlertSound, unlockSound } from '../utils/claims';
import {
  dismissToast, resetClaimStore, setToasts, setWaitingCandidates, useClaimStore,
} from '../utils/claimStore';
import { AlertCard } from './ClaimParts';

const POLL_MS = 15000;

// Each "interested" reply has its own key, so a later reply from the same candidate alerts again
const alertKey = (candidate) => candidate.alert_key || candidate.job_candidate_id;
const MAX_TOASTS = 3;
const MAX_REMEMBERED = 1000;

// Pages without the recruiter app around them (sign-in, and the candidates' own scheduling links)
const PUBLIC_PATHS = [/^\/$/, /^\/login/, /^\/register/, /^\/schedule\//, /^\/reschedule\//];

// Kept in the browser per recruiter: candidates already rung for (each reply rings once, also
// after a refresh) and pop-ups closed with the cross (they stay closed after a refresh).
const storeKey = (kind, userId) => `hirex.claimAlerts.v3.${kind}.${userId}`;
const loadIds = (kind, userId) => {
  try {
    return new Set(JSON.parse(localStorage.getItem(storeKey(kind, userId)) || '[]'));
  } catch {
    return new Set();
  }
};
const saveIds = (kind, userId, ids) => {
  localStorage.setItem(storeKey(kind, userId), JSON.stringify([...ids].slice(-MAX_REMEMBERED)));
};

// Runs once for the whole site (mounted in App, outside the pages), so alerts keep coming and
// pop-ups stay on screen whichever page the recruiter moves to.
export default function ClaimAlerts() {
  const location = useLocation();
  const navigate = useNavigate();
  const { candidates, toastIds, notice } = useClaimStore();
  // Ring once when the site opens with pop-ups waiting, not only for brand-new replies
  const rangOnOpen = useRef(false);

  const userId = sessionStorage.getItem('userId');
  const signedInRecruiter = Boolean(sessionStorage.getItem('accessToken'))
    && sessionStorage.getItem('userRole') !== 'ADMIN'
    && !PUBLIC_PATHS.some((path) => path.test(location.pathname));

  // Poll for interested candidates nobody has claimed
  useEffect(() => {
    if (!signedInRecruiter || !userId) {
      resetClaimStore();
      return undefined;
    }
    let active = true;
    const poll = async () => {
      try {
        const data = await getUnclaimedCandidates();
        if (!active) return;
        const list = data?.candidates || [];
        setWaitingCandidates(list, data?.total ?? list.length);

        // A pop-up stays for every fresh interested reply until it is claimed or closed
        const dismissed = loadIds('dismissed', userId);
        const alerts = list.filter((candidate) => candidate.alert && !dismissed.has(alertKey(candidate)));
        setToasts(alerts.map((candidate) => candidate.job_candidate_id));

        // Ring once for replies this browser hasn't rung for yet
        const seen = loadIds('seen', userId);
        const fresh = alerts.filter((candidate) => !seen.has(alertKey(candidate)));
        const ringForWaiting = alerts.length > 0 && !rangOnOpen.current;
        if (alerts.length) rangOnOpen.current = true;
        if (!fresh.length && !ringForWaiting) return;
        fresh.forEach((candidate) => seen.add(alertKey(candidate)));
        saveIds('seen', userId, seen);
        playAlertSound();
        if (!fresh.length) return;
        if (document.hidden && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          const first = fresh[0];
          new Notification(
            fresh.length === 1 ? `${first.name} replied interested` : `${fresh.length} candidates replied interested`,
            { body: fresh.length === 1 ? `Req ${first.requisition_id || '—'} · ${first.role}. Open NM-HireX to claim.` : 'Open NM-HireX to claim them.' },
          );
        }
      } catch {
        // Keep the last list; the next poll tries again
      }
    };
    poll();
    const timer = setInterval(poll, POLL_MS);
    return () => { active = false; clearInterval(timer); };
  }, [signedInRecruiter, userId]);

  // Browsers only allow sound after the first click or key press on the page
  useEffect(() => {
    window.addEventListener('pointerdown', unlockSound);
    window.addEventListener('keydown', unlockSound);
    return () => {
      window.removeEventListener('pointerdown', unlockSound);
      window.removeEventListener('keydown', unlockSound);
    };
  }, []);

  if (!signedInRecruiter) return null;

  const byId = new Map(candidates.map((candidate) => [candidate.job_candidate_id, candidate]));
  const toasts = toastIds.map((id) => byId.get(id)).filter(Boolean);
  const hiddenToasts = Math.max(0, toasts.length - MAX_TOASTS);

  const closeToast = (candidate) => {
    const dismissed = loadIds('dismissed', userId);
    dismissed.add(alertKey(candidate));
    saveIds('dismissed', userId, dismissed);
    dismissToast(candidate.job_candidate_id);
  };

  return (
    <div className="pointer-events-none fixed right-5 top-[136px] z-[100] flex max-h-[calc(100vh-150px)] w-[360px] flex-col gap-3 overflow-y-auto p-1">
      {notice && (
        <div className={`pointer-events-auto flex items-center gap-2.5 rounded-xl px-4 py-3 text-xs font-semibold shadow-xl ring-1 backdrop-blur animate-toast-in ${notice.tone === 'success' ? 'bg-emerald-950/90 text-emerald-200 ring-emerald-500/40' : 'bg-rose-950/90 text-rose-200 ring-rose-500/40'}`}>
          <span className={`grid size-5 shrink-0 place-items-center rounded-full text-[11px] ${notice.tone === 'success' ? 'bg-emerald-500/20' : 'bg-rose-500/20'}`}>
            {notice.tone === 'success' ? '✓' : '!'}
          </span>
          {notice.text}
        </div>
      )}
      {toasts.slice(0, MAX_TOASTS).map((candidate) => (
        <AlertCard
          key={candidate.job_candidate_id}
          candidate={candidate}
          onOpen={() => openCandidateOnDashboard(navigate, candidate)}
          onClose={() => closeToast(candidate)}
        />
      ))}
      {hiddenToasts > 0 && (
        <p className="pointer-events-auto rounded-xl bg-slate-900/95 px-4 py-2.5 text-center text-xs font-semibold text-slate-300 shadow-lg ring-1 ring-slate-700">
          +{hiddenToasts} more waiting · open the bell at the top
        </p>
      )}
    </div>
  );
}
