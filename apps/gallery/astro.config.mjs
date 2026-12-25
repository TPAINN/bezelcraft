import { fileURLToPath } from 'node:url';
import { defineConfig, fontProviders } from 'astro/config';

const source = (p) => fileURLToPath(new URL(`../../packages/${p}`, import.meta.url));

// Set SITE_URL and BASE_PATH when deploying, for example to a project page.

export default defineConfig({
  site: process.env.SITE_URL,
  base: process.env.BASE_PATH ?? '/',
  trailingSlash: 'always',
  devToolbar: { enabled: false },
  build: { inlineStylesheets: 'auto' },
  fonts: [
    {
      provider: fontProviders.local(),
      name: 'Archivo',
      cssVariable: '--font-text',
      fallbacks: ['Arial', 'sans-serif'],
      options: { variants: [{ src: ['./src/assets/fonts/archivo.woff2'], weight: '400 700', style: 'normal', stretch: '100% 112%' }] },
    },
    {
      provider: fontProviders.local(),
      name: 'Martian Mono',
      cssVariable: '--font-mono',
      fallbacks: ['Consolas', 'monospace'],
      options: { variants: [{ src: ['./src/assets/fonts/martian-mono.woff2'], weight: 400, style: 'normal' }] },
    },
  ],
  vite: {
    // Build against the package sources, so the site needs no separate compile step.
    resolve: {
      alias: [
        { find: /^bezelcraft-live\/stage$/, replacement: source('live/src/stage.ts') },
        { find: /^bezelcraft$/, replacement: source('bezelcraft/src/index.ts') },
      ],
    },
    ssr: { external: ['sharp', 'gltf-validator', 'opentype.js', 'zod'] },
  },
});
