'use client';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';

const Toasts = createContext(() => {});
export const useToast = () => useContext(Toasts);
const ICONS = { success: CheckCircle2, error: AlertTriangle, info: Info };

export function ToastProvider({ children }) {
  const [list, setList] = useState([]), id = useRef(0);
  const drop = useCallback((key) => setList((l) => l.filter((t) => t.key !== key)), []);
  const toast = useCallback((title, type = 'success') => {
    const key = ++id.current;
    setList((l) => [...l.filter((t) => t.title !== title), { key, title, type }].slice(-3));
    setTimeout(() => drop(key), type === 'error' ? 7000 : 4000);
  }, [drop]);
  return (
    <Toasts.Provider value={toast}>
      {children}
      <div className="toasts" aria-live="polite" popover="manual" ref={(el) => { if (!el?.showPopover) return; if (el.matches(':popover-open')) el.hidePopover(); if (list.length) el.showPopover(); }}>
        {list.map((t) => { const Icon = ICONS[t.type]; return (
          <div key={t.key} className={`toast ${t.type}`} role={t.type === 'error' ? 'alert' : 'status'}>
            <Icon size={18} /><span>{t.title}</span><button aria-label="Dismiss" onClick={() => drop(t.key)}><X size={15} /></button>
          </div>); })}
      </div>
    </Toasts.Provider>
  );
}

/** Native dialog: focus is trapped and returned for us. A bottom sheet on phones. */
export function Modal({ title, subtitle, icon, onClose, children, side, wide, className = '' }) {
  const ref = useRef(null);
  useEffect(() => { const d = ref.current; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} className={side ? 'drawer' : `modal ${wide ? 'wide' : ''} ${className}`} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => e.target === ref.current && onClose()}>
      <div className="sheet">
        <header className="sheet-head">{icon && <span className="head-icon">{icon}</span>}<div className="grow"><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div><button className="icon-btn" aria-label="Close" onClick={onClose}><X size={18} /></button></header>
        {children}
      </div>
    </dialog>
  );
}

export const Spinner = ({ size = 18 }) => <span className="spinner" style={{ width: size, height: size }} aria-hidden="true" />;
/** Busy buttons stay focusable and say they are working. */
export function Button({ busy, children, className = '', ...props }) {
  return <button {...props} className={className} aria-busy={!!busy} onClick={busy ? (e) => e.preventDefault() : props.onClick}>{busy && <Spinner size={16} />}{children}</button>;
}
export const Empty = ({ icon: Icon, title, children }) => <div className="empty">{Icon && <Icon size={28} />}<b>{title}</b>{children && <p>{children}</p>}</div>;
export const Tag = ({ status }) => <span className={`tag ${status}`}>{{ demo: 'test', pending: 'pending', paid: 'paid', rejected: 'rejected', failed: 'failed' }[status] ?? status}</span>;
