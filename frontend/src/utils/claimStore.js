// One store for "interested candidates waiting to be claimed", shared by the site-wide
// alert pop-ups (ClaimAlerts) and the bell in every page header (ClaimNotifications).
import { useSyncExternalStore } from 'react';

let state = { candidates: [], total: 0, toastIds: [], loaded: false, notice: null };
const listeners = new Set();

const setState = (next) => {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
};

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useClaimStore = () => useSyncExternalStore(subscribe, () => state);

export const setWaitingCandidates = (candidates, total) => {
  const ids = new Set(candidates.map((candidate) => candidate.job_candidate_id));
  // Drop pop-ups for candidates someone has claimed in the meantime
  setState({ candidates, total, loaded: true, toastIds: state.toastIds.filter((id) => ids.has(id)) });
};

export const setToasts = (ids) => {
  setState({ toastIds: ids });
};

export const dismissToast = (id) => {
  setState({ toastIds: state.toastIds.filter((toastId) => toastId !== id) });
};

export const removeCandidate = (id) => {
  const wasWaiting = state.candidates.some((candidate) => candidate.job_candidate_id === id);
  setState({
    candidates: state.candidates.filter((candidate) => candidate.job_candidate_id !== id),
    total: wasWaiting ? Math.max(0, state.total - 1) : state.total,
    toastIds: state.toastIds.filter((toastId) => toastId !== id),
  });
};

// A short message in the corner, e.g. "You claimed Test Candidate."
let noticeTimer = null;
export const showNotice = (tone, text) => {
  clearTimeout(noticeTimer);
  setState({ notice: { tone, text } });
  noticeTimer = setTimeout(() => setState({ notice: null }), 5000);
};

export const resetClaimStore = () => {
  state = { candidates: [], total: 0, toastIds: [], loaded: false, notice: null };
  listeners.forEach((listener) => listener());
};
