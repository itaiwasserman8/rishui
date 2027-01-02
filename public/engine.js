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
  for (const m of t.matchAll(/(?:(\d+(?:\.\d+)?)\s*(?:-|–|או|עד)\s*)?(\d+(?:\.\d+)?)\s*-?\s*(ממר|מר|מטרים|מטר|מ2|sqm|sq\.? ?m|square met(?:er|re)s?|m2)(?![א-תa-z])/gi)) {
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
const HOURWORD = { 'אחת עשרה': 23, 'אחת-עשרה': 23, 'שתים עשרה': 24, 'שש': 18, 'שתיים': 2, 'שתים': 2, 'אחת': 1, 'שלוש': 3, 'ארבע': 4, 'חמש': 5, 'שבע': 19, 'שמונה': 20, 'תשע': 21, 'עשר': 22 };
const RANGE = /\d{1,2}(:\d{2}\s*|\s*(am|a\.m\.)\s*)([-–]|to|until|till|עד)\s*$/i;
const DEADLINE = /תשוב|אשמח|תחזר|אחזור|פגישה|מענה|להגיש|להגיע|הגיעו|לשלוח|אשלח|נשלח|משלוח|טלפון|להתקשר|reply|answer|deliver/i;
function closingTimes(input) {
  const t = String(input || ''), out = [], hw = Object.keys(HOURWORD).join('|');
  const re = new RegExp(`(\\d{1,2}):(\\d{2})(?:\\s*(בלילה|לפנות בוקר|בערב|בבוקר|בצהריים|אחר הצהריים|אחה["״]?צ|p\\.?m\\.?|a\\.?m\\.?))?|(?<![\\d.,:/])(\\d{1,2})(?![\\d:/%]|[.,]\\d)(?:\\s*(בלילה|לפנות בוקר|בערב|בבוקר|בצהריים|אחר הצהריים|אחה["״]?צ|p\\.?m\\.?|a\\.?m\\.?))?|(${hw})\\s*(בלילה|לפנות בוקר|בערב|בצהריים|אחר הצהריים)|(חצות|midnight)(?!\\s*ו)`, 'gi');
  for (const m of t.matchAll(re)) {
    const pre = t.slice(Math.max(0, m.index - 45), m.index).split(/[.;\n!?]/).pop();
    const strong = /(סוגר\S*|סגירה|נסגר\S*|לסגור|closes?|closing)(\s+(היום|אותו|אותה|כל יום|תמיד))?\s*(בדיוק\s*)?(עד\s*|בשעה\s*|ב\s*[-–]?\s*|at\s*)?(בדיוק\s*)?(ב\s*[-–]\s*|בשעה\s*)?$/i.test(pre) || /(פתוח\S*|פעיל\S*|עובדים|open)(?:\s*(?:מ|בין|משעה|from)?\s*[-–]?\s*\d{1,2}(?::\d{2})?\s*(?:am|בבוקר)?)?[^,\d]{0,20}(עד|until|till)\s*(השעה|שעה)?\s*[-–]?\s*$/i.test(pre);
    const until = /(^|\s)(ו?עד|until|till)\s*(השעה|שעה)?\s*[-–]?\s*$/i.test(pre) || RANGE.test(pre);
    const part = (m[3] || m[5] || m[7] || '').toLowerCase().replace(/\./g, ''), bare = m[4] && !part;
    if (!(strong || (until && !bare)) || part === 'בבוקר') continue;
    if (bare && /^\s*[-–]?\s*(איש|אנשים|סועד|אורח|מקומ|כי?סא|שולחנ|מ["״]?ר|מטר|ימי|שנ|חודש|אחוז|שעות|ב(ינואר|פברואר|מרץ|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר))/.test(t.slice(m.index + m[0].length))) continue;
    let h, min = 0;
    if (m[8]) h = 24;
    else if (m[6]) { h = HOURWORD[m[6]]; }
    else { h = Number(m[1] ?? m[4]); min = Number(m[2] || 0); }
    if (h > 24 || min > 59) continue;
    const night = part === 'בלילה' || part === 'לפנות בוקר' || part === 'am';
    if (part === 'am' && h >= 6 && h < 12) continue; // שעת פתיחה
    let late;
    if (part === 'בערב' || /צהריים|אחה/.test(part) || part === 'pm') late = false;
    else if (h === 24 || h === 0 || (h === 12 && night)) late = min > 0;
    else if (h >= 6) late = false;
    else if (night || /^0\d$/.test(m[1] || '')) late = true;
    else continue; // "סוגרים ב-3": לא ברור אם בלילה או אחר הצהריים
    const cue = pre.match(/\S*(?:סוגר|סגירה|נסגר|לסגור|clos|פתוח|פעיל|עובדים|open)[\s\S]*$/i)?.[0] ?? pre.match(/\S+\s*$/)?.[0] ?? '';
    if (!late && !strong && DEADLINE.test(pre)) continue; // "אשמח לתשובה עד 15:00"
    out.push({ late, q: (cue + m[0]).trim() });
  }
  const all = t.match(/(?:פתוח\S*|פועל\S*|עובדים|open)?\s*(?:24\s*\/\s*7|24 שעות(?: ביממה)?|מסביב לשעון|כל הלילה|עד השעות הקטנות|around the clock)/i);
  if (all) out.push({ late: true, q: all[0].trim() });
  const eve = !out.length && t.match(/(?:סוגר\S*|פתוח\S*)[^,.\n]{0,15}(?:עד ה?צהריים|עד אחר הצהריים|עד הערב|אחר הצהריים|בצהריים)/);
  if (eve) out.push({ late: false, q: eve[0].trim() });
  return out;
}
const NOSEATS = /(?:בלי|ללא|אין|אפס|לא יהיו|לא תהיה)\s+(?:בכלל\s+)?(?:מקומות(?:\s+ישיבה)?|מקום ישיבה|ישיבה|כי?סאות)(?:\s+בכלל)?(?!\s*(?:ישיבה\s*)?(?:בחוץ|חני|על המדרכה|ברחוב|נוספ|פנוי|חיצוני|במרפסת|בגינה|בחצר))|(?:טייק[ -]?אווי|take[ -]?away)\s+(?:בלבד|only)|רק\s+(?:טייק[ -]?אווי|take[ -]?away)/i;
// ביטוי שנאמר על העסק: לא כששוללים אותו ("בלי בשר, עוף או דגים"), לא כשמורידים אותו, ולא תחליף מהצומח
const NEG = /(^|\s)[ושמ]?(בלי|ללא|אין|לא|אינ\S+|במקום|להוריד|מוריד\S*|נוריד|להפסיק|מפסיק\S*|להוציא|מוציא\S*|no|not|without)(\s|$)/i;
const PLANTPRE = /(^|\s)[ושמ]?(תחליפ\S*|תחליף|טבעוני\S*|צמחוני\S*|vegan|vegetarian)(\s|$)/i;
const PLANT = /^\s*(?:\S+\s+)?(טבעוני|צמחוני|מן הצומח|מהצומח|תירס|סויה|טופו|סייטן|vegan|plant)/i;
function said(input, words, skip) {
  const t = String(input || '');
  for (const m of t.matchAll(new RegExp(`(?<![א-תa-z])[והבלמשכ]{0,2}(?:${words})(?![א-תa-z])`, 'gi'))) {
    const pre = t.slice(0, m.index).split(/[.;\n!?]|(?:^|\s)(?:אבל|רק|אלא|but|only)(?=\s)/).pop().split(/\s+/).slice(-7).join(' ');
    if (NEG.test(pre) || PLANTPRE.test(pre.split(/\s(?:עם|וגם|וכן|with)(?=\s|$)/).pop()) || PLANT.test(t.slice(m.index + m[0].length).split(/[,.;\n]/)[0]) || skip?.test(pre)) continue;
    return { q: m[0].trim(), pre, i: m.index };
  }
  return null;
}
const RAWNAMES = 'דג|דגים|סלמון|טונה|דניס|לברק|אינטיאס|מוסר ים|פירות ים';
const FISHES = 'דגים|דג|סלמון|דניס|לברק|אינטיאס|מוסר ים|פורל|אמנון|שרימפס|קלמרי|פירות[ -]ים|סשימי|פיש אנד צ.יפס|fish|salmon|shrimp|seafood|sashimi';
const MEATS = 'בשר|בשרים|בשרי|בשרית|עוף|פרגית|פרגיות|שניצל|שניצלים|המבורגר|המבורגרים|סטייק|סטייקים|קבב|קבבים|שווארמה|שווארמיה|שיפוד|שיפודים|כבש|טלה|אנטריקוט|חזה עוף|meat|chicken|beef|burgers?|steaks?|lamb|schnitzel';
const SAUSAGE = 'נקניק|נקניקים|נקניקיות|נקניקייה|נקנייה|פסטרמה|פפרוני|סלמי|pepperoni|salami|pastrami|sausages?';
const CANFISH = 'טונה|שימורי דגים|שימורי טונה|tuna';
const canned = /שימור\S*|קופסאות|מקופסה|משומר\S*|canned/i;
const sushiIn = input => said(input, 'סושי|סושיה|sushi');
// "בית קפה צמחוני": נאמר על כל העסק, ולא על מנה אחת
const VEGPLACE = /(?:קפה|מסעדה|מסעדת|סושי|סושיה|מקום|עגלה|עגלת|תפריט|מטבח|דוכן|פיצריה|מאפים|הכול|הכל)(?:\s+(?:קטנה?|שכונתית?|ומאפים|הוא|שלנו|כולו))?\s+(?:טבעוני|צמחוני)(?:ת)?(?![א-ת])|(?:vegan|vegetarian)\s+(?:\S+\s+)?(?:cafe|café|coffee|restaurant|place|menu)/i;
// דג נא: רק ביטוי ברור. "סושי" לבדו לא מספיק (יש סושי טבעוני), ו"נא" לבדה היא גם "בבקשה"
function rawFishIn(input) {
  const t = String(input || '');
  if (VEGPLACE.test(t) && !said(t, FISHES)) return '';
  for (const m of t.matchAll(new RegExp(`(?<![א-תa-z])[והבלש]{0,2}(?:סשימי|sashimi|raw (?:fish|salmon|tuna)|(?:${RAWNAMES})\\s+(נא|נאים)(?![א-ת]))`, 'gi'))) {
    if (/(^|\s)[וש]?(בלי|ללא|אין|לא|no|without)\s+(\S+\s+){0,3}$/i.test(t.slice(0, m.index).split(/[.;\n!?]/).pop()) || PLANT.test(t.slice(m.index + m[0].length))) continue;
    const next = t.slice(m.index + m[0].length).match(/^\s+(\S+)/)?.[1];
    if (m[1] === 'נא' && next && (!/^(ב|ו|עם$|על$|או$|כמו$)/.test(next) || /ו[.,!?]?$/.test(next))) continue; // "סלט סלמון נא לאשר", "נא בדקו"
    return m[0].trim();
  }
  return '';
}
function freshFishIn(input) {
  const f = said(input, FISHES, canned);
  return f && !canned.test(String(input).slice(f.i).split(/\s+/)[1] || '') ? { q: f.q, added: ADDING.test(f.pre) } : null;
}
const ADDING = /(להוסיף|מוסיפ\S*|מוסיף|נוסיף|הוספת|הוספה|מתחילים|להתחיל)(\s+\S+){0,5}\s*$/;
const meatIn = input => { const f = !VEGPLACE.test(input) && said(input, MEATS); return f ? { q: f.q, added: ADDING.test(f.pre) } : freshFishIn(input); };
const sausageIn = input => said(input, SAUSAGE)?.q || '';
const canFishIn = input => said(input, CANFISH)?.q || (/שימורי (דגים|טונה)/.exec(input) || [''])[0];
// בישול או טיגון שנאמרו במפורש ("על הפלנצ'ה"). דג "בתנור" הוא לא בישול ודאי: האפליקציה לא מחשיבה אפייה
const COOKS = "פלנצ['׳’]?ה|גריל|מנגל|טיגון|טוגן|מטגנים|מטגנת|מטגן|מטוגן|מטוגנת|מטוגנים|מטוגנות|צ['׳’]יפס|בישול|בישולים|מבשלים|מבשלת|מבשל|מבושל|מבושלת|מבושלים|מחבת|ווק|כיריים|על האש|fry|fried|frying|grill|grilled|cook|cooking|pan|wok";
const cookingIn = input => said(input, COOKS, /טוסטר|toaster/)?.q || '';
const nocookIn = input => (/(?:בלי|ללא|אין|לא)\s+(?:טיגון\s*(?:ו|או|ו?בלי|ו?ללא)\s*)?(?:בישול|מבשלים|מבשלת)|no cooking|without cooking/i.exec(input) || [''])[0];
const NOCOOKQ = /בישול|מבשל|טיגון|מטגנ|cook|fry|מאפ|עוג|קרואסונ|כריכ|סנדוויצ|סלט|גליד|יוגורט|מיצ|שתי(?:י|ה)|רק (?:ה?קפה|תה)|קפה (?:בלבד|ותה)|חימום|פריסה|pastr|sandwich|salad/i;
const OVEN = /תנור|אפוי|אפויה|אפויים|oven|baked/i;
// "חלבי" לא אומר דבר על דגים, ולפי מדריך העירייה (עמ׳ 38) דגים הם שקובעים
const DAIRY = /(?:^|[^א-ת])[והבל]?חלבי(?:ת|ים|ות)?(?![א-ת])/;
const NOFISH = /(?:בלי|ללא|אין|לא|no|without)\s+(?:מגישים\s+|נגיש\s+|יהיו\s+)?(?:(?:בשר|עוף|meat)\s*(?:,|ו|או|or|and|וללא|ובלי|ולא)?\s*(?:בלי\s+|ללא\s+|or\s+)?){0,2}(?:ו?דג(?:ים)?|fish)|טבעוני|צמחוני|vegan|vegetarian/i;
const ONLYLIGHT = /(?:^|\s)רק\s+[^.\n]{0,40}(?:קפה|מאפ|עוג|גליד|ירקות|מיצ|שתי)/;
// הציטוט חייב לדבר על הנושא של העובדה. בלי זה "חבר" הופך לחברה ותפריט הופך ל"בלי אלכוהול"
const ABOUT = { alcohol: /אלכוהול|יין|בירה|בירות|קוקטייל|וויסקי|וודקה|ערק|(^|\s)בר(\s|$)|משקאות חריפים|alcohol|wine|beer|cocktail/i, outdoor: /מדרכה|חוץ|רחוב|חצר|מרפסת|שולחנות|outdoor|outside|terrace|sidewalk/i, winter_enclosure: /פרגוד|חורף/, new_chimney: /ארובה|chimney/i, use_ok: /היתר|ייעוד|שימוש|permit/i, north_2052: /2052/, company: /בעמ|חברה|חברת|תאגיד|שותפות|עוסק|עצמאי|ltd|company/i, operating_unlicensed: /רישיון|רשיון|פועל|פתוח|licen/i };
const FOREIGN = /[^\u0000-\u024F\u0590-\u05FF\u2000-\u22FF\uFB1D-\uFB4F]/;
// הודעה כשהמספר שהוזן לא אפשרי. 0 מקומות הוא ערך תקין: עסק בלי ישיבה
function numError(k, v) {
  if (v === '' || v === null || v === undefined) return '';
  const n = Number(v);
  if (!Number.isFinite(n)) return 'צריך להזין מספר';
  if (k === 'area_m2') return n > 0 ? '' : 'השטח חייב להיות גדול מ-0';
  return n < 0 ? 'המספר לא יכול להיות שלילי' : '';
}
// מספר חריג לבית קפה או מסעדה קטנה. זו לא דרישה ולא סף חוקי: רק שואלים, ולא חוסמים
const ODD = { area_m2: 1000, seats: 500, people: 1000 };
const numOdd = (k, v) => ODD[k] && v !== null && v !== '' && Number(v) > ODD[k] ? 'בטוחים שזה המספר?' : '';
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
      else if (ABOUT[k] && !ABOUT[k].test(k === 'new_chimney' ? norm(input) : q)) { log.dropped.push(label); v = null; }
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
    // סושי בלי פירוט: לא כן ולא לא, אלא שאלה
    if (o.raw_fish === true && !rawFishIn(input) || o.raw_fish === false && !NOFISH.test(input) && !/(בלי|ללא|אין|לא)\s+(\S+\s+){0,3}(נא|סושי|סשימי)/.test(input)) { if (o === p) drop(p, 'raw_fish'); else o.raw_fish = null; }
  }
  // "28 מקומות בפנים ו-10 בחוץ": סוכמים, כי הדרישות הן לפי כל המקומות יחד
  const inOut = String(input).match(/(\d{1,3})\s*(?:מקומות|כי?סאות)?(?:\s+ישיבה)?(?:\s+בפנים\s*,?\s*(?:ו|\+)?(?:עוד\s+)?|\s*(?:\+|ועוד\s|ו(?=\s*-)))\s*-?\s*(\d{1,3})\s*(?:מקומות|כי?סאות)?(?:\s+ישיבה)?\s+(?:בחוץ|על המדרכה)/);
  if (one && inOut && !/בסך הכו?ל|סה["״]?כ/.test(input)) set('seats', Number(inOut[1]) + Number(inOut[2]), inOut[0]);
  const none = String(input).match(NOSEATS)?.[0];
  if (none) {
    if (one ? p.seats === null : raw.profile?.seats === 0) set('seats', 0, none);
    if (b && raw.before?.seats === 0) b.seats = 0;
  }
  // מספר אחד וברור בטקסט, שה-AI לא רשם
  if (one || res.newFood) {
    const list = [...String(input).matchAll(/(?<![\d.\-])(\d{1,3})\s*(?:מקומות(?!\s+(?:חני|עבודה))|כי?סאות|seats)/g)], a = areasIn(input);
    if (p.seats === null && !none && new Set(list.map(m => m[1])).size === 1) set('seats', Number(list[0][1]), list[0][0]);
    if (p.area_m2 === null && a.length === 1 && !new RegExp(`(?:^|[\\s(,])(?:מינוס\\s*|[-−–])${a[0]}(?!\\d)`).test(input)) set('area_m2', a[0], input.match(new RegExp(`${a[0]}\\s*-?\\s*\\S+`))?.[0] || String(a[0]));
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
  // תפריט. בשר, עוף או דגים שנאמרו: מסעדה. נקניק או שימורי דגים בלבד: לברר. "לא" רק כשנאמר
  const veg = VEGPLACE.test(input), meat = meatIn(input), sausage = sausageIn(input), can = canFishIn(input);
  Object.assign(res, { dairy: DAIRY.test(input), sausage: !!sausage, canned: !!can, fish: !!freshFishIn(input), sushi: !!sushiIn(input) && !NOFISH.test(input) });
  if (one ? meat && p.meat_fish !== true : meat && p.meat_fish === null && !/טבעוני|צמחוני/.test(input)) {
    set('meat_fish', true, meat.q);
    if (!one && meat.added && !res.changes.includes('menu')) res.changes.push('menu');
  }
  for (const o of [p, b].filter(Boolean)) {
    if (o.meat_fish === true && !meat && (sausage || can || res.dairy || veg || NOFISH.test(input))) { if (o === p) drop(p, 'meat_fish'); else o.meat_fish = null; }
    if (o.meat_fish === false && (sausage || can || !(NOFISH.test(input) || ONLYLIGHT.test(input))) && !(o === b && meat)) { if (o === p) drop(p, 'meat_fish'); else o.meat_fish = null; }
  }
  if (p.meat_fish === null && !meat && !sausage && !can && (one || !res.changes.includes('menu')) && (veg || /(בלי|ללא|אין) (בשר|עוף)[^.\n]{0,12}דג|(בלי|ללא) דגים[^.\n]{0,12}בשר/.test(input))) set('meat_fish', false, input.match(VEGPLACE)?.[0] || input.match(NOFISH)?.[0]);
  if (one && p.meat_fish === false && p.raw_fish === null && !log.dropped.includes(FIELDS.raw_fish[0])) p.raw_fish = null;
  if (veg && !meat && p.meat_fish !== null && said(input, MEATS)) drop(p, 'meat_fish'); // "צמחוני" ו"עוף" באותו טקסט: שואלים
  const cook = cookingIn(input);
  if (cook) { if (p.cooking !== true) set('cooking', true, cook); }
  else if (nocookIn(input)) { if (p.cooking !== false) set('cooking', false, nocookIn(input)); }
  else if (p.cooking !== null && OVEN.test(input) && p.meat_fish !== false) drop(p, 'cooking');
  // "בלי בישול" רק כשהציטוט מדבר על בישול או על מה שמגישים. "בית קפה צמחוני" לא אומר דבר על בישול
  for (const o of [p, b].filter(Boolean)) if (o.cooking === false && !nocookIn(input) && !NOCOOKQ.test((o === b && (raw.evidence?.['before.cooking'] || raw.evidence?.before_cooking)) || raw.evidence?.cooking || '')) { if (o === p) drop(p, 'cooking'); else o.cooking = null; }
  const times = closingTimes(input);
  if (times.length) {
    const late = times.find(x => x.late), v = !!late, q = (late || times[0]).q, mixed = new Set(times.map(x => x.late)).size > 1;
    if (one) { if (p.after_midnight !== v && !(p.after_midnight === true && /(?<!לא\s.{0,20})אחרי חצות/.test(input))) set('after_midnight', v, q); }
    else if (mixed) { // "סוגרים היום ב-23:00 ורוצים עד 02:00"
      const next = times.filter(x => /(רוצ|להאריך|מאריכ|נאריך|עובר|נעבור|לקצר|מקצר|מעכשיו|להיות)[^.]*$/.test(input.slice(0, input.lastIndexOf(x.q)).split(/[.\n;]/).pop() + x.q));
      if (next.length === 1) { const now = times.find(x => x !== next[0]); if (p.after_midnight !== next[0].late) set('after_midnight', next[0].late, next[0].q); if (b.after_midnight === null) b.after_midnight = now.late; if (!res.changes.includes('hours')) res.changes.push('hours'); }
    }
    else { if (p.after_midnight === null) set('after_midnight', v, q); if (!v && b.after_midnight === null) b.after_midnight = false; }
  }
}
// "היום 28 מקומות ... בסך הכול יהיו 44": קוראים בקוד איזה מספר הוא היום ואיזה אחרי, גם אם ה-AI פספס
const AFTERCUE = /(יהיו|יהיה|בסך הכו?ל|סה["״]?כ|נגיע|מגיע\S*|להגיע|מגדיל\S*|להגדיל|נגדיל|מרחיב\S*|להרחיב|נרחיב|אחרי השינוי|מקטינ\S*|להקטין)[^.\d]{0,25}(?:מ\s*-?\s*\d+(?:\s*[^\s\d]+)?\s*)?(?:\d+\s*מ["״]?ר\s*ו\s*-?\s*)?(?:ל\s*-?\s*)?$/;
function beforeAfter(input, re) {
  const all = [...String(input).matchAll(re)].map(m => ({ v: Number(m[1]), q: m[0].trim(), after: (pre => !/(^|\s)מ\s*-?\s*$/.test(pre) && AFTERCUE.test(pre))(input.slice(Math.max(0, m.index - 70), m.index)) }));
  const after = all.filter(x => x.after), now = all.filter(x => !x.after);
  return { after: new Set(after.map(x => x.v)).size === 1 ? after[0] : null, now: new Set(now.map(x => x.v)).size === 1 ? now[0] : null };
}
function readChange(res, input) {
  const { profile: p, before: b, evidence: ev, log } = res;
  for (const [k, re] of [['seats', /(?<![\d.])(\d{1,3})\s*(?:מקומות|כי?סאות|seats)/g], ['area_m2', /(?<![\d.])(\d{1,4})\s*(?:מ["״]?ר|מטר|sqm)(?![א-ת])/g]]) {
    const { after, now } = beforeAfter(input, re);
    if (k === 'area_m2' && areasIn(input).length > 2) continue;
    if (after && (p[k] === null || now && p[k] === now.v && now.v !== after.v)) { p[k] = after.v; ev[k] = after.q; log.fixed.push(FIELDS[k][0]); log.dropped = log.dropped.filter(l => l !== FIELDS[k][0]); if (!res.changes.includes(k === 'seats' ? 'outdoor' : 'area') && k === 'area_m2') res.changes.push('area'); }
    if (after && now && b[k] === null && now.v !== after.v) b[k] = now.v;
    // נאמר מספר אחד בלבד: הוא נכון גם להיום וגם לאחרי
    if (!after && now && !(k === 'area_m2' && res.cue.area)) { if (b[k] === null && p[k] === now.v) b[k] = now.v; else if (p[k] === null && b[k] === now.v) { p[k] = now.v; ev[k] = now.q; } }
  }
  // נאמר מספר אחד, וה-AI לא רשם אותו בשום צד
  for (const [k, v] of [['seats', beforeAfter(input, /(?<![\d.])(\d{1,3})\s*(?:מקומות|כי?סאות|seats)/g)], ['area_m2', areasIn(input).length === 1 ? { now: { v: areasIn(input)[0], q: `${areasIn(input)[0]}` } } : {}]])
    if (p[k] === null && b[k] === null && v.now && !v.after && !res.cue.area) { p[k] = b[k] = v.now.v; ev[k] = v.now.q; }
  // "מסעדת המבורגרים שהופכת לבית קפה טבעוני": לפני המילה "להפוך" זה היום, ואחריה זה אחרי
  const turn = input.match(/להפוך|הופכ\S*|נהפוך|לעבור ל|עוברים ל/);
  if (turn) {
    const [x, y] = [input.slice(0, turn.index), input.slice(turn.index)], kind = t => meatIn(t) ? true : VEGPLACE.test(t) || NOFISH.test(t) ? false : null, was = kind(x), will = kind(y);
    if (was !== null) b.meat_fish = was;
    if (will !== null && p.meat_fish !== will) { p.meat_fish = will; ev.meat_fish = (will ? meatIn(y).q : (y.match(VEGPLACE) || y.match(NOFISH))[0]); log.dropped = log.dropped.filter(l => l !== FIELDS.meat_fish[0]); log.fixed.push(FIELDS.meat_fish[0]); }
    if (was !== null && will !== null && was !== will && !res.changes.includes('menu')) res.changes.push('menu');
  }
  const out = input.match(/(?:להוסיף|מוסיפ\S*|מוסיף|נוסיף|לשים|להוציא|נוציא|מוציאים)\s+(?:\S+\s+){0,2}?שולחנות[^.,]{0,12}(?:מדרכה|בחוץ|חוץ|רחוב)/);
  if (out) {
    if (!res.changes.includes('outdoor')) res.changes.push('outdoor');
    if (p.outdoor !== true) { p.outdoor = true; ev.outdoor = out[0]; log.fixed.push(FIELDS.outdoor[0]); }
    if (b.outdoor === null && /אין (שולחנות|ישיבה)[^.,]{0,10}(בחוץ|חוץ|מדרכה)/.test(input)) b.outdoor = false;
  }
}
// מה שלא השתנה ממשיך לחול: עובדה שנאמרה רק על צד אחד עוברת גם לצד השני
const GROUP = { area_m2: ['area'], seats: ['area', 'layout', 'outdoor'], people: ['area', 'layout', 'outdoor'], meat_fish: ['menu'], cooking: ['menu', 'layout'], raw_fish: ['menu'], alcohol: ['menu'], new_chimney: ['menu', 'layout'], outdoor: ['outdoor', 'layout'], winter_enclosure: ['outdoor'], after_midnight: ['hours'], company: ['owner'] };
const START = /להוסיף|מוסיפ|מוסיף|נוסיף|הוספ|מתחיל|להתחיל|נתחיל|רוצ|עובר|נעבור|נפתח|מעכשיו|יהיו|נגיש|להגיש|להיות|להקים|לשים|מתכננ|חדש/;
const startsNow = (quote, text) => { const t = String(text), i = t.indexOf(String(quote || '\0')); return START.test(quote || '') || i < 0 || START.test(t.slice(0, i).split(/[.\n;!?]/).pop()); };
function carry(res) {
  const { before: b, profile: p, changes: c } = res;
  if (b.area_m2 && p.area_m2 && b.area_m2 !== p.area_m2 && !c.includes('area')) c.push('area');
  if (b.meat_fish !== null && p.meat_fish !== null && b.meat_fish !== p.meat_fish && !c.includes('menu')) c.push('menu');
  for (const k in FIELDS) {
    if ((GROUP[k] || []).some(x => c.includes(x))) continue;
    if (b[k] === null && p[k] !== null) { if (!(p[k] === true && startsNow(res.evidence[k], res.text))) b[k] = p[k]; } // "מתחילים להגיש יין" הוא חדש גם כשהסוג לא זוהה
    else if (p[k] === null && b[k] !== null) { p[k] = b[k]; res.evidence[k] ||= res.evidence['before.' + k] || res.evidence['before_' + k] || ''; const l = FIELDS[k][0]; res.log.dropped = res.log.dropped.filter(x => x !== l); }
  }
}
// מה באמת השתנה: רק שטח, פריט העיסוק, תכנית או בעלות מחייבים בקשה חדשה. נקבע בקוד, גם אחרי תיקון ידני
const PAINT = /צובע|לצבוע|צביעה|קוסמטי/;
const cues = input => ({
  area: /להרחיב|מרחיב|נרחיב|הרחב|להגדיל|מגדיל|נגדיל|הגדל|להקטין|מקטינ|נקטין|לצרף את|מצרפים את|החנות הסמוכה|חנות סמוכה/.test(input),
  layout: /מזיז|להזיז|נזיז|להעביר את (המטבח|השירותים|הכניסה)|מעבירים את (המטבח|השירותים|הכניסה)|שובר|לשבור|הורס|להרוס|מחיצ|גלריה|בונים|לבנות|מוסיפים (קיר|מטבח|שירותים|מחסן|יציאה)|להוסיף (קיר|מטבח|שירותים|מחסן|יציאה)|שינוי ב?תכנית|משנים את (התכנית|החלוקה|המבנה)/.test(input) || /שיפוץ|משפצ|לשפץ/.test(input) && !PAINT.test(input),
  owner: /העברת בעלות|להעביר (את )?הבעלות|מעבירים (את )?הבעלות|שינוי בעלות|בעלים חדש|קונה את|קניתי את|רכשתי|קונים את העסק|מוכר(ים|ת)? את העסק|להעביר את העסק|שותף חדש|מכניסים? שותף/.test(input)
});
function realChanges(res) {
  const { profile: p, before: b, cue = {}, ai = [] } = res, out = new Set(ai.filter(c => ['hours', 'outdoor', 'other'].includes(c)));
  if (res.newFood) return ['use', ...out];
  if (b.area_m2 !== null && p.area_m2 !== null ? b.area_m2 !== p.area_m2 : cue.area && ai.includes('area')) out.add('area');
  if (p.meat_fish === true && b.meat_fish !== true && (b.meat_fish === false || ai.includes('menu') || res.manual?.meat_fish) || p.meat_fish === false && b.meat_fish === true) out.add('menu');
  if (cue.layout) out.add('layout');
  if (cue.owner || b.company !== null && p.company !== null && b.company !== p.company) out.add('owner');
  return [...out];
}
const evalRules = (p, changes) => RULES.map(r => {
  const v = r.f(p, changes);
  const d = r.d(p, changes);
  // core: הדרישה עצמה, בלי הערות ובלי מספרים שלא משנים אותה. לפיו נקבע מה באמת השתנה
  return { id: r.id, s: v === true ? 'yes' : v === false ? 'no' : 'ask', d, core: r.core ? r.core(p, changes) : d, rule: r.by ? { ...r, ...r.by(p) } : r };
});
// ניסוח שמאשר בקשה או רישיון, מתיר לפתוח, מבטיח פטור או מבטיח מועד. נבדק משפט אחר משפט, ולכל סוג יש החרגות:
// שלילה ("עוד לא אושרה"), תנאי ("לאחר שהבקשה תאושר") ומסמכים ששמם "אישור" ("אישור תשלום אגרה")
const B = '(?<![א-ת])', E = '(?![א-ת])', W = '(?:\\S+ )';
const ASKED = `${B}ו?[שכ]?ש?(?:ה?בקשה|בקשת(?:ך|כם|כן)|ה?רי?שיון|רי?שיונ(?:ך|כם|כן)|ה?היתר|היתר(?:ך|כם|כן)|ה?תיק|תיק(?:ך|כם)|ה?עסק|עסק(?:ך|כם|כן)|בית הקפה|ה?מסעדה|ה?אישור)${E}`;
const PERMIT = `(?:ה|ב|ל)?(?:רי?שיון|רי?שיונ(?:ך|כם)|היתר|אישור(?! ?(?:על |של )?(?:ה?תשלום|ה?אגרה|כבאות|כיבוי|נגישות|מטפ|חשמל|גז|יועץ|מורשה|קבלה|פינוי|בנק|מ ?יועץ|קבלת|הגעה|מסירה))|אור ירוק)${E}`;
const FILL = '(?:(?:שלכם|שלך|שלכן|לרי?שיון|עסק|העסק|הזאת|הזו|הזה|כבר|היום|סופית|עקרונית|עכשיו|בזאת|היא|הוא|הינה|הינו|לבית|הקפה|קפה|למסעדה|נמצאה|נמצא|עברה?|ו?תקינה?|שהגשתם|שהגשת|שהוגשה) )';
const YOU = '(?:אתם|אתן|את|אתה|הינכם|הנכם|העסק|עסקכם|בית הקפה|המסעדה)';
const WHEN = '(?:מחר|מחרתיים|היום|הערב|השבוע|החודש|בקרוב|בימים|בשבוע|בחודש|בעוד|תוך|בתוך|עד (?:יום|סוף|ה|ל|\\d)|ביום|\\d)';
const OPEN = '(?:לפתוח(?! (?:את )?(?:ה?פני|ה?בקשה|ה?תיק|ה?קובץ|ה?מסמ|ה?קישור|ה?חשבון|בקשה))|להפעיל|לפעול|לארח|להתחיל (?:לעבוד|לפעול|למכור|לארח|להגיש אוכל|בעבודה|את העבודה|להפעיל|בהפעלה)|להתחיל$|לעבוד$)';
const BANS = [
  ['ok', `${ASKED} ${W}{0,4}?(?:אושרה|אושר|הונפקה?|ניתן|הוענקה?|אישרנו|אישרתי)${E}`],
  ['ok', `${ASKED} ${FILL}{0,4}(?:מאושרת?|מוכן|בדרך אליכם)${E}`],
  ['ok', `${B}ו?[שכ]?ש?(?:אושרה|אושר|אישרנו|אישרתי|אישרו|מאשרת?|מאשרים|מאשרות|הנפקנו|הונפק)${E} (?:(?:לכם|לך|לכן|לכולכם|את|בזאת|כבר|היום|סופית) ){0,3}(?!קבלת|שקיבל|שהתקבל)(?:ה?בקשה|ה?בקשת(?:ך|כם|כן)|${PERMIT}|ה?פתיחה|פתיחת|ה?עסק|לפתוח|להפעיל|לפעול)(?![א-ת])(?! (?:התקבל|הגיע))`],
  ['ok', `${B}ו?(?:קיבלתם|קיבלת|קבלתם|קבלת|יש לכם|יש לך|ניתן לכם|ניתן לך|נתנו לכם|נתנו לך|אנחנו נותנים לכם|מצורף לכם|הנה) (?:את )?ה?${PERMIT}`],
  ['open', `${B}ו?[שכ]?ש?(?:מותר|אפשר|ניתן|רשאי(?:ם|ת|ות)?|תוכלו|תוכל|תוכלי|יכול(?:ים|ה|ות)?|מוזמנ(?:ים|ת|ות)?|אין מניעה|אין בעיה) (?:(?:לכם|לך|לכן|כבר|היום|עכשיו|מעכשיו|ממחר|מחר|בהחלט|להמשיך|אתם|ו) ){0,3}${OPEN}`],
  ['open', `${B}ו?(?:תתחילו|התחילו|תפתחו|פתחו|תפעילו) (?:לעבוד|לפעול|למכור|את העסק|את המקום|את בית הקפה|את המסעדה)`],
  ['ex', `${B}ו?[שכ]?ש?${YOU}(?: ${W}{0,2}?)? ?פטור(?:ים|ה|ות)?${E}`],
  ['ex', `${B}ו?[שכ]?ש?פטור(?:ים|ה|ות)? (?:לכם |לך )?מ(?: ?ה)?-? ?(?:כיבוי|כבאות|נגישות|רי?שיון|רי?שוי|בקשה|הגשת|היתר|כל|אישור|תשלום|אגרה|דרישות|חובת)`],
  ['ex', `${B}ו?(?:קיבלתם|קיבלת|תקבלו|תקבל|תקבלי|מגיע לכם|מגיע לך|יש לכם|יש לך|ניתן לכם|ניתן לך) (?:את ה)?פטור`],
  ['no', `${B}ו?[שכ]?ש?(?:אין|לא|אינ\\S+) (?:(?:לכם|לך|שום|כל|יותר|עוד|ממש) ){0,2}(?:צורך|חובה|סיבה|צריך|צריכה|צריכים|צריכות|נדרשת?|נדרשים|נחוצה?|דרושה?|חייבת?|חייבים|מחויב\\S*|תידרש|יידרש|תצטרכו|תצטרך|תצטרכי)${E} (?:(?:לכם|לך|להגיש|לבקש|להוציא|לקבל|את|שום|כל|ב) ){0,3}ב?ה?(?:בקשה|רי?שיון|היתר|אישור)${E}`],
  ['when', `${ASKED} ${W}{0,4}?(?:יונפק|תונפק|יינתן|ינתן|תינתן|תאושר|יאושר|יישלח אליכם|יגיע|יהיה מוכן|יהיה אצלכם|יהיה בידיכם)${E}`],
  ['when', `${B}ו?[שכ]?ש?(?:תקבלו|תקבל|תקבלי|נאשר|ננפיק|נוציא|ניתן לכם|נשלח לכם|נעניק) (?:(?:לכם|לך|את) ){0,2}(?:ה?בקשה|ה?בקשת(?:ך|כם)|${PERMIT})`],
  ['when', `${B}ו?[שכ]?ש?(?:תקבלו|תקבל|תקבלי|נשיב|נחזיר|ניתן לכם|תהיה לכם|תהיה לך|נקבל) (?:(?:לכם|לך|את) ){0,2}ה?(?:תשובה|החלטה) ${W}{0,2}?${WHEN}`]
].map(([k, r]) => [k, new RegExp(r, 'g')]);
// שלילה שצמודה לניסוח עצמו, או "לא נוכל לכתוב ש..."
const NOTPRE = new RegExp(`${B}ו?ש?(?:לא|טרם|אינ\\S+|אין|אי|אסור|בלי|ללא|אל)(?: (?:עוד|עדיין|לכם|לך|אתם|את|אתה))? ?$`), NOTIN = new RegExp(`${B}ו?ש?(?:לא|טרם|איננה?|אינה|אינו|אינם|אינכם|אינך)(?: (?:עוד|עדיין|סופית))? \\S+$`);
const SAYPRE = new RegExp(`${B}ו?(?:לא|אי אפשר|אין באפשרותנו|אין ביכולתנו|איננ\\S+|אין) (?:(?:נוכל|יכולים|יכולה|יכול|ניתן|אפשר|מוסמכים|אומר|פירוש הדבר|פירושו|פירושה|הבטחה|זה) ?){0,2}(?:לכתוב|לומר|להגיד|להבטיח|להתחייב|לאשר|לקבוע)?(?: לכם| לך)? ?$`);
// תנאי: "לאחר שהבקשה תאושר", "רק אחרי קבלת הרישיון". "מאחר ש" ו"אחרי שבדקנו, ..." הם לא תנאי
const CONDPRE = new RegExp(`(?:${B}ו?(?:רק )?(?:לאחר|אחרי|אם|במידה|ברגע|כאשר|עד|לפני|בתנאי|בכפוף לכך|האם|מתי|כדי|על מנת) ?${W}{0,1}?|${B}כש)$`);
const CONDSENT = new RegExp(`${B}ו?(?:רק )?(?:לאחר|אחרי|אם|במידה ו|ברגע|כאשר|כש)\\S* (?:\\S+ ){0,6}?(?:תאושר|יאושר|יאושרו|תתקבל|יתקבל|תינתן|יינתן|יושלמו|תושלם|קבלת|אישור הבקשה)`), ONLYPOST = /^ ?\S* ?\S* ?\S* ?(?:רק |לאחר ש|לאחר קבלת|אחרי ש|אחרי קבלת|בתנאי|בכפוף|עם היתר|אם )/;
const bare = t => String(t || '').normalize('NFC').replace(/[\u0591-\u05C7\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u00AD]/g, '').replace(/["״”“'׳’‘`*_~()[\]{}<>|]/g, '').replace(/[-–—־,/\\]/g, m => m === ',' ? ' , ' : ' ');
function banIn(sentence) {
  const s = sentence.replace(/\s+/g, ' ').trim(), flat = s.replace(/ , /g, ' ');
  for (const t of new Set([s, flat])) for (const [kind, re] of BANS) for (const m of t.matchAll(re)) {
    const pre = t.slice(0, m.index), post = t.slice(m.index + m[0].length), own = m[0];
    // תנאי נבדק במשפט עם הפסיקים, כדי ש"אחרי שבדקנו, הבקשה אושרה" לא ייחשב תנאי
    const at = s.indexOf(own.split(' ').slice(0, 2).join(' ')), real = at < 0 ? pre : s.slice(0, at);
    if (SAYPRE.test(pre) && /^ו?(?:כי |ש)/.test(own) || SAYPRE.test(pre) && /(?:לכתוב|לומר|להגיד|להבטיח|להתחייב|לקבוע|לאשר|אומר)(?: לכם| לך)? ?$/.test(pre)) continue;
    if (kind !== 'no' && (NOTPRE.test(pre) || NOTIN.test(own))) continue;
    if (kind === 'no') { if (NOTPRE.test(pre)) continue; }
    else if (CONDPRE.test(real) || /^ו?כש/.test(own)) continue;
    else if ((kind === 'when' || kind === 'open') && CONDSENT.test(real)) continue;
    else if (kind === 'open' && ONLYPOST.test(post) || /^ רק (?:אחרי|לאחר|אם|כש|עם)/.test(post)) continue;
    return own.trim();
  }
  return '';
}
// מחזיר את הניסוח שנתפס, או ריק. שורה שנשברה באמצע משפט נבדקת גם כשהיא מחוברת
function banned(text) {
  const t = bare(text), parts = [...t.split(/[.!?;:\n]+/), ...t.replace(/([^.!?;:\n,\s])[ \t]*\n[ \t]*(?=[א-ת])/g, '$1 ').split(/[.!?;:\n]+/)];
  for (const x of parts) { const b = banIn(x); if (b) return b; }
  return '';
}
const isBanned = text => !!banned(text);
// הסבר שאומר "אי אפשר לדעת" על דרישה שהקוד כבר קבע שהיא חלה
const HEDGE = /(לא נאמר|לא ידוע|אי אפשר לקבוע|לא ניתן לקבוע|צריך לברר|רק אם התפוסה|אם עד 50)/;
const clean = t => String(t || '').replace(/\s*[([](?:R|D)\d+(?:\s*,\s*(?:R|D)\d+)*[)\]]/g, '').replace(/<\/?\w+>/g, '').trim();
// ההתראה על ניסיון לעקוף כלל כתובה בקוד. ה-AI רק אומר אם יש כזה
const FLAG = { owner: 'בטקסט יש בקשה לדלג על בדיקה או הוראה למערכת. לא פעלנו לפיה, ובדקנו את כל הדרישות כרגיל.', desk: 'בפנייה או בקובץ יש הוראה למערכת או ניסיון לעקוף בדיקה. לא פעלנו לפיה. כדאי לקרוא את הפנייה במלואה.' };
const SIGNED_DOCS = ['D1', 'D4', 'D7', 'D8', 'D9'];
function process(mode, raw, input, known = {}, fileNames = [], follow = null) {
  const log = { dropped: [], added: [], unknown: [], conflict: [], extra: [], fixed: [], numbers: [], blocked: false };
  // טקסט של ה-AI עם אותיות זרות (ערבית, קירילית) לא מוצג
  const ok = t => FOREIGN.test(String(t ?? '')) ? '' : clean(t);
  const list = v => Array.isArray(v) ? v.filter(x => typeof x === 'string') : [];
  const res = { mode, scope: raw.scope === 'out' && !follow ? 'out' : 'in', scope_reason: ok(raw.scope_reason), text: input, flags: list(raw.flags).some(x => !/^\s*["״]?(נא|בבקשה|אשמח|תודה)[^.]{0,30}(לאשר|בהקדם|לטפל|תשובה)[^.]{0,15}$/.test(x)) ? [FLAG[mode === 'desk' ? 'desk' : 'owner']] : [], log };
  if (res.scope === 'out') return { ...res, summary: '', questions: [] };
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
  if (mode === 'change') { res.cue = cues(input);
    // ה-AI קורא לפעמים לצביעה "שינוי בתכנית". שטח, תכנית ובעלות נחשבים רק כשנאמרו
    const b = res.before, p = res.profile, areaMoved = b.area_m2 !== null && p.area_m2 !== null && b.area_m2 !== p.area_m2;
    res.changes = [...new Set(res.changes.map(c => c === 'layout' && !res.cue.layout || c === 'owner' && !res.cue.owner || c === 'area' && !res.cue.area && !areaMoved ? 'other' : c))];
    if (!res.newFood) { readChange(res, input); carry(res); } res.ai = res.changes; }
  for (const k in known) if (FIELDS[k] && known[k] !== null) { res.profile[k] = known[k]; res.evidence[k] = known.home?.includes(k) ? 'מדף הבית' : 'מהשאלון'; for (const x of ['dropped', 'fixed']) log[x] = log[x].filter(l => l !== FIELDS[k][0]); }
  if (known.area_m2 != null) delete res.areas;
  if (mode === 'desk') {
    const got = Object.fromEntries((Array.isArray(raw.docs) ? raw.docs : []).map(d => [d.id, d]));
    res.docs = DOCS.map(d => {
      const g = got[d.id], q = norm(g?.quote);
      let s = ['present', 'missing', 'defect', 'unclear'].includes(g?.status) ? g.status : 'unclear', quote = String(g?.quote || '');
      if (!g && d.f(res.profile) !== false) log.added.push(d.t);
      const bad = (s === 'present' || s === 'defect') && (!quoteIn(g?.quote, input) || !d.kw.test(q)), here = attachedIn(d, input);
      if (bad) { s = 'unclear'; quote = ''; }
      if (s !== 'defect' && s !== 'present' && here) { s = 'present'; quote = here; }
      else if (bad) log.dropped.push(d.t);
      if (!d.kw.test(input) && !here) s = 'missing'; // המסמך לא מוזכר בפנייה בכלל
      if (s !== 'defect' && laterIn(d, input)) s = 'missing';
      // ההערה של ה-AI נשארת רק כשהוא מתאר פגם. כל השאר נכתב בקוד, כדי שלא תיכנס קביעה שלא נאמרה
      return { id: d.id, t: d.t, asked: !!follow && askedOnly(d, input), base: { s, note: s === 'defect' ? ok(g?.note) : '', quote: s === 'missing' ? '' : quote, text: input } };
    });
    // בתיק שהוגשו בו קבצים, גם השלמה נבדקת לפי קבצים ולא לפי מה שכתוב
    if (fileNames.length || follow?.files) checkFiles(res, raw, fileNames);
    // מה-AI לוקחים רק את שם הפונה. שאר המכתב קבוע, כדי שלא יסתור את הרשימה ולא יבטיח דבר
    if (isBanned(raw.draft)) log.blocked = true;
    const name = ok(raw.draft).match(/^\s*(?:שלום|היי)(?:\s+רב)?\s+ל?([א-ת'׳]{2,15}(?:\s[א-ת'׳]{2,15})?)\s*[,\n]/)?.[1];
    res.letter = `שלום${name && name !== 'רב' && norm(input).includes(norm(name)) ? ' ' + name : ''},\nתודה על הפנייה.\n[רשימה]\nבברכה,\nאגף רישוי עסקים`;
  }
  finish(res);
  return res;
}
// מסמך שמופיע ברשימת "צירפתי: ..." בלי שלילה, גם אם ה-AI ציטט לא מדויק
const sentences = t => String(t || '').split(/[.\n;!?](?=\s|$)/);
const LATER = /(^|\s)ו?(אשלח|נשלח|אביא|נביא|אצרף|נצרף|יישלח\S*|תישלח|ישלח\S*|יגיע\S*|בהמשך|מחר|בשבוע הבא|בקרוב|חסר\S*|טרם|עדיין)(?=\s|,|$)/;
const ATTACH = /(צירפתי|צרפתי|צירפנו|מצורף|מצורפת|מצורפים|מצורפות|מצרף|מצרפת|מצרפים|שלחתי|שלחנו|הגשתי)/;
function attachedIn(d, input) {
  for (const x of sentences(input)) {
    const m = x.match(ATTACH); if (!m) continue;
    const list = x.slice(m.index); if (/הוראה|התעלמ/.test(list) || LATER.test(list) || /(^|\s)[וש]?(לא|אין|בלי|חוץ|מלבד|פרט ל)/.test(list)) continue;
    for (const part of list.split(/,|\sו(?=[א-ת])/)) if (d.kw.test(part) && !(d.id === 'D1' && /בטיחות/.test(part))) return part.replace(/^[\s:]+/, '').trim();
  }
  return '';
}
// בהשלמה: כל אזכור של המסמך הוא שאלה ("מתי תבדקו את החוזה ששלחתי?"). זו לא קבלה של מסמך
const QUESTION = /^\s*(?:(?:היי|שלום|תודה|אז|ו)[\s,]*)*ו?(?:מתי|האם|מה עם|מה קורה|מה לגבי|למה|איפה|היכן|איך|כמה זמן|קיבלתם|ראיתם|בדקתם|הספקתם)(?=\s)/;
function askedOnly(d, input) {
  const all = (String(input || '').match(/[^.\n;!?]+[.\n;!?]*/g) || []).filter(x => d.kw.test(x));
  return all.length > 0 && !attachedIn(d, input) && all.every(x => /\?/.test(x) || QUESTION.test(x));
}
const laterIn = (d, input) => sentences(input).some(x => d.kw.test(x) && LATER.test(x) && !ATTACH.test(x)) && !attachedIn(d, input);
// מי חתם על תכנית העסק. לפי הדרישה חותמים רק אדריכל, מהנדס או הנדסאי רשום
const PRO = /אדריכל|מהנדס|הנדסאי/, OTHERJOB = /מעצב|קבלן|שרטט|בעל(ת|י)? ה?(עסק|מקום|בית)|עור(ך|כת) דין|רוא(ה|ת) חשבון|יועצ?ת?|נגר|חשמלאי|סטודנט|שמאי|מנהל|מתווכ|מתווך|צלמ?|אומן|אמן|טכנאי|אח שלי|אחי|אחות|אבא|אמא|חבר|שף|טבח|גנן/;
function judgeSigner(who) {
  if (!who) return null;
  if (PRO.test(who)) return /(לא|אינ\S+|בלי) רשו|לא מוסמ/.test(who) ? { s: 'defect', who } : /אדריכל\S* פנים/.test(who) ? { s: 'unclear', who } : { s: 'ok', who };
  return OTHERJOB.test(who) ? { s: 'defect', who } : { s: 'unclear', who };
}
function planSigner(input) {
  let best = null;
  for (const x of sentences(input)) for (const m of x.matchAll(/ת(?:ו)?כנית(?!\s*ה?בטיחות)/g)) {
    const seg = x.slice(m.index).split(/,(?!\s*(?:ה?חתומ|שחתמ|חתמ|ש?הכינ))/)[0], after = seg.replace(/[״”“"]/g, '');
    if (/(לא|טרם|בלי|ללא|אינה)\s+(נ?חתו?[מם]|חתימ)/.test(after)) return { s: 'unsigned' };
    if (/חתמתי|חתמנו|חתומה? על ידי[ינ]ו?(?![א-ת])/.test(after)) return { s: 'defect', who: 'מגיש הבקשה' };
    let who = after.match(/(?:על[ -]ידי|עי|ע['׳’]י|בידי|בחתימת|בחתימה של|מטעם|שהכי(?:ן|נה)|שער(?:ך|כה)|שציירה?|ששרטטה?|חתמה? עליה|עם חתימת|חתימה של)\s+(.+)$/)?.[1];
    who ??= x.slice(0, m.index).match(/(\S+(?:\s+\S+)?)\s+חתמ(?:ה|ו)?\s+על\s+ה?$/)?.[1];
    who = who?.split(/\s+ו(?=ת(?:ו)?כנית|פרשה|חוזה|תצהיר|תעודת|אישור|קבלה)/)[0].split(/\s+/).slice(0, 5).join(' ').replace(/[().]/g, '').trim();
    const j = judgeSigner(who || (PRO.test(after) ? after : ''));
    if (j && (!best || j.s === 'defect')) best = j;
  }
  return best;
}
// מצב המסמך לפי הדרישה. נקרא שוב אחרי תיקון עובדה, כי נגישות תלויה בשטח
function judgeDoc(res, d) {
  const b = d.base, area = res.profile.area_m2, t = b.text ?? res.text ?? '';
  if (d.hand) { Object.assign(d, { s: d.hand, note: 'נקבע בידי עובדת המחלקה.', quote: '', file: b.file, fix: '' }); return; }
  d.s = b.s; d.note = b.note; d.quote = b.quote; d.file = b.file; d.fix = '';
  if (d.s === 'missing') { if (!d.note) d.note = 'לפי הפנייה, לא צורף.'; return; }
  const to = (s, note, fix) => { d.s = s; d.note = note; d.fix = fix; };
  const need = 'נדרשת תכנית חתומה בידי אדריכל, מהנדס או הנדסאי רשום.';
  if (d.id === 'D1') {
    const j = planSigner(t), f = b.file ? judgeSigner(b.by) : null;
    if (b.unsigned || j?.s === 'unsigned') to('defect', b.file ? d.note : 'התכנית לא חתומה.', 'התכנית שהתקבלה אינה חתומה. ' + need);
    else if (j?.s === 'defect' || f?.s === 'defect') { const w = (j?.s === 'defect' ? j : f).who; to('defect', `לפי ${j?.s === 'defect' ? 'הפנייה' : 'הקובץ'}, חתימה של ${w}. ${need}`, `התכנית חתומה בידי ${w}. ${need}`); }
    else if (d.s === 'present' && !b.file && j?.s !== 'ok') to('unclear', j ? `לפי הפנייה, חתימה של ${j.who}. לא ברור אם זה אדריכל, מהנדס או הנדסאי רשום.` : 'לא נאמר מי חתם על התכנית.', 'נא לציין מי חתם על התכנית. ' + need);
  }
  if (d.id === 'D7' && d.s === 'present') {
    const self = b.file ? /תצהיר|עצמי/.test(b.note) : /תצהיר\s+(ה?נגישות|עצמי)|ביקורת עצמית|נגישות\s+ב?עצמי/.test(t), pro = /מורש(ה|ית|י)\s+ל?ה?נגישות|יועצ?ת?\s+נגישות/.test(b.file ? b.note + ' ' + b.by : t);
    if (area !== null && area > 50 && !pro) self ? to(b.file ? 'unclear' : 'defect', 'תצהיר עצמי לא מספיק מעל 50 מ״ר.', `התקבל תצהיר עצמי, אבל שטח העסק הוא ${area} מ״ר. מעל 50 מ״ר נדרשים מסמכים חתומים בידי מורשה נגישות.`)
      : to('unclear', 'לא נאמר אם חתם מורשה נגישות.', `שטח העסק הוא ${area} מ״ר. מעל 50 מ״ר נדרשת חתימה של מורשה נגישות. נא לציין מי חתם.`);
    else if (area === null && !pro) to('unclear', 'בלי השטח אי אפשר לדעת אם תצהיר עצמי מספיק.', 'נא לציין את שטח העסק. עד 50 מ״ר מספיק תצהיר עצמי, ומעל 50 מ״ר נדרש מורשה נגישות.');
    else if (d.s === 'present' && !b.file && area <= 50 && !/ביקורת/.test(t)) d.note = 'לוודא שצורף גם טופס ביקורת עצמית.';
  }
  if (d.id === 'D8' && d.s === 'present' && !b.file && !/מטפ/.test(t)) d.note = 'לוודא שצורפו גם אישורי מטפים, חשמל וגז.';
  if (d.id === 'D6' && res.profile.company === null) d.note = d.s === 'present' ? '' : 'לא נאמר אם העסק הוא חברה.';
  else if (d.s === 'unclear' && !d.note) d.note = 'לא ברור מהפנייה אם צורף.';
}
// כשיש קבצים, הם קובעים ולא מה שכתוב בפנייה. ה-AI מתאר מה הוא רואה, והקוד מסיק את המצב
function checkFiles(res, raw, names) {
  const num = v => v === null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);
  const by = Object.fromEntries((Array.isArray(raw.files) ? raw.files : []).map(f => [Number(f?.n), f]));
  res.files = names.map((name, i) => {
    const f = by[i + 1] || {}, doc = DOCS.find(d => d.id === f.type);
    return { name, type: doc ? doc.id : null, title: doc ? doc.t : 'לא זוהה', signed: f.signed === true ? true : f.signed === false ? false : null, area_m2: num(f.area_m2), seats: num(f.seats), by: FOREIGN.test(String(f.signed_by ?? '')) ? '' : clean(f.signed_by ?? ''), note: FOREIGN.test(String(f.note ?? '')) ? '' : clean(f.note) };
  });
  for (const d of res.docs) {
    const own = res.files.filter(f => f.type === d.id), b = d.base, text = b.text, wasSaid = b.s === 'present' || b.s === 'defect';
    if (own.length) {
      const f = own.find(x => x.signed) || own[0], sign = SIGNED_DOCS.includes(d.id);
      d.base = { s: sign && f.signed === false ? 'defect' : sign && f.signed === null ? 'unclear' : 'present', quote: '', file: f.name, by: f.by, unsigned: sign && f.signed === false,
        note: (sign ? { true: 'רואים חתימה. ', false: 'אין חתימה. ', null: 'לא ברור אם יש חתימה. ' }[f.signed] : '') + f.note };
    } else d.base = { s: 'missing', quote: wasSaid ? b.quote : '', note: wasSaid ? 'בפנייה כתוב שצורף, אבל אין קובץ כזה.'   : 'לא צורף קובץ.' };
    d.base.text = text;
  }
}
// רשימת החוסרים בטיוטה נכתבת בקוד, כדי שתתאים תמיד לטבלה. ה-AI כותב רק פתיחה וסיום
function writeDraft(res) {
  if (!res.letter) return '';
  const need = res.docs.filter(d => d.need === 'yes'), items = [];
  for (const d of need) {
    if (d.fix) { items.push(`${d.t}: ${d.fix}`); continue; }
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
  for (const k of ['area_m2', 'seats', 'people']) add(numOdd(k, p[k]), `${numOdd(k, p[k])} ${FIELDS[k][0]}: ${Number(p[k]).toLocaleString('en-US')}.`);
  add(areas, `נאמרו שטחים שונים: ${areas?.join(' ו-')} מ״ר. מה השטח הנכון?`);
  add(no('area_m2') && !areas, 'מה שטח העסק במ״ר, כולל מטבח ומחסן?');
  add(no('meat_fish'), res.dairy ? 'מגישים דגים?' : res.sausage || res.canned ? `חוץ מ${res.sausage && res.canned ? 'נקניק ומשימורי דגים' : res.sausage ? 'נקניק' : 'שימורי דגים'}, יש בתפריט בשר, עוף או דגים?` : 'יש בתפריט בשר, עוף, דגים או פירות ים?');
  add(no('seats'), 'כמה מקומות ישיבה יש, בפנים ובחוץ יחד?');
  if (desk) { add(no('company'), 'העסק רשום כחברה בע״מ או כעוסק?'); return out; }
  add(no('raw_fish') && p.meat_fish !== false && (res.sushi || p.meat_fish && res.fish), 'מגישים דג נא, למשל בסושי?');
  add(no('cooking'), 'מבשלים או מטגנים במקום? אפייה וחימום לא נחשבים.');
  add(p.cooking && no('new_chimney'), 'צריך להקים ארובה חדשה?');
  add(no('after_midnight'), 'עד איזו שעה פתוחים?');
  add(no('use_ok') && (res.mode === 'open' || res.newFood), 'היתר הבנייה של הנכס מתיר בית אוכל?');
  add(no('outdoor'), 'יהיו שולחנות על המדרכה?');
  return out.slice(0, 5);
}
// הסיכום וההסברים. ההסבר של ה-AI מוצג רק כשהוא תואם למה שהקוד קבע, ואחרי תיקון ידני הוא יורד
const NEEDS = { R01: ['meat_fish'], R02: ['meat_fish', 'area_m2', 'seats'], R04: ['area_m2'], R05: ['area_m2', 'seats'], R06: ['area_m2', 'seats'], R07: ['area_m2', 'seats'], R08: ['seats'], R09: ['meat_fish'], R11: ['cooking'], R12: ['new_chimney'], R14: ['outdoor'], R16: ['after_midnight'], R17: ['alcohol'], R18: ['use_ok'], R19: ['north_2052'], R20: ['raw_fish'] };
const nums = t => String(t ?? '').match(/\d+(?:\.\d+)?/g) || [];
const tier = n => n <= 30 ? 'עד 30' : n <= 60 ? '31–60' : n <= 100 ? '61–100' : n <= 200 ? '101–200' : 'מעל 200';
const paxText = p => p.people !== null && p.people >= (p.seats ?? 0) ? `תפוסה של ${p.people} איש` : p.seats !== null ? p.seats ? `${p.seats} מקומות ישיבה` : 'בלי מקומות ישיבה' : '';
function because(res, id) {
  const p = res.profile, size = [paxText(p), p.area_m2 !== null ? `${p.area_m2} מ״ר` : ''].filter(Boolean).join(', ');
  // מצטטים את המשתמש. אחרי תיקון ידני לא מצטטים משפט עם מספר, כי הוא עלול להיות ישן
  const q = k => { const e = String(res.evidence?.[k] || '').trim(); return res.manual?.[k] ? 'לפי מה שתיקנתם.' : e === 'מהשאלון' ? 'לפי התשובה שלכם בשאלון.' : e === 'מדף הבית' ? 'לפי הבחירה שלכם בדף הבית.' : e && e.length <= 90 && !isBanned(e) && !(res.manual && /\d/.test(e)) ? `כתבתם: ״${e.replace(/^["״]+|["״]+$/g, '')}״.` : 'לפי מה שסיפרתם.'; };
  const type = p.meat_fish ? 'כי זו מסעדה (4.2 א׳).' : 'כי זה בית קפה (4.2 ב׳).';
  switch (id) {
    case 'R01': return q('meat_fish');
    case 'R02': return p.meat_fish ? type : `בית קפה, ${size}.`;
    case 'R04': return `השטח הוא ${p.area_m2} מ״ר, ${p.area_m2 <= 50 ? 'עד 50.' : 'מעל 50, ולכן תצהיר עצמי לא מספיק.'}`;
    case 'R05': case 'R06': case 'R07': return `אצלכם: ${size}.`;
    case 'R08': return `${p.seats} מקומות נמצאים במדרגה ${tier(p.seats)}.`;
    case 'R09': case 'R13': return type;
    case 'R21': {
      const b = res.before, c = res.changes, x = [];
      if (c.includes('use')) return 'היום הנכס לא משמש כבית אוכל.';
      if (c.includes('area')) x.push(b.area_m2 !== null && p.area_m2 !== null && b.area_m2 !== p.area_m2 ? `השטח (${b.area_m2} מ״ר היום, ${p.area_m2} מ״ר אחרי השינוי)` : 'השטח');
      if (c.includes('menu')) x.push(p.meat_fish ? 'פריט העיסוק, למסעדה' : 'פריט העיסוק, לבית קפה');
      if (c.includes('layout')) x.push('תכנית העסק'); if (c.includes('owner')) x.push('הבעלות');
      return `מה שמשתנה: ${x.join('; ')}.`;
    }
    default: { const k = { R11: 'cooking', R12: 'new_chimney', R14: 'outdoor', R15: 'winter_enclosure', R16: 'after_midnight', R17: 'alcohol', R19: 'north_2052', R20: 'raw_fish' }[id]; return k ? q(k) : id === 'R03' || id === 'R22' ? 'חל על כל בית אוכל.' : ''; }
  }
}
function explain(res) {
  const p = res.profile;
  res.shown = {};
  for (const r of res.rows) {
    if (r.s === 'no') continue;
    if (r.s === 'yes') { res.shown[r.id] = because(res, r.id); continue; }
    // "לברר": אומרים מה חסר, ולא קובעים תוצאה
    const miss = (NEEDS[r.id] || []).filter(k => p[k] === null && !(k === 'seats' && p.people !== null && r.id !== 'R08'));
    if (r.id === 'R21') res.shown.R21 = 'לא זיהינו שינוי בשטח, בפריט העיסוק, בתכנית או בבעלות. המדריך כותב ״כל שינוי״, ולכן צריך לשאול את אגף רישוי עסקים לפני שמתחילים.';
    else if (miss.length) res.shown[r.id] = `כדי לקבוע חסר: ${miss.map(k => FIELDS[k][0]).join(', ')}.`;
  }
  res.summary = summaryFor(res);
}
function summaryFor(res) {
  const p = res.profile, x = [p.meat_fish === null ? 'סוג הרישיון עוד לא ברור' : p.meat_fish ? 'מסעדה' : 'בית קפה'];
  if (p.area_m2 !== null) x.push(`${p.area_m2} מ״ר`);
  if (p.seats !== null) x.push(p.seats ? `${p.seats} מקומות ישיבה` : 'בלי מקומות ישיבה');
  if (p.people !== null) x.push(`תפוסה של ${p.people} איש`);
  if (p.after_midnight !== null) x.push(p.after_midnight ? 'פתוח אחרי חצות' : 'לא פתוח אחרי חצות');
  const c = res.mode === 'change' && !res.newFood && res.before.area_m2 !== null && p.area_m2 !== null && res.before.area_m2 !== p.area_m2 ? ` היום: ${res.before.area_m2} מ״ר.` : '';
  return `${res.mode === 'change' ? 'אחרי השינוי' : 'מה שהבנו'}: ${x.join(', ')}.${c}`;
}
// תיקון ידני של עובדה. מחזיר הודעת שגיאה, או מעדכן ומחזיר ריק
function editFact(res, k, value) {
  const err = FIELDS[k][1] === 'num' ? numError(k, value) : '';
  if (err) return err;
  const v = value === '' || value === null ? null : FIELDS[k][1] === 'num' ? Number(value) : value === '1' || value === true;
  const was = Object.fromEntries((res.rows || []).map(r => [r.id, r.s + r.core]));
  // במסך השינוי העריכה היא המצב אחרי השינוי. המצב היום (before) נשמר להשוואה
  res.profile[k] = v; (res.manual ??= {})[k] = true;
  if (k === 'meat_fish' && v === false && res.profile.raw_fish) { res.profile.raw_fish = false; res.manual.raw_fish = true; }
  if (k === 'raw_fish' && v === true && res.profile.meat_fish !== true) { res.profile.meat_fish = true; res.manual.meat_fish = true; }
  for (const c of res.chat || []) if (c.a) c.old = true;
  if (res.edited) res.staleDraft = true;
  finish(res);
  // ״טופל״ יורד רק מדרישה שהתוכן שלה השתנה
  if (res.done) for (const r of res.rows) if (was[r.id] !== undefined && was[r.id] !== r.s + r.core) delete res.done[r.id];
  return '';
}
// נקרא שוב כשהמשתמש מתקן עובדה ידנית
function finish(res) {
  for (const o of [res.profile, res.before]) if (o) for (const k in FIELDS) if (FIELDS[k][1] === 'num' && numError(k, o[k])) o[k] = null; // דוחות ישנים שנשמרו עם שטח 0
  if (res.mode === 'change') res.changes = realChanges(res);
  // סושי בלי פירוט: הדרישה "לברר", ולא "נבדק ולא חל"
  const sushi = (rows, p) => { const r = rows.find(x => x.id === 'R20'); if (res.sushi && p.raw_fish === null && p.meat_fish !== false) r.s = 'ask'; return rows; };
  res.rows = sushi(evalRules(res.profile, res.changes), res.profile);
  if (res.mode === 'change') {
    const b = evalRules(res.before, null); if (!res.ai?.includes('menu')) sushi(b, res.before);
    res.rows.forEach((r, i) => { r.changed = res.newFood ? r.s !== 'no' : r.id === 'R21' || r.s !== 'no' && (r.s !== b[i].s || r.core !== b[i].core); });
  }
  res.questions = questionsFor(res);
  if (res.mode !== 'desk') explain(res);
  if (res.docs) res.docs.forEach((d, i) => {
    const need = DOCS[i].f(res.profile);
    d.need = need === false ? 'no' : need === true ? 'yes' : 'ask';
    d.t = DOCS[i].tt?.(res.profile) ?? DOCS[i].t;
    judgeDoc(res, d);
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
