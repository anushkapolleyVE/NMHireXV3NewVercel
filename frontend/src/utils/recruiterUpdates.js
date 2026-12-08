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

// Adds a just-saved update to a dashboard row: it becomes the latest and joins the history.
export const withSavedUpdate = (row, update) => ({
  ...row,
  recruiter_update: update,
  recruiter_update_history: [update, ...(row.recruiter_update_history || [])],
});

export const formatUpdateTime = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true,
  });
};
