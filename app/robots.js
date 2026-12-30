// /api stays open: a search engine runs the page, and the page asks it who is signed in.
export default function robots() {
  return { rules: { userAgent: '*', allow: '/' }, sitemap: 'https://snakearena.co.ke/sitemap.xml' };
}
