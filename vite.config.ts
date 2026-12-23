import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    base: '/',
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'prompt',
        injectRegister: false,
        includeAssets: [
          'apple-touch-icon.png',
          'logo.svg',
          'logo-192x192.png',
          'logo-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'LiViA Editor™',
          short_name: 'LiViA',
          description: 'LiViA Editor - Offline-Ready Vim Text & Code Editor',
          theme_color: '#111827',
          background_color: '#111827',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          launch_handler: {
            client_mode: ['navigate-new', 'auto'],
          },
          file_handlers: [
            {
              action: '/',
              accept: {
                'text/markdown': ['.md', '.markdown', '.mkd'],
                'text/plain': ['.txt', '.text', '.log', '.cfg', '.conf', '.ini', '.env', '.lvarc', '.csv'],
                'text/x-tex': ['.tex', '.latex'],
                'text/html': ['.html', '.htm'],
                'text/css': ['.css'],
                'text/javascript': ['.js', '.mjs', '.cjs', '.jsx'],
                'application/typescript': ['.ts', '.tsx'],
                'application/json': ['.json'],
                'application/xml': ['.xml'],
                'image/svg+xml': ['.svg'],
                'text/x-python': ['.py'],
                'text/x-shellscript': ['.sh', '.bash', '.zsh'],
                'text/x-csrc': ['.c', '.h'],
                'text/x-c++src': ['.cpp', '.hpp', '.cc', '.cxx'],
                'text/x-java': ['.java'],
                'text/x-kotlin': ['.kt', '.kts'],
                'text/x-rust': ['.rs'],
                'text/x-go': ['.go'],
                'application/sql': ['.sql'],
                'text/x-lilypond': ['.ly'],
                'text/yaml': ['.yml', '.yaml'],
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
              },
            },
          ],
          icons: [
            {
              src: '/logo-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/logo-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,txt}'],
          globIgnores: ['**/assets/aistudio/**'],
          maximumFileSizeToCacheInBytes: 10000000,
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//, /^\/privacy/, /^\/log-error/],
          runtimeCaching: [
            {
              urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
              handler: 'NetworkOnly',
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: { overlay: false },
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
