import { termsPdf } from '../../../lib/terms-pdf.mjs';
import { businessName } from '../../../lib/gateways.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const name = await businessName();
  const file = `${name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'Terms'}-Terms.pdf`;
  // inline: the browser opens it in its PDF viewer, where it can be saved.
  return new Response(await termsPdf(name), { headers: { 'Content-Type': 'application/pdf', 'X-Robots-Tag': 'noindex', 'Content-Disposition': `inline; filename="${file}"` } });
}
