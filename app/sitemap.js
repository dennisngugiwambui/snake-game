export default function sitemap() {
  return ['/', '/terms'].map((path) => ({ url: `https://snakearena.co.ke${path}` }));
}
