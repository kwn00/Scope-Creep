import { defineConfig, type Plugin } from 'vite';

/**
 * Link-preview crawlers (X, Slack, KakaoTalk…) want absolute og:image / twitter:image URLs.
 * The site origin comes from SITE_URL, or Vercel's production domain at build time; without either
 * the relative path is kept (fine for local builds).
 */
function absoluteSocialImages(): Plugin {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
  const host = env.SITE_URL || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : '');
  const origin = host.replace(/\/+$/, '');
  return {
    name: 'scope-creep:absolute-social-images',
    transformIndexHtml(html) {
      if (!origin) return html;
      return html
        .replace(/(<meta\s+(?:property|name)="(?:og:image|twitter:image)"\s+content=")\/(?!\/)/g, `$1${origin}/`)
        .replace('</head>', `  <meta property="og:url" content="${origin}/" />\n    <link rel="canonical" href="${origin}/" />\n  </head>`);
    },
  };
}

export default defineConfig({
  plugins: [absoluteSocialImages()],
  build: {
    target: 'es2022',
    // Rapier inlines its WASM (~2.9 MB base64); it gets its own long-cacheable chunk below.
    chunkSizeWarningLimit: 4500,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'rapier', test: /[\\/]node_modules[\\/]@dimforge[\\/]/, priority: 20 },
            { name: 'three', test: /[\\/]node_modules[\\/]three[\\/]/, priority: 10 },
          ],
        },
      },
    },
  },
  server: { host: true },
});
