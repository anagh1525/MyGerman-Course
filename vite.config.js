import { defineConfig, loadEnv } from 'vite';
import { resolve } from 'node:path';

// Serves api/*.js (Vercel functions in production) from the dev and preview servers too, so
// `npm run dev`, `npm run preview` and the end-to-end test work the same way locally.
function localApi(env) {
  const routes = { '/api/course-app': './api/course-app.js', '/api/course-audio': './api/course-audio.js', '/api/course-audio-kerstin': './api/course-audio-kerstin.js' };
  const mount = (server) => {
    server.middlewares.use(async (req, res, next) => {
      const path = (req.url || '').split('?')[0];
      if (!routes[path]) return next();
      try {
        const mod = await import(/* @vite-ignore */ new URL(routes[path], import.meta.url).href);
        await mod.default(req, res);
      } catch (e) {
        console.error(e);
        res.statusCode = 500; res.end('api error');
      }
    });
  };
  // The API reads these from process.env (as on Vercel).
  for (const k of ['VITE_FIREBASE_PROJECT_ID', 'FIREBASE_PROJECT_ID']) if (env[k] && !process.env[k]) process.env[k] = env[k];
  if (env.VITE_USE_EMULATORS === 'true') {
    process.env.DK_USE_EMULATORS = 'true';
    process.env.FIRESTORE_EMULATOR_HOST ||= `${env.VITE_EMULATOR_HOST || '127.0.0.1'}:8080`;
  }
  return { name: 'local-api', configureServer: mount, configurePreviewServer: mount };
}

// Clean addresses, as on Vercel (vercel.json: cleanUrls, the /a1/* and /a2/* rewrites and the /course redirects), so links work
// the same in `npm run dev` and `npm run preview`.
function cleanUrls() {
  const pages = { '/overview': '/overview.html', '/dashboard': '/dashboard.html', '/a1': '/a1.html', '/a2': '/a2.html' };
  const mount = (server) => {
    server.middlewares.use((req, res, next) => {
      const [path, query] = (req.url || '').split(/\?(.*)/s);
      // Old A1 addresses (/course, /course/plan …) moved to /a1, as in vercel.json's redirects.
      const old = /^\/course(\.html)?(\/(plan|grammar|progress|how))?\/?$/.exec(path);
      if (old) { res.statusCode = 308; res.setHeader('Location', '/a1' + (old[2] || '') + (query ? '?' + query : '')); return res.end(); }
      const tab = /^\/(a1|a2)\/(plan|grammar|progress|how)\/?$/.exec(path);
      const to = pages[path.replace(/\/$/, '')] || (tab ? pages['/' + tab[1]] : null);
      if (to) req.url = to + (query ? '?' + query : '');
      next();
    });
  };
  return { name: 'clean-urls', configureServer: mount, configurePreviewServer: mount };
}

// Five pages: sign-in (/), course overview (public), dashboard and the course (A1 and A2).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [cleanUrls(), localApi({ ...env, ...process.env })],
    build: {
      target: 'es2020',
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        input: {
          index: resolve(import.meta.dirname, 'index.html'),
          overview: resolve(import.meta.dirname, 'overview.html'),
          dashboard: resolve(import.meta.dirname, 'dashboard.html'),
          a1: resolve(import.meta.dirname, 'a1.html'),
          a2: resolve(import.meta.dirname, 'a2.html'),
        },
      },
    },
  };
});
