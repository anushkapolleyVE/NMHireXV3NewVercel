import { Fragment, useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Header from '../components/Header';
import CandidateSearch from '../components/CandidateSearch';
import RecruiterUpdateCell, { PreviousUpdates, RecruiterUpdateText } from '../components/RecruiterUpdateCell';
import { formatUpdateTime, withSavedUpdate } from '../utils/recruiterUpdates';
import { downloadCsv } from '../utils/csv';
import { getUserDashboard } from '../utils/api';
import ClaimCell from '../components/ClaimCell';
import { DownloadCvButton } from '../components/ScreeningInfo';
import ClaimTransferModal from '../components/ClaimTransferModal';
import { CLAIMED_EVENT, CLAIMS_TRANSFERRED_EVENT, claimedBySomeoneElse } from '../utils/claims';

const REFRESH_INTERVAL_MS = 30000;
const isAdmin = () => sessionStorage.getItem('userRole') === 'ADMIN';

// YYYY-MM-DD in the user's own time zone
const localDay = (d = new Date()) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
// Day of an interview slot as the candidate booked it (the clock time is stored without converting)
const interviewDay = (iso) => (iso ? iso.slice(0, 10) : '');
const dayLabel = (day) => new Date(`${day}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

export default function Dashboard() {
  const navigate = useNavigate();
  const [dashboardData, setDashboardData] = useState(null);
  const [candidateSearch, setCandidateSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [showApiModal, setShowApiModal] = useState(false);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const adminView = isAdmin();
  const [exportMode, setExportMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  // Export pick "Interviews on <day>": starts on today, so it moves on by itself each day
  const [today] = useState(() => localDay());
  const [interviewPickDay, setInterviewPickDay] = useState(today);

  // Opened from an interested-candidate alert (?focus=<id>&phone=<number>): show that candidate
  const [searchParams, setSearchParams] = useSearchParams();
  const focusId = searchParams.get('focus');
  const [handledFocus, setHandledFocus] = useState(null);
  const [highlight, setHighlight] = useState(null);
  const scrolledFor = useRef(null);
  if (focusId && focusId !== handledFocus) {
    setHandledFocus(focusId);
    setCandidateSearch(searchParams.get('phone') || '');
    setHighlight({ id: focusId, phone: searchParams.get('phone') || '' });
    setExportMode(false);
  } else if (!focusId && handledFocus) {
    setHandledFocus(null);
  }
  const tableColumns = (adminView ? 10 : 9) + (exportMode ? 1 : 0);

  // Show a just-saved recruiter update straight away, without waiting for the next refresh
  const handleUpdateSaved = (jobCandidateId, update) => {
    setDashboardData(prev => prev && {
      ...prev,
      recent_candidates: (prev.recent_candidates || []).map(row =>
        row.job_candidate_id === jobCandidateId ? withSavedUpdate(row, update) : row
      ),
    });
  };

  // Show a claim straight away, whether it was made in the table or from the notification bell
  useEffect(() => {
    const onClaimed = event => {
      const { jobCandidateId, claim } = event.detail;
      setDashboardData(prev => prev && {
        ...prev,
        recent_candidates: (prev.recent_candidates || []).map(row =>
          row.job_candidate_id === jobCandidateId ? { ...row, claim } : row
        ),
      });
    };
    window.addEventListener(CLAIMED_EVENT, onClaimed);
    return () => window.removeEventListener(CLAIMED_EVENT, onClaimed);
  }, []);

  useEffect(() => {
    let active = true;
    let fetching = false;

    const fetchDashboard = async () => {
      if (fetching) return;
      fetching = true;
      try {
        const data = await getUserDashboard();
        if (active) setDashboardData(data);
      } catch (err) {
        // Keep showing the last loaded data if a refresh fails
        console.error("Error fetching dashboard:", err);
      } finally {
        fetching = false;
        if (active) setLoading(false);
      }
    };

    // Refresh in the background, but only while the tab is visible
    const refreshIfVisible = () => {
      if (!document.hidden) fetchDashboard();
    };

    fetchDashboard();
    const timer = setInterval(refreshIfVisible, REFRESH_INTERVAL_MS);
    document.addEventListener('visibilitychange', refreshIfVisible);
    // Claims were moved (by the admin here, or to this recruiter): reload who holds what
    window.addEventListener(CLAIMS_TRANSFERRED_EVENT, fetchDashboard);

    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
      window.removeEventListener(CLAIMS_TRANSFERRED_EVENT, fetchDashboard);
    };
  }, []);

  const metrics = dashboardData?.metrics || {};
  const invitesSent = metrics.invites_sent ?? 0;
  const interested = metrics.interested ?? 0;
  const scheduled = metrics.meeting_scheduled ?? 0;
  const notInterested = metrics.not_interested ?? 0;
  const awaiting = metrics.awaiting ?? 0;
  const delivered = metrics.delivered ?? invitesSent;
  const failed = metrics.failed ?? 0;
  const skipped = metrics.skipped ?? metrics.invalid_phone ?? 0;

  const candidateQuery = candidateSearch.trim().toLowerCase();
  const allCandidates = dashboardData?.recent_candidates || [];
  // Totals also count candidates other recruiters claimed; the server sends no details for those
  const countedCandidates = [...allCandidates, ...(dashboardData?.claimed_by_others || [])];
  // A search that is exactly a requisition ID shows only that requisition's candidates (1310 does not also bring 13105)
  const exactRequisition = candidateQuery
    && countedCandidates.some(candidate => String(candidate.requisition_id ?? '').trim().toLowerCase() === candidateQuery);
  const matchingCandidates = allCandidates.filter(candidate => exactRequisition
    ? String(candidate.requisition_id ?? '').trim().toLowerCase() === candidateQuery
    : [candidate.phone, candidate.requisition_id, candidate.name, candidate.role, candidate.claim?.claimed_by, candidate.recruiter_update?.updated_by, candidate.recruiter_update?.status, candidate.recruiter_update?.note]
      .some(value => String(value ?? '').toLowerCase().includes(candidateQuery))
  );
  // Recruiters see their own claimed candidates first, then the ones waiting to be claimed, then the
  // other unclaimed ones. Candidates claimed by another recruiter are hidden from them.
  const myUserId = sessionStorage.getItem('userId');
  const claimGroup = (c) => {
    if (adminView) return 2;
    if (c.claim) return 0;
    if (c.claimable) return 1;
    return 2;
  };
  const candidatesList = adminView
    ? matchingCandidates
    : matchingCandidates
      .filter(c => !claimedBySomeoneElse(c, myUserId))
      .sort((a, b) => claimGroup(a) - claimGroup(b));
  const claimGroupCounts = candidatesList.reduce((counts, c) => {
    counts[claimGroup(c)] += 1;
    return counts;
  }, [0, 0, 0]);
  const CLAIM_GROUP_TITLES = ['Claimed by you', 'Waiting to be claimed', 'Not claimed yet'];
  const CLAIM_GROUP_TONES = ['text-emerald-300', 'text-amber-300', 'text-slate-400'];

  // Searching an exact requisition ID shows how many candidates were reached for it, by outcome
  const requisitionSummary = exactRequisition ? (() => {
    // Counts cover the whole requisition, including candidates other recruiters claimed
    const rows = countedCandidates.filter(c => String(c.requisition_id ?? '').trim().toLowerCase() === candidateQuery);
    const count = test => rows.filter(test).length;
    const isFailed = c => ['FAILED', 'INVALID_PHONE'].includes(c.delivery_status) || ['FAILED', 'FAILED_SEND', 'SKIPPED'].includes(c.status);
    const outreached = rows.filter(c => c.delivery_status !== 'NOT_ATTEMPTED');
    return {
      id: rows[0]?.requisition_id || candidateSearch.trim(),
      total: rows.length,
      items: [
        { label: 'Outreached', value: outreached.length, tone: 'text-white' },
        { label: 'Scheduled', value: count(c => !isFailed(c) && ['INTERVIEW_SCHEDULED', 'INTERVIEW', 'INTERVIEW_COMPLETED'].includes(c.status)), tone: 'text-emerald-300' },
        { label: 'Interested', value: count(c => !isFailed(c) && ['INTERESTED', 'INTERVIEW_LINK_SENT'].includes(c.status)), tone: 'text-teal-300' },
        { label: 'Awaiting reply', value: count(c => !isFailed(c) && c.delivery_status !== 'NOT_ATTEMPTED' && (!c.status || ['CONTACTED', 'NEW'].includes(c.status))), tone: 'text-sky-300' },
        { label: 'Not interested', value: count(c => !isFailed(c) && c.status === 'NOT_INTERESTED'), tone: 'text-slate-300' },
        { label: 'Failed / invalid', value: count(isFailed), tone: 'text-rose-300' },
        { label: 'Claimed', value: count(c => c.claim), tone: 'text-amber-300' },
      ],
      notAttempted: rows.length - outreached.length,
    };
  })() : null;

  // The alert's own record, or (if the dashboard shows a different record for them) the same phone
  const highlightedRow = highlight && (
    candidatesList.find(candidate => candidate.job_candidate_id === highlight.id)
    || candidatesList.find(candidate => highlight.phone && candidate.phone === highlight.phone)
  );
  const isHighlighted = candidate => Boolean(highlightedRow) && candidate.job_candidate_id === highlightedRow.job_candidate_id;

  // Scroll to the highlighted row once it is on screen, then tidy the address bar
  useEffect(() => {
    if (!highlightedRow || scrolledFor.current === highlight.id) return;
    const row = document.getElementById(`row-${highlightedRow.job_candidate_id}`);
    if (!row) return;
    scrolledFor.current = highlight.id;
    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setSearchParams({}, { replace: true });
  }, [highlightedRow, highlight, setSearchParams]);

  // Suggestions for the search box: each requisition ID once (with its role and candidate count), then candidate names
  // Overview of every requisition on the dashboard and of claims overall
  const requisitionOverview = (() => {
    const byId = new Map();
    let withoutId = 0;
    countedCandidates.forEach(candidate => {
      const id = String(candidate.requisition_id ?? '').trim();
      if (!id) { withoutId += 1; return; }
      const entry = byId.get(id) || { id, total: 0, claimed: 0, waiting: 0 };
      entry.total += 1;
      if (candidate.claim) entry.claimed += 1;
      else if (candidate.claimable) entry.waiting += 1;
      byId.set(id, entry);
    });
    const list = [...byId.values()].sort((a, b) => b.total - a.total || a.id.localeCompare(b.id, undefined, { numeric: true }));
    return {
      list,
      withoutId,
      claimed: countedCandidates.filter(candidate => candidate.claim).length,
      waiting: allCandidates.filter(candidate => !candidate.claim && candidate.claimable).length,
    };
  })();

  const showRequisition = id => {
    setCandidateSearch(id);
    document.getElementById('live-funnel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const requisitionSuggestions = new Map();
  allCandidates.forEach(candidate => {
    const id = String(candidate.requisition_id ?? '').trim();
    if (!id) return;
    const entry = requisitionSuggestions.get(id) || { value: id, role: candidate.role, count: 0 };
    entry.count += 1;
    requisitionSuggestions.set(id, entry);
  });
  const searchSuggestions = [
    ...[...requisitionSuggestions.values()].map(entry => ({
      value: entry.value,
      label: `Req ${entry.value}${entry.role ? ` · ${entry.role}` : ''}`,
      hint: `${entry.count} candidate${entry.count === 1 ? '' : 's'}`,
    })),
    ...[...new Set(allCandidates.map(candidate => candidate.name).filter(Boolean))].map(name => {
      const candidate = allCandidates.find(item => item.name === name);
      return { value: name, label: name, hint: candidate?.requisition_id ? `Req ${candidate.requisition_id}` : '' };
    }),
  ];

  const sampleCurl = `curl -X POST "http://localhost:8000/api/outreach/send-array" \\
  -H "Content-Type: application/json" \\
  -d '[
    {
      "user_name": "Rahul Sharma",
      "email": "rahul@example.com",
      "phone_no": "917439717970",
      "current_company": "Acme Corp",
      "job_role": "Software Engineer",
      "experience": 5,
      "requisition_id": "506",
      "automate": "yes"
    }
  ]'`;

  const copyCurlToClipboard = () => {
    navigator.clipboard.writeText(sampleCurl);
    setCopiedCurl(true);
    setTimeout(() => setCopiedCurl(false), 2000);
  };

  const getDeliveryBadge = (status) => {
    const s = (status || 'DELIVERED').toUpperCase();
    if (s === 'SENT') return <span className="text-xs text-sky-300">Sent</span>;
    if (s === 'NOT_ATTEMPTED') return <span className="text-xs text-slate-400">Not attempted</span>;
    if (s === 'FAILED') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 px-2.5 py-1 text-xs font-bold text-rose-400 ring-1 ring-rose-500/30 shadow-[0_0_10px_rgba(244,63,94,0.15)]">
          <svg className="w-3.5 h-3.5 text-rose-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" />
          </svg>
          Failed
        </span>
      );
    }
    if (s === 'INVALID_PHONE' || s === 'SKIPPED' || s === 'SKIPPED_INVALID_PHONE' || s === 'INVALID') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-400 ring-1 ring-amber-500/30 shadow-[0_0_10px_rgba(245,158,11,0.15)]">
          <svg className="w-3.5 h-3.5 text-amber-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
          Invalid Phone
        </span>
      );
    }
    if (s === 'READ') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-cyan-500/15 px-2.5 py-1 text-xs font-bold text-cyan-400 ring-1 ring-cyan-500/30">
          <svg className="w-3.5 h-3.5 text-cyan-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7m-7 0l4 4L22 7" />
          </svg>
          Read
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-400 ring-1 ring-emerald-500/30 shadow-[0_0_10px_rgba(16,185,129,0.15)]">
        <svg className="w-3.5 h-3.5 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
        </svg>
        Delivered
      </span>
    );
  };

  const getStatusBadge = (status, deliveryStatus) => {
    if (deliveryStatus === 'NOT_ATTEMPTED') {
      return <span className="text-xs text-slate-400">{status === 'PENDING_OUTREACH' ? 'Pending Outreach' : 'No response'}</span>;
    }
    if (deliveryStatus === 'FAILED' || status === 'FAILED' || status === 'FAILED_SEND') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 px-3 py-1 text-xs font-bold text-red-400 ring-1 ring-red-500/30">
          <span className="size-1.5 rounded-full bg-red-400"></span>
          Failed
        </span>
      );
    }
    switch (status) {
      case 'INTERVIEW_SCHEDULED':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-400 ring-1 ring-emerald-500/30">
            <span className="size-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
            Scheduled
          </span>
        );
      case 'INTERESTED':
      case 'INTERVIEW_LINK_SENT':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand/20 px-3 py-1 text-xs font-bold text-brand ring-1 ring-brand/30">
            <span className="size-1.5 rounded-full bg-brand"></span>
            Interested
          </span>
        );
      case 'NOT_INTERESTED':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-800 px-3 py-1 text-xs font-bold text-slate-400 ring-1 ring-slate-700">
            Not Interested
          </span>
        );
      case 'SKIPPED':
      case 'INVALID_PHONE':
      case 'SKIPPED_INVALID_PHONE':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-400 ring-1 ring-amber-500/30">
            Skipped
          </span>
        );
      case 'CONTACTED':
      default:
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/15 px-3 py-1 text-xs font-bold text-blue-400 ring-1 ring-blue-500/30">
            Awaiting Reply
          </span>
        );
    }
  };

  const formatScheduledDate = (iso) => {
    if (!iso) return null;
    try {
      // Strip any UTC / timezone suffix so the candidate's exact scheduled clock time is preserved
      const clean = iso.replace(/(\.\d+)?(Z|[+-]\d{2}:\d{2})$/, '');
      const d = new Date(clean);
      return d.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return iso;
    }
  };

  // Same wording as the Delivery and Response Status badges in the table
  const deliveryLabel = (status) => {
    const s = (status || 'DELIVERED').toUpperCase();
    if (s === 'SENT') return 'Sent';
    if (s === 'NOT_ATTEMPTED') return 'Not attempted';
    if (s === 'FAILED') return 'Failed';
    if (['INVALID_PHONE', 'SKIPPED', 'SKIPPED_INVALID_PHONE', 'INVALID'].includes(s)) return 'Invalid Phone';
    if (s === 'READ') return 'Read';
    return 'Delivered';
  };

  const responseLabel = (status, deliveryStatus) => {
    if (deliveryStatus === 'NOT_ATTEMPTED') return status === 'PENDING_OUTREACH' ? 'Pending Outreach' : 'No response';
    if (deliveryStatus === 'FAILED' || status === 'FAILED' || status === 'FAILED_SEND') return 'Failed';
    switch (status) {
      case 'INTERVIEW_SCHEDULED': return 'Scheduled';
      case 'INTERESTED':
      case 'INTERVIEW_LINK_SENT': return 'Interested';
      case 'NOT_INTERESTED': return 'Not Interested';
      case 'SKIPPED':
      case 'INVALID_PHONE':
      case 'SKIPPED_INVALID_PHONE': return 'Skipped';
      default: return 'Awaiting Reply';
    }
  };

  const attemptsLabel = (attempts) => (attempts?.length
    ? attempts.map(status => status.charAt(0) + status.slice(1).toLowerCase()).join(' -> ')
    : 'Not attempted');

  // Download the rows currently shown in the table (search applied) with every table column
  const handleExportCsv = () => {
    const columns = [
      { header: 'Requisition ID', value: c => c.requisition_id || '' },
      { header: 'Candidate', value: c => c.name },
      { header: 'Role', value: c => c.role },
      // Indian numbers are stored as 91 + 10 digits; the export shows only the 10-digit number
      { header: 'WhatsApp', value: c => (/^91\d{10}$/.test(c.phone || '') ? c.phone.slice(2) : c.phone), asText: true },
      { header: 'Delivery', value: c => deliveryLabel(c.delivery_status) },
      { header: 'Attempts', value: c => attemptsLabel(c.outreach_attempts) },
      { header: 'Response Status', value: c => responseLabel(c.status, c.delivery_status) },
      { header: 'Scheduling Reminders Sent', value: c => c.schedule_reminder_count ?? 0 },
      { header: 'Claimed By', value: c => c.claim?.claimed_by || '' },
      { header: 'Claimed At', value: c => formatUpdateTime(c.claim?.claimed_at) },
      { header: 'Interview Slot', value: c => formatScheduledDate(c.interview_scheduled_at) || '' },
      { header: 'Interview Link', value: c => c.interview_link || '' },
      { header: 'Update', value: c => c.recruiter_update?.status || '' },
      { header: 'Update Note', value: c => c.recruiter_update?.note || '' },
      { header: 'Updated By', value: c => c.recruiter_update?.updated_by || '' },
      { header: 'Updated At', value: c => formatUpdateTime(c.recruiter_update?.updated_at) },
    ];
    // Rows picked with the checkboxes, in table order; picks hidden by the search box are still included
    const rows = (dashboardData?.recent_candidates || []).filter(c => selectedIds.has(rowId(c)));
    const today = new Date().toISOString().slice(0, 10);
    downloadCsv(`nm-hirex-candidates-${today}.csv`, columns, rows);
    closeExport();
  };

  const rowId = (c) => c.job_candidate_id || c.id;
  const closeExport = () => {
    setExportMode(false);
    setSelectedIds(new Set());
  };

  // Quick picks in the export bar; each one ticks (or unticks) every visible candidate in that group
  const exportGroups = [
    { label: 'All', match: () => true },
    { label: 'Scheduled', match: c => responseLabel(c.status, c.delivery_status) === 'Scheduled' },
    { label: 'Interested', match: c => responseLabel(c.status, c.delivery_status) === 'Interested' },
    { label: 'Awaiting Reply', match: c => responseLabel(c.status, c.delivery_status) === 'Awaiting Reply' },
    { label: 'Not Interested', match: c => responseLabel(c.status, c.delivery_status) === 'Not Interested' },
    { label: 'Delivered', match: c => ['Delivered', 'Read'].includes(deliveryLabel(c.delivery_status)) },
    { label: 'Failed', match: c => deliveryLabel(c.delivery_status) === 'Failed' || responseLabel(c.status, c.delivery_status) === 'Failed' },
  ];

  const toggleRows = (rows, select) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      rows.forEach(c => (select ? next.add(rowId(c)) : next.delete(rowId(c))));
      return next;
    });
  };

  const allSelected = (rows) => rows.length > 0 && rows.every(c => selectedIds.has(rowId(c)));
  const toggleGroup = (rows) => toggleRows(rows, !allSelected(rows));

  return (
    <div className="relative min-h-screen w-full overflow-hidden antialiased pb-20">
      <div className="glow-bg-large top-[-30%] left-[-20%] animate-pulse-slow"></div>
      <div
        className="glow-bg-large bottom-[-20%] right-[-10%] animate-pulse-slow"
        style={{ animationDelay: '2s', background: 'radial-gradient(circle, rgba(20,184,166,0.1) 0%, rgba(59,130,246,0.05) 40%, rgba(2,6,23,0) 70%)' }}
      ></div>

      <Header wide />

      <main className="relative z-10">
        <div className="mx-auto max-w-[1600px] px-5 py-8 sm:px-8">
          {/* Header row */}
          <div className="mb-8 flex flex-wrap items-end justify-between gap-6 animate-slide-up opacity-0-init animate-delay-100">
            <div>
              <div className="mb-2 inline-flex items-center gap-2.5 rounded-full bg-slate-800/80 px-3 py-1.5 ring-1 ring-slate-700">
                <span className="size-2 rounded-full bg-brand shadow-[0_0_10px_rgba(59,130,246,0.8)]"></span>
                <p className="text-xs font-bold uppercase tracking-[0.15em] text-slate-300">WhatsApp Recruitment Hub</p>
              </div>
              <h1 className="font-display text-4xl font-bold tracking-tight sm:text-5xl mt-2 text-white">
                Good morning, {dashboardData?.user_name || 'Recruiter'}.
              </h1>
              <p className="mt-3 text-base text-slate-400">
                Real-time tracking of candidate invites, replies, and scheduled interviews.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={() => setShowApiModal(true)}
                className="flex items-center gap-2 rounded-xl bg-slate-800/90 px-4 py-2.5 text-xs font-bold text-slate-200 ring-1 ring-slate-700 hover:bg-slate-700 hover:text-white transition-all shadow-sm"
              >
                <svg className="w-4 h-4 text-brand" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4" />
                </svg>
                External API Endpoint
              </button>
              <Link
                to="/interview-results"
                className="flex items-center gap-2 rounded-xl bg-slate-800/90 px-4 py-2.5 text-xs font-bold text-slate-200 ring-1 ring-slate-700 hover:bg-slate-700 hover:text-white transition-all shadow-sm"
              >
                <svg className="w-4 h-4 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                </svg>
                Interview Results
              </Link>
              {adminView && (
                <button
                  type="button"
                  onClick={() => setShowTransferModal(true)}
                  className="flex items-center gap-2 rounded-xl bg-amber-500/10 px-4 py-2.5 text-xs font-bold text-amber-300 ring-1 ring-amber-500/60 hover:bg-amber-500/20 hover:text-amber-200 transition-all shadow-sm"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
                  </svg>
                  Claim Transfer
                </button>
              )}
              <Link
                to="/outreach/send"
                className="flex items-center gap-2 rounded-xl bg-brand px-5 py-2.5 text-xs font-bold text-white shadow-[0_0_20px_rgba(59,130,246,0.4)] hover:bg-brand/90 hover:scale-[1.02] transition-all"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4" />
                </svg>
                Send Outreach
              </Link>
            </div>
          </div>

          {/* 4 Primary Metric Cards */}
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 animate-slide-up opacity-0-init animate-delay-200">
            {/* Card 1: Invites Sent */}
            <div className="glass-dark glass-dark-card rounded-2xl p-6 relative overflow-hidden group">
              <div className="absolute right-0 top-0 p-4 opacity-5 text-brand transition-transform duration-500 group-hover:scale-110 group-hover:rotate-12">
                <svg className="w-20 h-20" fill="currentColor" viewBox="0 0 24 24"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" /></svg>
              </div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400 relative z-10">Invites Sent</p>
              <p className="mt-2 font-display text-5xl font-bold text-white relative z-10">{invitesSent}</p>
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-brand/20 px-2 py-1 text-[11px] font-bold text-brand ring-1 ring-brand/30 relative z-10">
                <span className="size-1.5 rounded-full bg-brand animate-pulse"></span> {awaiting} awaiting reply • {delivered} delivered
              </p>
            </div>

            {/* Card 2: Interested */}
            <div className="glass-dark glass-dark-card rounded-2xl p-6 relative overflow-hidden group">
              <div className="absolute right-0 top-0 p-4 opacity-5 text-emerald-400 transition-transform duration-500 group-hover:scale-110 group-hover:-rotate-12">
                <svg className="w-20 h-20" fill="currentColor" viewBox="0 0 24 24"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" /></svg>
              </div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400 relative z-10">Interested</p>
              <p className="mt-2 font-display text-5xl font-bold text-emerald-400 relative z-10">{interested}</p>
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-2 py-1 text-[11px] font-bold text-emerald-300 ring-1 ring-emerald-500/30 relative z-10">
                <span className="size-1.5 rounded-full bg-emerald-400"></span> Replied interested
              </p>
            </div>

            {/* Card 3: Meeting Scheduled */}
            <div className="glass-dark glass-dark-card rounded-2xl p-6 relative overflow-hidden group">
              <div className="absolute right-0 top-0 p-4 opacity-5 text-accent transition-transform duration-500 group-hover:scale-110 group-hover:rotate-12">
                <svg className="w-20 h-20" fill="currentColor" viewBox="0 0 24 24"><path d="M19 3h-1V1h-2v2H8V1H6v2H5c-1.11 0-1.99.9-1.99 2L3 19c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H5V8h14v11zM7 10h5v5H7z" /></svg>
              </div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400 relative z-10">Meeting Scheduled</p>
              <p className="mt-2 font-display text-5xl font-bold text-accent relative z-10">{scheduled}</p>
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-accent/20 px-2 py-1 text-[11px] font-bold text-accent ring-1 ring-accent/30 relative z-10">
                <span className="size-1.5 rounded-full bg-accent"></span> Confirmed interviews
              </p>
            </div>

            {/* Card 4: Not Interested */}
            <div className="glass-dark glass-dark-card rounded-2xl p-6 relative overflow-hidden group">
              <div className="absolute right-0 top-0 p-4 opacity-5 text-slate-400 transition-transform duration-500 group-hover:scale-110 group-hover:-rotate-12">
                <svg className="w-20 h-20" fill="currentColor" viewBox="0 0 24 24"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" /></svg>
              </div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400 relative z-10">Not Interested</p>
              <p className="mt-2 font-display text-5xl font-bold text-slate-300 relative z-10">{notInterested}</p>
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-slate-800 px-2 py-1 text-[11px] font-semibold text-slate-400 ring-1 ring-slate-700 relative z-10">
                Declined invitation
              </p>
            </div>
          </section>

          {/* Dedicated Section: WhatsApp Message Delivery Status (Delivered vs Failed) */}
          <section className="mt-8 rounded-2xl glass-dark p-6 relative overflow-hidden border border-slate-800 animate-slide-up opacity-0-init animate-delay-250">
            <div className="flex flex-wrap items-center justify-between gap-6">
              <div className="flex items-center gap-4">
                <div className="size-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shadow-[0_0_15px_rgba(16,185,129,0.15)]">
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                  </svg>
                </div>
                <div>
                  <div className="flex items-center gap-2.5">
                    <h2 className="font-display text-lg font-bold text-white tracking-tight">WhatsApp Message Delivery Status</h2>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-400 ring-1 ring-emerald-500/30">
                      <span className="size-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                      Meta Gateway Sync
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Live delivery confirmation and failure tracking for all outbound candidate invitations.
                  </p>
                </div>
              </div>

              {/* Delivery Stats Pills */}
              <div className="flex flex-wrap items-center gap-3">
                {/* Delivered Pill */}
                <div className="flex items-center gap-3 rounded-2xl bg-slate-900/90 px-5 py-3 border border-emerald-500/25 shadow-inner">
                  <div className="size-2.5 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.8)]"></div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Delivered</p>
                    <p className="font-display text-2xl font-bold text-emerald-400">{delivered}</p>
                  </div>
                </div>

                {/* Failed Pill */}
                <div className="flex items-center gap-3 rounded-2xl bg-slate-900/90 px-5 py-3 border border-rose-500/25 shadow-inner">
                  <div className={`size-2.5 rounded-full ${failed > 0 ? 'bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.8)]' : 'bg-slate-600'}`}></div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Failed / Undelivered</p>
                    <p className={`font-display text-2xl font-bold ${failed > 0 ? 'text-rose-400' : 'text-slate-400'}`}>{failed}</p>
                  </div>
                </div>

                {/* Invalid / Skipped Pill */}
                <div className="flex items-center gap-3 rounded-2xl bg-slate-900/90 px-5 py-3 border border-amber-500/25 shadow-inner">
                  <div className={`size-2.5 rounded-full ${skipped > 0 ? 'bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.8)]' : 'bg-slate-600'}`}></div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Invalid / Skipped</p>
                    <p className={`font-display text-2xl font-bold ${skipped > 0 ? 'text-amber-400' : 'text-slate-400'}`}>{skipped}</p>
                  </div>
                </div>

                {/* Delivery Success Rate */}
                <div className="flex items-center gap-3 rounded-2xl bg-slate-900/90 px-5 py-3 border border-slate-800 shadow-inner">
                  <div className="size-2.5 rounded-full bg-brand shadow-[0_0_10px_rgba(59,130,246,0.8)]"></div>
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Delivery Rate</p>
                    <p className="font-display text-2xl font-bold text-brand">
                      {delivered + failed + skipped > 0 ? `${Math.round((delivered / (delivered + failed + skipped)) * 100)}%` : '100%'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Requisitions overview: how many requisition IDs, which ones, and claims overall */}
          {!loading && (
            <section className="mt-8 glass-dark rounded-[24px] p-6 sm:p-8 animate-slide-up opacity-0-init animate-delay-200">
              <div className="flex flex-wrap items-start justify-between gap-6">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.15em] text-slate-400">Requisitions</p>
                  <h2 className="mt-1 font-display text-2xl font-bold text-white">Requisition overview</h2>
                  <p className="mt-1 text-sm text-slate-400">Click a requisition ID to see its candidates below.</p>
                </div>
                <div className="flex flex-wrap gap-3">
                  <div className="rounded-2xl bg-slate-800/60 px-5 py-3 ring-1 ring-slate-700/60">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Requisition IDs</p>
                    <p className="mt-0.5 font-display text-3xl font-bold text-white">{requisitionOverview.list.length}</p>
                  </div>
                  <div className="rounded-2xl bg-slate-800/60 px-5 py-3 ring-1 ring-amber-500/30">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300">Claimed</p>
                    <p className="mt-0.5 font-display text-3xl font-bold text-amber-300">{requisitionOverview.claimed}</p>
                  </div>
                  <div className="rounded-2xl bg-slate-800/60 px-5 py-3 ring-1 ring-emerald-500/30">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">Waiting to be claimed</p>
                    <p className="mt-0.5 font-display text-3xl font-bold text-emerald-300">{requisitionOverview.waiting}</p>
                  </div>
                </div>
              </div>

              {requisitionOverview.list.length > 0 ? (
                <div className="mt-5 flex max-h-56 flex-wrap gap-2 overflow-y-auto pr-1 custom-scrollbar">
                  {requisitionOverview.list.map(req => (
                    <button
                      key={req.id}
                      type="button"
                      onClick={() => showRequisition(req.id)}
                      title={`${req.total} candidates · ${req.claimed} claimed · ${req.waiting} waiting to be claimed`}
                      className={`flex items-center gap-2 rounded-xl px-3 py-2 text-left ring-1 transition-all hover:bg-slate-700/70 hover:ring-brand/50 ${candidateQuery === req.id.toLowerCase() ? 'bg-brand/15 ring-brand/60' : 'bg-slate-800/60 ring-slate-700/60'}`}
                    >
                      <span className="font-mono text-sm font-bold text-white">{req.id}</span>
                      <span className="rounded-md bg-slate-900/80 px-1.5 py-0.5 text-[11px] font-semibold text-slate-300">{req.total}</span>
                      {req.claimed > 0 && (
                        <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-300">{req.claimed} claimed</span>
                      )}
                      {req.waiting > 0 && (
                        <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-300">{req.waiting} waiting</span>
                      )}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="mt-5 text-sm text-slate-500">No requisition IDs yet.</p>
              )}
              {requisitionOverview.withoutId > 0 && (
                <p className="mt-3 text-xs text-slate-500">{requisitionOverview.withoutId} candidate{requisitionOverview.withoutId === 1 ? '' : 's'} without a requisition ID.</p>
              )}
            </section>
          )}

          {/* Outreach Pipeline Table */}
          <div id="live-funnel" className="mt-8 grid gap-6 lg:grid-cols-12 animate-slide-up opacity-0-init animate-delay-300">
            <section className="glass-dark rounded-[24px] p-6 sm:p-8 lg:col-span-12">
              <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.15em] text-slate-400">Live Funnel</p>
                  <h2 className="mt-1 font-display text-2xl font-bold text-white">Outreach & Scheduling Activity</h2>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => (exportMode ? closeExport() : setExportMode(true))}
                    disabled={loading || (dashboardData?.recent_candidates || []).length === 0}
                    title="Choose candidates to download as a CSV file"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/15 px-4 py-2 text-xs font-bold text-emerald-300 ring-1 ring-emerald-500/30 hover:bg-emerald-500/25 disabled:opacity-40 transition-all"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4" />
                    </svg>
                    Export CSV
                  </button>
                  <Link
                    to="/outreach"
                    className="rounded-xl bg-slate-800/80 px-4 py-2 text-xs font-bold text-slate-300 ring-1 ring-slate-700 hover:bg-slate-700 hover:text-white transition-all"
                  >
                    View All Responses
                  </Link>
                  <Link
                    to="/candidates"
                    className="rounded-xl bg-brand/20 px-4 py-2 text-xs font-bold text-brand ring-1 ring-brand/30 hover:bg-brand/30 transition-all"
                  >
                    View Scheduled Candidates
                  </Link>
                </div>
              </div>

              <CandidateSearch value={candidateSearch} onChange={setCandidateSearch} suggestions={searchSuggestions} placeholder={adminView ? 'Search by requisition ID, candidate, recruiter or update' : 'Search by requisition ID, candidate or update'} className="mb-5 max-w-sm" />

              {requisitionSummary && (
                <div className="mb-5 rounded-2xl border border-slate-700/70 bg-slate-900/60 p-4">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <p className="text-sm font-bold text-white">
                      Requisition <span className="font-mono text-brand-soft">{requisitionSummary.id}</span>
                    </p>
                    <p className="text-xs text-slate-500">
                      {requisitionSummary.total} candidate{requisitionSummary.total === 1 ? '' : 's'} in total
                      {requisitionSummary.notAttempted > 0 && ` · ${requisitionSummary.notAttempted} not contacted yet`}
                    </p>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                    {requisitionSummary.items.map(item => (
                      <div key={item.label} className="rounded-xl bg-slate-800/60 px-3 py-2.5 ring-1 ring-slate-700/60">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{item.label}</p>
                        <p className={`mt-0.5 font-display text-2xl font-bold ${item.tone}`}>{item.value}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {exportMode && (
                <div className="mb-5 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="mr-1 text-xs font-bold uppercase tracking-wider text-emerald-300">Select</span>
                    {exportGroups.map(group => {
                      const rows = candidatesList.filter(group.match);
                      const active = allSelected(rows);
                      return (
                        <button
                          key={group.label}
                          type="button"
                          onClick={() => toggleGroup(rows)}
                          disabled={rows.length === 0}
                          className={`rounded-full px-3 py-1.5 text-xs font-bold ring-1 transition-all disabled:opacity-40 ${active ? 'bg-emerald-500 text-white ring-emerald-400' : 'bg-slate-800 text-slate-300 ring-slate-700 hover:text-white'}`}
                        >
                          {active ? '✓ ' : ''}{group.label} ({rows.length})
                        </button>
                      );
                    })}
                    {(() => {
                      const rows = candidatesList.filter(c => interviewPickDay && interviewDay(c.interview_scheduled_at) === interviewPickDay);
                      const active = allSelected(rows);
                      const isToday = interviewPickDay === today;
                      return (
                        <span className={`inline-flex items-center gap-1 rounded-full py-1 pl-1 pr-2 ring-1 ${active ? 'bg-emerald-500/20 ring-emerald-400' : 'bg-slate-800 ring-slate-700'}`}>
                          <button
                            type="button"
                            onClick={() => toggleGroup(rows)}
                            disabled={rows.length === 0}
                            title="Candidates whose interview is on this day"
                            className={`rounded-full px-2.5 py-0.5 text-xs font-bold transition-all disabled:opacity-40 ${active ? 'bg-emerald-500 text-white' : 'text-slate-300 hover:text-white'}`}
                          >
                            {active ? '✓ ' : ''}{isToday ? `Interviews today, ${dayLabel(today)}` : `Interviews on ${dayLabel(interviewPickDay)}`} ({rows.length})
                          </button>
                          <input
                            type="date"
                            value={interviewPickDay}
                            onChange={e => setInterviewPickDay(e.target.value || today)}
                            aria-label="Interview day"
                            className="w-[118px] rounded-md bg-slate-900/80 px-1.5 py-0.5 text-[11px] text-slate-200 ring-1 ring-slate-700 focus:outline-none [color-scheme:dark]"
                          />
                        </span>
                      );
                    })()}
                    <button
                      type="button"
                      onClick={() => setSelectedIds(new Set())}
                      disabled={selectedIds.size === 0}
                      className="rounded-full px-3 py-1.5 text-xs font-bold text-slate-400 hover:text-white disabled:opacity-40"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-slate-400">
                      Tick candidates in the table or use the buttons above. <span className="font-bold text-white">{selectedIds.size} selected</span>
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={closeExport}
                        className="rounded-xl bg-slate-800 px-4 py-2 text-xs font-bold text-slate-300 ring-1 ring-slate-700 hover:text-white"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleExportCsv}
                        disabled={selectedIds.size === 0}
                        className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-400 disabled:opacity-40 transition-all"
                      >
                        Download CSV ({selectedIds.size})
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div className="overflow-auto max-h-[500px] custom-scrollbar pb-2 pr-1 relative">
                <table className={`w-full ${adminView ? 'min-w-[1300px]' : 'min-w-[1180px]'} text-left border-collapse`}>
                  <thead className="sticky top-0 bg-[#0B1121] z-10 before:absolute before:inset-0 before:bg-slate-900/50 before:-z-10 before:backdrop-blur-md">
                    <tr className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      {exportMode && (
                        <th className="pb-4 pt-4 pl-3 border-b border-slate-700">
                          <input
                            type="checkbox"
                            aria-label="Select all candidates shown"
                            checked={allSelected(candidatesList)}
                            onChange={() => toggleGroup(candidatesList)}
                            className="size-4 accent-emerald-500 cursor-pointer"
                          />
                        </th>
                      )}
                      <th className="pb-4 pt-4 pl-3 pr-3 border-b border-slate-700">Requisition ID</th>
                      <th className="pb-4 pt-4 pr-4 border-b border-slate-700">Candidate / WhatsApp</th>
                      <th className="pb-4 pt-4 pr-4 border-b border-slate-700">Role</th>
                      <th className="pb-4 pt-4 pr-4 border-b border-slate-700">Delivery</th>
                      <th className="pb-4 pt-4 border-b border-slate-700">Response Status</th>
                      <th className="pb-4 pt-4 pl-3 pr-3 border-b border-slate-700">Claimed By</th>
                      <th className="pb-4 pt-4 border-b border-slate-700">Interview Slot / Link</th>
                      <th className="pb-4 pt-4 pl-4 pr-4 border-b border-slate-700">{adminView ? 'Recruiter Update' : 'Update'}</th>
                      {adminView && <th className="pb-4 pt-4 pr-4 border-b border-slate-700 whitespace-nowrap">Updated By</th>}
                      <th className="pb-4 pt-4 pr-3 text-right border-b border-slate-700">Action</th>
                    </tr>
                  </thead>
                  <tbody className="text-sm">
                    {loading ? (
                      <tr>
                        <td colSpan={tableColumns} className="py-12 text-center text-slate-400">
                          <div className="flex justify-center items-center">
                            <div className="animate-spin rounded-full h-7 w-7 border-b-2 border-brand"></div>
                          </div>
                        </td>
                      </tr>
                    ) : candidatesList.length > 0 ? candidatesList.map((cand, index) => (
                      <Fragment key={cand.job_candidate_id || cand.id}>
                      {/* Heading row where each group starts (recruiters only, and only when there is more than one group) */}
                      {!adminView && claimGroupCounts.filter(Boolean).length > 1
                        && (index === 0 || claimGroup(candidatesList[index - 1]) !== claimGroup(cand)) && (
                        <tr className="border-b border-slate-800 bg-slate-900/60">
                          <td colSpan={tableColumns} className="px-4 py-2">
                            <span className={`text-[11px] font-bold uppercase tracking-wider ${CLAIM_GROUP_TONES[claimGroup(cand)]}`}>
                              {CLAIM_GROUP_TITLES[claimGroup(cand)]} ({claimGroupCounts[claimGroup(cand)]})
                            </span>
                          </td>
                        </tr>
                      )}
                      <tr id={`row-${cand.job_candidate_id}`} className={`table-row-hover border-b border-slate-800 group ${exportMode && selectedIds.has(rowId(cand)) ? 'bg-emerald-500/5' : ''} ${isHighlighted(cand) ? 'animate-row-flash shadow-[inset_3px_0_0_0_rgb(52,211,153)]' : ''}`}>
                        {exportMode && (
                          <td className="py-4 pl-3">
                            <input
                              type="checkbox"
                              aria-label={`Select ${cand.name}`}
                              checked={selectedIds.has(rowId(cand))}
                              onChange={() => toggleRows([cand], !selectedIds.has(rowId(cand)))}
                              className="size-4 accent-emerald-500 cursor-pointer"
                            />
                          </td>
                        )}
                        <td className="py-4 pl-3 pr-3 font-mono text-xs text-slate-300 whitespace-nowrap rounded-l-lg">
                          {cand.requisition_id || '—'}
                        </td>
                        <td className="py-4 pr-4 max-w-[180px]">
                          <p className="font-bold text-white break-words group-hover:text-brand transition-colors">{cand.name}</p>
                          <p className="mt-0.5 font-mono text-[11px] text-slate-500">{cand.phone || '—'}</p>
                        </td>
                        <td className="py-4 pr-4 max-w-[170px] font-medium text-slate-300 break-words">
                          {cand.role}
                        </td>
                        <td className="py-4 pr-4">
                          {getDeliveryBadge(cand.delivery_status)}
                          {/* Attempt history only adds something when there was more than one try */}
                          {cand.outreach_attempts?.length > 1 && (
                            <p className="mt-1 max-w-[140px] text-[11px] leading-snug text-slate-500">
                              {cand.outreach_attempts.map(status => status.charAt(0) + status.slice(1).toLowerCase()).join(' \u2192 ')}
                            </p>
                          )}
                        </td>
                        <td className="py-4">
                          {getStatusBadge(cand.status, cand.delivery_status)}
                          {responseLabel(cand.status, cand.delivery_status) === 'Interested' && !cand.interview_scheduled_at && (
                            <p
                              className="mt-1 text-[11px] leading-snug text-slate-500 whitespace-nowrap"
                              title="Daily WhatsApp reminders sent asking the candidate to pick an interview slot"
                            >
                              Reminders sent: {cand.schedule_reminder_count ?? 0}/{cand.schedule_reminder_limit ?? 7}
                            </p>
                          )}
                        </td>
                        <td className="py-4 pl-3 pr-3">
                          <ClaimCell
                            jobCandidateId={cand.job_candidate_id}
                            claim={cand.claim}
                            claimable={cand.claimable}
                            canClaim={!adminView}
                          />
                        </td>
                        <td className="py-4 text-xs">
                          {cand.interview_scheduled_at ? (
                            <div>
                              <p className="font-bold text-emerald-400">{formatScheduledDate(cand.interview_scheduled_at)}</p>
                              {cand.interview_link && (
                                <a
                                  href={cand.interview_link}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-[11px] text-brand hover:underline mt-0.5 inline-block"
                                >
                                  Join Meeting →
                                </a>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </td>
                        <td className="py-4 pl-4 pr-4 align-top">
                          {adminView ? (
                            <div className="min-w-[180px]"><RecruiterUpdateText update={cand.recruiter_update} showAuthor={false} /></div>
                          ) : (
                            <RecruiterUpdateCell
                              jobCandidateId={cand.job_candidate_id}
                              update={cand.recruiter_update}
                              history={cand.recruiter_update_history}
                              onSaved={handleUpdateSaved}
                            />
                          )}
                        </td>
                        {adminView && (
                          <td className="py-4 pr-4 text-xs whitespace-nowrap">
                            {cand.recruiter_update ? (
                              <div>
                                <p className="font-bold text-white">{cand.recruiter_update.updated_by}</p>
                                <p className="mt-0.5 text-[11px] text-slate-500">{formatUpdateTime(cand.recruiter_update.updated_at)}</p>
                                <PreviousUpdates history={cand.recruiter_update_history} />
                              </div>
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </td>
                        )}
                        <td className="py-4 pr-3 text-right rounded-r-lg">
                          <div className="flex flex-col items-end gap-1.5">
                          {cand.status === 'INTERVIEW_SCHEDULED' ? (
                            <button
                              onClick={() => navigate('/candidates')}
                              className="whitespace-nowrap rounded-lg bg-emerald-500/20 px-3 py-1.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/30 transition-all"
                            >
                              View in Candidates
                            </button>
                          ) : (
                            <button
                              onClick={() => navigate(`/outreach?candidateId=${cand.id}&jobCandidateId=${cand.job_candidate_id || ''}&name=${encodeURIComponent(cand.name || '')}&phone=${cand.phone || ''}`)}
                              className="whitespace-nowrap rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-300 hover:bg-slate-700 hover:text-white transition-all shadow-sm"
                            >
                              View Response
                            </button>
                          )}
                          {cand.cv_link && <DownloadCvButton jobCandidateId={cand.job_candidate_id} />}
                          </div>
                        </td>
                      </tr>
                      </Fragment>
                    )) : candidateQuery ? (
                      <tr>
                        <td colSpan={tableColumns} className="py-12 text-center text-slate-400">
                          No candidates match your search.
                        </td>
                      </tr>
                    ) : (
                      <tr>
                        <td colSpan={tableColumns} className="py-12 text-center text-slate-400">
                          <div className="max-w-md mx-auto">
                            <p className="font-semibold text-white">No outreach invitations sent yet</p>
                            <p className="text-xs text-slate-400 mt-1">
                              Send your first WhatsApp candidate invitation using the "Send Outreach" button above or via our API.
                            </p>
                            <Link
                              to="/outreach/send"
                              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2 text-xs font-bold text-white shadow-md hover:bg-brand/90 transition-all"
                            >
                              Send First Outreach
                            </Link>
                          </div>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      </main>

      {showTransferModal && (
        <ClaimTransferModal
          onClose={() => {
            setShowTransferModal(false);
            window.dispatchEvent(new CustomEvent(CLAIMS_TRANSFERRED_EVENT));
          }}
        />
      )}

      {/* External API Integration Modal */}
      {showApiModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="glass-dark border border-slate-700 rounded-2xl max-w-2xl w-full p-6 relative animate-scale-in">
            <div className="flex items-center justify-between pb-4 border-b border-slate-700">
              <div>
                <h3 className="font-display text-xl font-bold text-white">External System API Integration</h3>
                <p className="text-xs text-slate-400 mt-1">Give this API endpoint and format to any external ATS or candidate system</p>
              </div>
              <button
                onClick={() => setShowApiModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Endpoint</span>
                <div className="mt-1 flex items-center gap-2 bg-slate-900 rounded-xl px-4 py-2.5 font-mono text-xs text-emerald-400 border border-slate-800">
                  <span className="font-bold text-brand">POST</span>
                  <span>/api/outreach/send-array</span>
                  <span className="text-slate-500">or</span>
                  <span>/api/outreach/invite</span>
                </div>
              </div>

              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Expected Payload Format</span>
                <p className="text-xs text-slate-400 mt-0.5">Send a single candidate object or an array of candidates with name, role, and phone/no:</p>
                <div className="mt-1 relative bg-slate-950 rounded-xl p-4 font-mono text-xs text-slate-300 border border-slate-800 overflow-x-auto">
                  <pre>{`[
  {
    "name": "Rahul Sharma",
    "role": "Software Engineer",
    "no": "917439717970"
  }
]`}</pre>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-400">cURL Example</span>
                  <button
                    onClick={copyCurlToClipboard}
                    className="text-xs font-bold text-brand hover:underline"
                  >
                    {copiedCurl ? '✓ Copied!' : 'Copy cURL'}
                  </button>
                </div>
                <div className="mt-1 relative bg-slate-950 rounded-xl p-4 font-mono text-xs text-slate-300 border border-slate-800 overflow-x-auto max-h-40">
                  <pre>{sampleCurl}</pre>
                </div>
              </div>

              <div className="rounded-xl bg-brand/10 p-3 border border-brand/20 text-xs text-slate-300 flex items-start gap-2">
                <span className="text-brand font-bold text-base leading-none">ℹ</span>
                <span>
                  When submitted, WhatsApp invites will immediately be dispatched to each candidate.
                  Replies and scheduled interviews will automatically populate in your dashboard.
                </span>
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                onClick={() => setShowApiModal(false)}
                className="rounded-xl bg-slate-800 px-5 py-2 text-xs font-bold text-white hover:bg-slate-700 transition-all"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

