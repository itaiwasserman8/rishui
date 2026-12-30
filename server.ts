// השרת: מגיש את המסכים ומדבר עם Gemini. המפתח נשאר כאן ולא מגיע לדפדפן.
// הדפדפן שולח רק את הטקסט של המשתמש. ההוראות ל-AI נבנות כאן, כך שאי אפשר להשתמש בקישור לצרכים אחרים.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { GoogleGenAI } from '@google/genai';

const PORT = 3000;
// לפי הסדר: המודל עם המכסה החינמית הגדולה קודם, והבאים אחריו לגיבוי כשהוא עמוס או לא עונה
const MODELS = (process.env.GEMINI_MODELS || 'gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-3.8-flash').split(',');
const TIMEOUT_MS = 30_000;
const PUBLIC = path.join(process.cwd(), 'public');

// אותם קבצים שרצים בדפדפן: בסיס הידע, הגדרת התפקיד והבקרה
const shared: any = vm.createContext({});
vm.runInContext(
  ['kb.js', 'prompt.js', 'engine.js'].map(f => fs.readFileSync(path.join(PUBLIC, f), 'utf8')).join('\n') +
  '\nthis.api = { buildPrompt, buildAsk, evalRules, FIELDS, parseJSON };', shared);
const { buildPrompt, buildAsk, evalRules, FIELDS, parseJSON } = shared.api;

const app = express();
app.set('trust proxy', 1);
app.use('/api/ai', express.json({ limit: '14mb' }));
const MAX_FILES = 6, MAX_FILE = 3_000_000, TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
// קבצים נשלחים ל-Gemini ולא נשמרים בשרת
function readFiles(b: any): { mimeType: string; data: string }[] | null {
  if (b?.files === undefined) return [];
  if (b.mode !== 'desk' || !Array.isArray(b.files) || b.files.length > MAX_FILES) return null;
  const ok = b.files.every((f: any) => TYPES.includes(f?.mime) && typeof f.data === 'string' && f.data.length < MAX_FILE * 1.4 && /^[A-Za-z0-9+/=]+$/.test(f.data));
  return ok ? b.files.map((f: any) => ({ mimeType: f.mime, data: f.data })) : null;
}

// הגנה על המכסה החינמית: עד 60 פניות בדקה לכל כתובת (כיתה שלמה יוצאת מאותה רשת)
const hits = new Map<string, number[]>();
const limited = (ip: string) => {
  const now = Date.now(), list = (hits.get(ip) || []).filter(t => now - t < 60_000);
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > 60;
};
const text = (v: unknown, max: number) => (typeof v === 'string' ? v : '').slice(0, max);

function toPrompt(b: any, fileCount: number): string | null {
  if (['open', 'change', 'desk'].includes(b?.mode)) {
    const input = text(b.input, 4000);
    return input.trim() ? buildPrompt(b.mode, input, fileCount, b.mode === 'desk' && b.follow === true) : null;
  }
  if (b?.mode === 'ask') {
    const q = text(b.q, 500); if (!q.trim()) return null;
    const p: any = {};
    for (const [k, [, type]] of Object.entries(FIELDS) as any) {
      const v = b.profile?.[k];
      p[k] = type === 'num' ? (Number.isFinite(v) ? v : null) : typeof v === 'boolean' ? v : null;
    }
    const changes = Array.isArray(b.changes) ? b.changes.map((c: unknown) => text(c, 20)) : null;
    const ctx = evalRules(p, changes).map((r: any) => `${r.id}: ${r.rule.t} (${r.s === 'yes' ? 'חל' : r.s === 'no' ? 'לא חל' : 'לבירור'}). ${r.d} ${r.rule.a}`).join('\n');
    const history = (Array.isArray(b.history) ? b.history : []).slice(-4).map((h: any) => ({ q: text(h?.q, 500), a: text(h?.a, 1200) }));
    return buildAsk(ctx, q, history);
  }
  return null;
}

app.post('/api/ai', async (req, res) => {
  if (limited(req.ip || '')) return void res.status(429).json({ code: 'rate_limited' });
  const files = readFiles(req.body), prompt = files && toPrompt(req.body, files.length);
  if (!prompt || !files) return void res.status(400).json({ code: 'bad_request' });
  if (!process.env.GEMINI_API_KEY) return void res.status(503).json({ code: 'no_key' });
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });
  // מודל שנכשל: עוברים מיד לבא. מודל איטי: אחרי כמה שניות מפעילים גם את הבא, והתשובה התקינה הראשונה מנצחת
  const parts = [{ text: prompt }, ...files.flatMap((f, i) => [{ text: `קובץ ${i + 1}:` }, { inlineData: f }])];
  const stops: AbortController[] = [], wait = files.length ? 14_000 : 9_000;
  let quota = 0, won = false;
  const call = async (model: string) => {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), TIMEOUT_MS); stops.push(stop);
    try {
      const out = await ai.models.generateContent({
        model, contents: [{ role: 'user', parts }],
        config: { abortSignal: stop.signal, ...(req.body.mode === 'ask' ? {} : { responseMimeType: 'application/json' }) }
      });
      const text = out.text || '', end = out.candidates?.[0]?.finishReason;
      // תשובה קטועה או לא תקינה לא יוצאת מכאן
      if (!text || (end && end !== 'STOP')) throw new Error(`incomplete answer (${end})`);
      if (req.body.mode !== 'ask') parseJSON(text);
      const u = out.usageMetadata;
      return { model, text, tokens: `${u?.promptTokenCount ?? 0}/${(u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0)}` };
    } catch (e: any) {
      if (!won) console.error('Gemini', model, stop.signal.aborted ? 'timeout' : e?.status || '', String(e?.message).slice(0, 160));
      if (e?.status === 429) quota++;
      return null;
    } finally { clearTimeout(timer); }
  };
  const best = await new Promise<{ model: string; text: string; tokens: string } | null>(done => {
    let next = 0, live = 0;
    // שני סבבים על כל המודלים, עם הפסקה קצרה ביניהם: עומס בגוגל נמשך לפעמים כמה שניות
    const plan = [...MODELS, ...MODELS];
    const start = () => {
      if (won || next >= plan.length || res.destroyed || (next >= MODELS.length && quota >= MODELS.length)) { if (!won && !live) done(null); return; }
      const mine = ++next; live++;
      const slow = setTimeout(() => { if (next === mine) start(); }, wait);
      call(plan[mine - 1]).then(r => {
        clearTimeout(slow); live--;
        if (won) return;
        if (r) { won = true; done(r); } else if (next === mine || !live) next === MODELS.length ? setTimeout(start, 2000) : start();
      });
    };
    start();
  });
  stops.forEach(s => s.abort());
  if (res.destroyed) return; // המשתמש עצר
  if (best) return void res.setHeader('X-Model', best.model).setHeader('X-Tokens', best.tokens).type('text/plain; charset=utf-8').send(best.text);
  res.status(quota >= MODELS.length ? 429 : 502).json({ code: quota >= MODELS.length ? 'rate_limited' : 'upstream' });
});
app.get('/api/health', (_req, res) => void res.json({ ok: true, models: MODELS, key: !!process.env.GEMINI_API_KEY }));
app.use(express.static(PUBLIC));
app.listen(PORT, '0.0.0.0', () => console.log(`רישוי בקליק: http://localhost:${PORT}`));
