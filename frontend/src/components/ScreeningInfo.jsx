import { useState } from 'react';
import { downloadCandidateCv, viewCandidateCv } from '../utils/api';

// CV screening details sent in the outreach payload: status, cv_link and comments.

// ---------- Status mark ----------

const STATUS_STYLES = {
  OK: { label: 'OK', className: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/40' },
  NEEDS_REVIEW: { label: 'Needs review', className: 'bg-amber-500/15 text-amber-300 ring-amber-500/40' },
};

function statusStyle(status) {
  const key = String(status || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (!key) return null;
  if (key === 'REVIEW' || key === 'NEEDS_REVIEWS') return STATUS_STYLES.NEEDS_REVIEW;
  // Any other value is still shown, in neutral grey, so nothing sent is hidden
  return STATUS_STYLES[key] || { label: String(status).trim(), className: 'bg-slate-700/40 text-slate-300 ring-slate-600' };
}

// corner = true: a tag pinned to the top-left corner of a card (the card needs `relative`).
export function ScreeningBadge({ status, corner = false }) {
  const style = statusStyle(status);
  if (!style) return null;
  const shape = corner
    ? 'absolute top-0 left-0 rounded-tl-2xl rounded-br-xl px-3 py-1'
    : 'inline-flex rounded-lg px-2 py-0.5';
  return (
    <span
      title="CV screening status"
      className={`${shape} text-[11px] font-bold uppercase tracking-wider ring-1 ${style.className}`}
    >
      {style.label}
    </span>
  );
}

// ---------- CV link ----------

const isWebLink = (url) => /^https?:\/\//i.test(String(url || '').trim());

// Opens the CV in a new tab. cvLink is only the stored path; our backend builds the full
// address from the CV server's current ngrok URL and returns the file.
export function CvLink({ jobCandidateId, cvLink }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!String(cvLink || '').trim()) {
    return <span className="text-xs text-slate-500 italic">No CV link</span>;
  }

  const handleClick = async () => {
    setLoading(true);
    setError('');
    try {
      await viewCandidateCv(jobCandidateId);
    } catch (err) {
      setError(err.message || 'Could not open the CV.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
    <button
      type="button"
      onClick={handleClick}
      disabled={loading}
      className="inline-flex items-center gap-1.5 rounded-lg bg-brand/15 px-3 py-1.5 text-xs font-bold text-brand-soft ring-1 ring-brand/30 hover:bg-brand/25 disabled:opacity-60 transition-colors"
    >
      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
      </svg>
      {loading ? 'Opening\u2026' : 'View CV'}
    </button>
    {error && <p className="mt-1 max-w-[200px] text-[11px] leading-snug text-rose-400">{error}</p>}
    </div>
  );
}

// Saves the CV as a file. Goes through our backend, which fetches it from cv_link.
export function DownloadCvButton({ jobCandidateId }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleClick = async () => {
    setLoading(true);
    setError('');
    try {
      await downloadCandidateCv(jobCandidateId);
    } catch (err) {
      setError(err.message || 'Could not download the CV.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col items-end">
      <button
        type="button"
        onClick={handleClick}
        disabled={loading}
        className="whitespace-nowrap inline-flex items-center gap-1.5 rounded-lg bg-brand/15 px-3 py-1.5 text-xs font-bold text-brand-soft ring-1 ring-brand/30 hover:bg-brand/25 disabled:opacity-60 transition-colors"
      >
        <svg className={`w-3.5 h-3.5 ${loading ? 'animate-pulse' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5m0 0l5-5m-5 5V4" />
        </svg>
        {loading ? 'Downloading…' : 'Download CV'}
      </button>
      {error && <p className="mt-1 max-w-[180px] text-right text-[11px] leading-snug text-rose-400">{error}</p>}
    </div>
  );
}

// ---------- Comments ----------

// Comments may arrive as HTML from an outside system, so before showing them we keep only
// simple formatting tags and drop everything else (scripts, styles, event handlers, images...).
const ALLOWED_TAGS = new Set([
  'P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'SPAN', 'DIV', 'UL', 'OL', 'LI', 'A',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'CODE', 'PRE', 'HR',
  'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD',
]);
// Removed together with everything inside them
const DROPPED_TAGS = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'NOSCRIPT', 'SVG', 'MATH', 'HEAD', 'TITLE']);

function cleanChildren(parent) {
  for (const node of [...parent.childNodes]) {
    if (node.nodeType === Node.TEXT_NODE) continue;
    if (node.nodeType !== Node.ELEMENT_NODE) { node.remove(); continue; } // comments etc.

    const tag = node.tagName.toUpperCase();
    if (DROPPED_TAGS.has(tag)) { node.remove(); continue; }

    cleanChildren(node);
    if (!ALLOWED_TAGS.has(tag)) { node.replaceWith(...node.childNodes); continue; } // keep its text

    const href = tag === 'A' ? node.getAttribute('href') : null;
    for (const attr of [...node.attributes]) node.removeAttribute(attr.name);
    if (tag === 'A' && isWebLink(href)) {
      node.setAttribute('href', href.trim());
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
  }
}

function sanitizeHtml(html) {
  // DOMParser builds an inert document: nothing in it runs or loads while we clean it
  const doc = new DOMParser().parseFromString(html, 'text/html');
  cleanChildren(doc.body);
  return doc.body.innerHTML;
}

const looksLikeHtml = (text) => /<\/?[a-z][^>]*>/i.test(text);

// Tailwind resets list/heading styles, so give the HTML basic formatting back
const HTML_STYLES = '[&_p]:mb-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:mb-1 '
  + '[&_a]:text-brand-soft [&_a]:underline [&_b]:text-white [&_strong]:text-white [&_h1]:font-bold [&_h2]:font-bold '
  + '[&_h3]:font-bold [&_h4]:font-bold [&_table]:my-2 [&_td]:border [&_td]:border-slate-700 [&_td]:px-2 [&_td]:py-1 '
  + '[&_th]:border [&_th]:border-slate-700 [&_th]:px-2 [&_th]:py-1';

export function CommentsExpander({ comments, panelClassName = '' }) {
  const [open, setOpen] = useState(false);
  const text = String(comments || '').trim();

  if (!text) {
    return <span className="text-xs text-slate-500 italic">No comments</span>;
  }

  return (
    <div className="w-full">
      <button
        type="button"
        onClick={() => setOpen(value => !value)}
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-300 ring-1 ring-slate-700 hover:bg-slate-700 hover:text-white transition-colors"
      >
        <svg className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M9 5l7 7-7 7" />
        </svg>
        {open ? 'Hide comments' : 'View comments'}
      </button>

      {open && (
        <div className={`mt-2 max-h-72 overflow-auto rounded-xl bg-slate-950/60 border border-slate-800 p-3 text-sm text-slate-300 leading-relaxed ${panelClassName}`}>
          {looksLikeHtml(text) ? (
            <div className={HTML_STYLES} dangerouslySetInnerHTML={{ __html: sanitizeHtml(text) }} />
          ) : (
            <p className="whitespace-pre-line">{text}</p>
          )}
        </div>
      )}
    </div>
  );
}
