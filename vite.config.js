import { defineConfig, loadEnv } from 'vite';
import { resolve } from 'node:path';
import { shellHtml } from './src/lib/shell.js';
import { routeHtml } from './src/lib/levels.js';

// The site header (src/lib/shell.js) goes into each page at <!--SHELL page="..."-->, the same
// markup the course pages get from the course build.
function siteShell() {
  return {
    name: 'site-shell',
    transformIndexHtml: (html) => html
      .replace(/<!--SHELL page="(\w+)"-->/g, (_, page) => shellHtml({ page }))
      .replace('<!--ROUTE-->', () => routeHtml()),
  };
}

// Serves api/*.js (Vercel functions in production) from the dev and preview servers too, so
// `npm run dev`, `npm run preview` and the end-to-end test work the same way locally.
function localApi(env) {
  const routes = { '/api/course-app': './api/course-app.js', '/api/course-audio': './api/course-audio.js' };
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

// Clean addresses, as on Vercel (vercel.json: cleanUrls and the /course/* rewrite), so links work
// the same in `npm run dev` and `npm run preview`.
function cleanUrls() {
  const pages = { '/overview': '/overview.html', '/dashboard': '/dashboard.html', '/course': '/course.html', '/a2': '/a2.html' };
  const mount = (server) => {
    server.middlewares.use((req, res, next) => {
      const [path, query] = (req.url || '').split(/\?(.*)/s);
      const tab = /^\/(course|a2)\/(plan|grammar|progress|how)\/?$/.exec(path);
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
    plugins: [siteShell(), cleanUrls(), localApi({ ...env, ...process.env })],
    build: {
      target: 'es2020',
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        input: {
          index: resolve(import.meta.dirname, 'index.html'),
          overview: resolve(import.meta.dirname, 'overview.html'),
          dashboard: resolve(import.meta.dirname, 'dashboard.html'),
          course: resolve(import.meta.dirname, 'course.html'),
          a2: resolve(import.meta.dirname, 'a2.html'),
        },
      },
    },
  };
});
