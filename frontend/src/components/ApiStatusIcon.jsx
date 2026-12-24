import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatUpdateTime } from '../utils/recruiterUpdates';

const POPUP_WIDTH = 288;
const GAP = 6; // Between the icon and the box
const EDGE = 8; // Kept free at the edges of the screen

// Result of sending the interview link on WhatsApp after an "interested" reply (null: nothing recorded)
const ctaResult = (cta) => {
  if (!cta) return null;
  const ok = cta.status === 'SENT';
  if (cta.status === 'SENDING') {
    return { ...cta, ok, sending: true, title: 'Sending the interview link', reason: 'The interview link is being sent again right now.' };
  }
  return {
    ...cta,
    ok,
    title: ok ? 'Interview link sent' : 'Interview link not sent',
    reason: ok
      ? 'WhatsApp accepted the message with the interview scheduling link.'
      : 'The WhatsApp message with the interview scheduling link could not be sent.',
  };
};

// Result of the add-candidate gateway call made when an interview slot is booked
const gatewayResult = (gateway) => {
  if (!gateway) return null;
  const ok = gateway.http_status === 200;
  let reason = 'The candidate could not be added on the interview gateway, so no personal test link was created.';
  if (ok) {
    reason = gateway.status === 'SUCCESS'
      ? 'The gateway accepted the candidate and returned the test link.'
      : 'The gateway responded with 200, but no test link was received. The candidate has the general interview link.';
  }
  return { ...gateway, ok, title: ok ? 'Gateway call successful' : 'Gateway call failed', reason };
};

// Green tick or exclamation mark next to a response status; clicking it shows the reason.
// type: 'cta' (interview link message) or 'gateway' (add-candidate call)
// retry: optional element shown in the box when the call failed
export default function ApiStatusIcon({ type, data, retry }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef(null);
  const popupRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = () => setOpen(false);
    const onMouseDown = (event) => {
      if (!buttonRef.current?.contains(event.target) && !popupRef.current?.contains(event.target)) close();
    };
    const onKeyDown = (event) => { if (event.key === 'Escape') close(); };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  // Keep the box next to the icon while the page or table scrolls, and fully on screen when its
  // content grows. Scrolling must not close it: a slight wheel movement would take it away
  // just as the user reaches for a button inside.
  useLayoutEffect(() => {
    const popup = popupRef.current;
    if (!open || !popup) return undefined;
    const place = () => {
      if (!buttonRef.current) return;
      const icon = buttonRef.current.getBoundingClientRect();
      const height = popup.offsetHeight;
      const below = icon.bottom + GAP;
      const above = icon.top - GAP - height;
      let top = below;
      if (below + height > window.innerHeight - EDGE) {
        top = above >= EDGE ? above : Math.max(EDGE, window.innerHeight - EDGE - height);
      }
      popup.style.top = `${top}px`;
      popup.style.left = `${Math.max(EDGE, Math.min(icon.left, window.innerWidth - POPUP_WIDTH - EDGE))}px`;
    };
    place();
    const sizeObserver = new ResizeObserver(place);
    sizeObserver.observe(popup);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      sizeObserver.disconnect();
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open]);

  const result = type === 'cta' ? ctaResult(data) : gatewayResult(data);
  if (!result) return null;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={`${result.title}. Show reason`}
        title={`${result.title} (click for the reason)`}
        className={`grid size-6 shrink-0 place-items-center rounded-full ring-1 transition-all ${result.ok
          ? 'bg-emerald-500/15 text-emerald-400 ring-emerald-500/30 hover:bg-emerald-500/30'
          : 'bg-red-500/15 text-red-400 ring-red-500/30 hover:bg-red-500/30'}`}
      >
        <svg className="size-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d={result.ok ? 'M5 13l4 4L19 7' : 'M12 5v9m0 5h.01'} />
        </svg>
      </button>

      {open && createPortal(
        <div
          ref={popupRef}
          role="dialog"
          aria-label={result.title}
          style={{ width: POPUP_WIDTH }}
          className="fixed z-50 max-h-[calc(100vh-16px)] overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 p-4 text-left text-xs shadow-2xl"
        >
          <p className={`text-sm font-bold ${result.ok ? 'text-emerald-400' : 'text-red-400'}`}>{result.title}</p>
          <p className="mt-1.5 leading-relaxed text-slate-300">{result.reason}</p>
          {!result.sending && (
            <p className="mt-2 text-slate-400">
              Response code: <span className="font-semibold text-slate-200">{result.http_status ?? 'No response received'}</span>
            </p>
          )}
          {result.error && (
            <p className="mt-2 max-h-24 overflow-y-auto break-words rounded-lg bg-slate-800/70 p-2 text-[11px] text-slate-300">{result.error}</p>
          )}
          {result.attempted_at && <p className="mt-2 text-[11px] text-slate-500">{formatUpdateTime(result.attempted_at)}</p>}
          {!result.ok && retry}
        </div>,
        document.body
      )}
    </>
  );
}
