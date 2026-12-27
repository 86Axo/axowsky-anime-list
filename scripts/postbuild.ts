/**
 * Runs after `astro build`. Writes dist/_headers (Cloudflare Pages) with security
 * headers and a Content-Security-Policy. My own inline script (src/layouts/Layout.astro) is
 * allowed by hash, so the policy never needs 'unsafe-inline' for scripts. Any other script found
 * in a built page did not come from the sources: the build stops.
 *
 * Also gives the list data an address that changes with its content (see below).
 */
import { createHash } from 'node:crypto';
import { copyFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { inlineScripts, ownInlineScripts } from './lib/inline-scripts';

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

const own = ownInlineScripts(readFileSync(resolve('src/layouts/Layout.astro'), 'utf8').replace(/\r\n/g, '\n'));
if (own.length === 0) throw new Error('postbuild: the inline script of src/layouts/Layout.astro was not found');
for (const file of htmlFiles(dist)) {
  const foreign = inlineScripts(readFileSync(file, 'utf8')).find((code) => !own.includes(code));
  if (foreign !== undefined) {
    throw new Error(`postbuild: a script that is not from src/layouts/Layout.astro is in ${relative(dist, file)}: ${foreign.trim().slice(0, 120)}`);
  }
}
const hashes = own.map((code) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`);

const csp = [
  "default-src 'self'",
  `script-src 'self' ${hashes.join(' ')}`,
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
console.log(`postbuild: wrote dist/_headers (${hashes.length} inline script hash${hashes.length === 1 ? '' : 'es'})`);
