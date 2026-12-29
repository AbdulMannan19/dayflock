// The page a coded widget runs in: its own HTML plus a small kit, sealed off from the app and the internet.
import fs from 'node:fs';

const read = (file) => fs.readFileSync(new URL(file, import.meta.url));
const FONT = read('../../node_modules/@fontsource-variable/albert-sans/files/albert-sans-latin-wght-normal.woff2').toString('base64');
const HEAD = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${read('../ui/widget-kit.css')}</style><script>${read('../ui/widget-kit.js')}</script>`;
// Errors are reported with line numbers that match the widget's own html.
const OFFSET = HEAD.split('\n').length;

const RULES = ["default-src 'none'", "script-src 'unsafe-inline'", "style-src 'unsafe-inline'", 'img-src data: blob:', 'media-src data: blob:',
  'font-src data:', "connect-src 'none'", "form-action 'none'", "base-uri 'none'", 'sandbox allow-scripts'].join('; ');

export const widgetPage = (widget) => (widget
  ? new Response(`${HEAD.replace('__FONT__', FONT).replace('__OFFSET__', OFFSET)}</head><body>\n${widget.html}</body></html>`,
    { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': RULES, 'cache-control': 'no-store' } })
  : new Response('Not found', { status: 404 }));
