// תשובות שמורות של ה-AI לדוגמאות המובנות. מוצגות רק כשגוגל לא עונה, ותמיד עם הודעה על כך. הבדיקות לא משתמשות בהן
const SAVED = { at: '', items: {} };
const savedKey = (mode, input, names) => [mode, ...names].join('+') + '|' + input;
