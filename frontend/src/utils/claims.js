// Shared helpers for claiming interested candidates: the alert sound and a page-wide
// "claimed" event so the bell and the dashboard table stay in step.
import { claimCandidate } from './api';
import { removeCandidate } from './claimStore';

export const CLAIMED_EVENT = 'hirex:candidate-claimed';
// Claimed candidates were moved between recruiters; pages showing claims reload
export const CLAIMS_TRANSFERRED_EVENT = 'hirex:claims-transferred';

let audioContext = null;

const getAudioContext = () => {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!audioContext) audioContext = new AudioCtx();
  return audioContext;
};

// Browsers only allow sound after the user has clicked or typed on the page once,
// so the audio is switched on at the first interaction, and a chime that was blocked plays then.
let missedChime = false;

export const unlockSound = () => {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'running') return;
  ctx.resume().then(() => {
    if (missedChime) {
      missedChime = false;
      chime(ctx);
    }
  }).catch(() => {});
};

// A short two-note chime, made in the browser so no sound file is needed
export const playAlertSound = () => {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'running') {
    chime(ctx);
    return;
  }
  // Not allowed to play yet: try, and otherwise play it at the next click
  missedChime = true;
  ctx.resume().then(() => {
    if (ctx.state === 'running' && missedChime) {
      missedChime = false;
      chime(ctx);
    }
  }).catch(() => {});
};

const chime = (ctx) => {
  const start = ctx.currentTime;
  // Three rising notes, played twice, loud enough to hear over other work
  const notes = [[784, 0], [1046.5, 0.15], [1318.5, 0.3], [784, 0.75], [1046.5, 0.9], [1318.5, 1.05]];
  notes.forEach(([frequency, offset]) => {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = 'triangle';
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start + offset);
    gain.gain.exponentialRampToValueAtTime(0.8, start + offset + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.4);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start(start + offset);
    oscillator.stop(start + offset + 0.45);
  });
};

// Claim a candidate and tell every part of the page. If someone else was first,
// the page is told who claimed it and the error is passed on.
export const claimAndAnnounce = async (jobCandidateId) => {
  try {
    const claim = await claimCandidate(jobCandidateId);
    removeCandidate(jobCandidateId);
    window.dispatchEvent(new CustomEvent(CLAIMED_EVENT, { detail: { jobCandidateId, claim } }));
    return claim;
  } catch (error) {
    if (error.claim) {
      removeCandidate(jobCandidateId);
      window.dispatchEvent(new CustomEvent(CLAIMED_EVENT, { detail: { jobCandidateId, claim: error.claim } }));
    }
    throw error;
  }
};

// Open the dashboard filtered to this candidate, with their row highlighted
// A recruiter sees their own claimed candidates and unclaimed ones; a candidate claimed by
// another recruiter leaves everyone else's lists. Admins see everyone.
export const claimedBySomeoneElse = (candidate, myUserId) =>
  Boolean(candidate.claim && candidate.claim.claimed_by_id !== myUserId);

export const openCandidateOnDashboard = (navigate, candidate) => {
  const params = new URLSearchParams({ focus: candidate.job_candidate_id });
  if (candidate.phone) params.set('phone', candidate.phone);
  navigate(`/dashboard?${params.toString()}`);
};
