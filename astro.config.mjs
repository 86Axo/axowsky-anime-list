import { defineConfig } from 'astro/config';

// Static output. The API lives in /functions (Cloudflare Pages Functions), not in Astro.
export default defineConfig({
  site: 'https://axo86.pages.dev',
  output: 'static',
  trailingSlash: 'ignore',
  // The stylesheet goes into the page itself: one request fewer before the first paint.
  build: { inlineStylesheets: 'always' },
  devToolbar: { enabled: false },
});
