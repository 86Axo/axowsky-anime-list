/**
 * The scripts written straight into a built page, read the way a browser reads it: what looks like
 * a script inside an attribute (a title in a description) or inside a text field is not one.
 */
const TAG = /<!--[\s\S]*?-->|<([a-z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;
/** Elements whose content is text up to their end tag. */
const RAW = new Set(['script', 'style', 'title', 'textarea']);

export function inlineScripts(html: string): string[] {
  const out: string[] = [];
  TAG.lastIndex = 0;
  for (let m = TAG.exec(html); m; m = TAG.exec(html)) {
    const name = m[1]?.toLowerCase();
    if (!name || !RAW.has(name)) continue;
    const from = TAG.lastIndex;
    const end = html.slice(from).search(new RegExp(`</${name}[\\s/>]`, 'i'));
    const to = end < 0 ? html.length : from + end;
    const attrs = m[2] ?? '';
    const code = !/\ssrc\s*=/i.test(attrs) && !/\stype\s*=\s*["']?application\/(ld\+)?json/i.test(attrs);
    if (name === 'script' && code) out.push(html.slice(from, to));
    TAG.lastIndex = to;
  }
  return out;
}

/** The inline scripts of my own sources: `<script is:inline>` in an .astro file. */
export const ownInlineScripts = (source: string): string[] => [...source.matchAll(/<script is:inline>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
