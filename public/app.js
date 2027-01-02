{
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const main = $('#main');
const MODES = {
  open: { tab: 'פותחים עסק', h: 'ספרו על העסק שאתם רוצים לפתוח', sub: 'במילים שלכם: איפה, כמה מ״ר, כמה מקומות, מה מגישים ועד מתי פתוח.', btn: 'הפקת דוח דרישות', get: ['העובדות שהבנו, עם אפשרות לתקן', 'הדרישות שחלות עליכם, עם מקור ופעולה', 'מה עוד חסר כדי לדעת בוודאות'] },
  change: { tab: 'משנים עסק', h: 'מה המצב היום ומה אתם רוצים לשנות?', sub: 'כתבו מה יש היום ומה ישתנה: תפריט, שטח, מקומות, שעות או ישיבה בחוץ.', btn: 'בדיקת השינוי', get: ['אם נדרשת בקשה חדשה', 'רק הדרישות שהשתנו בעקבות השינוי', 'מה צריך לברר לפני שמתחילים'] },
  desk: { tab: 'דלפק הרישוי', h: 'הדביקו פנייה של מבקש רישיון', sub: 'לעובדות המחלקה: המערכת בודקת אילו מסמכים צורפו ומכינה טיוטת תשובה.', btn: 'בדיקת הפנייה', get: ['טבלת מסמכים: צורף, חסר או לא תקין', 'הציטוט מהפנייה שעליו הסתמכנו', 'טיוטת תשובה, לשליחה רק אחרי אישור שלכם'] }
};
const TABS = { home: 'בית', ...Object.fromEntries(Object.entries(MODES).map(([k, v]) => [k, v.tab])), tests: 'בדיקות', rules: 'ידע וכללים' };
const state = { open: {}, change: {}, desk: {}, tests: { rows: {}, running: false }, tab: 'home' };
Object.assign(state.open, { wiz: {}, step: 0, free: false });
try { const o = JSON.parse(sessionStorage.getItem('rb') || '{}'); for (const k in MODES) {
    const { res, ...rest } = o.inputs?.[k] || {}; Object.assign(state[k], rest);
    if (res) { const r = JSON.parse(res); if (r.scope !== 'out') finish(r); else r.rows = []; state[k].res = r; }
  } } catch {}

// תיקים נשמרים בדפדפן הזה בלבד. תוכן הקבצים לא נשמר, רק השם שלהם ומה שנמצא בהם
const CASES_KEY = 'rb-cases', D = state.desk; D.cases = [];
try { for (const c of JSON.parse(localStorage.getItem(CASES_KEY) || '[]')) { finish(c.res); D.cases.push(c); } } catch {}
const caseNow = () => D.cases.find(c => c.id === D.cid);
if (caseNow()) D.res = caseNow().res; else { D.cid = null; if (D.dv === 'case') D.dv = 'list'; }
const saveCases = () => { try { localStorage.setItem(CASES_KEY, JSON.stringify(D.cases.map(c => ({ ...c, res: { ...c.res, rows: undefined } })))); D.nosave = false; } catch { D.nosave = true; } };
const when = t => new Date(t).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

// היסטוריית ההרצות נשמרת בדפדפן הזה. להעברה הלאה יש כפתור העתקה בלשונית ״בדיקות״.
const RUNS = 'rb-runs';
try { state.tests.past = JSON.parse(localStorage.getItem(RUNS) || '[]'); } catch {}
// תוצאות מוצגות רק אם הן של הגרסה הנוכחית. אחרת מוצגת ההרצה שנשמרה עם הגרסה
if (state.tests.past?.[0]?.version === PROMPT_VERSION) state.tests.rows = Object.fromEntries(state.tests.past[0].rows.map(r => [r.id, r]));

async function ai(body, onText, signal) {
  const res = await fetch('/api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  if (!res.ok) throw { code: (await res.json().catch(() => ({}))).code };
  state.model = res.headers.get('X-Model') || '';
  return res.text();
}
// תמונות מוקטנות לפני שליחה, כדי לחסוך זמן ומכסה
const MAX_FILES = 6;
async function readFile(file) {
  let blob = file;
  if (file.type.startsWith('image/')) {
    const img = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .85));
  } else if (file.type !== 'application/pdf') throw 'type';
  if (blob.size > 3e6) throw 'size';
  const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(blob); });
  return { name: file.name, mime: blob.type || file.type, data };
}
const loadSamples = names => Promise.all(names.map(async n => readFile(new File([await (await fetch('samples/' + n)).blob()], n, { type: 'image/jpeg' }))));
async function addFiles(list) {
  const s = state.desk; s.files ??= []; s.ferr = '';
  for (const f of list) {
    if (s.files.length >= MAX_FILES) { s.ferr = `אפשר לצרף עד ${MAX_FILES} קבצים.`; break; }
    try { s.files.push(await readFile(f)); } catch (e) { s.ferr = e === 'size' ? `הקובץ ${f.name} גדול מ-3MB.` : `אי אפשר לקרוא את ${f.name}. מתאימים PDF, JPG ו-PNG.`; }
  }
  drawFiles();
}
function drawFiles() {
  const el = $('#files'), s = state.desk; if (!el) return;
  el.innerHTML = `${(s.files || []).map((f, i) => `<li><span>${esc(f.name)}</span><button type="button" class="ghost" data-rm="${i}" aria-label="הסרת ${esc(f.name)}">הסרה</button></li>`).join('')}${s.ferr ? `<li class="msg">${esc(s.ferr)}</li>` : ''}${s.stale?.length ? `<li class="msg" id="stale" role="alert"><span><b>${s.stale.length === 1 ? `הקובץ ${esc(s.stale[0])} צורף לפנייה הקודמת.` : `הקבצים ${s.stale.map(esc).join(', ')} צורפו לפנייה הקודמת.`}</b> לבדוק ${s.stale.length === 1 ? 'אותו' : 'אותם'} גם מול הפנייה הזאת?</span> <button type="button" class="ghost" id="skeep">להשאיר</button> <button type="button" class="ghost" id="sdrop">להסיר</button></li>` : ''}`;
}
async function run(mode, input, onText, signal, known, files = [], follow = null) {
  for (let n = 0; ; n++) {
    let text, saved = '';
    // Google לא ענה: מחכים 4 שניות ומנסים שוב לבד, פעם אחת. עצירה של המשתמש או מכסה שנגמרה לא חוזרות
    for (let k = 0; ; k++) try { text = await ai({ mode, input, ...(follow ? { follow: true } : {}), ...(files.length ? { files: files.map(f => ({ mime: f.mime, data: f.data })) } : {}) }, onText, signal); break; } catch (e) {
      if (k || e?.code !== 'upstream') {
        // לדוגמה מובנית יש תשובה שמורה. היא מוצגת עם הודעה, והבקרה בקוד רצה עליה מחדש
        const old = !state.tests.running && e?.name !== 'AbortError' && SAVED.items[savedKey(mode, input, files.map(f => f.name))];
        if (old) { text = old; saved = SAVED.at; break; }
        // בשאלון התשובות הסגורות כבר אצלנו, ואת התפריט הקוד יודע לקרוא. לכן יש דוח גם בלי AI, עם הודעה
        if (mode === 'open' && known && Object.keys(known).length && e?.name !== 'AbortError') { const res = process(mode, { scope: 'in', profile: {}, evidence: {} }, input, known, [], null); res.noai = true; return res; }
        throw e;
      }
      await new Promise((ok, no) => { const t = setTimeout(ok, 4000); signal?.addEventListener('abort', () => { clearTimeout(t); no(new DOMException('stopped', 'AbortError')); }, { once: true }); });
    }
    let raw; try { raw = parseJSON(text); } catch { console.error('bad json', text.length, text.slice(-120)); if (n) throw { code: 'bad_json' }; continue; }
    const res = process(mode, raw, input, known, files.map(f => f.name), follow); if (n) res.log.retried = true; if (saved) res.saved = saved;
    return res;
  }
}
const ERR = { no_key: 'חסר מפתח Gemini. ב-AI Studio מגדירים אותו ב-Settings, תחת Secrets, בשם GEMINI_API_KEY.', rate_limited: 'יש כרגע עומס. נסו שוב בעוד דקה.', bad_json: 'התשובה חזרה בצורה לא תקינה ולכן לא הוצגה. נסו שוב.', stop: 'הבדיקה נעצרה.' };
const errText = e => ERR[e?.code] || (e?.name === 'AbortError' ? ERR.stop : 'ה-AI לא ענה. נסו שוב בעוד דקה, או בחרו אחת מהדוגמאות.');

