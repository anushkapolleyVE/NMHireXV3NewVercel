import { useEffect, useRef, useState } from 'react';
import { useClaimStore } from '../utils/claimStore';
import { playAlertSound } from '../utils/claims';
import { CandidateLine, ClaimButton } from './ClaimParts';

// The bell in the page header: how many interested candidates are waiting to be claimed,
// with a list to claim from. The data comes from ClaimAlerts, which runs for the whole site.
export default function ClaimNotifications() {
  const { candidates, total } = useClaimStore();
  const [open, setOpen] = useState(false);
  const [desktopAlerts, setDesktopAlerts] = useState(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );
  const wrapperRef = useRef(null);

  useEffect(() => {
    const onOutsideClick = (event) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, []);

  const enableDesktopAlerts = async () => {
    if (typeof Notification === 'undefined') return;
    setDesktopAlerts(await Notification.requestPermission());
  };

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={`${total} interested candidates waiting to be claimed`}
        title="Interested candidates waiting to be claimed"
        className="relative grid size-9 place-items-center rounded-xl bg-slate-800/80 text-slate-300 ring-1 ring-slate-700 hover:bg-slate-700 hover:text-white transition-all"
      >
        <svg className="size-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 00-4-5.7V5a2 2 0 10-4 0v.3A6 6 0 006 11v3.2a2 2 0 01-.6 1.4L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
        </svg>
        {total > 0 && (
          <span className="absolute -right-1.5 -top-1.5 min-w-[18px] rounded-full bg-rose-500 px-1 text-center text-[10px] font-bold leading-[18px] text-white">
            {total > 99 ? '99+' : total}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-[340px] rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
            <p className="text-sm font-bold text-white">
              Waiting to be claimed <span className="ml-1 text-xs font-normal text-slate-400">{total}</span>
            </p>
            <button
              type="button"
              onClick={playAlertSound}
              className="rounded-lg bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-300 ring-1 ring-slate-700 hover:text-white"
            >
              🔊 Test sound
            </button>
          </div>
          <div className="max-h-[360px] overflow-y-auto">
            {candidates.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-slate-500">No interested candidates are waiting. You'll hear a sound when one replies.</p>
            ) : candidates.map((candidate) => (
              <div key={candidate.job_candidate_id} className="flex items-center justify-between gap-3 border-b border-slate-800/70 px-4 py-3 last:border-0">
                <CandidateLine candidate={candidate} />
                <ClaimButton candidate={candidate} />
              </div>
            ))}
          </div>
          {total > candidates.length && (
            <p className="border-t border-slate-800 px-4 py-2 text-[11px] text-slate-500">Showing the newest {candidates.length} of {total}.</p>
          )}
          {desktopAlerts === 'default' && (
            <button type="button" onClick={enableDesktopAlerts} className="w-full border-t border-slate-800 px-4 py-2.5 text-left text-xs font-semibold text-brand hover:bg-slate-800/60">
              Also alert me on other websites (turn on notifications)
            </button>
          )}
          {desktopAlerts === 'granted' && (
            <p className="border-t border-slate-800 px-4 py-2.5 text-[11px] text-emerald-300/80">
              ✓ Alerts on other websites are on. Keep this tab open.
            </p>
          )}
          {desktopAlerts === 'denied' && (
            <p className="border-t border-slate-800 px-4 py-2.5 text-[11px] leading-relaxed text-amber-300/90">
              Notifications are blocked for this site. To get alerts on other websites, click the icon left of the
              address bar → Site settings → Notifications → Allow, then reload.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
