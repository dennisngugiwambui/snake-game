'use client';
import { useCallback, useEffect, useState } from 'react';
import { FileText } from 'lucide-react';
import { sections, UPDATED } from '../lib/terms.mjs';
import PdfView from './PdfView';
import { Button, Modal } from './ui';

/** A page taking shape, shown for a moment while the document opens. */
const Preparing = () => (
  <div className="preparing" role="status">
    <div className="ghost" aria-hidden="true"><i /><b /><b /><hr />{[72, 66, 55, 96, 77, 55, 85, 60].map((w, n) => <s key={n} style={{ width: `${w}%` }} />)}</div>
    <h3>Preparing the terms and conditions…</h3>
    <ul><li>Reading the terms</li><li>Laying out the document</li><li>Opening the PDF</li></ul>
  </div>
);

/** The document with the button that records agreement. It unlocks once the end has been reached. */
export function TermsModal({ company, busy, onAgree, onClose, closeLabel = 'Not now' }) {
  const [ready, setReady] = useState(false), [read, setRead] = useState(false);
  useEffect(() => { const t = setTimeout(() => setReady(true), 900); return () => clearTimeout(t); }, []);
  const end = useCallback(() => setRead(true), []);
  return (
    <Modal title="Terms and conditions" subtitle={`${sections(company).length} sections · Updated ${UPDATED}`} icon={<FileText size={20} />} onClose={onClose} wide className="doc-modal">
      {ready ? <PdfView company={company} className="in-modal" onEnd={end} /> : <Preparing />}
      <div className="agree-bar">
        <p>{read ? 'By pressing “I agree” you accept these terms.' : 'Read to the end of the document to agree.'}</p>
        <button type="button" className="btn" onClick={onClose}>{closeLabel}</button>
        <Button type="button" busy={busy} className="btn primary" disabled={!read} onClick={onAgree}>I agree</Button>
      </div>
    </Modal>
  );
}