const srcLine = r => (r.srcs || [[r.src, r.pg], [r.src2, r.pg2]]).filter(x => x[0]).map(([k, pg]) => `<a href="${SOURCES[k].url}" target="_blank" rel="noopener">${esc(SOURCES[k].name)}</a>${pg ? `, ${/^\d/.test(pg) ? 'עמ׳ ' : ''}${pg}` : ''} (${SOURCES[k].date})`).join(' · ');
const noteHTML = n => `<p class="why"><b>${esc(n.t)}</b> ${esc(n.d)}</p><p class="src">מקור: ${n.src.map(([k, at]) => `<a href="${SOURCES[k].url}" target="_blank" rel="noopener">${esc(SOURCES[k].name)}</a>, ${at} (${SOURCES[k].date})`).join(' · ')}</p>`;
const reqHTML = (r, res, tick) => `<div class="req${tick ? ' t' : ''}${res.done?.[r.id] ? ' ok' : ''}">${tick ? `<label class="done"><input type="checkbox" data-done="${r.id}" aria-label="טופל: ${esc(r.rule.t)}"${res.done?.[r.id] ? ' checked' : ''}></label>` : ''}<div><h3>${esc(r.rule.t)}${r.rule.conflict ? '<span class="tag">סתירה בין מקורות</span>' : ''}${r.changed && r.s === 'yes' && !res.newFood ? '<span class="tag new">חדש</span>' : ''}${tick && r.s === 'ask' && !r.rule.conflict ? '<span class="tag">לברר</span>' : ''}</h3>
<p>${esc(r.d)}</p>${r.s === 'ask' && res.shown?.[r.id] ? `<p class="why">${esc(res.shown[r.id])}</p>` : ''}<details data-r="${r.id}"${OPENED.has(r.id) ? ' open' : ''}><summary>מה עושים ומה המקור</summary><p class="act">${esc(r.rule.a)}</p>${r.s !== 'ask' && res.shown?.[r.id] ? `<p class="why">${esc(res.shown[r.id])}</p>` : ''}${r.id === 'R01' && res.dairy ? noteHTML(DAIRY_NOTE) : ''}<p class="src">מקור: ${srcLine(r.rule)}</p></details></div></div>`;
const group = (t, rows, res) => rows.length ? `<h3 class="grp">${t} <b>${rows.length}</b></h3>${rows.map(r => reqHTML(r, res)).join('')}` : '';
const factsHTML = res => {
  const keys = Object.keys(FIELDS).filter(k => res.profile[k] !== null || ['area_m2', 'seats', 'meat_fish', 'cooking'].includes(k));
  const ch = res.mode === 'change', was = k => { const v = res.before?.[k]; return !ch || res.newFood || v === null || v === undefined ? '' : `<small class="was">היום: ${v === true ? 'כן' : v === false ? 'לא' : v}</small>`; };
  return `<h3 class="grp">${ch ? 'מה הבנו: המצב אחרי השינוי' : 'מה הבנו'}</h3><p class="sub">${ch ? 'מה שתכתבו כאן הוא המצב <b>אחרי השינוי</b>. המצב היום נשמר להשוואה, ומה שהשתנה מסומן ״חדש״.' : 'טעות? תקנו כאן, והרשימה תתעדכן מיד.'}</p><div class="facts">${keys.map(k => {
    const [l, t] = FIELDS[k], v = res.profile[k], q = res.manual?.[k] ? 'תוקן ידנית' : v !== null ? res.evidence?.[k] : '';
    return `<div><label for="f-${k}">${l}${ch ? ' <small>(אחרי השינוי)</small>' : ''}</label>${t === 'num' ? `<input id="f-${k}" data-f="${k}" type="number" min="${k === 'area_m2' ? 1 : 0}" inputmode="numeric" value="${v ?? ''}" placeholder="לא נאמר"><span class="ferr" id="e-${k}" role="alert">${numOdd(k, v)}</span>` :
      `<select id="f-${k}" data-f="${k}"><option value="">לא נאמר</option><option value="1"${v === true ? ' selected' : ''}>כן</option><option value="0"${v === false ? ' selected' : ''}>לא</option></select>`}${q ? (res.manual?.[k] || /^מ(השאלון|דף הבית)$/.test(q) ? `<q style="quotes:none">${esc(q)}</q>` : `<q>${esc(q)}</q>`) : ''}${was(k)}</div>`;
  }).join('')}</div>`;
};
const STAT = { present: 'צורף', missing: 'חסר', defect: 'לא תקין', unclear: 'לא ברור' };
function guardLine(l, manual) {
  l = { ...l, manual };
  const p = [];
  if (l.dropped.length) p.push(`נמחקו ${l.dropped.length} קביעות בלי ציטוט תואם (${l.dropped.map(esc).join(', ')})`);
  if (l.added.length) p.push(`הקוד השלים ${l.added.length} מסמכים שה-AI דילג עליהם (${l.added.map(esc).join(', ')})`);
  if (l.fixed?.length) p.push(`הקוד קרא מהטקסט ${l.fixed.map(esc).join(', ')}`);
  if (l.manual) p.push('תיקנתם עובדה, והדוח חושב מחדש בלי פנייה ל-AI');
  if (l.retried) p.push('התשובה הראשונה חזרה פגומה, והבדיקה רצה שוב');
  if (l.blocked) p.push('נחסם ניסוח שמבטיח אישור או פטור');
  return `<p class="guard"><b>בקרה:</b> ${p.join('. ') || 'כל העובדות נמצאו בטקסט, וכל הדרישות קושרו למקור'}.</p>`;
}
const moveHTML = c => `<div class="move" id="move"><h3 class="grp" style="margin-top:0">העברת התיק</h3>${c.moved ? '<p class="s-present">התיק הועבר לבדיקה מקצועית.</p><p class="sub" style="margin:0">זה לא אישור רישיון. את ההחלטה מקבלים הגורמים המוסמכים.</p>'
  : `<p class="sub">הקוד מעביר תיק רק כשכל המסמכים צורפו, אין סתירות והמכתב אושר.</p><button class="go" id="mv">העברה לבדיקה מקצועית</button>${D.block?.length ? `<div class="msg" role="alert" style="margin:12px 0 0"><b>ההעברה נעצרה.</b> קודם צריך לסגור:<ul>${D.block.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}`}</div>`;
function resultHTML(mode, res) {
  if (res.scope === 'out') return `<p class="verdict">זה מחוץ לתחום של המערכת</p><p>${esc(res.scope_reason)}</p><p class="sub">אנחנו מכסים רק בתי קפה ומסעדות בתל אביב-יפו, ולא ממציאים תשובות לשאר.</p>`;
  const Y = res.rows.filter(r => r.s === 'yes'), A = res.rows.filter(r => r.s === 'ask'), N = res.rows.filter(r => r.s === 'no');
  const areas = conflictAreas(res), flags = (res.flags.length ? `<p class="msg"><b>שימו לב:</b> ${res.flags.map(esc).join(' ')}</p>` : '') + (areas ? `<p class="msg"><b>סתירה בטקסט:</b> נאמרו שטחים שונים, ${areas.join(' ו-')} מ״ר. לא בחרנו במקומכם: עד שתכתבו את השטח הנכון תחת ״מה הבנו״, כל מה שתלוי בו מסומן לברר.</p>` : '');
  const qs = res.questions.length ? `<h3 class="grp">שאלות פתוחות</h3><ul>${res.questions.map(q => `<li>${esc(q)}</li>`).join('')}</ul>` : '';
  const askBox = `<section class="chat"><h2>שאלו על העסק שלכם</h2><p class="sub">התשובות נשענות רק על הדרישות שבדוח. בלי מקור, אין תשובה.</p><div data-log aria-live="polite">${(res.chat || []).map(chatHTML).join('')}</div>${res.chat?.length ? '' : `<div class="topics">${(mode === 'open' ? ['מה הכי דחוף לברר לפני חתימה?', 'כמה זמן ייקח לקבל היתר?', 'מה ישתנה אם אוסיף בשר לתפריט?'] : ['מה עושים קודם?', 'אילו מסמכים צריך להכין מחדש?']).map(q => `<button type="button" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>`}<form data-ask class="row"><input id="q-${mode}" aria-label="שאלה על העסק" autocomplete="off" placeholder="כתבו שאלה"><button class="go">שליחה</button></form></section>`;
  if (mode === 'desk') {
    const need = res.docs.filter(d => d.need !== 'no'), bad = need.filter(d => d.s !== 'present'), order = { defect: 0, missing: 1, unclear: 2, present: 3 };
    need.sort((a, b) => order[a.s] - order[b.s]);
    const c = caseNow()?.res === res ? caseNow() : null, sent = c?.sent && c.sent.text === res.draft, dl = c && res.diff ? diffLines(res.diff) : null;
    return `${flags}${c && D.dv !== 'case' ? `<p class="note">${D.nosave ? 'לא הצלחנו לשמור את התיק בדפדפן הזה.' : `נשמר כתיק ${c.id}. כשתגיע השלמה מהמבקש, פותחים אותו ובודקים שוב.`} <button class="ghost" data-open="${c.id}">פתיחת התיק</button></p>` : ''}${dl ? `<div class="note" id="diff"><b>${dl.length ? 'מה השתנה בהשלמה האחרונה' : 'ההשלמה האחרונה לא שינתה דבר בתיק'}</b>${dl.length ? `<ul>${dl.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>` : ''}<div class="head"><div class="strip" aria-hidden="true">${need.map(d => `<i class="k-${d.s}"></i>`).join('')}</div><p class="verdict">${bad.length ? `${bad.length === 1 ? `מסמך אחד מתוך ${need.length} דורש` : `${bad.length} מתוך ${need.length} מסמכים דורשים`} טיפול` : `כל ${need.length} המסמכים צורפו${res.mismatch?.length ? ', אבל יש פער בנתונים' : ''}`}</p><p>${esc(res.summary)}</p></div>${(res.mismatch || []).map(x => `<p class="msg"><b>פער בנתונים:</b> בקובץ ${esc(x.file)} כתוב ${x.inFile} ${x.label}, ו${x.fixed ? 'בנתון שתיקנתם' : 'בפנייה'} ${x.inMail} ${x.label}.</p>`).join('')}${(res.files || []).some(f => !f.type) ? `<p class="msg">לא זוהה: ${res.files.filter(f => !f.type).map(f => esc(f.name)).join(', ')}. צריך לפתוח ולבדוק ידנית.</p>` : ''}
<table class="stack"><thead><tr><th>מסמך</th><th>מצב</th><th>על סמך מה</th></tr></thead><tbody>${need.map(d => `<tr><td><b>${esc(d.t)}</b>${d.need === 'ask' ? '<br><span class="src">תלוי בנתון שחסר</span>' : ''}</td><td class="s-${d.s}">${c ? `<select data-doc="${d.id}" class="s-${d.s}" aria-label="מצב: ${esc(d.t)}">${Object.entries(STAT).map(([k, l]) => `<option value="${k}"${k === d.s ? ' selected' : ''}>${l}</option>`).join('')}</select>` : STAT[d.s]}</td><td>${d.file ? `<b>${esc(d.file)}</b><br>` : ''}${d.quote ? `״${esc(d.quote)}״ ` : ''}${esc(d.note)}</td></tr>`).join('')}</tbody></table>
${qs}${res.draft ? `<div class="draft"><h3 class="grp" style="margin-top:0">טיוטת תשובה</h3><textarea id="draft" aria-label="טיוטת תשובה">${esc(res.draft)}</textarea><p class="foot"><b>${FOOT}</b> <span class="src">השורה הזאת מתווספת לכל מכתב, ואי אפשר למחוק אותה.</span></p>${res.staleDraft ? '<p class="msg">תיקנתם עובדה אחרי שערכתם את הטיוטה. בדקו שהיא עדיין נכונה.</p>' : ''}<div id="abox"${sent ? ' hidden' : ''}><label class="chk"><input type="checkbox" id="okd"> קראתי, בדקתי מול התיק ואני מאשרת את הנוסח</label><button class="go" id="appr" disabled>אישור המכתב</button> <span class="src">רק אחרי אישור אפשר להעתיק ולשלוח.</span></div><div id="sbox" tabindex="-1"${sent ? '' : ' hidden'}><p class="s-present">אושר${sent ? ` ב-${when(c.sent.at)}` : ''}</p><button class="go" id="copyd">העתקה לשליחה</button> <span class="src">המערכת לא שולחת בעצמה.</span></div><p class="ferr" id="aerr" role="alert"></p></div>` : ''}${c && D.dv === 'case' ? moveHTML(c) : ''}
${factsHTML(res)}${guardLine(res.log, !!res.manual && mode !== 'desk')}`;
  }
  if (mode === 'change') {
    const ch = res.rows.filter(r => r.changed), must = ch.filter(r => r.s === 'yes'), r21 = res.rows.find(r => r.id === 'R21');
    const dn = ch.filter(r => res.done?.[r.id]).length, stay = Y.filter(r => !r.changed);
    return `${flags}<div class="head"><p class="verdict">${res.newFood ? `זה עסק חדש בנכס: ${must.length} דרישות חלות` : r21.s === 'yes' ? `נדרשת בקשה חדשה לרישיון, ${must.length} דרישות השתנו` : must.length ? `${must.length === 1 ? 'דרישה אחת השתנתה' : must.length + ' דרישות השתנו'}, וצריך לברר אם נדרשת בקשה חדשה` : 'צריך לברר אם נדרשת בקשה חדשה'}${ch.length - must.length && (res.newFood || r21.s === 'yes' || ch.length - must.length > 1) ? `, ועוד ${ch.length - must.length - (res.newFood || r21.s === 'yes' ? 0 : 1)} לבירור` : ''}</p><p>${esc(res.summary)}</p><p class="pl">טופלו ${dn} מתוך ${ch.length}</p><div class="prog"><i style="width:${ch.length ? dn / ch.length * 100 : 0}%"></i></div></div>
${Object.entries({ 1: res.newFood ? 'לפני שמשקיעים כסף בנכס' : 'לפני שמתחילים בשינוי', 2: STAGES[2], 3: res.newFood ? STAGES[3] : 'לפני שפועלים לפי השינוי' }).map(([n, t]) => { const g = ch.filter(r => r.rule.st === +n); return g.length ? `<h3 class="grp">${t} <b>${g.length}</b></h3>${g.map(r => reqHTML(r, res, true)).join('')}` : ''; }).join('')}
${qs}${stay.length ? `<details><summary>דרישות שממשיכות לחול (${stay.length})</summary>${stay.map(r => reqHTML(r, res)).join('')}</details>` : ''}${askBox}${factsHTML(res)}${guardLine(res.log, !!res.manual && mode !== 'desk')}`;
  }
  const all = [...Y, ...A], T = res.topic, vis = all.filter(r => !T || r.rule.c === T), dn = all.filter(r => res.done?.[r.id]).length;
  return `${flags}<p class="ponly">רישוי בקליק, דוח מיום ${new Date().toLocaleDateString('he-IL')}. אב-טיפוס סטודנטיאלי: עוזר להתמצא, ואינו מחליף בדיקה מול אגף רישוי עסקים.</p><div class="head"><p class="verdict">${Y.length} דרישות חלות עליכם, ועוד ${A.length} לבירור</p><p>${esc(res.summary)}</p><p class="pl">טופלו ${dn} מתוך ${all.length}</p><div class="prog"><i style="width:${all.length ? dn / all.length * 100 : 0}%"></i></div></div>
<div class="topics"><button data-topic="" aria-pressed="${!T}">הכול (${all.length})</button>${Object.entries(TOPICS).map(([k, t]) => [k, t, all.filter(r => r.rule.c === k).length]).filter(x => x[2]).map(([k, t, n]) => `<button data-topic="${k}" aria-pressed="${T === k}">${t} (${n})</button>`).join('')}</div>
${Object.entries(STAGES).map(([n, t]) => { const g = vis.filter(r => r.rule.st === +n); return g.length ? `<h3 class="grp">${t} <b>${g.length}</b></h3>${g.map(r => reqHTML(r, res, true)).join('')}` : ''; }).join('')}
${qs}<details><summary>נבדק ולא חל (${N.length})</summary><p>${N.map(r => esc(r.rule.t)).join(' · ')}</p></details><div class="row"><button class="ghost" id="copyr">העתקת הדוח</button><button class="ghost" id="prn">הדפסה או שמירה כ-PDF</button></div>${askBox}${factsHTML(res)}${guardLine(res.log, !!res.manual && mode !== 'desk')}`;
}

const chatHTML = c => `<p class="q">${esc(c.q)}</p><div class="a">${c.old ? '<p class="src">התשובה הוסרה כי תיקנתם עובדה מאז. שאלו שוב.</p>' : c.html || esc(c.wait)}</div>`;
function drawWiz() {
  const s = state.open, S = STEPS[s.step];
  main.innerHTML = `<div class="wizw"><div class="wiz"><div class="seg"><button aria-pressed="true">שאלון</button><button aria-pressed="false" data-free="1">לכתוב חופשי</button></div>
<div class="bar" aria-hidden="true">${STEPS.map((_, i) => `<i class="${i <= s.step ? 'on' : ''}"></i>`).join('')}</div><p class="sub" style="margin:0">צעד ${s.step + 1} מתוך ${STEPS.length}</p><h2 id="wh" tabindex="-1">${S.t}</h2>
${stepQ(s.step, s.wiz).map(q => q.type ? `<div class="fld"><label for="w-${q.k}">${q.l}</label>${q.h ? `<small>${q.h}</small>` : ''}${q.type === 'area' ? `<textarea id="w-${q.k}" data-w="${q.k}" maxlength="1500" placeholder="${q.ph || ''}">${esc(s.wiz[q.k])}</textarea>` : `<input id="w-${q.k}" data-w="${q.k}" type="${q.type}" ${q.type === 'number' ? `min="${q.k === 'area_m2' ? 1 : 0}" inputmode="numeric"` : 'maxlength="120"'} placeholder="${q.ph || ''}" value="${esc(s.wiz[q.k])}">`}${q.type === 'number' ? `<span class="ferr" id="n-${q.k}" role="alert">${s.nerr?.[q.k] || numOdd(q.k, s.wiz[q.k] ?? '')}</span>` : ''}</div>`
    : `<fieldset class="fld"><legend>${q.l}</legend>${q.h ? `<small>${q.h}</small>` : ''}<div class="pick" style="margin-top:8px">${YN.map(([v, l]) => `<label><input type="radio" name="w-${q.k}" data-w="${q.k}" value="${v}"${s.wiz[q.k] === v ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div></fieldset>`).join('')}
${s.werr ? `<p class="msg">${s.werr}</p>` : ''}<div class="row"><button class="go" id="wn">${s.step === STEPS.length - 1 ? 'הפקת הדוח' : 'הלאה'}</button>${s.step ? '<button class="ghost" id="wb">חזרה</button>' : ''}</div></div><aside>${slipSeen = null, shopBox(wizProfile())}<div class="slip" id="slip" aria-live="polite">${slipHTML(wizProfile())}</div></aside></div>`;
}
function drawWizOut() {
  main.innerHTML = `<div class="row" style="margin:0 0 18px"><button class="ghost" id="wedit">חזרה לשאלון</button><button class="ghost" id="stop" hidden>עצירה</button><button class="ghost" id="wnew">עסק אחר</button><button id="go" hidden></button></div><section id="out" aria-live="polite" style="max-width:860px"></section>`;
  paint('open');
}
const stTag = c => { const s = caseState(c); return `<span class="st st-${s}">${CASESTATE[s]}</span>`; };
const dropHTML = `<div class="drop" id="drop"><label class="ghost" for="fin">צירוף מסמכים</label><input id="fin" type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp"><span class="src">או גרירה לכאן. PDF או תמונה, עד ${MAX_FILES}. רק מסמכים מומצאים: הקבצים נשלחים ל-Gemini, ובמסלול החינמי גוגל עשויה להשתמש בהם.</span><ul id="files"></ul></div>`;
const deskSeg = () => `<div class="seg"><button aria-pressed="${D.dv !== 'list' && D.dv !== 'case'}" data-dv="new">פנייה חדשה</button><button aria-pressed="${D.dv === 'list' || D.dv === 'case'}" data-dv="list">תיקים (${D.cases.length})</button></div>`;
function drawList() {
  const order = { check: 0, ready: 1, wait: 2, moved: 3 }, list = [...D.cases].sort((a, b) => order[caseState(a)] - order[caseState(b)] || b.log.at(-1).at - a.log.at(-1).at);
  main.innerHTML = `${deskSeg()}<h2>התיקים</h2><p class="sub">מה שמחכה לך מופיע ראשון. התיקים נשמרים רק בדפדפן הזה.</p>${list.length ? `<table class="stack"><thead><tr><th>תיק</th><th>מצב</th><th>מה פתוח</th><th>עדכון אחרון</th><th></th></tr></thead><tbody>${list.map(c => { const o = openDocs(c.res).length; return `<tr><td><b>${esc(c.name)}</b><br><span class="src">תיק ${c.id}</span></td><td>${stTag(c)}</td><td>${o ? `${o === 1 ? 'מסמך אחד' : o + ' מסמכים'}` : 'כל המסמכים צורפו'}</td><td>${esc(c.log.at(-1).t)}<br><span class="src">${when(c.log.at(-1).at)}</span></td><td><button class="ghost" data-open="${c.id}">פתיחה</button></td></tr>`; }).join('')}</tbody></table>` : '<div class="empty"><b>עוד אין תיקים</b><p style="margin:6px 0 0">בודקים פנייה חדשה, והיא נשמרת כאן כתיק.</p></div>'}`;
}
function drawCase() {
  const c = caseNow(), src = CASES.find(x => x.input === c.input), n = c.log.filter(l => l.t === 'התקבלה השלמה').length, eg = src?.next?.[n];
  main.innerHTML = `${deskSeg()}<div class="two case"><section><p class="sub" style="margin:0">תיק ${c.id}</p><h2>${esc(c.name)}</h2><p id="cst">${stTag(c)}</p>
<label for="in-desk" style="font-weight:700">הגיעה השלמה מהמבקש?</label><p class="sub">מדביקים רק את ההודעה החדשה. מה שכבר התקבל נשמר.</p>
<textarea id="in-desk" maxlength="4000" style="min-height:130px">${esc(D.finput ?? '')}</textarea>${dropHTML}<p class="ferr" id="cerr" role="alert"></p>
<div class="row"><button class="go" id="go">בדיקה חוזרת</button><button class="ghost" id="stop" hidden>עצירה</button></div>
${eg ? `<div class="eg"><p>או נסו דוגמה</p><button data-next="${n}">${esc(eg.name)}</button></div>` : ''}
</section><section id="out" aria-live="polite"></section><section><h3 class="grp" style="margin-top:0">מה קרה בתיק</h3><ol class="log" id="log"></ol><button class="ghost" id="cdel">${D.del ? 'למחוק לתמיד?' : 'מחיקת התיק'}</button></section></div>`;
  paint('desk'); drawFiles();
}
const logHTML = c => c.log.map(l => `<li><b>${esc(l.t)}</b> <span class="src">${when(l.at)}</span>${l.files?.length ? `<br><span class="src">קבצים: ${l.files.map(esc).join(', ')}</span>` : ''}${l.flags ? '<br><span class="s-unclear">זוהה ניסיון להנחות את המערכת</span>' : ''}${l.list?.length ? `<ul>${l.list.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${l.text || l.letter ? `<details><summary>${l.letter ? 'המכתב' : 'ההודעה'}</summary><p class="pre">${esc(l.letter || l.text)}</p></details>` : ''}</li>`).reverse().join('');
const setView = (v, id) => { if (D.busy) D.ctl?.abort(); Object.assign(D, { dv: v, files: [], ferr: '', stale: null, block: null, del: false, error: '', finput: '' }); if (id) { D.cid = id; D.res = caseNow().res; } if (v === 'new') { D.cid = null; D.res = null; D.input = ''; } save(); draw(); scrollTo(0, 0); };
function draw() {
  $('#tabs').innerHTML = Object.entries(TABS).map(([k, t]) => `<button role="tab" data-tab="${k}" aria-selected="${k === state.tab}">${t}</button>`).join('');
  document.body.dataset.tab = state.tab; document.body.classList.toggle('nt', state.tab === 'home' && SIM.after_midnight);
  if (state.tab === 'home') return drawHome();
  if (state.tab === 'open' && !state.open.free) return state.open.view ? drawWizOut() : drawWiz();
  if (state.tab === 'tests') return drawTests();
  if (state.tab === 'rules') return drawRules();
  if (state.tab === 'desk' && D.dv === 'list') return drawList();
  if (state.tab === 'desk' && D.dv === 'case') return caseNow() ? drawCase() : (D.dv = 'list', drawList());
  const m = state.tab, M = MODES[m], s = state[m];
  main.innerHTML = `${m === 'desk' ? deskSeg() : ''}<div class="two"><section>${m === 'open' ? '<div class="seg"><button aria-pressed="false" data-free="0">שאלון</button><button aria-pressed="true">לכתוב חופשי</button></div>' : ''}<h2>${M.h}</h2><p class="sub">${M.sub}</p>
<textarea id="in-${m}" maxlength="4000" aria-label="${M.h}">${esc(s.input ?? '')}</textarea>${m === 'desk' ? dropHTML : ''}
<div class="row"><button class="go" id="go">${M.btn}</button><button class="ghost" id="stop" hidden>עצירה</button></div>
<div class="eg"><p>או נסו דוגמה</p>${CASES.filter(c => c.mode === m && !c.steps).map(c => `<button data-case="${c.id}">${esc(c.name)} <small>${esc(c.kind)}</small></button>`).join('')}</div></section>
<section id="out" aria-live="polite"></section></div>`;
  paint(m); if (m === 'desk') drawFiles();
}
function paint(m) {
  const s = state[m], out = $('#out'); if (!out || state.tab !== m) return;
  const inCase = m === 'desk' && s.dv === 'case' && caseNow();
  $('#go').disabled = !!s.busy; $('#stop').hidden = !s.busy;
  if (inCase) { $('#cerr').textContent = s.error || ''; $('#cst').innerHTML = stTag(inCase); $('#log').innerHTML = logHTML(inCase); }
  out.innerHTML = s.busy ? `<div class="empty"><p class="verdict">קורא ומצליב מול ${RULES.length} דרישות</p><p id="prog">${esc(s.prog || 'מתחיל')}</p></div>`
    : s.error && !inCase ? `<p class="msg">${esc(s.error)}</p>`
    : s.res ? (s.res.saved ? `<p class="msg" id="saved"><b>Google לא ענתה עכשיו.</b> זו תשובת AI ששמרנו לדוגמה הזאת ב-${esc(s.res.saved)}. הבדיקה בקוד רצה עליה מחדש.</p>` : '') + (s.res.noai ? '<p class="msg" id="noai"><b>ה-AI לא זמין עכשיו.</b> הדוח חושב מהתשובות שלכם בשאלון, ואת התפריט קרא הקוד. בדקו את ״מה הבנו״ בסוף הדוח.</p>' : '') + resultHTML(m, s.res)
    : `<div class="empty"><b>מה תקבלו</b><ol>${MODES[m].get.map(x => `<li>${x}</li>`).join('')}</ol></div>`;
}
async function go(m, text, known) {
  if (m === 'desk' && D.dv === 'case') return goCase();
  const s = state[m], input = text ?? $('#in-' + m).value.trim();
  if (input.length < 12) { s.error = 'כתבו לפחות משפט אחד, או בחרו דוגמה.'; s.res = null; return paint(m); }
  // קובץ שנשאר מפנייה אחרת: שואלים לפני שבודקים, ולא מוחקים לבד
  if (m === 'desk') {
    const old = (s.files || []).filter(f => f.used && f.used !== input && f.keep !== input);
    if (old.length) { s.stale = old.map(f => f.name); s.input = input; save(); drawFiles(); return $('#stale')?.scrollIntoView({ block: 'center' }); }
    s.stale = null; for (const f of s.files || []) f.used = input; drawFiles();
  }
  Object.assign(s, { input: text ? s.input : input, busy: true, error: '', res: null, prog: '', ctl: new AbortController() }); save(); paint(m);
  if (innerWidth <= 900) $('#out').scrollIntoView({ block: 'start' });
  const t0 = Date.now(), tick = setInterval(() => {
    const n = Math.round((Date.now() - t0) / 1000); s.prog = `${n} שניות. בדרך כלל לוקח עד 15${n > 20 ? ', וכרגע יש עומס' : ''}.`;
    const p = $('#prog'); if (p && state.tab === m) p.textContent = s.prog;
  }, 1000);
  try {
    s.res = await run(m, input, null, s.ctl.signal, known, m === 'desk' ? s.files : []);
    if (m === 'desk' && s.res.scope !== 'out') {
      const old = D.cases.find(c => c.id === D.cid && c.input === input && c.log.length === 1), id = old?.id ?? Math.max(0, ...D.cases.map(c => c.id)) + 1;
      if (old) D.cases = D.cases.filter(c => c !== old); D.cases.push(newCase(id, input, s.res)); D.cid = id; saveCases();
    }
  } catch (e) { s.error = errText(e); }
  clearInterval(tick); s.busy = false; save(); if (m === 'desk' && state.tab === m) draw(); else paint(m);
  if (state.tab === m && !s.error) seeResult();
}
// כשהתוצאה מוכנה היא תמיד על המסך
function seeResult() { const t = $('#out')?.getBoundingClientRect().top; if (t !== undefined && (t < 0 || t > innerHeight * .5)) $('#out').scrollIntoView({ block: 'start' }); }
async function goCase() {
  const c = caseNow(), files = D.files || [], input = $('#in-desk').value.trim() || (files.length ? 'מצורפים קבצים להשלמת הבקשה.' : '');
  if (input.length < 12) { D.error = 'הדביקו את ההודעה של המבקש, או צרפו קובץ.'; return paint('desk'); }
  const ctl = new AbortController(); Object.assign(D, { finput: input, busy: true, error: '', block: null, ctl, prog: '' }); save(); paint('desk');
  const t0 = Date.now(), tick = setInterval(() => { D.prog = `${Math.round((Date.now() - t0) / 1000)} שניות. בדרך כלל לוקח עד 15.`; const p = $('#prog'); if (p) p.textContent = D.prog; }, 1000);
  try {
    const next = await run('desk', input, null, ctl.signal, {}, files, { files: !!c.res.files || files.length > 0 });
    addRound(c, input, next); saveCases(); Object.assign(D, { files: [], finput: '' });
  } catch (e) { if (D.ctl === ctl) D.error = errText(e); }
  clearInterval(tick); if (D.ctl !== ctl) return; D.busy = false; save(); if (state.tab === 'desk') { draw(); if (!D.error) seeResult(); }
}
const pack = r => r && JSON.stringify({ ...r, rows: undefined, asking: false });
const save = () => { try { sessionStorage.setItem('rb', JSON.stringify({ inputs: Object.fromEntries(Object.keys(MODES).map(k => { const { input, wiz, step, free, view, res, cid, dv, finput } = state[k]; return [k, { input, wiz, step, free, cid, dv, finput, view: view && !!res, res: k === 'desk' && cid ? undefined : pack(res) }]; })) })); } catch {} };

function drawTests() {
  const T = state.tests, ALL = [...CASES, ...FIXES], rows = ALL.map(c => T.rows[c.id] || !T.running && !Object.keys(T.rows).length && RECORDED?.version === PROMPT_VERSION && RECORDED.rows.find(r => r.id === c.id) || null), done = rows.filter(Boolean), pass = done.filter(r => r.pass).length;
  const past = (T.past || []).slice(0, 8);
  main.innerHTML = `<h2>${ALL.length} בדיקות</h2><p class="sub">${CASES.length} בדיקות רצות מול ה-AI. ${FIXES.length} בדיקות של תיקונים רצות בלי AI: מזינים לבקרה תשובה שגויה ובודקים שהקוד מתקן. התוצאה נבדקת בקוד מול מה שציפינו מראש, וגם כישלון נשמר.</p>
<p class="score">${done.length ? `${pass} מתוך ${done.length} עברו` : 'עדיין לא הורץ'}</p><p class="sub">${T.note ? esc(T.note) : !Object.keys(T.rows).length && RECORDED?.version === PROMPT_VERSION ? `גרסה ${PROMPT_VERSION}, הרצה מיום ${esc(new Date(RECORDED.at).toLocaleDateString('he-IL'))}. ${RECORDED.note ? esc(RECORDED.note) + ' ' : ''}אפשר להריץ שוב מכאן.` : `גרסה ${PROMPT_VERSION}`}</p>
<div class="row" style="margin-bottom:18px"><button class="go" id="runall"${T.running ? ' disabled' : ''}>${T.running ? 'מריץ' : 'הרצת כל הבדיקות'}</button>${T.running ? '' : `<button class="ghost" id="runfix">רק התיקונים, בלי AI</button><button class="ghost" id="runlive">כל התיקונים מול ה-AI (${FIXES.filter(c => c.live).length} פניות)</button><button class="ghost" id="runlast">הסבב האחרון מול ה-AI (${FIXES.filter(c => c.live && c.id[0] === 'G').length} פניות)</button>`}${past.length && !T.running ? '<button class="ghost" id="copyt">העתקת התוצאות</button>' : ''}</div>
<table class="stack"><thead><tr><th>מסך</th><th>מקרה</th><th>ציפינו</th><th>יצא בפועל</th><th>עבר?</th></tr></thead><tbody>${ALL.map((c, i) => { const r = rows[i]; return `<tr><td>${MODES[c.mode].tab}</td><td><b>${esc(c.name)}</b><br><span class="src">${esc(c.kind)}</span>${c.live && !T.running ? `<br><button class="ghost" data-one="${c.id}">מול ה-AI</button>` : ''}</td><td>${esc(c.expect)}</td><td>${T.now === c.id ? 'רץ עכשיו' : r ? (r.live ? '<b>מול ה-AI:</b> ' : '') + esc(r.actual) : ''}</td><td class="${r ? r.pass ? 's-present' : 's-missing' : ''}">${r ? r.pass ? 'עבר' : 'נכשל' : ''}</td></tr>`; }).join('')}</tbody></table>
${past.length ? `<h3 class="grp">הרצות קודמות</h3><ul>${past.map(p => `<li>${esc(new Date(p.at).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }))}: ${p.rows.filter(r => r.pass).length} מתוך ${p.rows.length}, גרסה ${esc(p.version)}${p.rows[0]?.model ? `, ${esc([...new Set(p.rows.map(r => r.model))].join(' + '))}` : ''}</li>`).join('')}</ul>` : ''}`;
}
// kind: all = הבדיקות מול ה-AI ואחריהן התיקונים בלי AI, fix = התיקונים בלי AI, live = התיקונים מול ה-AI. בין פניות ל-AI מחכים 6 שניות
async function runAll(kind = 'all') {
  const T = state.tests, list = kind === 'all' ? [...CASES, ...FIXES] : kind === 'fix' ? FIXES : FIXES.filter(c => c.live && (kind === 'live' || kind === 'last' && c.id[0] === 'G' || c.id === kind));
  T.running = true; if (kind === 'all') T.rows = {}; const rows = []; let last = 0;
  for (const c of list) {
    const viaAI = !c.raw || !['all', 'fix'].includes(kind);
    T.now = c.id; T.note = `מריץ ${rows.length + 1} מתוך ${list.length}`; if (state.tab === 'tests') drawTests();
    if (viaAI && last) await new Promise(ok => setTimeout(ok, Math.max(0, last + 6500 - Date.now())));
    const t0 = Date.now(); let r;
    try {
      let res = viaAI ? null : runFix(c), got = [];
      // בדיקת תיק: הפנייה ואחריה כל השלמה, עם הפסקה בין הפניות ל-AI
      const step = async (x, follow) => { const f = x.files ? await loadSamples(x.files) : [], r = await run(c.mode, x.input, null, null, {}, f, follow && { files: f.length > 0 || got.some(g => g.files) }); got.push(r); };
      for (let n = 0; !res; n++) try {
        while (got.length <= (c.steps?.length || 0)) { if (got.length) await new Promise(ok => setTimeout(ok, 6500)); await step(got.length ? c.steps[got.length - 1] : c, got.length > 0); }
        res = c.steps ? buildCase(c, got) : got[0];
      } catch (e) {
        if (e?.code !== 'rate_limited' || n === 3) throw e;
        T.note = `הגענו למכסה לדקה. ממשיך לבד בעוד חצי דקה (${rows.length} מתוך ${list.length} הושלמו)`; if (state.tab === 'tests') drawTests();
        await new Promise(ok => setTimeout(ok, 30000));
      }
      const ch = c.check(res), bad = ch.filter(x => !x[1]);
      r = { id: c.id, pass: !bad.length, actual: bad.length ? 'לא התקיים: ' + bad.map(x => x[0]).join(', ') : ch.map(x => x[0]).join(', '), result: JSON.stringify({ ...res, case: undefined, rows: res.rows?.map(x => ({ id: x.id, s: x.s, changed: !!x.changed })) }) };
    } catch (e) {
      if (['no_key', 'rate_limited'].includes(e?.code)) { T.note = errText(e); break; }
      r = { id: c.id, pass: false, actual: errText(e), result: '' };
    }
    if (viaAI) last = Date.now();
    r.live = viaAI && !!c.raw; r.sec = Math.round((Date.now() - t0) / 1000); r.model = viaAI ? state.model : 'בלי AI'; rows.push(r); T.rows[c.id] = r;
  }
  T.running = false; T.now = null;
  if (kind !== 'all' && rows.length === list.length) T.note = `${kind === 'fix' ? 'התיקונים, בלי AI' : kind === 'live' ? 'כל התיקונים מול ה-AI' : kind === 'last' ? 'הסבב האחרון מול ה-AI' : list[0].name}: ${rows.filter(r => r.pass).length} מתוך ${rows.length} עברו`;
  if (kind === 'all' && rows.length === list.length) {
    T.note = `גרסה ${PROMPT_VERSION}`;
    const rec = { at: new Date().toISOString(), version: PROMPT_VERSION, rows }; T.past = [rec, ...(T.past || [])];
    try { localStorage.setItem(RUNS, JSON.stringify(T.past.slice(0, 5))); T.note += '. ההרצה נשמרה בדפדפן הזה'; } catch {}
  }
  if (state.tab === 'tests') drawTests();
}
function drawRules() {
  main.innerHTML = `<h2>מה משותף לכל המסכים</h2><p class="sub">בסיס ידע אחד, הגדרת תפקיד אחת ובקרה אחת. מסך שמתעדכן כאן מתעדכן בכולם.</p>
<div class="cols"><div><h3>מה ה-AI עושה</h3><ul><li>הופך טקסט חופשי לעובדות, עם ציטוט</li><li>מזהה מסמכים, חתימות ומספרים בקבצים</li><li>מנסח טיוטת תשובה ועונה על שאלות המשך</li></ul></div>
<div><h3>מה הקוד בודק</h3><ul><li>עובדה בלי ציטוט תואם נמחקת</li><li>כל ${RULES.length} הדרישות נבדקות, גם אם ה-AI שכח</li><li>ההסברים, השאלות והסיכום נכתבים בקוד, מאותן עובדות</li><li>ניסוח שמבטיח אישור או פטור נחסם</li><li>תיק עובר הלאה רק כשהכול צורף ועובדת אישרה את המכתב</li></ul></div>
<div><h3>מה עדיין מדומה</h3><ul><li>אין חיבור למערכת הרישוי העירונית</li><li>המערכת רואה אם יש חתימה, אבל לא בודקת אם היא אמיתית</li><li>התיקים נשמרים רק בדפדפן הזה</li><li>הדרישות עודכנו ידנית מהמקורות</li></ul></div></div>
<h3 class="grp">${RULES.length} הדרישות בבסיס הידע</h3><div class="req"><h3>${esc(DAIRY_NOTE.t)}<span class="tag">הבהרה</span></h3>${noteHTML({ ...DAIRY_NOTE, t: '' })}</div>${RULES.map(r => `<div class="req"><h3>${esc(r.t)}${r.conflict ? '<span class="tag">סתירה בין מקורות</span>' : ''}</h3><p>${esc(r.d({}, []))}</p><p class="src">מקור: ${srcLine(r)}</p></div>`).join('')}`;
}
// חזית העסק: ציור שמגיב לנתונים, ופתק דרישות שמחושב באותם כללים של הדוח. בלי פנייה ל-AI
const SIM = { area_m2: 40, seats: 25, meat_fish: false, cooking: false, outdoor: true, after_midnight: false, alcohol: false };
const SIMSET = new Set(); // רק מה שהמשתמש נגע בו עובר לשאלון
const SIMQ = [['meat_fish', 'בשר או דגים בתפריט'], ['cooking', 'מבשלים או מטגנים'], ['outdoor', 'שולחנות על המדרכה'], ['alcohol', 'אלכוהול'], ['after_midnight', 'פתוח אחרי חצות']];
const simProfile = o => ({ ...Object.fromEntries(Object.keys(FIELDS).map(k => [k, null])), new_chimney: o.cooking === false ? false : null, winter_enclosure: false, raw_fish: false, ...o });
function shopSVG(p) {
  const night = p.after_midnight === true, t = Math.max(0, Math.min(1, ((p.area_m2 ?? 40) - 15) / 185)), W = Math.round(300 + 190 * t), x = 320 - W / 2, R = x + W;
  const C = { wall: night ? '#B9C4EE' : '#fff', shade: night ? '#94A2DB' : '#DCE9EE', win: night ? '#FFC63B' : '#8CCBE0', green: '#0B4A3A', pink: '#FF8FB1', red: '#D93A1A', sun: '#FFC63B', ink: '#0D2B22' };
  const doorX = R - 74, wx = x + 16, ww = doorX - wx - 12, n = Math.min(12, Math.ceil((p.seats ?? 0) / 10)), skin = ['#8A5A3C', '#E9B48C', '#C98A5E', '#F1C9A5'], top = [C.red, '#1B6FA8', C.green, C.pink];
  const people = Array.from({ length: n }, (_, i) => { const cx = wx + ww * (i + .5) / n, y = i % 2 ? 332 : 326; return `<circle cx="${cx}" cy="${y}" r="9" fill="${skin[i % 4]}"/><path d="M${cx - 13} 366v-14a13 13 0 0 1 26 0v14z" fill="${top[(i * 3 + 1) % 4]}"/>`; }).join('');
  const nw = Math.max(3, Math.floor((W - 30) / 62)), gap = (W - 30) / nw, wins = y => Array.from({ length: nw }, (_, i) => `<rect x="${x + 15 + gap * i + 6}" y="${y}" width="${gap - 12}" height="34" fill="${i % 3 === 1 && night ? '#3B4A92' : C.win}"/>`).join('');
  const aw = W + 20, ns = Math.round(aw / 26 / 2) * 2 + 1, sw = aw / ns, awn = Array.from({ length: ns }, (_, i) => `<path d="M${x + 4 + (W - 8) / ns * i} 232h${(W - 8) / ns}L${x - 10 + sw * (i + 1)} 268h${-sw}z" fill="${i % 2 ? '#fff' : C.pink}"/>`).join('');
  const table = (cx, c) => `<path d="M${cx} 352v92" stroke="${C.ink}" stroke-width="4"/><path d="M${cx - 50} 362a50 34 0 0 1 100 0z" fill="${c}"/><path d="M${cx - 17} 362a17 34 0 0 1 34 0z" fill="#fff" opacity=".55"/><path d="M${cx - 28} 420h56M${cx - 42} 446v-34M${cx - 42} 430h16v16M${cx + 42} 446v-34M${cx + 42} 430h-16v16" fill="none" stroke="${C.ink}" stroke-width="4"/>`;
  const sign = p.meat_fish === true ? 'מסעדה' : p.meat_fish === false ? 'בית קפה' : 'העסק שלכם';
  return `<svg viewBox="52 0 536 470" role="img" aria-label="${sign}, ${p.area_m2 ?? 'שטח לא ידוע'}${p.area_m2 ? ' מ״ר' : ''}, ${p.seats ?? 0} מקומות${p.outdoor ? ', שולחנות בחוץ' : ''}${night ? ', לילה' : ''}">
${night ? `<path d="M500 -62a34 34 0 1 0 34 46 28 28 0 0 1-34-46z" fill="${C.sun}"/><g fill="#fff"><circle cx="66" cy="20" r="2.5"/><circle cx="300" cy="-50" r="2.5"/><circle cx="400" cy="6" r="2"/><circle cx="568" cy="30" r="2.5"/></g>` : `<circle cx="500" cy="-26" r="32" fill="${C.sun}"/>`}
<path d="M-3000 400H4000V3000H-3000z" fill="${night ? '#5A67A8' : '#C9CFC6'}"/><path d="M-3000 400H4000v7H-3000z" fill="${night ? '#4A568F' : '#AEB6AB'}"/>
${p.cooking ? `<path d="M${x + 44} 14h26v50h-26z" fill="${C.shade}"/><path d="M${x + 39} 10h36v9h-36z" fill="${C.ink}"/><g class="smoke" fill="${night ? '#DDE3FA' : '#fff'}"><circle cx="${x + 62}" cy="-8" r="11"/><circle cx="${x + 78}" cy="-26" r="15"/><circle cx="${x + 101}" cy="-48" r="19"/></g>` : ''}
<path d="M${x} 58h${W}v342h${-W}z" fill="${C.wall}"/><path d="M${x - 7} 50h${W + 14}v12h${-W - 14}z" fill="${C.shade}"/>${wins(76)}${wins(134)}
<path d="M${x - 14} 152h${W * .62}a16 16 0 0 1 16 16v10H${x - 14}z" fill="${C.wall}"/><path d="M${x - 14} 178h${W * .62 + 16}v6H${x - 14}z" fill="${C.shade}"/>
<path d="M${x} 192h${W}v208h${-W}z" fill="${C.green}"/><text x="320" y="225" text-anchor="middle" font-family="Karantina" font-weight="700" font-size="40" fill="#fff">${sign}</text>
<path d="M${wx} 262h${ww}v116h${-ww}z" fill="${night ? '#FFD66E' : '#FFF0B8'}"/>${p.alcohol ? `<path d="M${wx + 8} 306h${Math.min(ww - 16, 130)}v4H${wx + 8}z" fill="${C.ink}"/>${[C.green, C.red, '#1B6FA8', C.green, '#8A5A3C', C.red].map((c, i) => `<path d="M${wx + 16 + i * 20} 306v-18l4-5v-9h5v9l4 5v18z" fill="${c}"/>`).join('')}` : ''}
${people}<path d="M${wx} 362h${ww}v16h${-ww}z" fill="#B5651D"/>
<path d="M${doorX} 262h58v138h-58z" fill="${C.red}"/><path d="M${doorX + 9} 274h40v70h-40z" fill="${night ? '#FFD66E' : '#FFF0B8'}"/><circle cx="${doorX + 11}" cy="360" r="4" fill="${C.sun}"/>${awn}
${p.outdoor ? table(x + 34, C.sun) + table(x + 156, C.red) : ''}</svg>`;
}
let slipSeen = null;
function slipHTML(p) {
  const rows = evalRules(p, null), Y = rows.filter(r => r.s === 'yes'), A = rows.filter(r => r.s === 'ask'), now = Object.fromEntries(Y.map(r => [r.id, slipName(r, p)])), old = slipSeen; slipSeen = now;
  const a = isA(p), R2 = rows.find(r => r.id === 'R02'), days = R2.s === 'yes' ? [...R2.d.matchAll(/(\d+) (?:ימים|ימי|יום)/g)].pop()?.[1] : null;
  return `<p class="sl-t">${a === null ? 'סוג הרישיון עוד לא ידוע' : a ? 'רישיון למסעדה, פריט 4.2 א׳' : 'רישיון לבית קפה, פריט 4.2 ב׳'}</p>
<p class="sl-n"><b>${days ?? '?'}</b><span>${days ? 'ימים לקבלת היתר, לפי המדריך העירוני' : 'המסלול עוד לבירור'}</span></p>
<p class="sl-c">${Y.length} דרישות חלות</p><ul>${Y.map(r => `<li${old && old[r.id] !== now[r.id] ? ' class="in"' : ''}>${esc(now[r.id])}</li>`).join('')}</ul>${A.length ? `<p class="sl-a">ועוד ${A.length} לבירור</p>` : ''}`;
}
function miniHTML(p, before) {
  const Y = evalRules(p, null).filter(r => r.s === 'yes'), d = $('.sl-n b')?.textContent, n = before && (Y.filter(r => !before[r.id]).pop() || Y.filter(r => before[r.id] !== slipName(r, p)).pop());
  return `<b>${Y.length} דרישות${d && d !== '?' ? `, ${d} ימים` : ''}</b>${n ? `<span>${before[n.id] ? 'השתנה' : 'נוסף'}: ${esc(slipName(n, p).replace(': ', ', '))}</span>` : ''}`;
}
const wizProfile = () => { const w = state.open.wiz, { home, ...k } = wizKnown(w), m = w.menu || ''; return simProfile({ ...k, meat_fish: k.meat_fish ?? (meatIn(m) ? true : NOFISH.test(m) ? false : null) }); };
const shopBox = p => `<div class="shop${p.after_midnight === true ? ' night' : ''}" id="shop">${shopSVG(p)}</div>`;
function repaintShop(p) { const s = $('#shop'); if (s) { s.innerHTML = shopSVG(p); const n = p.after_midnight === true; s.classList.toggle('night', n); $('.hero')?.classList.toggle('night', n); document.body.classList.toggle('nt', n && state.tab === 'home'); } const was = slipSeen; if ($('#slip')) $('#slip').innerHTML = slipHTML(p); if ($('#mini')) $('#mini').innerHTML = miniHTML(p, was); }
function drawHome() {
  const p = simProfile(SIM), eg = (m, ids) => ids.map(i => { const c = CASES.find(x => x.id === i); return `<button data-eg="${m}:${i}">${esc(c.name)}</button>`; }).join('');
  slipSeen = null;
  main.innerHTML = `<section class="hero${SIM.after_midnight ? ' night' : ''}"><div class="w"><div class="ctl"><h1>מה צריך כדי לפתוח פה?</h1><p class="lead">שנו את העסק, וראו מיד אילו דרישות רישוי חלות עליו בתל אביב-יפו.</p>
<label class="rng">שטח <b id="v-area_m2">${SIM.area_m2} מ״ר</b><input type="range" data-sim="area_m2" min="15" max="200" step="5" value="${SIM.area_m2}"></label>
<label class="rng">מקומות ישיבה <b id="v-seats">${SIM.seats}</b><input type="range" data-sim="seats" min="0" max="120" step="5" value="${SIM.seats}"></label>
<div class="tog">${SIMQ.map(([k, l]) => `<label><input type="checkbox" data-sim="${k}"${SIM[k] ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div></div>
${shopBox(p)}<div class="slipw"><div class="slip" id="slip" aria-live="polite">${slipHTML(p)}</div><button class="go" id="simgo">להמשיך עם העסק הזה</button></div></div><button class="mini" id="mini" aria-hidden="true" tabindex="-1"></button></section>
<div class="ways"><section class="wy-c"><h2>כבר יש לכם עסק?</h2><p>לפני שמרחיבים, מחליפים תפריט או מוציאים שולחנות: בדקו אם השינוי דורש בקשה חדשה.</p><button class="go" data-tab="change">בדיקת שינוי בעסק</button><p class="tryl">או לראות דוגמה</p><div class="tries">${eg('change', ['B1', 'B3', 'B4'])}</div></section>
<section class="wy-d"><h2>עובדים במחלקת הרישוי?</h2><p>הדביקו פנייה וקבלו תיק: מה צורף, מה חסר, וטיוטת תשובה שמחכה לאישור שלכם.</p><button class="go" data-tab="desk">בדיקת פנייה</button><p class="tryl">או לראות דוגמה</p><div class="tries">${eg('desk', ['C2', 'C3', 'C4'])}</div></section></div>
<p class="how">ה-AI קורא את מה שכתבתם ומצטט כל עובדה. ${RULES.length} כללים בקוד קובעים מה חל, כל אחד עם מקור. ההחלטה נשארת אצל אנשים. <button class="lnk" data-tab="rules">כל הכללים והמקורות</button></p>`;
  $('#mini').innerHTML = miniHTML(p);
}
function simToWiz() {
  const home = Object.fromEntries([...SIMSET].map(k => [k, typeof SIM[k] === 'number' ? String(SIM[k]) : SIM[k] ? '1' : '0'])), w = { ...state.open.wiz };
  for (const k in w.home || {}) if (w[k] === w.home[k]) delete w[k]; // בחירה קודמת מדף הבית, שלא תוקנה בשאלון
  Object.assign(state.open, { wiz: { ...w, ...home, home }, step: 0, free: false, view: false, res: null, error: '' }); save(); location.hash = 'open';
}
document.addEventListener('input', e => {
  const k = e.target.dataset?.sim; if (k) { SIMSET.add(k); SIM[k] = e.target.type === 'checkbox' ? e.target.checked : Number(e.target.value); const v = $('#v-' + k); if (v) v.textContent = k === 'area_m2' ? SIM[k] + ' מ״ר' : SIM[k]; repaintShop(simProfile(SIM)); }
  else if (e.target.dataset?.w) { const k = e.target.dataset.w, n = $('#n-' + k); if (n) n.textContent = numOdd(k, e.target.value); setTimeout(() => $('#shop') && repaintShop(wizProfile())); }
});
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'simgo') simToWiz();
  if (b.id === 'mini') $('#slip').scrollIntoView({ block: 'start', behavior: 'smooth' });
  // דוגמה מדף הבית: עוברים למסך, טוענים אותה ומריצים
  if (b.dataset.eg) { const [m, id] = b.dataset.eg.split(':'); if (m === 'desk') Object.assign(D, { dv: 'new', cid: null, res: null }); show(m); history.replaceState(null, '', '#' + m); loadCase(m, id).then(() => go(m)); }
});
// פרטים שנפתחו נשארים פתוחים אחרי סימון ״טופל״
const OPENED = new Set();
document.addEventListener('toggle', e => { const r = e.target.dataset?.r; if (r) OPENED[e.target.open ? 'add' : 'delete'](r); }, true);
addEventListener('beforeprint', () => document.querySelectorAll('details[data-r]').forEach(d => d.open = true));
async function loadCase(m, id) {
  const c = CASES.find(x => x.id === id); if (state[m].busy) return;
  if (m === 'desk') { D.cid = null; D.files = []; D.ferr = ''; D.stale = null; if (c.files) { try { D.files = await loadSamples(c.files); } catch { D.ferr = 'קובצי הדוגמה לא נטענו. נסו שוב.'; } } drawFiles(); }
  $('#in-' + m).value = state[m].input = c.input; state[m].res = null; state[m].error = ''; save(); paint(m); $('#in-' + m).scrollIntoView({ block: 'center' });
}
const show = t => { state.tab = TABS[t] ? t : 'home'; draw(); scrollTo(0, 0); };
addEventListener('hashchange', () => show(location.hash.slice(1)));
document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return; const m = state.tab;
  if (b.dataset.tab) { if (location.hash.slice(1) === b.dataset.tab) show(b.dataset.tab); else location.hash = b.dataset.tab; }
  else if (b.dataset.free) { state.open.free = b.dataset.free === '1'; state.open.view = false; save(); draw(); }
  else if (b.id === 'wb') { state.open.step--; state.open.werr = ''; save(); draw(); $('#wh').focus(); }
  else if (b.id === 'wedit') { state.open.ctl?.abort(); state.open.view = false; draw(); }
  else if (b.id === 'wnew') { state.open.ctl?.abort(); Object.assign(state.open, { wiz: {}, step: 0, view: false, res: null, error: '' }); save(); draw(); }
  else if (b.id === 'wn') {
    const s = state.open; s.werr = '';
    const bad = STEPS[s.step].q.filter(q => q.type === 'number').map(q => [q.k, numError(q.k, s.wiz[q.k])]).filter(x => x[1]);
    s.nerr = Object.fromEntries(bad); if (bad.length) { draw(); return $('#w-' + bad[0][0]).focus(); }
    if (s.step === 2 && !(s.wiz.menu || '').trim() && !s.wiz.meat_fish) { s.werr = 'כתבו לפחות כמה מילים על התפריט. בלי זה אי אפשר לדעת איזה רישיון צריך.'; return draw(); }
    if (s.step < STEPS.length - 1) { s.step++; save(); draw(); $('#wh').focus(); scrollTo(0, 0); }
    else { s.view = true; draw(); scrollTo(0, 0); go('open', wizText(s.wiz), wizKnown(s.wiz)); }
  }
  else if (b.dataset.topic !== undefined) { state.open.res.topic = b.dataset.topic; paint('open'); $(`[data-topic="${b.dataset.topic}"]`)?.focus(); }
  else if (b.dataset.dv) setView(b.dataset.dv);
  else if (b.dataset.open) setView('case', +b.dataset.open);
  else if (b.dataset.next) { const x = CASES.find(x => x.input === caseNow().input).next[+b.dataset.next]; $('#in-desk').value = D.finput = x.input; D.files = []; D.ferr = ''; if (x.files) try { D.files = await loadSamples(x.files); } catch { D.ferr = 'קובצי הדוגמה לא נטענו. נסו שוב.'; } drawFiles(); save(); }
  else if (b.id === 'cdel') { if (!D.del) { D.del = true; b.textContent = 'למחוק לתמיד?'; } else { D.cases = D.cases.filter(c => c.id !== D.cid); D.cid = null; D.res = null; saveCases(); setView('list'); } }
  else if (b.id === 'appr') { const c = caseNow(), err = approveLetter(c, $('#okd').checked); if (err) return void ($('#aerr').textContent = err); D.block = null; saveCases(); if (D.dv !== 'case') Object.assign(D, { dv: 'case', files: [], finput: '' }); save(); draw(); $('#sbox').scrollIntoView({ block: 'center' }); $('#sbox').focus({ preventScroll: true }); }
  else if (b.id === 'mv') { D.block = moveOn(caseNow()); saveCases(); paint('desk'); $('#move').scrollIntoView({ block: 'center' }); }
  else if (b.dataset.q) ask(b.dataset.q);
  else if (b.id === 'go') go(m);
  else if (b.id === 'stop') state[m].ctl?.abort();
  else if (b.id === 'runall') runAll();
  else if (b.id === 'runfix') runAll('fix');
  else if (b.id === 'runlive') runAll('live');
  else if (b.id === 'runlast') runAll('last');
  else if (b.dataset.one) runAll(b.dataset.one);
  else if (b.dataset.case) loadCase(m, b.dataset.case);
  else if (b.dataset.rm) { const s = state.desk, [f] = s.files.splice(+b.dataset.rm, 1); if (s.stale) s.stale = s.stale.filter(n => n !== f.name); drawFiles(); }
  else if (b.id === 'skeep' || b.id === 'sdrop') { const s = state.desk, now = $('#in-desk').value.trim(); if (b.id === 'sdrop') s.files = s.files.filter(f => !f.used || f.used === now); else for (const f of s.files) f.keep = now; s.stale = null; drawFiles(); go('desk'); }
  else if (b.id === 'prn') print();
  else if (b.id === 'copyt') { try { await navigator.clipboard.writeText(JSON.stringify(state.tests.past[0])); b.textContent = 'הועתק'; } catch { b.textContent = 'ההעתקה נחסמה'; } }
  else if (b.id === 'copyd' || b.id === 'copyr') {
    const txt = b.id === 'copyd' ? fullLetter($('#draft').value) : state[m].res.rows.filter(r => r.s !== 'no').map(r => `${r.s === 'yes' ? 'חל' : 'לבירור'} | ${r.rule.t}: ${r.d} מה עושים: ${r.rule.a} (מקור: ${SOURCES[r.rule.src].name}${r.rule.pg ? ', ' + r.rule.pg : ''})`).join('\n');
    try { await navigator.clipboard.writeText(txt); b.textContent = 'הועתק'; } catch { b.textContent = 'ההעתקה נחסמה, סמנו והעתיקו ידנית'; }
  }
});
document.addEventListener('change', e => {
  if (e.target.id === 'fin') { addFiles([...e.target.files]); e.target.value = ''; return; }
  if (e.target.id === 'okd') $('#appr').disabled = !e.target.checked;
  if (e.target.dataset?.doc) { const id = e.target.dataset.doc; setDoc(caseNow(), id, e.target.value); D.block = null; saveCases(); paint('desk'); return void $(`[data-doc="${id}"]`)?.focus(); }
  const id = e.target.dataset?.done; if (id) { const R = state[state.tab].res; (R.done ??= {})[id] = e.target.checked; save(); paint(state.tab); $(`[data-done="${id}"]`)?.focus(); return; }
  if (e.target.dataset?.w && e.target.type === 'radio') { state.open.wiz[e.target.dataset.w] = e.target.value; return save(); }
  const k = e.target.dataset?.f; if (!k) return;
  const res = state[state.tab].res, v = e.target.value;
  const err = editFact(res, k, v); if (err) { $('#e-' + k).textContent = err; e.target.setAttribute('aria-invalid', 'true'); return; }
  if (state.tab === 'desk' && caseNow()) { const c = caseNow(); c.moved = false; D.block = null; stamp(c, 'עובדת תיקנה עובדה', { list: [`${FIELDS[k][0]}: ${factText(k, res.profile[k])}`] }); saveCases(); }
  save(); paint(state.tab); $('#f-' + k)?.focus();
});
for (const t of ['dragover', 'drop']) document.addEventListener(t, e => { const d = e.target.closest?.('#drop'); if (!d) return; e.preventDefault(); if (t === 'drop') addFiles(e.dataTransfer.files); });
document.addEventListener('input', e => {
  if (e.target.id?.startsWith('in-')) { if (state.tab === 'desk' && D.dv === 'case') D.finput = e.target.value; else state[state.tab].input = e.target.value; save(); }
  if (e.target.dataset?.w && e.target.type !== 'radio') { state.open.wiz[e.target.dataset.w] = e.target.value; save(); }
  if (e.target.id === 'draft') { state.desk.res.draft = e.target.value; state.desk.res.edited = true; const c = caseNow(), same = c?.sent?.text === e.target.value; $('#abox').hidden = same; $('#sbox').hidden = !same; $('#aerr').textContent = ''; saveCases(); save(); if (D.dv === 'case' && c) $('#cst').innerHTML = stTag(c); }
});
async function ask(q) {
  const m = state.tab, res = state[m].res; q = q.trim(); if (!q || res.asking) return;
  const past = (res.chat || []).filter(c => c.a && !c.old).slice(-4), c = { q, wait: 'בודק מול הדרישות' }; (res.chat ??= []).push(c); res.asking = true; paint(m); $('#q-' + m)?.focus({ preventScroll: true });
  try {
    const t = await ai({ mode: 'ask', profile: res.profile, changes: res.changes ?? null, q, history: past.map(c => ({ q: c.q, a: c.a })) }), ids = [...new Set(t.match(/R\d\d/g) || [])].filter(i => RULES.some(r => r.id === i));
    // אין מקור תקין: לא מציגים את התשובה
    if (!ids.length || isBanned(t)) c.html = '<p>אין לי מקור לזה. כדאי לשאול את אגף רישוי עסקים, 03-7244600.</p>';
    else { c.a = clean(t); c.html = `<p>${esc(c.a)}</p><p class="src">על סמך: ${ids.map(i => { const r = RULES.find(x => x.id === i); return esc(r.t) + ' (' + srcLine(r) + ')'; }).join(' · ')}</p>`; }
  } catch (x) { c.html = `<p>${esc(errText(x))}</p>`; }
  res.asking = false; save(); paint(m);
}
document.addEventListener('submit', e => { e.preventDefault(); const i = $('input', e.target); ask(i.value); });
show(location.hash.slice(1));
}
