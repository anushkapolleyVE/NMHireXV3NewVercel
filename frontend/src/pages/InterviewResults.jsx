import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Header from '../components/Header';
import CandidateSearch from '../components/CandidateSearch';
import { getInterviewResults } from '../utils/api';
import { openCandidateOnDashboard } from '../utils/claims';
import { downloadCsv } from '../utils/csv';

// Dates as YYYY-MM-DD in the user's own time zone
const toInputDate = (d) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
};

const PRESETS = [
  { label: 'Today', range: () => [new Date(), new Date()] },
  { label: 'Yesterday', range: () => [daysAgo(1), daysAgo(1)] },
  { label: 'Last 7 days', range: () => [daysAgo(6), new Date()] },
  { label: 'This month', range: () => { const now = new Date(); return [new Date(now.getFullYear(), now.getMonth(), 1), now]; } },
  { label: 'Last 30 days', range: () => [daysAgo(29), new Date()] },
];

const RESULT_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'pass', label: 'Passed' },
  { key: 'fail', label: 'Failed' },
  { key: 'not_attempted', label: 'Not attempted' },
];

const EXIT_REASONS = {
  'questions-over': 'Answered all questions',
  'exit-test-clicked': 'Left the test early',
};

// The gateway sends "2026-12-11 17:18:52"
const parseTime = (value) => {
  if (!value) return null;
  const d = new Date(value.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? null : d;
};
const formatDay = (value) => parseTime(value)?.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) || '—';
const formatClock = (value) => parseTime(value)?.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) || '';
const durationMinutes = (row) => {
  const start = parseTime(row.started_at);
  const end = parseTime(row.ended_at);
  if (!start || !end || end <= start) return null;
  return Math.round((end - start) / 60000);
};
const formatDuration = (minutes) => {
  if (minutes === null) return '';
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

const notAttempted = (row) => !row.questions_attempted;
const resultKey = (row) => {
  if (notAttempted(row)) return 'not_attempted';
  const r = (row.result || '').toLowerCase();
  if (r.startsWith('pass')) return 'pass';
  if (r.startsWith('fail')) return 'fail';
  return 'other';
};

const RESULT_BADGE = {
  pass: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30',
  fail: 'bg-rose-500/15 text-rose-300 ring-rose-500/30',
  not_attempted: 'bg-slate-700/60 text-slate-300 ring-slate-600',
  other: 'bg-amber-500/15 text-amber-300 ring-amber-500/30',
};
const resultLabel = (row) => (notAttempted(row) ? 'Not attempted' : row.result || 'Pending');

const scoreColor = (pct) => {
  if (pct >= 60) return 'bg-emerald-400';
  if (pct >= 40) return 'bg-amber-400';
  return 'bg-rose-400';
};

function StatTile({ label, value, hint, tone = 'text-slate-400' }) {
  return (
    <div className="glass-dark rounded-2xl px-5 py-4 min-w-[150px] flex-1">
      <p className={`text-[11px] font-bold uppercase tracking-wider ${tone}`}>{label}</p>
      <p className="mt-1 font-display text-3xl font-bold text-white">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-slate-500">{hint}</p>}
    </div>
  );
}

function Detail({ label, value }) {
  if (!value) return null;
  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
      <p className="mt-0.5 text-xs text-slate-200 break-words">{value}</p>
    </div>
  );
}

