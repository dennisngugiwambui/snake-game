'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';

/** A dropdown that applies as soon as an option is picked. Options: [value, label, count?]. The first option is "no filter". */
export function Filter({ label, icon: Icon, value, options, onChange }) {
  const [open, setOpen] = useState(false), [at, setAt] = useState(0), [flip, setFlip] = useState(false);
  const box = useRef(null), button = useRef(null), list = useRef(null), id = useId();
  const current = Math.max(0, options.findIndex(([v]) => v === value));

  const show = () => { setAt(current); setFlip(button.current.getBoundingClientRect().left + 250 > innerWidth); setOpen(true); };
  const close = () => { setOpen(false); button.current.focus(); };
  const pick = (i) => { onChange(options[i][0]); close(); };
  useEffect(() => {
    if (!open) return;
    list.current.focus({ preventScroll: true });
    const outside = (e) => !box.current.contains(e.target) && setOpen(false);
    addEventListener('pointerdown', outside);
    return () => removeEventListener('pointerdown', outside);
  }, [open]);
  useEffect(() => { if (open) list.current.children[at]?.scrollIntoView({ block: 'nearest' }); }, [open, at]);

  const keys = (e) => {
    const last = options.length - 1;
    const move = { ArrowDown: Math.min(last, at + 1), ArrowUp: Math.max(0, at - 1), Home: 0, End: last }[e.key];
    const typed = e.key.length === 1 && e.key !== ' ' ? options.findIndex(([, l]) => l.toLowerCase().startsWith(e.key.toLowerCase())) : -1;
    if (move !== undefined) setAt(move);
    else if (typed >= 0) setAt(typed);
    else if (e.key === 'Enter' || e.key === ' ') pick(at);
    else if (e.key === 'Escape') close();
    else { if (e.key === 'Tab') setOpen(false); return; }
    e.preventDefault();
  };

  return (
    <div className="filter" ref={box}>
      <button ref={button} type="button" className={`filter-btn ${current ? 'set' : ''}`} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={() => (open ? close() : show())} onKeyDown={(e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); show(); } }}>
        {Icon && <Icon size={15} />}<span className="filter-label">{label}</span><b>{options[current]?.[1]}</b><ChevronDown size={15} className="chevron" />
      </button>
      {open && (
        <ul ref={list} id={id} role="listbox" tabIndex={-1} aria-label={label} aria-activedescendant={`${id}-${at}`} className={`filter-menu ${flip ? 'flip' : ''}`} onKeyDown={keys}>
          {options.map(([v, text, count], i) => (
            <li key={v} id={`${id}-${i}`} role="option" aria-selected={i === current} className={i === at ? 'at' : ''} onPointerMove={() => setAt(i)} onClick={() => pick(i)}>
              <Check size={15} className="tick" /><span>{text}</span>{count !== undefined && <em>{count}</em>}
            </li>))}
        </ul>
      )}
    </div>
  );
}

/** What the filters left, and a way back to everything. */
export function Results({ children, active, onClear }) {
  return <div className="results" role="status"><span>{children}</span>{active && <button type="button" className="btn link" onClick={onClear}><X size={14} /> Clear filters</button>}</div>;
}
