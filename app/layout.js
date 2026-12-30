import localFont from 'next/font/local';
import Script from 'next/script';
import './globals.css';
import { ToastProvider } from './ui';
// Self-hosted (latin, SIL OFL) so the dev server and builds never fetch from Google Fonts.
const font = localFont({ src: './fonts/plus-jakarta-sans-latin.woff2', weight: '200 800', variable: '--font' });
const name = 'Snake Arena', title = 'Snake Arena | Online Snake Game in Kenya with M-Pesa';
const description = 'Play Snake Arena, the online snake game in Kenya. Eat apples, grow your multiplier and cash out before the poison. M-Pesa deposits and withdrawals. 18+.';
// Tells search engines the site's name, and that "SnakeArena" is the same thing.
const site = 'https://snakearena.co.ke';
const jsonLd = { '@context': 'https://schema.org', '@graph': [
  { '@type': 'WebSite', name, alternateName: ['SnakeArena', 'Snake Arena Kenya'], url: `${site}/` },
  { '@type': 'Organization', name, url: `${site}/`, logo: `${site}/apple-icon.png` },
  { '@type': 'VideoGame', name, url: `${site}/`, description, genre: 'Snake game', gamePlatform: 'Web browser', applicationCategory: 'Game', inLanguage: 'en-KE', contentRating: '18+' },
] };
// Link previews (WhatsApp and others) need full addresses; the image is app/opengraph-image.png.
export const metadata = {
  metadataBase: new URL(site), title, description, applicationName: name,
  alternates: { canonical: '/' },
  // The code Google Search Console gives to prove the site is yours. Read at build time.
  verification: { google: process.env.GOOGLE_SITE_VERIFICATION },
  openGraph: { title, description, siteName: name, url: '/', type: 'website', locale: 'en_KE' },
  twitter: { card: 'summary_large_image', title, description },
};
export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#0b0f1a' };
// Development only: some browser extensions stamp their own attributes on the page before React loads,
// which Next reports as an error and shows as a badge. This removes them as they appear.
const UNSTAMP = `(() => {
  const stamped = /^(bis_|__processed_)/;
  const clean = (el) => el.getAttributeNames().forEach((a) => stamped.test(a) && el.removeAttribute(a));
  document.querySelectorAll('*').forEach(clean);
  new MutationObserver((list) => list.forEach((m) => clean(m.target))).observe(document.documentElement, { subtree: true, attributes: true });
})()`;
export default function Layout({ children }) {
  return <html lang="en" className={font.variable}><body><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} /><ToastProvider>{children}</ToastProvider>{process.env.NODE_ENV === 'development' && <Script id="unstamp" strategy="beforeInteractive">{UNSTAMP}</Script>}</body></html>;
}
