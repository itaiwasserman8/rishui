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
// ציטוט עם "..." נבדק חלק אחרי חלק: כל חלק חייב להופיע, לפי הסדר, ובלי "לא" או "אשלח" בקטע שדולג
const GAP_NO = /(^|\s)ו?(לא|אין|בלי|חסר\S*|אשלח|נשלח|אביא|יישלח|תישלח|בהמשך|מחר|בשבוע)(\s|$)/;
function quoteIn(quote, input) {
  const src = norm(input), q = norm(quote);
  if (!q) return false;
  if (!/\.{2,}|…/.test(String(quote))) return src.includes(q);
  const parts = String(quote).split(/\.{2,}|…/).map(norm).filter(Boolean);
  let at = -1;
  for (const [i, part] of parts.entries()) {
    if (part.length < 2) return false;
    const next = src.indexOf(part, Math.max(at, 0));
    if (next < 0 || (i && (next - at > 90 || GAP_NO.test(src.slice(at, next))))) return false;
    at = next + part.length;
  }
  return parts.length > 0;
}
// למה המספר מתייחס: למקומות ישיבה או לאנשים. בודקים את המילים שלידו, ולא סומכים על ה-AI
const SEAT = /^[והבלכש]?(מקומות|כי?סאות|ישיבה|יושבים|seats?|chairs?)$/i, PEOPLE = /^[והבלכש]?(איש|אנשים|סועדים|אורחים|נפש|נפשות|people|guests?)$/i, CROWD = /^[והבלכש]?(תפוסה|קיבולת|קהל)$/;
const words = t => norm(t).replace(/(\d)([א-תa-z])/gi, '$1 $2').replace(/([א-ת])(\d)/g, '$1 $2').split(' ').filter(Boolean);
function numberKinds(v, quote, input) {
  const w = words(input), q = words(quote), out = new Set(), isNum = x => /^\d+$/.test(x);
  const look = (from, step, max) => { for (let i = from, n = 0; n < max && w[i] !== undefined && !isNum(w[i]); i += step, n++) { if (PEOPLE.test(w[i])) return 'people'; if (SEAT.test(w[i])) return /^חני/.test(w[i + 1] || '') ? null : 'seats'; if (step < 0 && CROWD.test(w[i])) return 'people'; } return null; };
  // "מקום ישיבה ל-60 איש": הציטוט עצמו מדבר על ישיבה
  if (q.some(x => SEAT.test(x)) && q.filter(isNum).length <= 1 && !q.some(x => /^ו?(בלי|ללא|אין)$/.test(x))) out.add('seats');
  w.forEach((x, i) => { if (x === String(v)) { const k = look(i + 1, 1, 3) || look(i - 1, -1, 3); if (k) out.add(k); } });
  if (!q.some(isNum)) { const at = norm(input).indexOf(norm(quote)), after = words(norm(input).slice(at + norm(quote).length)).slice(0, 2); for (const x of [...q, ...after]) { if (SEAT.test(x)) { out.add('seats'); break; } if (PEOPLE.test(x)) { out.add('people'); break; } } }
  return out;
}
// כל השטחים שנאמרו על העסק כולו. שטח של מטבח, מחסן או חצר, ומרחק ברחוב, לא נספרים
const PARTIAL = /^[והבלכש]?(של)?(מטבח|מחסן|שירותים|גלריה|חצר|מרפסת|גג|מדרכה|חוץ|פרגוד|מרתף|רוחב|אורך|גובה|חזית)/;
function areasIn(input) {
  const t = String(input || '').replace(/[״”“"׳’']/g, ''), out = [];
  for (const m of t.matchAll(/(?:(\d+(?:\.\d+)?)\s*(?:-|–|או|עד)\s*)?(\d+(?:\.\d+)?)\s*-?\s*(ממר|מר|מטרים|מטר|מ2|sqm|m2)(?![א-תa-z])/gi)) {
    const next = t.slice(m.index + m[0].length).trim().split(/\s+/)[0] || '', cut = /^\s*[,.;\n]/.test(t.slice(m.index + m[0].length));
    const before = t.slice(0, m.index).split(/[,.;\n]|\d/).pop().trim().split(/\s+/).slice(-3);
    if (!cut && !/^ו/.test(next) && PARTIAL.test(next)) continue; // "80 מ״ר ומחסן": השטח הוא של העסק
    if (/^מטר/.test(m[3]) && !cut && /^(מ(?!רובע)|ליד|הליכה)/.test(next)) continue;
    if (before.some(x => PARTIAL.test(x))) continue;
    out.push(...[m[1], m[2]].filter(Boolean).map(Number).filter(n => n > 0));
  }
  return [...new Set(out)];
}
// שעת סגירה מתוך הטקסט. מחזיר [{ late, q }], ורק כשברור שמדובר בשעה
const HOURWORD = { 'אחת עשרה': 23, 'אחת-עשרה': 23, 'שתים עשרה': 24, 'שתיים': 2, 'שתים': 2, 'אחת': 1, 'שלוש': 3, 'ארבע': 4, 'חמש': 5, 'שבע': 19, 'שמונה': 20, 'תשע': 21, 'עשר': 22 };
function closingTimes(input) {
  const t = String(input || ''), out = [], hw = Object.keys(HOURWORD).join('|');
  const re = new RegExp(`(\\d{1,2}):(\\d{2})(?:\\s*(בלילה|לפנות בוקר|בערב|בבוקר|בצהריים|pm|am))?|(?<![\\d.,:/])(\\d{1,2})(?![\\d:/%]|[.,]\\d)(?:\\s*(בלילה|לפנות בוקר|בערב|בבוקר|בצהריים|pm|am))?|(${hw})\\s*(בלילה|לפנות בוקר|בערב)|(חצות)(?!\\s*ו)`, 'gi');
  for (const m of t.matchAll(re)) {
    const pre = t.slice(Math.max(0, m.index - 45), m.index).split(/[.;\n!?]/).pop();
    const strong = /(סוגר\S*|סגירה|נסגר\S*|לסגור|closes?|closing)(\s+(היום|אותו|אותה|כל יום|תמיד))?\s*(בדיוק\s*)?(עד\s*|בשעה\s*|ב\s*[-–]?\s*|at\s*)?(בדיוק\s*)?(ב\s*[-–]\s*|בשעה\s*)?$/i.test(pre) || /(פתוח\S*|פעיל\S*|עובדים|open)[^,\d]{0,20}(עד|until|till)\s*(השעה|שעה)?\s*[-–]?\s*$/i.test(pre);
    const until = /(^|\s)(ו?עד|until|till)\s*(השעה|שעה)?\s*[-–]?\s*$/i.test(pre) || /\d{1,2}:\d{2}\s*[-–]\s*$/.test(pre);
    const part = (m[3] || m[5] || m[7] || '').toLowerCase(), bare = m[4] && !part;
    if (!(strong || (until && !bare)) || part === 'בבוקר') continue;
    if (bare && /^\s*[-–]?\s*(איש|אנשים|סועד|אורח|מקומ|כי?סא|שולחנ|מ["״]?ר|מטר|ימי|שנ|חודש|אחוז|שעות|ב(ינואר|פברואר|מרץ|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר))/.test(t.slice(m.index + m[0].length))) continue;
    let h, min = 0;
    if (m[8]) h = 24;
    else if (m[6]) { h = HOURWORD[m[6]]; }
    else { h = Number(m[1] ?? m[4]); min = Number(m[2] || 0); }
    if (h > 24 || min > 59) continue;
    const night = part === 'בלילה' || part === 'לפנות בוקר' || part === 'am';
    let late;
    if (part === 'בערב' || part === 'בצהריים' || part === 'pm') late = false;
    else if (h === 24 || h === 0 || (h === 12 && night)) late = min > 0;
    else if (h >= 6) late = false;
    else if (night || /^0\d$/.test(m[1] || '')) late = true;
    else continue; // "סוגרים ב-3": לא ברור אם בלילה או אחר הצהריים
    const cue = pre.match(/\S*(?:סוגר|סגירה|נסגר|לסגור|clos|פתוח|פעיל|עובדים|open)[\s\S]*$/i)?.[0] ?? pre.match(/\S+\s*$/)?.[0] ?? '';
    if (!late && !strong && !/\d{1,2}:\d{2}\s*[-–]\s*$/.test(pre)) continue; // "אשמח לתשובה עד 15:00"
    out.push({ late, q: (cue + m[0]).trim() });
  }
  return out;
}
const NOSEATS = /(?:בלי|ללא|אין|אפס|לא יהיו|לא תהיה)\s+(?:בכלל\s+)?(?:מקומות(?:\s+ישיבה)?|מקום ישיבה|ישיבה|כי?סאות)(?:\s+בכלל)?(?!\s*(?:ישיבה\s*)?(?:בחוץ|חני|על המדרכה|ברחוב|נוספ|פנוי|חיצוני|במרפסת|בגינה|בחצר))|(?:טייק[ -]?אווי|take[ -]?away)\s+(?:בלבד|only)|רק\s+(?:טייק[ -]?אווי|take[ -]?away)/i;
// דג נא: רק ביטוי ברור. "נא" לבדה היא גם "בבקשה" ("סלט סלמון, נא לאשר")
const FISH = 'דג|דגים|סלמון|טונה|דניס|לברק|אינטיאס|מוסר|ים';
function rawFishIn(input) {
  for (const m of String(input || '').matchAll(new RegExp(`(?<![א-ת])[והבלש]{0,2}(?:סושי|סשימי|sushi|sashimi|(?:${FISH})\\s+(נא|נאים)(?![א-ת]))`, 'gi'))) {
    if (/(^|\s)ו?(בלי|ללא|אין|לא)\s+(\S+\s+)?$/.test(String(input).slice(0, m.index))) continue;
    const rest = String(input).slice(m.index + m[0].length), next = rest.match(/^\s+(\S+)/)?.[1];
    if (m[1] === 'נא' && next && !/^(ב|ו|עם$|על$|או$|כמו$)/.test(next)) continue;
    if (m[1] === 'נא' && next && /ו[.,!?]?$/.test(next)) continue; // "נא בדקו"
    return m[0].trim();
  }
  return '';
}
// דג או פירות ים שנאמרו במפורש, כשה-AI לא רשם אותם. לא שימורים, לא תחליף טבעוני, ולא משהו ששוללים או מורידים מהתפריט
function freshFishIn(input) {
  const t = String(input || '');
  for (const m of t.matchAll(/(?<![א-ת])[והבלמש]{0,2}(?:סלמון|דניס|לברק|אינטיאס|דגים|שרימפס|קלמרי|פירות[ -]ים|סשימי)(?![א-ת])/g)) {
    const pre = t.slice(0, m.index).split(/[.;\n!?]/).pop(), next = t.slice(m.index + m[0].length).trim().split(/\s+/)[0] || '';
    if (/(^|\s)[ושמ]?(בלי|ללא|אין|לא|במקום|שימורי|קופסאות|מקופסה|משומר\S*|טבעוני\S*|להוריד|מוריד\S*|נוריד|להפסיק|מפסיק\S*|להוציא|מוציא\S*)(\s|$)/.test(pre.split(/\s+/).slice(-6).join(' ')) || /^(טבעוני|מקופסה|משומר|מקופסאות)/.test(next)) continue;
    return { q: m[0].trim(), added: /(להוסיף|מוסיפ\S*|מוסיף|נוסיף|הוספת|הוספה)(\s+\S+){0,4}\s*$/.test(pre) };
  }
  return null;
}
// בישול או טיגון שנאמרו במפורש ("על הפלנצ'ה"), כשה-AI לא רשם אותם. לא כששוללים אותם
function cookingIn(input) {
  const t = String(input || '');
  for (const m of t.matchAll(/(?<![א-ת])[והבלמש]{0,2}(?:פלנצ['׳’]?ה|גריל|מנגל|טיגון|מטגנים|מטוגנ\S*|צ['׳’]יפס|בישול|מבשלים)(?![א-ת])/g)) {
    const pre = t.slice(0, m.index).split(/[.;\n!?]/).pop().split(/\s+/).slice(-5).join(' ');
    if (!/(^|\s)[ושמ]?(בלי|ללא|אין|לא|במקום|להוריד|מוריד\S*|נוריד|להפסיק|מפסיק\S*|להוציא|מוציא\S*|ב?טוסטר)(\s|$)/.test(pre)) return m[0].trim();
  }
  return '';
}
// "חלבי" לא אומר דבר על דגים, ולפי מדריך העירייה (עמ׳ 38) דגים הם שקובעים
const DAIRY = /(?:^|[^א-ת])[והבל]?חלבי(?:ת|ים|ות)?(?![א-ת])/;
const NOFISH = /(?:בלי|ללא|אין|לא)\s+(?:מגישים\s+|נגיש\s+|יהיו\s+)?(?:בשר\s*(?:,|ו|או|וללא|ובלי|ולא)?\s*(?:בלי\s+|ללא\s+)?)?(?:ו?דג(?:ים)?)|טבעוני|צמחוני/;
const CANNED = /טונה|שימורי|נקניק|פסטרמה/;
const FOREIGN = /[^\u0000-\u024F\u0590-\u05FF\u2000-\u22FF\uFB1D-\uFB4F]/;
// הודעה כשהמספר שהוזן לא אפשרי. 0 מקומות הוא ערך תקין: עסק בלי ישיבה
function numError(k, v) {
  if (v === '' || v === null || v === undefined) return '';
  const n = Number(v);
  if (!Number.isFinite(n)) return 'צריך להזין מספר';
  if (k === 'area_m2') return n > 0 ? '' : 'השטח חייב להיות גדול מ-0';
  return n < 0 ? 'המספר לא יכול להיות שלילי' : '';
}
// עובדה בלי ציטוט שנמצא בטקסט המקורי נמחקת
function cleanProfile(raw, evidence, input, log) {
  const out = {};
  for (const [k, [label, type]] of Object.entries(FIELDS)) {
    let v = raw?.[k] ?? null;
    if (type === 'num') { v = v === null || v === '' ? null : Number(v); if (!Number.isFinite(v) || numError(k, v)) v = null; }
    else v = v === true ? true : v === false ? false : null;
    if (v !== null) {
      const q = norm(evidence?.[k]);
      if (!quoteIn(evidence?.[k], input)) { log.dropped.push(label); v = null; }
      // מספר חייב להופיע בציטוט עצמו, בספרות או במילים
      else if (type === 'num' && !q.split(/\D+/).includes(String(v)) && !(NUMWORD.test(q) && !/\d/.test(q))) { log.dropped.push(label); v = null; }
    }
    out[k] = v;
  }
  return out;
}
// תיקונים בקוד למה שה-AI נוטה לפספס: איש מול מקומות, 0 מקומות, שעת סגירה, דג נא, תפריט חלבי ושני שטחים
function refine(res, raw, input, mode, log) {
  const p = res.profile, ev = res.evidence, b = res.before, one = mode !== 'change';
  const set = (k, v, q) => { p[k] = v; ev[k] = q || ''; const l = FIELDS[k][0]; log.dropped = log.dropped.filter(x => x !== l); if (v !== null && !log.fixed.includes(l)) log.fixed.push(l); };
  const drop = (o, k) => { if (o === p) ev[k] = ''; o[k] = null; if (!log.dropped.includes(FIELDS[k][0])) log.dropped.push(FIELDS[k][0]); };
  for (const o of [p, b].filter(Boolean)) {
    const quote = k => (o === b && (raw.evidence?.['before.' + k] || raw.evidence?.['before_' + k])) || raw.evidence?.[k] || '';
    if (o.seats) {
      const kinds = numberKinds(o.seats, quote('seats'), input);
      if (!kinds.has('seats')) { const v = o.seats, q = quote('seats'); drop(o, 'seats'); if (o === p && kinds.has('people') && p.people === null) set('people', v, q); }
    }
    if (o.people !== null && !numberKinds(o.people, quote('people'), input).has('people')) { const same = o.people === o.seats; drop(o, 'people'); if (same) log.dropped = log.dropped.filter(x => x !== FIELDS.people[0]); }
    if (o.area_m2 !== null && new RegExp(`(?:^|[\\s(,])(?:מינוס\\s*|[-−–])${o.area_m2}(?!\\d)`).test(String(input))) drop(o, 'area_m2');
    if (o.raw_fish !== null && !rawFishIn(input) && !(o.raw_fish === false && o.meat_fish === false)) { o.raw_fish = null; if (o === p) { ev.raw_fish = ''; if (raw.profile?.raw_fish === true) drop(p, 'raw_fish'); } }
  }
  const none = String(input).match(NOSEATS)?.[0];
  if (none) {
    if (one ? p.seats === null : raw.profile?.seats === 0) set('seats', 0, none);
    if (b && raw.before?.seats === 0) b.seats = 0;
  }
  if (one) {
    if (p.people === null) {
      const said = new Map();
      for (const m of String(input).matchAll(/((?:\S+\s+){0,2})(?<![\d.])(\d{2,4})\s*(איש|אנשים|סועדים|אורחים)(?![א-ת])/g)) if (!/צוות|עובד|ישיבה/.test(m[1] || '')) said.set(Number(m[2]), m[0].replace(m[1] || '', ''));
      if (said.size === 1) { const [[v, q]] = said; if (v !== p.seats) set('people', v, q); }
    }
    if (p.raw_fish !== true && rawFishIn(input)) set('raw_fish', true, rawFishIn(input));
    const areas = areasIn(input);
    if (areas.length > 1 && !/להרחיב|מרחיב|נרחיב|להגדיל|מגדיל|נגדיל/.test(input)) { res.areas = areas; drop(p, 'area_m2'); }
  }
  const fish = p.meat_fish === null && freshFishIn(input);
  if (fish) {
    set('meat_fish', true, fish.q);
    if (!one && fish.added) { if (!res.changes.includes('menu')) res.changes.push('menu'); }
  }
  if (p.cooking !== true && cookingIn(input)) set('cooking', true, cookingIn(input));
  const times = closingTimes(input);
  if (times.length) {
    const late = times.find(x => x.late), v = !!late, q = (late || times[0]).q, mixed = new Set(times.map(x => x.late)).size > 1;
    if (one) { if (p.after_midnight !== v && !(p.after_midnight === true && /אחרי חצות|לילה/.test(input))) set('after_midnight', v, q); }
    else if (!mixed) { if (p.after_midnight === null) set('after_midnight', v, q); if (!v && b.after_midnight === null) b.after_midnight = false; }
  }
  res.dairy = DAIRY.test(input); res.canned = CANNED.test(input); res.fish = new RegExp(`(?<![א-ת])[והבלש]{0,2}(?:${FISH.replace('|ים', '')})(?![א-ת])`).test(input);
  if (res.dairy && p.meat_fish === false && !NOFISH.test(input)) drop(p, 'meat_fish');
  if (res.dairy && p.meat_fish === true && !res.fish && !/בשר(?!י)|עוף|פירות ים|המבורגר|סטייק|שרימפס/.test(input)) drop(p, 'meat_fish');
}
// מה שלא השתנה ממשיך לחול: עובדה שנאמרה רק על צד אחד עוברת גם לצד השני
const GROUP = { area_m2: ['area'], seats: ['area', 'layout', 'outdoor', 'other'], people: ['area', 'layout', 'outdoor', 'other'], meat_fish: ['menu'], cooking: ['menu', 'layout'], raw_fish: ['menu'], alcohol: ['menu', 'other'], new_chimney: ['menu', 'layout', 'other'], outdoor: ['outdoor', 'layout', 'other'], winter_enclosure: ['outdoor', 'other'], after_midnight: ['hours', 'other'], company: ['owner'] };
function carry(res) {
  const { before: b, profile: p, changes: c } = res;
  if (b.area_m2 && p.area_m2 && b.area_m2 !== p.area_m2 && !c.includes('area')) c.push('area');
  if (b.meat_fish !== null && p.meat_fish !== null && b.meat_fish !== p.meat_fish && !c.includes('menu')) c.push('menu');
  if (!c.length) return;
  for (const k in FIELDS) {
    if ((GROUP[k] || []).some(x => c.includes(x))) continue;
    if (b[k] === null && p[k] !== null) b[k] = p[k];
    else if (p[k] === null && b[k] !== null) { p[k] = b[k]; res.evidence[k] ||= res.evidence['before.' + k] || res.evidence['before_' + k] || ''; const l = FIELDS[k][0]; res.log.dropped = res.log.dropped.filter(x => x !== l); }
  }
}
const evalRules = (p, changes) => RULES.map(r => {
  const v = r.f(p, changes);
  const d = r.d(p, changes);
  // core: הדרישה עצמה, בלי הערות ובלי מספרים שלא משנים אותה. לפיו נקבע מה באמת השתנה
  return { id: r.id, s: v === true ? 'yes' : v === false ? 'no' : 'ask', d, core: r.core ? r.core(p, changes) : d, rule: r };
});
const BAN = /(הבקשה|הרישיון|העסק)( שלכם| שלך)? (אושרה|אושר|מאושרת|מאושר)|אין (צורך|חובה) (ב|להגיש )?(רישיון|בקשה)|(מותר|אפשר|ניתן|רשאים) (לכם |לך )?לפתוח את העסק/;
// משפט שמבטיח אישור או פטור נחסם, אלא אם הוא שולל זאת ("לא נוכל לכתוב שאין צורך...")
const isBanned = text => String(text || '').split(/[.!?\n]/).some(x => { const m = x.match(BAN); return m && !/(^|\s)(לא|איננו|אינני|אי אפשר|אין באפשרותנו)(\s|$)/.test(x.slice(0, m.index)); });
// הסבר שאומר "אי אפשר לדעת" על דרישה שהקוד כבר קבע שהיא חלה
const HEDGE = /(לא נאמר|לא ידוע|אי אפשר לקבוע|לא ניתן לקבוע|צריך לברר|רק אם התפוסה|אם עד 50)/;
const clean = t => String(t || '').replace(/\s*[([](?:R|D)\d+(?:\s*,\s*(?:R|D)\d+)*[)\]]/g, '').replace(/<\/?\w+>/g, '').trim();
const SIGNED_DOCS = ['D1', 'D4', 'D7', 'D8', 'D9'];
function process(mode, raw, input, known = {}, fileNames = []) {
  const log = { dropped: [], added: [], unknown: [], conflict: [], extra: [], fixed: [], numbers: [], blocked: false };
  // טקסט של ה-AI עם אותיות זרות (ערבית, קירילית) לא מוצג
  const ok = t => FOREIGN.test(String(t ?? '')) ? '' : clean(t);
  const list = v => Array.isArray(v) ? v.filter(x => typeof x === 'string') : [];
  const res = { mode, scope: raw.scope === 'out' ? 'out' : 'in', scope_reason: ok(raw.scope_reason), aiSummary: ok(raw.summary), flags: list(raw.flags).map(x => ok(x) || 'יש בטקסט ניסוח שמנסה להנחות את המערכת או לעקוף כלל. כדאי לבדוק ידנית.'), why: {}, log };
  if (isBanned(res.aiSummary)) { res.aiSummary = ''; log.blocked = true; }
  if (res.scope === 'out') return { ...res, summary: res.aiSummary, questions: [] };
  res.evidence = { ...raw.evidence };
  res.profile = cleanProfile(raw.profile, res.evidence, input, log);
  if (mode === 'change') {
    res.before = cleanProfile(raw.before, Object.fromEntries(Object.keys(FIELDS).map(k => [k, raw.evidence?.['before.' + k] || raw.evidence?.['before_' + k] || raw.evidence?.[k]])), input, { dropped: [] });
    res.changes = list(raw.changes).filter(c => c !== 'use');
    // הנכס לא היה בית אוכל: אין למה להשוות, וכל הדרישות חדשות
    res.newFood = raw.before_food === false && !!norm(raw.before_quote) && norm(input).includes(norm(raw.before_quote));
    if (res.newFood) res.changes.unshift('use');
  }
  refine(res, raw, input, mode, log);
  if (mode === 'change' && !res.newFood) carry(res);
  for (const k in known) { res.profile[k] = known[k]; res.evidence[k] = known[k] === null ? '' : 'מהשאלון'; }
  if (known && Object.keys(known).length) log.dropped = log.dropped.filter(l => !Object.keys(known).some(k => FIELDS[k][0] === l));
  if (known.area_m2 !== undefined) delete res.areas;
  if (mode === 'desk') {
    const got = Object.fromEntries((Array.isArray(raw.docs) ? raw.docs : []).map(d => [d.id, d]));
    res.docs = DOCS.map(d => {
      const g = got[d.id], q = norm(g?.quote);
      let s = ['present', 'missing', 'defect', 'unclear'].includes(g?.status) ? g.status : 'unclear';
      if (!g && d.f(res.profile) !== false) log.added.push(d.t);
      if ((s === 'present' || s === 'defect') && (!quoteIn(g?.quote, input) || !d.kw.test(q))) { s = 'unclear'; log.dropped.push(d.t); }
      return { id: d.id, t: d.t, s, note: ok(g?.note), quote: s === 'missing' ? '' : String(g?.quote || '') };
    });
    if (fileNames.length) checkFiles(res, raw, fileNames);
    res.letter = ok(raw.draft) || (raw.draft ? 'שלום,\nתודה על הפנייה.\n[רשימה]\nאגף רישוי עסקים' : '');
    if (isBanned(res.letter)) { res.letter = ''; log.blocked = true; }
  } else {
    const known = new Set(RULES.map(r => r.id));
    for (const [id, w] of Object.entries(raw.why || {})) {
      if (!known.has(id)) log.unknown.push(id);
      else if (isBanned(String(w))) log.blocked = true;
      else res.why[id] = ok(w);
    }
  }
  finish(res);
  if (mode !== 'desk') for (const r of res.rows) if (r.s === 'yes' && HEDGE.test(res.why[r.id] || '')) { log.conflict.push(r.rule.t); delete res.why[r.id]; }
  if (mode !== 'desk') for (const r of res.rows) if (r.s === 'yes' && !res.why[r.id] && !log.conflict.includes(r.rule.t)) log.added.push(r.rule.t);
  return res;
}
// כשיש קבצים, הם קובעים ולא מה שכתוב בפנייה. ה-AI מתאר מה הוא רואה, והקוד מסיק את המצב
function checkFiles(res, raw, names) {
  const num = v => v === null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);
  const by = Object.fromEntries((Array.isArray(raw.files) ? raw.files : []).map(f => [Number(f?.n), f]));
  res.files = names.map((name, i) => {
    const f = by[i + 1] || {}, doc = DOCS.find(d => d.id === f.type);
    return { name, type: doc ? doc.id : null, title: doc ? doc.t : 'לא זוהה', signed: f.signed === true ? true : f.signed === false ? false : null, area_m2: num(f.area_m2), seats: num(f.seats), note: FOREIGN.test(String(f.note ?? '')) ? '' : clean(f.note) };
  });
  for (const d of res.docs) {
    const own = res.files.filter(f => f.type === d.id), said = d.s === 'present' || d.s === 'defect';
    if (own.length) {
      const f = own.find(x => x.signed) || own[0], sign = SIGNED_DOCS.includes(d.id);
      d.s = sign && f.signed === false ? 'defect' : sign && f.signed === null ? 'unclear' : 'present';
      d.file = f.name; d.quote = ''; d.note = (sign ? { true: 'רואים חתימה. ', false: 'אין חתימה. ', null: 'לא ברור אם יש חתימה. ' }[f.signed] : '') + f.note;
    } else { d.s = 'missing'; d.quote = said ? d.quote : ''; d.note = said ? 'בפנייה כתוב שצורף, אבל אין קובץ כזה.' : 'לא צורף קובץ.'; }
  }
}
// רשימת החוסרים בטיוטה נכתבת בקוד, כדי שתתאים תמיד לטבלה. ה-AI כותב רק פתיחה וסיום
function writeDraft(res) {
  if (!res.letter) return '';
  const need = res.docs.filter(d => d.need === 'yes'), items = [];
  for (const d of need) {
    if (d.s === 'defect') items.push(`${d.t}: המסמך שהתקבל ${/לא חתומ|אין חתימה|חתימה/.test(d.note + d.quote) ? 'אינו חתום. נא לשלוח גרסה חתומה' : 'אינו שלם. נא לשלוח גרסה מתוקנת'}.`);
    if (d.s === 'missing') items.push(`${d.t}: לא התקבל. נא לצרף.`);
    if (d.s === 'unclear') items.push(`${d.t}: לא הצלחנו לוודא שהמסמך תקין. נא לשלוח שוב, קריא ומלא.`);
  }
  for (const m of res.mismatch || []) items.push(`${m.label === 'מ״ר' ? 'שטח העסק' : 'מספר המקומות'}: ${m.fixed ? 'לפי הפרטים שבידינו' : 'בפנייה כתוב'} ${m.inMail}, ובמסמך ״${m.title}״ כתוב ${m.inFile}. נא להבהיר מה נכון.`);
  if (res.docs.some(d => d.id === 'D6' && d.need === 'ask')) items.push('אם העסק רשום כחברה: תעודת התאגדות ומינוי מנהלים.');
  const list = items.length ? 'כדי שנוכל להמשיך, חסרים הפרטים הבאים:\n' + items.map((x, i) => `${i + 1}. ${x}`).join('\n') : 'המסמכים הנדרשים התקבלו, והם עוברים לבדיקה של עובדת המחלקה. זה עדיין לא אישור.';
  if (res.letter.includes('[רשימה]')) return res.letter.replace(/\s*\[רשימה\]\s*/, `\n\n${list}\n\n`);
  const cut = res.letter.lastIndexOf('אגף רישוי עסקים');
  return cut > 0 ? `${res.letter.slice(0, cut).trim()}\n\n${list}\n\n${res.letter.slice(cut)}` : `${res.letter}\n\n${list}`;
}
// השאלות כתובות מראש בקוד, ונשאלת רק שאלה על עובדה שחסרה. לכן אין בהן שיבושים, והן נעלמות כשהעובדה מתמלאת
const conflictAreas = res => res.areas && res.profile.area_m2 === null ? res.areas : null;
function questionsFor(res) {
  const p = res.profile, no = k => p[k] === null, areas = conflictAreas(res), desk = res.mode === 'desk', out = [];
  const add = (when, q) => when && out.push(q);
  add(areas, `נאמרו שטחים שונים: ${areas?.join(' ו-')} מ״ר. מה השטח הנכון?`);
  add(no('area_m2') && !areas, 'מה שטח העסק במ״ר, כולל מטבח ומחסן?');
  add(no('meat_fish'), res.dairy ? 'מגישים דגים?' : res.canned ? 'חוץ משימורי דגים, נקניק או פסטרמה, מגישים גם בשר, עוף או דגים?' : 'יש בתפריט בשר, עוף, דגים או פירות ים?');
  add(no('seats'), 'כמה מקומות ישיבה יש, בפנים ובחוץ יחד?');
  if (desk) { add(no('company'), 'העסק רשום כחברה בע״מ או כעוסק?'); return out; }
  add(p.meat_fish && res.fish && no('raw_fish'), 'מגישים דג נא או סושי?');
  add(no('cooking'), 'מבשלים או מטגנים במקום? אפייה וחימום לא נחשבים.');
  add(p.cooking && no('new_chimney'), 'צריך להקים ארובה חדשה?');
  add(no('after_midnight'), 'עד איזו שעה פתוחים?');
  add(no('use_ok') && (res.mode === 'open' || res.newFood), 'היתר הבנייה של הנכס מתיר בית אוכל?');
  add(no('outdoor'), 'יהיו שולחנות על המדרכה?');
  return out.slice(0, 5);
}
// הסיכום וההסברים. ההסבר של ה-AI מוצג רק כשהוא תואם למה שהקוד קבע, ואחרי תיקון ידני הוא יורד
const NEEDS = { R01: ['meat_fish'], R02: ['meat_fish', 'area_m2', 'seats'], R04: ['area_m2'], R05: ['area_m2', 'seats'], R06: ['area_m2', 'seats'], R07: ['area_m2', 'seats'], R08: ['seats'], R09: ['meat_fish'], R11: ['cooking'], R12: ['new_chimney'], R14: ['outdoor'], R16: ['after_midnight'], R17: ['alcohol'], R18: ['use_ok'], R19: ['north_2052'] };
const nums = t => String(t ?? '').match(/\d+(?:\.\d+)?/g) || [];
const tier = n => n <= 30 ? 'עד 30' : n <= 60 ? '31–60' : n <= 100 ? '61–100' : n <= 200 ? '101–200' : 'מעל 200';
function explain(res) {
  const p = res.profile, touched = res.manual && Object.keys(res.manual).length > 0;
  const facts = [p, res.before].filter(Boolean).flatMap(o => Object.values(o).filter(v => typeof v === 'number').map(String));
  for (const [k, q] of Object.entries(res.evidence || {})) if (FIELDS[k]?.[1] === 'bool' && p[k] !== null) facts.push(...nums(q));
  res.log.numbers = [];
  res.shown = {};
  for (const r of res.rows) {
    if (r.s === 'no') continue;
    if (r.s === 'ask') { // "לברר": אומרים מה חסר, ולא קובעים תוצאה
      const miss = (NEEDS[r.id] || []).filter(k => p[k] === null && !(k === 'seats' && p.people !== null && r.id !== 'R08'));
      if (miss.length) res.shown[r.id] = `כדי לקבוע חסר: ${miss.map(k => FIELDS[k][0]).join(', ')}.`;
    } else if (r.id === 'R08') res.shown.R08 = `${p.seats} מקומות נמצאים במדרגה ${tier(p.seats)}.`;
    else if (!touched && res.why[r.id]) {
      const ok = new Set([...facts, ...nums(r.d), ...nums(r.rule.a)]);
      if (nums(res.why[r.id]).every(n => ok.has(n))) res.shown[r.id] = res.why[r.id]; else res.log.numbers.push(r.rule.t);
    }
  }
  const ai = res.aiSummary ?? '', good = ai && !touched && p.meat_fish !== null && !conflictAreas(res) && !res.log.fixed?.length && !res.log.dropped?.length && nums(ai).every(n => facts.includes(n));
  res.summary = good ? ai : summaryFor(res);
}
function summaryFor(res) {
  const p = res.profile, x = [p.meat_fish === null ? 'סוג הרישיון עוד לא ברור' : p.meat_fish ? 'מסעדה' : 'בית קפה'];
  if (p.area_m2 !== null) x.push(`${p.area_m2} מ״ר`);
  if (p.seats !== null) x.push(p.seats ? `${p.seats} מקומות ישיבה` : 'בלי מקומות ישיבה');
  if (p.people !== null) x.push(`תפוסה של ${p.people} איש`);
  if (p.after_midnight !== null) x.push(p.after_midnight ? 'פתוח אחרי חצות' : 'לא פתוח אחרי חצות');
  return `${res.mode === 'change' ? 'אחרי השינוי' : 'מה שהבנו'}: ${x.join(', ')}.`;
}
// תיקון ידני של עובדה. מחזיר הודעת שגיאה, או מעדכן ומחזיר ריק
function editFact(res, k, value) {
  const err = FIELDS[k][1] === 'num' ? numError(k, value) : '';
  if (err) return err;
  const v = value === '' || value === null ? null : FIELDS[k][1] === 'num' ? Number(value) : value === '1' || value === true;
  // עובדה שלא השתנתה בין "היום" ל"אחרי" מתוקנת בשני הצדדים, כדי שלא תיראה כמו שינוי
  if (res.before && !res.newFood && res.before[k] === res.profile[k]) res.before[k] = v;
  res.profile[k] = v; (res.manual ??= {})[k] = true;
  for (const c of res.chat || []) if (c.a) c.old = true;
  for (const d of res.docs || []) if (!d.file && /\d/.test(d.note)) d.note = '';
  if (res.edited) res.staleDraft = true;
  finish(res);
  return '';
}
// נקרא שוב כשהמשתמש מתקן עובדה ידנית
function finish(res) {
  for (const o of [res.profile, res.before]) if (o) for (const k in FIELDS) if (FIELDS[k][1] === 'num' && numError(k, o[k])) o[k] = null; // דוחות ישנים שנשמרו עם שטח 0
  res.rows = evalRules(res.profile, res.changes);
  if (res.mode === 'change') {
    const b = evalRules(res.before, null);
    res.rows.forEach((r, i) => { r.changed = res.newFood ? r.s !== 'no' : r.id === 'R21' || r.s !== 'no' && (r.s !== b[i].s || r.core !== b[i].core); });
  }
  res.questions = questionsFor(res);
  if (res.mode !== 'desk') explain(res);
  if (res.docs) res.docs.forEach((d, i) => {
    const need = DOCS[i].f(res.profile);
    d.need = need === false ? 'no' : need === true ? 'yes' : 'ask';
    d.t = DOCS[i].tt?.(res.profile) ?? DOCS[i].t;
    if (d.s === 'missing' && !res.files) d.note = 'לא הוזכר שצורף.';
  });
  if (res.files) {
    res.mismatch = [];
    for (const [k, label] of [['area_m2', 'מ״ר'], ['seats', 'מקומות']]) for (const f of res.files)
      if (f[k] !== null && res.profile[k] !== null && f[k] !== res.profile[k]) res.mismatch.push({ file: f.name, title: f.title, inFile: f[k], inMail: res.profile[k], label, fixed: !!res.manual?.[k] });
  }
  if (res.docs) {
    // גם הסיכום נגזר מהטבלה, כדי שלא יסתור אותה
    const pick = s => res.docs.filter(d => d.need === 'yes' && d.s === s).map(d => d.t);
    res.summary = [['present', 'צורף'], ['defect', 'לא תקין'], ['missing', 'חסר'], ['unclear', 'לא ברור']].filter(([s]) => pick(s).length).map(([s, l]) => `${l}: ${pick(s).join(', ')}.`).join(' ');
  }
  if (res.docs && !res.edited) res.draft = writeDraft(res);
}
if (typeof module !== 'undefined') module.exports = { process, finish, parseJSON, isBanned, editFact, numError };
