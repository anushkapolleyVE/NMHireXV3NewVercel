// Choices for the recruiter update dropdown and the time format shown with each update.
export const RECRUITER_UPDATE_OPTIONS = [
  'Called - follow-up done',
  'Not reachable',
  'Call back later',
  'Interview done',
  'Shortlisted',
  'Selected',
  'Rejected',
  'On hold',
  'Offer sent',
  'Joined',
  'Dropped out',
];

export const formatUpdateTime = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true,
  });
};
