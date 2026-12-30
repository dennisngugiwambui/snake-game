'use client';
import { useEffect, useRef, useState } from 'react';
import { Download, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { sections, UPDATED } from '../lib/terms.mjs';

/** The red page that says "this is a PDF". */
const PdfIcon = () => (
  <svg className="pdf-icon" width="26" height="32" viewBox="0 0 26 32" aria-hidden="true">
    <path d="M3 0h14l9 9v20a3 3 0 0 1-3 3H3a3 3 0 0 1-3-3V3a3 3 0 0 1 3-3z" fill="#e5484d" />
    <path d="M17 0l9 9h-6a3 3 0 0 1-3-3z" fill="#ffb3b5" />
    <text x="13" y="24" textAnchor="middle" fontSize="9" fontWeight="800" fill="#fff">PDF</text>
  </svg>
);

/** The terms as they look in the PDF, in a box that scrolls. Drawn from the text itself, so it shows at once on a slow connection. */
export default function PdfView({ company, className = '', onEnd }) {
  const [zoom, setZoom] = useState(1), box = useRef(null);
  // Tells the caller when the last line has been on screen, straight away if there is nothing to scroll.
  const check = () => { const b = box.current; if (b && b.scrollTop + b.clientHeight >= b.scrollHeight - 24) onEnd?.(); };
  useEffect(check, [zoom, onEnd]);
  return (
    <div className={`pdf-box ${className}`}>
      <div className="pdf-bar" role="toolbar" aria-label="Document">
        <PdfIcon />
        <span className="pdf-name"><b>Terms and Conditions.pdf</b><small>Updated {UPDATED}</small></span>
        <button type="button" title="Zoom out" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom(zoom - 0.25)}><ZoomOut size={18} /></button>
        <button type="button" title="Zoom in" aria-label="Zoom in" disabled={zoom >= 2} onClick={() => setZoom(zoom + 0.25)}><ZoomIn size={18} /></button>
        <a title="Download" aria-label="Download PDF" href="/terms/print" download="Terms-and-Conditions.pdf"><Download size={18} /></a>
        <a title="Open full screen" aria-label="Open PDF full screen" href="/terms/print" target="_blank" rel="noreferrer"><Maximize2 size={18} /></a>
      </div>
      <div className="pdf-view" tabIndex={0} ref={box} onScroll={check}>
        <article className="paper" style={{ fontSize: `${zoom * 13}px` }}>
          <header><h2>{company}</h2><p>General Terms and Conditions</p><small>Last updated {UPDATED}</small></header>
          <div className="paper-cols">
            {sections(company).map(([title, points], i) => (
              <section key={title}><h3><span>{i + 1}.</span>{title}</h3>
                {points.map((p, j) => <p key={p}><span>{i + 1}.{j + 1}</span>{p}</p>)}
              </section>))}
          </div>
          <footer>You agree to these terms by pressing “I agree” in the app. The date and time are recorded on your account.</footer>
        </article>
      </div>
    </div>
  );
}
