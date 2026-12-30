// The terms as a real PDF: two justified columns, numbered like a contract.
import PDFDocument from 'pdfkit';
import { OPERATOR, UPDATED, sections } from './terms.mjs';

const INK = '#14171c', DEEP = '#0b3d2e', GREEN = '#22c58b', GREY = '#666d7a';
const GAP = 22, NUMBER = 24, BOTTOM = 54;

export function termsPdf(company) {
  const MARGIN = 40;
  const doc = new PDFDocument({ size: 'A4', margin: 0, bufferPages: true, info: { Title: `${company} - Terms and Conditions`, Author: company }, displayTitle: true });
  const chunks = [], done = new Promise((resolve, reject) => { doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); });
  const { width, height } = doc.page, full = width - MARGIN * 2, column = (full - GAP) / 2;

  // Title block
  doc.rect(0, 0, width, 8).fill(GREEN);
  doc.font('Helvetica-Bold').fontSize(19).fillColor(DEEP).text(company, MARGIN, 32, { width: full, align: 'center' });
  doc.fontSize(12).fillColor(INK).text('General Terms and Conditions', { width: full, align: 'center' });
  doc.font('Helvetica').fontSize(8.5).fillColor(GREY).text(`Last updated ${UPDATED}`, MARGIN, doc.y + 4, { width: full, align: 'center' });
  const rule = (y) => doc.moveTo(MARGIN, y).lineTo(width - MARGIN, y).lineWidth(1.2).strokeColor(DEEP).stroke();
  rule(doc.y + 10);

  let top = doc.y + 22, y = top, col = 0;
  const x = () => MARGIN + col * (column + GAP);
  /** Moves to the next column, or page, when `need` points do not fit in this one. */
  const room = (need) => {
    if (y + need <= height - BOTTOM) return;
    if (col === 0) col = 1;
    else { doc.addPage(); col = 0; top = MARGIN; }
    y = top;
  };
  const clause = { width: column - NUMBER, align: 'justify', lineGap: 1.1 };
  const measure = (text) => doc.font('Helvetica').fontSize(8.6).heightOfString(text, clause);

  sections(company).forEach(([title, points], i) => {
    room(20 + measure(points[0])); // a heading is never left alone at the foot of a column
    doc.font('Helvetica-Bold').fontSize(9.4).fillColor(DEEP);
    doc.text(`${i + 1}.`, x(), y, { lineBreak: false });
    doc.text(title, x() + NUMBER, y, { width: column - NUMBER });
    y = doc.y + 3;
    points.forEach((point, j) => {
      const h = measure(point);
      room(h);
      doc.font('Helvetica').fontSize(8.6).fillColor(INK);
      doc.text(`${i + 1}.${j + 1}`, x(), y, { lineBreak: false });
      doc.text(point, x() + NUMBER, y, clause);
      y += h + 2.6;
    });
    y += 3;
  });

  const contact = [['Registration No.', OPERATOR.registration], ['Registered office', OPERATOR.address], ['GRA licence No.', OPERATOR.licence]].filter(([, v]) => v);
  const note = [...contact.map(([k, v]) => `${k}: ${v}`), 'You agree to these terms by pressing “I agree” in the app. The date and time are recorded on your account.'].join('   ·   ');
  room(24);
  doc.font('Helvetica-Oblique').fontSize(8).fillColor(GREY).text(note, x(), y + 4, { width: column });

  // Footer on every page, once the number of pages is known.
  const { count } = doc.bufferedPageRange();
  for (let p = 0; p < count; p++) {
    doc.switchToPage(p);
    rule(height - 40);
    doc.font('Helvetica').fontSize(7.5).fillColor(GREY);
    doc.text(`${company}  ·  Terms and Conditions`, MARGIN, height - 30, { lineBreak: false });
    doc.text(`Page ${p + 1} of ${count}`, MARGIN, height - 30, { width: full, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}
