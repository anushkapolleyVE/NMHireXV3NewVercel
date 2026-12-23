import { useState } from 'react';

const MAX_SUGGESTIONS = 8;

// suggestions (optional): [{ value, label, hint }]. While typing, the matching ones show in a
// list under the box; picking one fills the box with its value.
export default function CandidateSearch({
  value,
  onChange,
  placeholder = 'Search by candidate name',
  className = '',
  suggestions = [],
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const query = value.trim().toLowerCase();
  const matches = query
    ? suggestions
        .filter(item => item.value.toLowerCase() !== query
          && [item.value, item.label, item.hint].some(text => (text || '').toLowerCase().includes(query)))
        // Matches that start with what was typed come first
        .sort((a, b) => Number(!a.value.toLowerCase().startsWith(query)) - Number(!b.value.toLowerCase().startsWith(query)))
        .slice(0, MAX_SUGGESTIONS)
    : [];
  const showList = open && matches.length > 0;

  const pick = item => {
    onChange(item.value);
    setOpen(false);
    setActive(-1);
  };

  const handleKeyDown = event => {
    // Enter shows the results for what was typed; it only takes a suggestion picked with the arrow keys
    if (event.key === 'Enter') {
      event.preventDefault();
      if (showList && active >= 0) pick(matches[active]);
      else { setOpen(false); setActive(-1); }
      return;
    }
    if (!showList) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive(index => (index + 1) % matches.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(index => (index <= 0 ? matches.length - 1 : index - 1));
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div className={`relative ${className}`}>
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-500"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
      </svg>
      <input
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        autoComplete="off"
        role={suggestions.length ? 'combobox' : undefined}
        aria-expanded={suggestions.length ? showList : undefined}
        onChange={event => { onChange(event.target.value); setOpen(true); setActive(-1); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={handleKeyDown}
        className="w-full rounded-xl border border-slate-700 bg-slate-900 py-2.5 pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-brand/50"
      />
      {showList && (
        <ul role="listbox" className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-72 overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 py-1 shadow-xl">
          {matches.map((item, index) => (
            <li
              key={`${item.value}-${item.label}-${index}`}
              role="option"
              aria-selected={index === active}
              // mousedown runs before the input loses focus, so the pick is not lost
              onMouseDown={event => { event.preventDefault(); pick(item); }}
              onMouseEnter={() => setActive(index)}
              className={`flex cursor-pointer items-center justify-between gap-3 px-4 py-2 text-sm ${index === active ? 'bg-slate-800 text-white' : 'text-slate-300'}`}
            >
              <span className="truncate">{item.label}</span>
              {item.hint && <span className="shrink-0 text-[11px] text-slate-500">{item.hint}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
