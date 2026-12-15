// The AI tutor: Google Gemini through Firebase AI Logic (Gemini Developer API, free tier).
//
// Inside Claude, the course asks window.claude.use('sample') for a helper with a json(prompt)
// method, and uses it to grade free answers (writing, speaking, role-plays, tests) and homework.
// Those grades and their mistake tags feed the course's mistake log, which is what the warm-ups,
// revisions and review days are built from. This module gives the course the same json(prompt)
// call, answered by Gemini, so the course code stays unchanged.
//
// Protecting the free quota:
//   - each learner gets at most VITE_AI_DAILY_LIMIT checks a day (default 150), counted per browser;
//   - when a model is busy (HTTP 429) or retired (404), the next model in VITE_GEMINI_MODELS is tried;
//   - any failure returns an error the course understands, so it falls back to its built-in checker.
// For stronger protection against other sites using your project's quota, turn on App Check (docs/SETUP.md).
import { app } from './config.js';

const env = import.meta.env;
const MODELS = (env.VITE_GEMINI_MODELS || 'gemini-3.5-flash-lite,gemini-3.1-flash-lite')
  .split(',').map((s) => s.trim()).filter(Boolean);
const DAILY_LIMIT = Number(env.VITE_AI_DAILY_LIMIT) > 0 ? Number(env.VITE_AI_DAILY_LIMIT) : 150;
const TIMEOUT_MS = 30000;

export const aiTutorEnabled = !!app && env.VITE_AI_TUTOR !== 'off' && MODELS.length > 0;

// Error codes the course already knows: 'capability_disabled' switches the tutor off for this
// visit (built-in checks from then on); 'rate_limited' uses the built-in check once and says so.
const fail = (code, cause) => Object.assign(new Error(`AI tutor: ${code}`), { code, cause });

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Per-learner daily budget, kept in this browser. */
function makeBudget(uid) {
  const key = `dk.ai.${uid}`;
  const read = () => {
    try {
      const v = JSON.parse(localStorage.getItem(key) || 'null');
      return v && v.day === today() ? v : { day: today(), n: 0 };
    } catch { return { day: today(), n: 0 }; }
  };
  return {
    left: () => DAILY_LIMIT - read().n,
    spend() {
      const v = read(); v.n += 1;
      try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode: no cap */ }
    },
  };
}

/** Pulls the JSON value out of a model reply (tolerates ```json fences and stray text). */
export function parseJsonReply(text) {
  let t = String(text || '').trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  try { return JSON.parse(t); } catch { /* fall through */ }
  const start = t.search(/[[{]/);
  const end = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
  if (start >= 0 && end > start) return JSON.parse(t.slice(start, end + 1));
  throw fail('bad_reply');
}

function statusOf(e) {
  return (e && e.customErrorData && e.customErrorData.status) || 0;
}

export function createTutor(uid) {
  const budget = makeBudget(uid);
  let sdk = null, ai = null;
  const models = new Map();

  async function model(name, json) {
    if (!sdk) {
      sdk = await import('firebase/ai');
      ai = sdk.getAI(app, { backend: new sdk.GoogleAIBackend() });
    }
    const key = name + (json ? ':json' : ':text');
    if (!models.has(key)) {
      models.set(key, sdk.getGenerativeModel(ai, {
        model: name,
        generationConfig: Object.assign({ temperature: 0.2, maxOutputTokens: 2048 }, json ? { responseMimeType: 'application/json' } : {}),
      }, { timeout: TIMEOUT_MS }));
    }
    return models.get(key);
  }

  async function generate(prompt, json) {
    if (budget.left() <= 0) throw fail('rate_limited');
    budget.spend();
    let last = null;
    for (const name of MODELS) {
      try {
        const m = await model(name, json);
        const res = await m.generateContent(String(prompt));
        return res.response.text();
      } catch (e) {
        last = e;
        const code = e && e.code, status = statusOf(e);
        // AI Logic not switched on in the Firebase console, or the API key may not call it.
        if (code === 'api-not-enabled' || status === 403 || status === 401) throw fail('capability_disabled', e);
        // Busy, retired or temporarily failing model: try the next one.
        if (status === 429 || status === 404 || status >= 500 || code === 'fetch-error') continue;
        throw fail('error', e);
      }
    }
    const status = statusOf(last);
    if (status === 404) throw fail('capability_disabled', last);
    throw fail(status === 429 ? 'rate_limited' : 'error', last);
  }

  return {
    async json(prompt) {
      const text = await generate(prompt, true);
      return parseJsonReply(text);
    },
    async text(prompt) {
      return generate(prompt, false);
    },
  };
}
