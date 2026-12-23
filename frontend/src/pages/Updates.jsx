import { useEffect, useState } from 'react';
import Header from '../components/Header';
import CandidateSearch from '../components/CandidateSearch';
import RecruiterUpdateCell, { PreviousUpdates, RecruiterUpdateText } from '../components/RecruiterUpdateCell';
import { getUserDashboard } from '../utils/api';
import { getUserId, getUserRole } from '../utils/session';
import ClaimCell from '../components/ClaimCell';
import { CLAIMED_EVENT, claimedBySomeoneElse } from '../utils/claims';
import { formatUpdateTime, withSavedUpdate } from '../utils/recruiterUpdates';

const STATUS_LABELS = {
  INTERVIEW_SCHEDULED: 'Scheduled',
  INTERVIEW: 'Scheduled',
  INTERVIEW_COMPLETED: 'Interview completed',
  INTERESTED: 'Interested',
  INTERVIEW_LINK_SENT: 'Interested',
  CONTACTED: 'Awaiting reply',
  NOT_INTERESTED: 'Not interested',
  FAILED: 'Failed',
  SKIPPED: 'Skipped',
};

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'No update yet' },
  { key: 'updated', label: 'Updated' },
];

// Recruiters give task updates per candidate here; admins see everyone's updates read-only.
export default function Updates() {
  const isAdmin = getUserRole() === 'ADMIN';
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');

  useEffect(() => {
    let active = true;
    getUserDashboard()
      .then((data) => { if (active) setRows(data?.recent_candidates || []); })
      .catch((err) => { if (active) setError(err.message || 'Failed to load candidates.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  // Show a claim straight away, whether made here, on the dashboard or from an alert
  useEffect(() => {
    const onClaimed = (event) => {
      const { jobCandidateId, claim } = event.detail;
      setRows((prev) => prev.map((row) => (row.job_candidate_id === jobCandidateId ? { ...row, claim } : row)));
    };
    window.addEventListener(CLAIMED_EVENT, onClaimed);
    return () => window.removeEventListener(CLAIMED_EVENT, onClaimed);
  }, []);

  const handleSaved = (jobCandidateId, update) => {
    setRows((prev) => prev.map((row) => (
      row.job_candidate_id === jobCandidateId ? withSavedUpdate(row, update) : row
    )));
  };

  // Recruiters only see their own claimed candidates and unclaimed ones
  const myUserId = getUserId();
  const myRows = isAdmin ? rows : rows.filter((row) => !claimedBySomeoneElse(row, myUserId));
  // Claimed (by this recruiter; for admins, by anyone) and given an update / not yet
  const isUpdated = (row) => row.claim && row.recruiter_update;
  const isPending = (row) => row.claim && !row.recruiter_update;
  const updatedCount = myRows.filter(isUpdated).length;
  const pendingCount = myRows.filter(isPending).length;
  const query = search.trim().toLowerCase();
  const visibleRows = myRows.filter((row) => {
    if (filter === 'pending' && !isPending(row)) return false;
    if (filter === 'updated' && !isUpdated(row)) return false;
    if (!query) return true;
    const u = row.recruiter_update;
    return [row.name, row.requisition_id, row.role, row.phone, row.claim?.claimed_by, u?.status, u?.note, u?.updated_by]
      .some((value) => String(value ?? '').toLowerCase().includes(query));
  });
  const columns = 7;

  return (
    <div className="relative min-h-screen w-full overflow-hidden antialiased pb-20">
      <div className="glow-bg top-[-30%] left-[-20%] animate-pulse-slow"></div>
      <Header wide />

      <main className="relative z-10">
        <div className="mx-auto max-w-[1600px] px-5 py-8 sm:px-8">
          <div className="mb-8 animate-slide-up opacity-0-init animate-delay-100">
            <h1 className="font-display text-4xl font-bold tracking-tight sm:text-5xl text-white">
              {isAdmin ? 'Recruiter Updates' : 'Candidate Updates'}
            </h1>
            <p className="mt-2 text-base text-slate-400">
              {isAdmin
                ? 'See the latest task update each recruiter has given for every candidate.'
                : 'Pick an update from the list or write your own, then press Save. Admins can see every update.'}
            </p>
          </div>

          <div className="mb-6 flex flex-wrap items-end gap-4">
            <div className="glass-dark rounded-2xl px-6 py-4 min-w-[160px]">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Updated</p>
              <p className="mt-1 font-display text-3xl font-bold text-white">{updatedCount}</p>
            </div>
            <div className="glass-dark rounded-2xl px-6 py-4 min-w-[160px]">
              <p className="text-xs font-bold uppercase tracking-wider text-amber-400">No update yet</p>
              <p className="mt-1 font-display text-3xl font-bold text-white">{pendingCount}</p>
            </div>
            <div className="flex gap-1.5 rounded-xl bg-slate-800/60 p-1 ring-1 ring-slate-700">
              {FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setFilter(f.key)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${filter === f.key ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'}`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <CandidateSearch
              value={search}
              onChange={setSearch}
              placeholder={isAdmin ? 'Search by candidate, requisition ID, recruiter or update' : 'Search by candidate, requisition ID or update'}
              className="min-w-[260px] flex-1"
            />
          </div>

          <div className="glass-dark rounded-[24px] overflow-hidden">
            <div className="overflow-x-auto pb-2">
              <table className="w-full min-w-[980px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-700 bg-slate-900/50 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <th className="py-4 pl-6 pr-4 whitespace-nowrap">Requisition ID</th>
                    <th className="py-4 pr-4">Candidate</th>
                    <th className="py-4 pr-4">Role</th>
                    <th className="py-4 pr-4">Response Status</th>
                    <th className="py-4 pr-4 whitespace-nowrap">Claimed By</th>
                    <th className="py-4 pr-6">{isAdmin ? 'Latest Update' : 'Update'}</th>
                    <th className="py-4 pr-6 whitespace-nowrap">Updated By</th>
                  </tr>
                </thead>
                <tbody className="text-sm">
                  {loading ? (
                    <tr><td colSpan={columns} className="py-12 text-center text-slate-500">Loading candidates...</td></tr>
                  ) : error ? (
                    <tr><td colSpan={columns} className="py-12 text-center text-rose-400">{error}</td></tr>
                  ) : visibleRows.length === 0 ? (
                    <tr><td colSpan={columns} className="py-12 text-center text-slate-500">
                      {myRows.length ? 'No candidates match this search or filter.' : 'No candidates have been contacted yet.'}
                    </td></tr>
                  ) : visibleRows.map((row) => (
                    <tr key={row.job_candidate_id} className="border-b border-slate-800/60 align-top">
                      <td className="py-4 pl-6 pr-4 font-mono text-xs text-slate-300 whitespace-nowrap">{row.requisition_id || '—'}</td>
                      <td className="py-4 pr-4">
                        <p className="font-bold text-white">{row.name}</p>
                        {row.phone && <p className="mt-0.5 font-mono text-[11px] text-slate-500">{row.phone}</p>}
                      </td>
                      <td className="py-4 pr-4 text-slate-300">{row.role}</td>
                      <td className="py-4 pr-4 text-xs text-slate-300 whitespace-nowrap">{STATUS_LABELS[row.status] || row.status || '—'}</td>
                      <td className="py-4 pr-4">
                        <ClaimCell
                          jobCandidateId={row.job_candidate_id}
                          claim={row.claim}
                          claimable={row.claimable}
                          canClaim={!isAdmin}
                        />
                      </td>
                      <td className="py-4 pr-6">
                        {isAdmin ? (
                          <RecruiterUpdateText update={row.recruiter_update} showAuthor={false} />
                        ) : (
                          <RecruiterUpdateCell
                            jobCandidateId={row.job_candidate_id}
                            update={row.recruiter_update}
                            showAuthor={false}
                            onSaved={handleSaved}
                          />
                        )}
                      </td>
                      <td className="py-4 pr-6 text-xs whitespace-nowrap">
                        {row.recruiter_update ? (
                          <>
                            <p className="font-bold text-white">{row.recruiter_update.updated_by}</p>
                            <p className="mt-0.5 text-[11px] text-slate-500">{formatUpdateTime(row.recruiter_update.updated_at)}</p>
                            <PreviousUpdates history={row.recruiter_update_history} />
                          </>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
