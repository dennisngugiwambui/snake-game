import { UPDATED } from '../../lib/terms.mjs';
import { businessName } from '../../lib/gateways.mjs';
import PdfView from '../PdfView';

export const metadata = { title: 'Terms and conditions | Snake Arena', alternates: { canonical: '/terms' } };
export const dynamic = 'force-dynamic'; // the business name can change in the dashboard at any time

export default async function Terms() {
  const company = await businessName();
  return (
    <div className="doc">
      <header className="doc-bar"><div><a className="doc-brand" href="/"><img src="/icon.svg" alt="" width="30" height="30" />{company}</a><a href="/">Back to the game</a></div></header>
      <main className="doc-body">
        <h1>Terms and Conditions</h1>
        <div className="doc-meta"><span>Last updated: {UPDATED}</span></div>
        <PdfView company={company} />
      </main>
    </div>
  );
}
