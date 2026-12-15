export const webFiles = [
  'index.html', 'app.js', 'styles.css', 'sw.js', 'manifest.webmanifest', 'management.html', 'management.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
];
export const webHeaders = {
  'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache', 'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
};
