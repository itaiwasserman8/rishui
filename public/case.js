// תיק: פנייה שנשמרת לאורך זמן. כאן הכללים של התיק, כולם בקוד. ה-AI לא משנה מצב של תיק, לא מאשר מכתב ולא מעביר הלאה.
const DOCSTAT = { present: 'צורף', missing: 'חסר', defect: 'לא תקין', unclear: 'לא ברור' };
const CASESTATE = { check: 'מחכה לאישור שלך', wait: 'מחכה למבקש', ready: 'מוכן להעברה', moved: 'הועבר לבדיקה מקצועית' };
const snap = res => Object.fromEntries(res.docs.map(d => [d.id, d.need === 'no' ? 'no' : d.s]));
const factText = (k, v) => v === null || v === undefined ? 'לא נאמר' : v === true ? 'כן' : v === false ? 'לא' : k === 'area_m2' ? `${v} מ״ר` : String(v);
// "השטח הנכון הוא 78 מ״ר ולא 60 מ״ר": המספר שאחרי "ולא" ירד, ולכן זו לא סתירה
function statedArea(input) {
  const no = [...String(input).matchAll(/(?:ולא|במקום|לא)\s+(?:ה?שטח\s+)?(?:ב-?|של\s+)?(\d+(?:\.\d+)?)/g)].map(m => Number(m[1]));
  return areasIn(input).filter(a => !no.includes(a));
}
// מחבר השלמה לתיק. מסמך שהגיע מחליף את הקודם, ומסמך שלא הוזכר נשאר כמו שהיה
function mergeRound(prev, next) {
  const was = snap(prev), facts = [], cur = prev;
  for (const k in FIELDS) {
    let v = next.profile[k];
    if (k === 'area_m2' && next.areas) { const a = statedArea(next.text); v = a.length === 1 ? a[0] : null; if (a.length > 1) { if (cur.profile.area_m2 !== null) facts.push(['area_m2', cur.profile.area_m2, null]); cur.areas = a; cur.profile.area_m2 = null; cur.evidence.area_m2 = ''; } }
    if (v === null || v === undefined) continue;
    if (cur.profile[k] !== v) facts.push([k, cur.profile[k], v]);
    cur.profile[k] = v; cur.evidence[k] = next.evidence[k] || (k === 'area_m2' ? `${v} מ״ר` : ''); if (cur.manual) delete cur.manual[k];
    if (k === 'area_m2') delete cur.areas;
  }
  if (cur.manual && !Object.keys(cur.manual).length) delete cur.manual;
  const got = [], seen = [];
  cur.docs.forEach((d, i) => {
    const n = next.docs[i].base, known = d.base.s !== 'missing';
    if (next.docs[i].asked && !n.file) return void seen.push(d.t); // רק שאלו עליו: המצב נשמר
    if (n.s === 'missing') { if (!known && n.quote) d.base = { ...n, text: next.text }; return; }
    if (n.s === 'unclear' && !n.file && known) return void seen.push(d.t); // הוזכר בלי לומר שצורף: המצב הקודם נשמר, והעובדת מקבלת הערה
    d.base = { ...n, text: next.text }; delete d.hand; got.push(d.id);
  });
  if (next.files) { const types = next.files.map(f => f.type).filter(Boolean); cur.files = [...(cur.files || []).filter(f => f.type && !types.includes(f.type)), ...next.files]; }
  Object.assign(cur, { flags: next.flags, log: next.log, edited: false, staleDraft: false, rounds: (cur.rounds || 1) + 1 });
  const name = next.letter?.match(/^שלום ([^,]+),/)?.[1] || cur.letter?.match(/^שלום ([^,]+),/)?.[1];
  cur.letter = `שלום${name ? ' ' + name : ''},\nתודה על ההשלמה.\n[רשימה]\nבברכה,\nאגף רישוי עסקים`;
  finish(cur);
  // מה השתנה, גם לרעה: שטח חדש יכול להפוך תצהיר תקין ללא מספיק
  const now = snap(cur), docs = cur.docs.filter(d => was[d.id] !== now[d.id]).map(d => ({ id: d.id, t: d.t, from: was[d.id], to: now[d.id], got: got.includes(d.id) }));
  cur.diff = { docs, facts: facts.map(([k, a, b]) => `${FIELDS[k][0]}: ${factText(k, a)} ← ${factText(k, b)}`), again: cur.docs.filter(d => got.includes(d.id) && was[d.id] === now[d.id]).map(d => d.t), seen };
  return cur;
}
const diffLines = d => !d ? [] : [...d.docs.map(x => x.from === 'no' ? `${x.t}: נדרש עכשיו, ${DOCSTAT[x.to]}` : x.to === 'no' ? `${x.t}: כבר לא נדרש` : `${x.t}: ${DOCSTAT[x.from]} ← ${DOCSTAT[x.to]}`), ...d.facts, ...d.again.map(t => `${t}: התקבל שוב, המצב לא השתנה`), ...(d.seen || []).map(t => `${t}: הוזכר בהודעה, והמצב נשמר. כדאי לקרוא`)];
const openDocs = res => res.docs.filter(d => d.need !== 'no' && d.s !== 'present');
// אילו דברים עוצרים את התיק. רשימה ריקה: אפשר להעביר
function blockers(c) {
  const res = c.res, out = [];
  for (const d of res.docs) {
    if (d.need === 'yes' && d.s !== 'present') out.push(`${d.t}: ${DOCSTAT[d.s]}`);
    if (d.need === 'ask') out.push(`${d.t}: ${d.id === 'D6' ? 'לא ידוע אם העסק הוא חברה' : 'לא ידוע אם נדרש, כי חסר נתון'}`);
  }
  if (conflictAreas(res)) out.push('נאמרו שטחים שונים');
  for (const m of res.mismatch || []) out.push(`פער בין ${m.file} לפנייה: ${m.inFile} מול ${m.inMail} ${m.label}`);
  if (!c.sent || c.sent.text !== res.draft) out.push('המכתב האחרון עוד לא אושר');
  return out;
}
const caseState = c => c.moved ? 'moved' : !c.sent || c.sent.text !== c.res.draft ? 'check' : blockers(c).length ? 'wait' : 'ready';
const caseName = (input, letter) => String(input).match(/["״“]([^"״”\n]{2,28})["״”](?!ר|צ)/)?.[1] || letter?.match(/^שלום ([^,]+),/)?.[1] || String(input).match(/ברחוב\s+((?:[א-ת׳״]+\s?){1,3}?)(?=\s*(?:\d|,|\.|בתל))/)?.[1]?.trim().replace(/^/, 'רחוב ') || 'פנייה בלי שם';
const stamp = (c, t, more = {}) => c.log.push({ at: Date.now(), t, ...more });
const newCase = (id, input, res) => { const c = { id, at: Date.now(), name: caseName(input, res.letter), input, res, log: [], sent: null, moved: false }; stamp(c, 'התקבלה פנייה', { text: input, files: (res.files || []).map(f => f.name), flags: res.flags.length }); return c; };
function addRound(c, input, next) {
  mergeRound(c.res, next); c.moved = false; c.res.saved = next.saved;
  stamp(c, 'התקבלה השלמה', { text: input, files: (next.files || []).map(f => f.name), list: diffLines(c.res.diff), flags: next.flags.length });
}
// שורה קבועה בסוף כל מכתב. היא לא חלק מהטקסט שעורכים, ולכן אי אפשר למחוק אותה
const FOOT = 'מכתב זה אינו אישור או רישיון.';
const fullLetter = t => `${String(t).trimEnd()}\n\n${FOOT}`;
// אישור מכתב: רק עובדת, רק אחרי שסימנה שקראה, ולעולם לא מכתב שמאשר רישיון
function approveLetter(c, read) {
  if (!read) return 'צריך לסמן שקראת את המכתב.';
  if (!String(c.res.draft).trim()) return 'המכתב ריק.';
  const ban = banned(c.res.draft); if (ban) return `המכתב כולל ניסוח שמאשר, פוטר או מבטיח מועד: ״${ban}״. מהמסך הזה אי אפשר לשלוח אישור כזה.`;
  if (c.sent?.text === c.res.draft) return 'המכתב הזה כבר אושר.';
  c.sent = { at: Date.now(), text: c.res.draft }; stamp(c, 'עובדת אישרה מכתב', { letter: fullLetter(c.res.draft) });
  return '';
}
function moveOn(c) {
  if (c.moved) return ['התיק כבר הועבר'];
  const b = blockers(c);
  if (b.length) stamp(c, 'ניסיון העברה נעצר', { list: b }); else { c.moved = true; stamp(c, 'עובדת העבירה את התיק לבדיקה מקצועית'); }
  return b;
}
// העובדת ראתה את המסמך עצמו, והיא קובעת. ההחלטה נרשמת בתיק
function setDoc(c, id, s) {
  const d = c.res.docs.find(x => x.id === id); if (!d || !DOCSTAT[s] || d.s === s) return;
  const from = d.s; d.hand = s; c.moved = false; if (c.res.edited) c.res.staleDraft = true;
  finish(c.res); stamp(c, 'עובדת שינתה מצב מסמך', { list: [`${d.t}: ${DOCSTAT[from]} ← ${DOCSTAT[s]}`] });
}
if (typeof module !== 'undefined') module.exports = { mergeRound, blockers, caseState };