// Interview and test results from the interview platform for our own candidates, between two dates.
export default function InterviewResults() {
  const navigate = useNavigate();
  const [startDate, setStartDate] = useState(() => toInputDate(daysAgo(6)));
  const [endDate, setEndDate] = useState(() => toInputDate(new Date()));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [resultFilter, setResultFilter] = useState('all');
  const [expanded, setExpanded] = useState(() => new Set());

  const load = useCallback(async (start, end) => {
    if (!start || !end) {
      setError('Choose both a start date and an end date.');
      return;
    }
    if (end < start) {
      setError('The end date must be on or after the start date.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      setData(await getInterviewResults(start, end));
      setExpanded(new Set());
    } catch (err) {
      setError(err.message || 'Failed to load interview results.');
    } finally {
      setLoading(false);
    }
  }, []);

  // Load the default range once when the page opens
  useEffect(() => {
    load(startDate, endDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyPreset = (preset) => {
    const [from, to] = preset.range().map(toInputDate);
    setStartDate(from);
    setEndDate(to);
    load(from, to);
  };

  const toggle = (id) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const results = useMemo(() => data?.results || [], [data]);

  const stats = useMemo(() => {
    const attempted = results.filter((r) => !notAttempted(r));
    const scored = attempted.filter((r) => typeof r.score_percentage === 'number');
    const avg = scored.length ? Math.round(scored.reduce((sum, r) => sum + r.score_percentage, 0) / scored.length) : null;
    const best = scored.length ? Math.max(...scored.map((r) => r.score_percentage)) : null;
    return {
      total: results.length,
      pass: results.filter((r) => resultKey(r) === 'pass').length,
      fail: results.filter((r) => resultKey(r) === 'fail').length,
      notAttempted: results.length - attempted.length,
      avg,
      best,
      requisitions: new Set(results.map((r) => r.requisition_id).filter(Boolean)).size,
    };
  }, [results]);

  const suggestions = useMemo(() => {
    const byRequisition = new Map();
    results.forEach((r) => {
      if (!r.requisition_id) return;
      const entry = byRequisition.get(r.requisition_id) || { count: 0, title: r.job_title };
      entry.count += 1;
      byRequisition.set(r.requisition_id, entry);
    });
    const reqs = [...byRequisition.entries()].map(([id, { count, title }]) => ({
      value: id,
      label: `Req ${id}`,
      hint: `${count} result${count === 1 ? '' : 's'}${title ? ` · ${title}` : ''}`,
    }));
    // One suggestion per name: a candidate can take several rounds (or share a name with another)
    const reqsByName = new Map();
    results.forEach((r) => {
      const reqIds = reqsByName.get(r.candidate_name) || new Set();
      reqIds.add(r.requisition_id || '—');
      reqsByName.set(r.candidate_name, reqIds);
    });
    const names = [...reqsByName.entries()].map(([name, reqIds]) => ({
      value: name,
      label: name,
      hint: `Req ${[...reqIds].join(', ')}`,
    }));
    return [...reqs, ...names];
  }, [results]);

  const query = search.trim().toLowerCase();
  const exactRequisition = results.some((r) => r.requisition_id.toLowerCase() === query);
  const visible = results.filter((r) => {
    if (resultFilter !== 'all' && resultKey(r) !== resultFilter) return false;
    if (!query) return true;
    if (exactRequisition) return r.requisition_id.toLowerCase() === query;
    return [r.candidate_name, r.candidate_email, r.candidate_number, r.requisition_id, r.job_title, r.round, r.added_by, r.current_company]
      .some((value) => String(value ?? '').toLowerCase().includes(query));
  });

  const exportCsv = () => {
    const columns = [
      { header: 'Candidate', value: (r) => r.candidate_name },
      { header: 'Email', value: (r) => r.candidate_email },
      { header: 'Phone', value: (r) => r.candidate_number, asText: true },
      { header: 'Requisition ID', value: (r) => r.requisition_id },
      { header: 'Job Title', value: (r) => r.job_title },
      { header: 'Round', value: (r) => r.round },
      { header: 'Started', value: (r) => r.started_at },
      { header: 'Ended', value: (r) => r.ended_at },
      { header: 'Questions Attempted', value: (r) => r.questions_attempted },
      { header: 'Questions Assigned', value: (r) => r.questions_assigned },
      { header: 'Score', value: (r) => r.score ?? '' },
      { header: 'Full Marks', value: (r) => r.full_mark ?? '' },
      { header: 'Score %', value: (r) => r.score_percentage ?? '' },
      { header: 'Result', value: (r) => resultLabel(r) },
      { header: 'How It Ended', value: (r) => EXIT_REASONS[r.exit_reason] || r.exit_reason },
      { header: 'Experience (years)', value: (r) => r.experience },
      { header: 'Current Company', value: (r) => r.current_company },
      { header: 'Job Status', value: (r) => r.job_status },
      { header: 'Notice Period', value: (r) => r.notice_period },
      { header: 'Added By', value: (r) => r.added_by },
      { header: 'Feedback', value: (r) => r.feedback.join('\n') },
    ];
    downloadCsv(`interview-results-${data.start_date}-to-${data.end_date}.csv`, columns, visible);
  };

  const columns = 8;

  return (
    <div className="relative min-h-screen w-full overflow-hidden antialiased pb-20">
      <div className="glow-bg top-[-30%] left-[-20%] animate-pulse-slow"></div>
      <Header wide />

      <main className="relative z-10">
        <div className="mx-auto max-w-[1600px] px-5 py-8 sm:px-8">
          <div className="mb-8 animate-slide-up opacity-0-init animate-delay-100">
            <h1 className="font-display text-4xl font-bold tracking-tight sm:text-5xl text-white">Interview Results</h1>
            <p className="mt-2 text-base text-slate-400">
              Choose dates to see which of our candidates took an interview or test in that period, with their score, result and feedback.
            </p>
          </div>

          {/* Date range */}
          <form
            className="glass-dark mb-6 flex flex-wrap items-end gap-4 rounded-[24px] px-6 py-5"
            onSubmit={(event) => { event.preventDefault(); load(startDate, endDate); }}
          >
            <label className="flex flex-col gap-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">From</span>
              <input
                type="date"
                value={startDate}
                max={endDate || undefined}
                onChange={(event) => setStartDate(event.target.value)}
                className="rounded-xl bg-slate-900/80 px-3 py-2.5 text-sm text-white ring-1 ring-slate-700 focus:outline-none focus:ring-brand [color-scheme:dark]"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">To</span>
              <input
                type="date"
                value={endDate}
                min={startDate || undefined}
                onChange={(event) => setEndDate(event.target.value)}
                className="rounded-xl bg-slate-900/80 px-3 py-2.5 text-sm text-white ring-1 ring-slate-700 focus:outline-none focus:ring-brand [color-scheme:dark]"
              />
            </label>
            <button
              type="submit"
              disabled={loading}
              className="flex items-center gap-2 rounded-xl bg-brand px-5 py-2.5 text-xs font-bold text-white shadow-[0_0_20px_rgba(59,130,246,0.35)] hover:bg-brand/90 disabled:opacity-60 transition-all"
            >
              {loading ? 'Loading…' : 'Show results'}
            </button>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  disabled={loading}
                  onClick={() => applyPreset(preset)}
                  className="rounded-lg bg-slate-800/70 px-3 py-1.5 text-xs font-bold text-slate-300 ring-1 ring-slate-700 hover:bg-slate-700 hover:text-white disabled:opacity-60 transition-all"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </form>

          {error && (
            <div className="mb-6 rounded-2xl bg-rose-500/10 px-5 py-4 text-sm text-rose-300 ring-1 ring-rose-500/30">{error}</div>
          )}

          {data && (
            <>
              <div className="mb-6 flex flex-wrap gap-4">
                <StatTile label="Took a round" value={stats.total} hint={`${formatDay(data.start_date)} – ${formatDay(data.end_date)}`} />
                <StatTile label="Passed" value={stats.pass} tone="text-emerald-400" />
                <StatTile label="Failed" value={stats.fail} tone="text-rose-400" />
                <StatTile label="Not attempted" value={stats.notAttempted} tone="text-slate-400" hint="Joined but answered nothing" />
                <StatTile label="Average score" value={stats.avg === null ? '—' : `${stats.avg}%`} tone="text-sky-400" hint={stats.best === null ? '' : `Best ${stats.best}%`} />
                <StatTile label="Requisitions" value={stats.requisitions} tone="text-violet-400" />
              </div>

              <div className="mb-4 flex flex-wrap items-end gap-4">
                <div className="flex gap-1.5 rounded-xl bg-slate-800/60 p-1 ring-1 ring-slate-700">
                  {RESULT_FILTERS.map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setResultFilter(f.key)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${resultFilter === f.key ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'}`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <CandidateSearch
                  value={search}
                  onChange={setSearch}
                  suggestions={suggestions}
                  placeholder="Search by requisition ID, candidate, email, phone or round"
                  className="min-w-[260px] flex-1"
                />
                <button
                  type="button"
                  onClick={exportCsv}
                  disabled={!visible.length}
                  className="rounded-xl bg-slate-800/90 px-4 py-2.5 text-xs font-bold text-slate-200 ring-1 ring-slate-700 hover:bg-slate-700 hover:text-white disabled:opacity-50 transition-all"
                >
                  Export CSV ({visible.length})
                </button>
              </div>
            </>
          )}

          <div className="glass-dark rounded-[24px] overflow-hidden">
            <div className="overflow-x-auto pb-2">
              <table className="w-full min-w-[1150px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-700 bg-slate-900/50 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <th className="py-4 pl-6 pr-4">Candidate</th>
                    <th className="py-4 pr-4 whitespace-nowrap">Requisition</th>
                    <th className="py-4 pr-4">Round</th>
                    <th className="py-4 pr-4 whitespace-nowrap">Taken on</th>
                    <th className="py-4 pr-4 whitespace-nowrap">Questions Attempted</th>
                    <th className="py-4 pr-4 min-w-[150px]">Score</th>
                    <th className="py-4 pr-4">Result</th>
                    <th className="py-4 pr-6 whitespace-nowrap">Added by</th>
                  </tr>
                </thead>
                <tbody className="text-sm">
                  {loading && !data ? (
                    <tr><td colSpan={columns} className="py-12 text-center text-slate-500">Loading interview results...</td></tr>
                  ) : !data ? (
                    <tr><td colSpan={columns} className="py-12 text-center text-slate-500">Choose dates and press Show results.</td></tr>
                  ) : visible.length === 0 ? (
                    <tr><td colSpan={columns} className="py-12 text-center text-slate-500">
                      {results.length ? 'No results match this search or filter.' : 'None of our candidates took an interview between these dates.'}
                    </td></tr>
                  ) : visible.map((row) => {
                    const key = row.interview_id ?? `${row.candidate_number}-${row.started_at}`;
                    const open = expanded.has(key);
                    const minutes = durationMinutes(row);
                    const pct = typeof row.score_percentage === 'number' ? row.score_percentage : null;
                    return (
                      <Fragment key={key}>
                        <tr
                          onClick={() => toggle(key)}
                          className={`cursor-pointer border-b border-slate-800/60 align-top transition-colors hover:bg-slate-800/30 ${open ? 'bg-slate-800/30' : ''}`}
                        >
                          <td className="py-4 pl-6 pr-4">
                            <div className="flex items-start gap-2">
                              <svg className={`mt-1 size-3 shrink-0 text-slate-500 transition-transform ${open ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M9 5l7 7-7 7" />
                              </svg>
                              <div className="min-w-0">
                                <p className="font-bold text-white">{row.candidate_name}</p>
                                {row.candidate_number && <p className="mt-0.5 font-mono text-[11px] text-slate-500">{row.candidate_number}</p>}
                                {row.candidate_email && <p className="text-[11px] text-slate-500 break-all">{row.candidate_email}</p>}
                                {row.hirex && row.hirex.on_my_dashboard !== false && (
                                  <button
                                    type="button"
                                    onClick={(event) => { event.stopPropagation(); openCandidateOnDashboard(navigate, row.hirex); }}
                                    className="mt-1.5 rounded-md bg-brand/15 px-2 py-0.5 text-[10px] font-bold text-brand ring-1 ring-brand/30 hover:bg-brand/25"
                                    title="Open this candidate on the dashboard"
                                  >
                                    View on dashboard →
                                  </button>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="py-4 pr-4">
                            <p className="font-mono text-xs text-slate-200">{row.requisition_id || '—'}</p>
                            {row.job_title && <p className="mt-0.5 max-w-[190px] text-[11px] text-slate-500">{row.job_title}</p>}
                          </td>
                          <td className="py-4 pr-4 max-w-[170px] text-xs text-slate-300">{row.round || '—'}</td>
                          <td className="py-4 pr-4 whitespace-nowrap text-xs">
                            <p className="text-slate-200">{formatDay(row.started_at)}</p>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              {formatClock(row.started_at)}{minutes !== null ? ` · ${formatDuration(minutes)}` : ''}
                            </p>
                          </td>
                          <td className="py-4 pr-4 whitespace-nowrap text-xs text-slate-300">
                            {row.questions_assigned ? `${row.questions_attempted} / ${row.questions_assigned}` : '—'}
                          </td>
                          <td className="py-4 pr-4">
                            {pct !== null && !notAttempted(row) ? (
                              <>
                                <div className="flex items-baseline gap-2">
                                  <span className="font-bold text-white">{pct}%</span>
                                  {row.full_mark ? <span className="text-[11px] text-slate-500">{row.score} / {row.full_mark}</span> : null}
                                </div>
                                <div className="mt-1.5 h-1.5 w-full max-w-[140px] overflow-hidden rounded-full bg-slate-800">
                                  <div className={`h-full rounded-full ${scoreColor(pct)}`} style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
                                </div>
                              </>
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </td>
                          <td className="py-4 pr-4">
                            <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ${RESULT_BADGE[resultKey(row)]}`}>
                              {resultLabel(row)}
                            </span>
                            {row.exit_reason && (
                              <p className="mt-1 text-[11px] text-slate-500">{EXIT_REASONS[row.exit_reason] || row.exit_reason.replace(/-/g, ' ')}</p>
                            )}
                          </td>
                          <td className="py-4 pr-6 text-xs text-slate-300 whitespace-nowrap">{row.added_by || '—'}</td>
                        </tr>
                        {open && (
                          <tr className="border-b border-slate-800/60 bg-slate-900/40">
                            <td colSpan={columns} className="px-6 py-5">
                              <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
                                <div className="grid grid-cols-2 content-start gap-x-4 gap-y-3 lg:grid-cols-1">
                                  <Detail label="Experience" value={row.experience ? `${row.experience} years` : ''} />
                                  <Detail label="Current company" value={row.current_company} />
                                  <Detail label="Job status" value={row.job_status} />
                                  <Detail label="Notice period" value={row.notice_period} />
                                  <Detail label="Location / department" value={[row.location, row.department].filter(Boolean).join(' · ')} />
                                  <Detail label="Key skills" value={row.key_skills} />
                                  <Detail label="Ended at" value={row.ended_at ? `${formatDay(row.ended_at)}, ${formatClock(row.ended_at)}` : ''} />
                                </div>
                                <div>
                                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                    Interviewer feedback {row.feedback.length ? `(${row.feedback.length} answers)` : ''}
                                  </p>
                                  {row.feedback.length ? (
                                    <ol className="mt-2 max-h-[360px] space-y-1.5 overflow-y-auto pr-2 text-xs leading-relaxed text-slate-300">
                                      {row.feedback.map((point, index) => (
                                        <li key={index} className="flex gap-2.5">
                                          <span className="w-6 shrink-0 text-right font-mono text-[11px] text-slate-500">{index + 1}.</span>
                                          <span className={/skipped/i.test(point) ? 'text-slate-500 italic' : ''}>{point}</span>
                                        </li>
                                      ))}
                                    </ol>
                                  ) : (
                                    <p className="mt-2 text-xs text-slate-500">No feedback was recorded.</p>
                                  )}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
