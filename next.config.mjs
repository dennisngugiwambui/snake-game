const headers = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'same-origin' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
];
export default { serverExternalPackages: ['pdfkit'], poweredByHeader: false, devIndicators: false, allowedDevOrigins: ['127.0.0.1'], async headers() { return [{ source: '/:path*', headers }]; } };
