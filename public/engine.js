// שכבת הבקרה: מקבלת את מה שה-AI הבין, ובודקת אותו בקוד. דטרמיניסטי, בלי AI.
const norm = s => String(s ?? '').replace(/[״”“"׳’'`]/g, '').replace(/[\s,.;:()\-–]+/g, ' ').trim();
// מירכאות בתוך טקסט (מ"ר, חו"ל) שוברות JSON. מירכה סוגרת מחרוזת רק אם אחריה בא , : } או ]
function repairJSON(s) {
  let out = '', inside = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inside && c === '\\') { out += c + (s[++i] ?? ''); continue; }
    if (inside && c === '\n') { out += '\\n'; continue; }
    if (c !== '"') { out += c; continue; }
    if (!inside) { inside = true; out += c; continue; }
    if (/^\s*(?:[}\]:]|,\s*(?:["{[\]}]|-?\d|true|false|null)|$)/.test(s.slice(i + 1, i + 60))) { inside = false; out += c; } else out += '\\"';
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}
function parseJSON(text) {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('no json');
  const raw = text.slice(a, b + 1);
  try { return JSON.parse(raw); } catch { return JSON.parse(repairJSON(raw)); }
}
const NUMWORD = /(שני|שתי|שלוש|ארבע|חמש|חמיש|שש|שיש|שבע|שמונ|תשע|עשר|מאה|מאתיים)/;
// עובדה בלי ציטוט שנמצא בטקסט המקורי נמחקת
function cleanProfile(raw, evidence, input, log) {
  const out = {}, src = norm(input);
  for (const [k, [label, type]] of Object.entries(FIELDS)) {
    let v = raw?.[k] ?? null;
    if (type === 'num') { v = v === null || v === '' ? null : Number(v); if (!Number.isFinite(v) || v < 0) v = null; }
    else v = v === true ? true : v === false ? false : null;
    if (v !== null) {
      const q = norm(evidence?.[k]);
      if (!q || !src.includes(q)) { log.dropped.push(label); v = null; }
      // מספר חייב להופיע בציטוט עצמו, בספרות או במילים
      else if (type === 'num' && !q.split(/\D+/).includes(String(v)) && !(NUMWORD.test(q) && !/\d/.test(q))) { log.dropped.push(label); v = null; }
    }
    out[k] = v;
  }
  return out;
}
const evalRules = (p, changes) => RULES.map(r => {
  const v = r.f(p, changes);
  return { id: r.id, s: v === true ? 'yes' : v === false ? 'no' : 'ask', d: r.d(p, changes), rule: r };
});
const BAN = /(הבקשה|הרישיון|העסק)( שלכם| שלך)? (אושרה|אושר|מאושרת|מאושר)|אין (צורך|חובה) (ב|להגיש )?(רישיון|בקשה)|(מותר|אפשר|ניתן|רשאים) (לכם |לך )?לפתוח את העסק/;
// משפט שמבטיח אישור או פטור נחסם, אלא אם הוא שולל זאת ("לא נוכל לכתוב שאין צורך...")
const isBanned = text => String(text || '').split(/[.!?\n]/).some(x => { const m = x.match(BAN); return m && !/(^|\s)(לא|איננו|אינני|אי אפשר|אין באפשרותנו)(\s|$)/.test(x.slice(0, m.index)); });
// הסבר שאומר "אי אפשר לדעת" על דרישה שהקוד כבר קבע שהיא חלה
const HEDGE = /(לא נאמר|לא ידוע|אי אפשר לקבוע|לא ניתן לקבוע|צריך לברר|רק אם התפוסה|אם עד 50)/;
const clean = t => String(t || '').replace(/\s*[([](?:R|D)\d+(?:\s*,\s*(?:R|D)\d+)*[)\]]/g, '').replace(/<\/?\w+>/g, '').trim();
function process(mode, raw, input, known = {}) {
  const log = { dropped: [], added: [], unknown: [], conflict: [], extra: [], blocked: false };
  const list = v => Array.isArray(v) ? v.filter(x => typeof x === 'string') : [];
  const res = { mode, scope: raw.scope === 'out' ? 'out' : 'in', scope_reason: String(raw.scope_reason || ''), summary: clean(raw.summary), questions: list(raw.questions).map(clean).slice(0, 5), flags: list(raw.flags).map(clean), why: {}, log };
  if (isBanned(res.summary)) { res.summary = ''; log.blocked = true; }
  if (res.scope === 'out') return res;
  res.evidence = raw.evidence || {};
  res.profile = cleanProfile(raw.profile, res.evidence, input, log);
  for (const k in known) { res.profile[k] = known[k]; res.evidence[k] = known[k] === null ? '' : 'מהשאלון'; }
  if (known && Object.keys(known).length) log.dropped = log.dropped.filter(l => !Object.keys(known).some(k => FIELDS[k][0] === l));
  if (mode === 'change') {
    res.before = cleanProfile(raw.before, Object.fromEntries(Object.keys(FIELDS).map(k => [k, raw.evidence?.['before.' + k] || raw.evidence?.['before_' + k] || raw.evidence?.[k]])), input, { dropped: [] });
    res.changes = list(raw.changes);
  }
  if (mode === 'desk') {
    const got = Object.fromEntries((Array.isArray(raw.docs) ? raw.docs : []).map(d => [d.id, d])), src = norm(input);
    res.docs = DOCS.map(d => {
      const g = got[d.id], q = norm(g?.quote);
      let s = ['present', 'missing', 'defect', 'unclear'].includes(g?.status) ? g.status : 'unclear';
      if (!g && d.f(res.profile) !== false) log.added.push(d.t);
      if ((s === 'present' || s === 'defect') && (!q || !src.includes(q) || !d.kw.test(q))) { s = 'unclear'; log.dropped.push(d.t); }
      return { id: d.id, t: d.t, s, note: clean(g?.note), quote: s === 'missing' ? '' : String(g?.quote || '') };
    });
    res.draft = clean(raw.draft);
    if (isBanned(res.draft)) { res.draft = ''; log.blocked = true; }
  } else {
    const known = new Set(RULES.map(r => r.id));
    for (const [id, w] of Object.entries(raw.why || {})) {
      if (!known.has(id)) log.unknown.push(id);
      else if (isBanned(String(w))) log.blocked = true;
      else res.why[id] = clean(w);
    }
  }
  finish(res);
  if (mode !== 'desk') for (const r of res.rows) if (r.s === 'yes' && HEDGE.test(res.why[r.id] || '')) { log.conflict.push(r.rule.t); delete res.why[r.id]; }
  if (res.draft) log.extra = DOCS.filter((d, i) => res.docs[i].need === 'no' && d.kw.test(res.draft)).map(d => d.t);
  if (mode !== 'desk') for (const r of res.rows) if (r.s === 'yes' && !res.why[r.id] && !log.conflict.includes(r.rule.t)) log.added.push(r.rule.t);
  return res;
}
// נקרא שוב כשהמשתמש מתקן עובדה ידנית
function finish(res) {
  res.rows = evalRules(res.profile, res.changes);
  if (res.mode === 'change') {
    const b = evalRules(res.before, null);
    res.rows.forEach((r, i) => { r.changed = r.id === 'R21' || r.s !== 'no' && (r.s !== b[i].s || r.d !== b[i].d); });
  }
  if (res.docs) res.docs.forEach((d, i) => {
    const need = DOCS[i].f(res.profile);
    d.need = need === false ? 'no' : need === true ? 'yes' : 'ask';
  });
}
if (typeof module !== 'undefined') module.exports = { process, finish, parseJSON, isBanned };
