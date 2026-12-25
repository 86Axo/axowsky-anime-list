/**
 * Runs after `astro build`. Writes dist/_headers (Cloudflare Pages) with security
 * headers and a Content-Security-Policy. Inline scripts are allowed by hash, so
 * the policy never needs 'unsafe-inline' for scripts.
 *
 * Also gives the list data an address that changes with its content (see below).
 */
import { createHash } from 'node:crypto';
import { copyFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const dist = resolve('dist');

function htmlFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? htmlFiles(join(dir, e.name)) : e.name.endsWith('.html') ? [join(dir, e.name)] : [],
  );
}

// The home page asks for its list data by a name made from the content: after a deploy the new page
// can never be paired with the old list a browser still had, and an unchanged list is not loaded
// again. /data.json stays for the admin panel, the tools and as a second address for the page.
const dataHash = createHash('sha256').update(readFileSync(join(dist, 'data.json'))).digest('hex').slice(0, 10);
const dataPath = `/_astro/data.${dataHash}.json`;
copyFileSync(join(dist, 'data.json'), join(dist, dataPath));
const home = join(dist, 'index.html');
const homeHtml = readFileSync(home, 'utf8');
if (!homeHtml.includes('href="/data.json"')) throw new Error('postbuild: the home page does not preload /data.json');
writeFileSync(home, homeHtml.replace('href="/data.json"', `href="${dataPath}"`));

const hashes = new Set<string>();
for (const file of htmlFiles(dist)) {
  const html = readFileSync(file, 'utf8');
  for (const m of html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (/type="application\/(ld\+)?json"/.test(m[1]!)) continue;
    hashes.add(`'sha256-${createHash('sha256').update(m[2]!).digest('base64')}'`);
  }
}

const csp = [
  "default-src 'self'",
  `script-src 'self' ${[...hashes].join(' ')}`.trim(),
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://cdn.myanimelist.net https://s4.anilist.co",
  "font-src 'self'",
  // The admin panel asks AniList for an anime's cast and ani.zip for its episode names, straight from the browser.
  "connect-src 'self' https://graphql.anilist.co https://api.ani.zip",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
].join('; ');

const headers = `/*
  Content-Security-Policy: ${csp}
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  X-Frame-Options: DENY
  Permissions-Policy: camera=(), microphone=(), geolocation=()

/_astro/*
  Cache-Control: public, max-age=31536000, immutable

/data.json
  Cache-Control: public, max-age=0, must-revalidate

/admin/*
  X-Robots-Tag: noindex, nofollow
  Cache-Control: no-store
`;

writeFileSync(join(dist, '_headers'), headers);
console.log(`postbuild: wrote dist/_headers (${hashes.size} inline script hash${hashes.size === 1 ? '' : 'es'})`);
