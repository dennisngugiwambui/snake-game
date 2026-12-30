'use client';
import { X } from 'lucide-react';
import { Modal } from './ui';

/** One promotion, as a pop-up in the middle or a card in the corner. `src` is its picture, if it has one. */
export default function Promo({ promo: p, src, onAct, onClose }) {
  const picture = src && <img className="promo-pic" src={src} alt="" />;
  const action = p.action !== 'none' && <button className="btn primary lg" onClick={onAct}>{p.button}</button>;
  if (p.style === 'toast') return (
    <aside className="promo-toast" role="status" aria-label="Promotion">
      <button className="icon-btn promo-x" aria-label="Close" onClick={onClose}><X size={16} /></button>
      {picture}<b>{p.title}</b>{p.body && <p>{p.body}</p>}{action}
    </aside>
  );
  return (
    <Modal title={p.title} onClose={onClose}>
      {picture}{p.body && <p className="promo-text">{p.body}</p>}{action}
    </Modal>
  );
}
