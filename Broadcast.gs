// ============================================================================
// Broadcast.gs — рассылка через бота: каждому лично, с кнопками обратной связи
// ============================================================================
// Управляет руководитель (ENV_ADMIN_TG) в личном чате с ботом:
//   /rassylka                      — подсказка и размеры сегментов
//   /rassylka zero [часов]         — сегмент «ничего не записали» (по умолчанию старше 3 часов)
//   /rassylka zero опрос           — готовый опрос «что помешало?» на языке каждого человека
//   /rassylka idle [дней]          — писали раньше, но замолчали (по умолчанию 5 дней)
//   /rassylka all                  — все активные
//   добавки к сегменту: ru / uz / en — только этот язык; g — группы вместо личных чатов; pg — и те и другие
//   /rassylka otchet [номер]       — итог рассылки и ответы кнопками
//   /rassylka otvety               — последние ответы текстом
//   /rassylka stop                 — остановить активную рассылку
// Как идёт: сегмент → текст (или опрос) → предпросмотр → «Тест мне» → «Отправить N». Отправка порциями с паузами,
// не ночью (22:00 – 8:30 в будни, 9:30 в выходные Ташкент), не чаще раза в сутки одному чату, отписавшиеся пропускаются.
// Ответы: кнопки опроса, «✍ Ответить» (следующее сообщение человека — ответ), всё пишется в лист «Обратная связь»;
// текстовые ответы сразу приходят руководителю.

var BC_CAMP_HEADERS = ['ID', 'Создана', 'Сегмент', 'Вид', 'Текст', 'Всего', 'Отправлено', 'Не доставлено', 'Пропущено', 'Статус', 'Старт', 'Конец'];
var BC_RCPT_HEADERS = ['Рассылка', 'Чат', 'Семья', 'Статус', 'Msg ID', 'Ошибка', 'Время', 'Язык', 'Тип', 'Отправлено (мс)'];
var BC_FB_HEADERS = ['Время', 'Рассылка', 'Чат', 'Семья', 'Вид', 'Ответ', 'Msg ID', 'Кто'];
var BC_QUIET_FROM = 22;                // ночная пауза рассылок с 22:00 до утра (morningAt_: будни 8:30, выходные 9:30)
var BC_SLICE_MS = 4.5 * 60000;
var BC_PAUSE_MS = 60;
var BC_WINDOW_MS = 3 * 86400000;        // после доставки рассылки любой ответ человека в течение 3 суток — обратная связь
var BC_NOTIFY_PER_HOUR = 8;             // не больше стольких мгновенных уведомлений руководителю от одного чата в час (в лист пишется всё)
var BC_ICONS = { 'кнопка': '🔘', 'текст': '📝', 'голос': '🎤', 'кружок': '⭕', 'аудио': '🎧', 'фото': '📷', 'видео': '🎞', 'гиф': '🎞', 'файл': '📎', 'стикер': '🙂', 'контакт': '👤', 'место': '📍', 'опрос': '📊' };
var BC_OPTIONS = ['не понял, как пользоваться', 'нет времени / забыл', 'мне это не нужно', 'не хватает возможности'];

function bcNow_() { return new Date(); }
function bcRand_(n) { return Utilities.getUuid().replace(/-/g, '').slice(-n); }
// Утро: будни (пн–пт) — 8:30, выходные (сб–вс) — 9:30, Ташкент. Общее правило для рассылок и уведомлений семьям (Families.gs).
var MORNING_WEEKDAY = [8, 30], MORNING_WEEKEND = [9, 30];
/** Время утреннего начала в календарный день d (по Ташкенту). */
function morningAt_(d) {
  var dow = Number(Utilities.formatDate(d, CONFIG.TZ, 'u')), hm = dow >= 6 ? MORNING_WEEKEND : MORNING_WEEKDAY;
  return Utilities.parseDate(Utilities.formatDate(d, CONFIG.TZ, 'yyyy-MM-dd') + ' ' + hm[0] + ':' + hm[1], CONFIG.TZ, 'yyyy-MM-dd H:m');
}
/** Ночь: с BC_QUIET_FROM:00 до утреннего начала этого дня. */
function quietAt_(d) { return Number(Utilities.formatDate(d, CONFIG.TZ, 'H')) >= BC_QUIET_FROM || d.getTime() < morningAt_(d).getTime(); }
/** Ближайшее утреннее начало: сегодня, если ещё не наступило, иначе завтра (по правилу завтрашнего дня). */
function nextMorning_(d) { var t = morningAt_(d); return d.getTime() < t.getTime() ? t : morningAt_(new Date(d.getTime() + 86400000)); }
function bcQuiet_(d) { return quietAt_(d); }
function bcMorning_(d) { return nextMorning_(d); }
// Русские буквы, похожие на латинские: в слове, где перемешаны две раскладки («zeго», «rаssylka»), они заменяются на латинские.
var BC_LOOK = { 'а': 'a', 'в': 'b', 'е': 'e', 'к': 'k', 'м': 'm', 'н': 'h', 'о': 'o', 'р': 'p', 'с': 'c', 'т': 't', 'у': 'y', 'х': 'x', 'г': 'r' };
function bcFixMixed_(text) {
  return String(text).replace(/\S+/g, function (tok) {
    if (!/[A-Za-z]/.test(tok) || !/[а-яё]/i.test(tok)) return tok;                          // слово целиком русское («опрос», «без») или целиком латинское — не трогаем
    return tok.replace(/[а-яё]/gi, function (ch) { var l = ch.toLowerCase(), r = BC_LOOK[l]; return r ? (ch === l ? r : r.toUpperCase()) : ch; });
  });
}
function bcIsLead_(from) { return !!from && String(from.id) === String(CONFIG.ADMIN_ID); }

// ---------------------------------------------------------------- сегменты и аудитория

/** «zero 6 ru g» → {key, n, lang, kind}. */
function bcParseSeg_(tokens) {
  var seg = { key: '', n: 0, lang: '', kind: 'p' }, alias = { zero: 'zero', 'без': 'zero', 'нет': 'zero', idle: 'idle', 'давно': 'idle', 'спят': 'idle', all: 'all', 'все': 'all' };
  tokens.forEach(function (t) {
    t = String(t).toLowerCase();
    if (alias[t]) seg.key = alias[t];
    else if (/^(ru|uz|en)$/.test(t)) seg.lang = t;
    else if (t === 'g' || t === 'группы') seg.kind = 'g';
    else if (t === 'pg') seg.kind = 'pg';
    else if (t === 'p' || t === 'личные') seg.kind = 'p';
    else if (/^\d+([.,]\d+)?$/.test(t)) seg.n = Number(t.replace(',', '.'));
    else if (/^\d+(м|мин|min|m)$/.test(t)) seg.n = Number(t.replace(/\D+$/, '')) / 60;        // 30м, 30мин, 30min — минуты (для «zero»)
  });
  if (!seg.key) return null;
  if (!seg.n) seg.n = seg.key === 'zero' ? 3 : (seg.key === 'idle' ? 5 : 0);
  return seg;
}
function bcSegName_(seg) {
  if (seg.key === 'gift') return 'Премиум в подарок';                                    // Winback.gs, /премиум
  var base = seg.key === 'zero' ? 'ничего не записали (старше ' + (seg.n < 1 ? Math.round(seg.n * 60) + ' мин' : seg.n + ' ч') + ')' : (seg.key === 'idle' ? 'замолчали ' + seg.n + '+ дн.' : 'все активные');
  return base + (seg.lang ? ', ' + seg.lang : '') + ', ' + (seg.kind === 'g' ? 'группы' : (seg.kind === 'pg' ? 'личные и группы' : 'личные'));
}

/** Кому отправлять: реестр семей + признак первой записи (FIRST_SAVE) + дата активности. Отписавшиеся считаются отдельно. */
function bcAudience_(seg) {
  var sh = tAdminSS_().getSheetByName('Семьи'), n = sh ? sh.getLastRow() - 1 : 0, out = { list: [], off: 0 };
  if (n < 1) return out;
  var props = PropertiesService.getScriptProperties().getProperties(), now = bcNow_().getTime(), lead = String(CONFIG.ADMIN_ID);
  var gift = seg.key === 'gift' && typeof wbGifted_ === 'function' ? wbGifted_() : null;   // кому выдан Премиум в подарок (Winback.gs)
  sh.getRange(2, 1, n, Math.max(17, Math.min(22, sh.getLastColumn()))).getValues().forEach(function (r) {
    var chat = String(r[0] || ''), type = String(r[1]);
    if (!chat || String(r[9]) === 'отключена' || chat === lead) return;
    if (tPaused_({ paused: String(r[21] || '') })) return;               // семья на паузе — без рассылок
    if (seg.key === 'gift') { if (gift && gift[chat]) out.list.push({ chat: chat, label: String(r[2] || ''), type: type, lang: String(r[16] || 'ru') }); return; }
    if (seg.kind === 'p' && type === 'G') return;
    if (seg.kind === 'g' && type !== 'G') return;
    var lang = String(r[16] || 'ru'); if (seg.lang && seg.lang !== lang) return;
    var prefix = String(r[14] || ''), hasRec = props[prefix + 'FIRST_SAVE'] !== undefined;
    var created = r[12] instanceof Date ? r[12].getTime() : 0, act = r[13] instanceof Date ? r[13].getTime() : created;
    if (seg.key === 'zero' && (hasRec || (created && now - created < seg.n * 3600000))) return;
    if (seg.key === 'idle' && (!hasRec || (act && now - act < seg.n * 86400000))) return;
    out.list.push({ chat: chat, label: String(r[2] || ''), type: type, lang: lang });
  });
  return out;
}

// ---------------------------------------------------------------- тексты рассылки

function bcFirstName_(label) { var w = String(label || '').trim().split(/\s+/)[0] || ''; return w.length >= 2 && w.length <= 20 && !/\d/.test(w) ? w : ''; }

/** Сообщение для одного получателя: {text, kb}. Опрос — на языке получателя; свой текст — как написан (без разметки). */
function bcBuild_(camp, r) {
  var lang = /^(ru|uz|en)$/.test(r.lang) ? r.lang : 'ru', nm = r.type === 'G' ? '' : bcFirstName_(r.label), cid = camp.id;
  var name = nm ? ', ' + esc_(nm) : '';
  if (camp.kind === 'survey') {
    var kb = [1, 2, 3, 4].map(function (i) { return [{ text: L('bc_o' + i, null, lang), callback_data: 'b|a|' + cid + '|' + i }]; });
    kb.push([{ text: L('bc_other', null, lang), callback_data: 'b|r|' + cid }]);
    return { text: L('bc_survey', { name: name }, lang), kb: { inline_keyboard: kb } };
  }
  if (camp.kind === 'gift' && typeof wbGiftText_ === 'function')                          // Премиум в подарок: текст котика под сегмент и язык человека
    return { text: wbGiftText_(r.chat, lang, nm), kb: { inline_keyboard: [] } };                              // без подписи и кнопки «Ответить»
  var body = esc_(camp.text).split('{name}').join(nm ? esc_(nm) : '').replace(/\s+([,.!?])/g, '$1') + '\n\n' + L('bc_footer', null, lang);
  return { text: body, kb: { inline_keyboard: [[{ text: L('bc_reply_btn', null, lang), callback_data: 'b|r|' + cid }]] } };
}

// ---------------------------------------------------------------- хранилище

function bcCampSheet_() { return tAdminSheet_('Рассылки', BC_CAMP_HEADERS); }
function bcRcptSheet_() { return tAdminSheet_('Получатели', BC_RCPT_HEADERS); }
function bcFbSheet_() { return tAdminSheet_('Обратная связь', BC_FB_HEADERS); }

function bcCamps_() {
  var sh = bcCampSheet_(), n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, BC_CAMP_HEADERS.length).getValues().map(function (r, i) {
    return { row: i + 2, id: String(r[0]), created: r[1], seg: String(r[2]), kind: String(r[3]), text: String(r[4] || ''), total: Number(r[5]) || 0, sent: Number(r[6]) || 0, failed: Number(r[7]) || 0,
      skipped: Number(r[8]) || 0, status: String(r[9]), started: r[10], ended: r[11] };
  });
}
function bcCamp_(id) { var f = bcCamps_().filter(function (c) { return c.id === id; }); return f.length ? f[0] : null; }
function bcCampSet_(camp, f) {
  var sh = bcCampSheet_(), map = { total: 6, sent: 7, failed: 8, skipped: 9, status: 10, started: 11, ended: 12 };
  Object.keys(f).forEach(function (k) { sh.getRange(camp.row, map[k]).setValue(f[k]); camp[k] = f[k]; });
}

// ---------------------------------------------------------------- команды руководителя

function bcLeadCommand_(msg, text) {
  if (!msg.chat || msg.chat.type !== 'private' || !bcIsLead_(msg.from)) return null;
  var chat = String(msg.chat.id), raw = String(text || '').trim(), cache = CacheService.getScriptCache();
  var sp0 = raw.search(/\s/), word = sp0 < 0 ? raw : raw.slice(0, sp0), fw = word.charAt(0) === '/' ? bcFixMixed_(word) : word, t = raw;
  if (word.charAt(0) === '/') t = fw + (sp0 < 0 ? '' : raw.charAt(sp0) + (/^\/(napisat|написать|msg)$/i.test(fw) ? raw.slice(sp0 + 1).trim() : bcFixMixed_(raw.slice(sp0 + 1).trim())));      // слова команды — исправляем; сам текст человеку — никогда
  var dlg = cache.get('BCW2_' + chat);
  if (/^\/(otmena|отмена|cancel)$/i.test(fw)) { cache.remove('BCW2_' + chat); send_(chat, dlg ? 'Отменено: сообщение человеку не отправлено.' : 'Нечего отменять.'); return 'диалог: отмена'; }
  if (dlg && word.charAt(0) !== '/') { var target = null; try { target = JSON.parse(dlg); } catch (e) { cache.remove('BCW2_' + chat); } if (target) return bcDialogSend_(msg, target, cache); }
  var nm = t.match(/^\/(napisat|написать|msg)(?:@\w+)?(?:\s+([\s\S]*))?$/i);
  if (nm) return bcNapisat_(chat, String(nm[2] || '').trim(), cache);
  var vm = t.match(/^\/(voron?ka|воронка|funnel)(?:@\w+)?(?:\s+(\d+))?\s*$/i);
  if (vm) { send_(chat, fnSnapshotText_()); send_(chat, fnReportText_(vm[2])); return 'воронка'; }
  var sm = t.match(/^\/(stat|стат|статистика)(?:@\w+)?(?:\s+(\d+))?\s*$/i);
  if (sm) { usReportText_(sm[2]).forEach(function (part) { send_(chat, part); }); return 'статистика'; }
  var om = t.match(/^\/(ottok|отток|churn)(?:@\w+)?(?:\s+(\d+))?\s*$/i);
  if (om) { usChurnText_(om[2]).forEach(function (part) { send_(chat, part); }); return 'отток'; }
  var rm = t.match(/^\/(rass?[iy]lka|рассылка|broadcast)(?:@\w+)?(?:\s+([\s\S]*))?$/i);
  if (rm) return bcRassylka_(chat, String(rm[2] || '').trim(), cache);
  var d = cache.get('BCD_' + chat);
  if (d && t && t.charAt(0) !== '/') {                                       // следующее сообщение после «/rassylka zero» — текст рассылки
    var draft; try { draft = JSON.parse(d); } catch (e) { cache.remove('BCD_' + chat); return null; }
    cache.remove('BCD_' + chat);
    draft.kind = 'custom'; draft.text = t.slice(0, 3000);
    bcPreview_(chat, draft);
    return 'рассылка: предпросмотр';
  }
  return null;
}

function bcHelp_() {
  var one = function (s) { var a = bcAudience_(s); return '<b>' + a.list.length + '</b>' + (a.off ? ' (+' + a.off + ' отписались)' : ''); };
  return ['📣 <b>Рассылка</b>', '',
    'Сегменты (личные чаты):',
    '• <code>/rassylka zero</code> — ничего не записали, старше 3 ч: ' + one({ key: 'zero', n: 3, lang: '', kind: 'p' }),
    '• <code>/rassylka idle</code> — писали, но замолчали на 5+ дней: ' + one({ key: 'idle', n: 5, lang: '', kind: 'p' }),
    '• <code>/rassylka all</code> — все активные: ' + one({ key: 'all', n: 0, lang: '', kind: 'p' }), '',
    'Добавки: <code>ru</code> <code>uz</code> <code>en</code> (язык), число (часы или дни), <code>g</code> (группы), <code>pg</code> (и личные, и группы).',
    'Пример: <code>/rassylka zero 24 uz опрос</code>', '',
    '<code>опрос</code> — готовый вопрос «что помешало?» с кнопками, на языке каждого человека.',
    'Без слова «опрос» бот попросит ваш текст ({name} в тексте заменится на имя).', '',
    '<code>/rassylka otchet</code> — итоги и ответы кнопками · <code>/rassylka otvety</code> — ответы текстом · <code>/rassylka stop</code> — остановить',
    '', '✉ <code>/napisat @ник текст</code> — написать человеку <b>от имени бота</b> (ник или имя; без текста бот попросит его следующим сообщением; можно голосовым и фото). Отмена: <code>/otmena</code>',
    '', '<i>Ночью (22:00 – 8:30 в будни, 9:30 в выходные) бот не пишет, одному чату не чаще раза в сутки, отписавшиеся пропускаются.</i>'].join('\n');
}

function bcRassylka_(chat, args, cache) {
  var tokens = args ? args.split(/\s+/) : [], first = String(tokens[0] || '').toLowerCase();
  if (!args) { send_(chat, bcHelp_()); return 'рассылка: подсказка'; }
  if (/^(otchet|отчёт|отчет|report)$/.test(first)) { send_(chat, bcReportText_(tokens[1])); return 'рассылка: отчёт'; }
  if (/^(otvety|ответы)$/.test(first)) { send_(chat, bcAnswersText_()); return 'рассылка: ответы'; }
  if (/^(stop|стоп)$/.test(first)) { send_(chat, bcStop_()); return 'рассылка: стоп'; }
  var seg = bcParseSeg_(tokens);
  if (!seg) { send_(chat, 'Не понял сегмент. Нужен один из: zero, idle, all.\n\n' + bcHelp_()); return 'рассылка: сегмент?'; }
  var survey = tokens.some(function (t) { return /^(опрос|survey)$/i.test(t); });
  if (survey) { bcPreview_(chat, { seg: seg, kind: 'survey', text: '' }); return 'рассылка: предпросмотр опроса'; }
  cache.put('BCD_' + chat, JSON.stringify({ seg: seg }), 900);
  var a = bcAudience_(seg);
  send_(chat, '✍ Сегмент: <b>' + esc_(bcSegName_(seg)) + '</b> — получат <b>' + a.list.length + '</b>' + (a.off ? ' (отписались: ' + a.off + ')' : '') +
    '.\nПришлите следующим сообщением текст рассылки. Можно использовать {name} — подставится имя.\nИли отправьте <code>/rassylka ' + esc_(args) + ' опрос</code> — готовый опрос «что помешало?».');
  return 'рассылка: жду текст';
}

function bcPreview_(chat, draft) {
  var aud = bcAudience_(draft.seg), id = bcRand_(6);
  draft.n = aud.list.length;
  CacheService.getScriptCache().put('BCDR_' + id, JSON.stringify(draft), 3600);
  var sample = bcBuild_({ id: 'TEST', kind: draft.kind, text: draft.text }, { chat: chat, label: 'Анна', type: 'P', lang: 'ru' });
  var head = '👀 <b>Предпросмотр</b> — сегмент «' + esc_(bcSegName_(draft.seg)) + '»\nПолучат: <b>' + aud.list.length + '</b>' + (aud.off ? ' (отписались: ' + aud.off + ')' : '') +
    (draft.kind === 'survey' ? '\n<i>Опрос уйдёт на языке каждого человека (ru/uz/en).</i>' : '') +
    (draft.kind === 'gift' ? '\n<i>Каждый получит текст на своём языке: про месяц или про 7 дней. «Тест мне» пришлёт все варианты.</i>' : '') + '\n\n';
  send_(chat, head + '— — —\n' + sample.text + '\n— — —', null, { inline_keyboard: [
    [{ text: '👀 Тест мне', callback_data: 'b|t|' + id }, { text: '🚀 Отправить ' + aud.list.length, callback_data: 'b|s|' + id }],
    [{ text: '✖ Отмена', callback_data: 'b|x|' + id }]] });
}

// ---------------------------------------------------------------- старт, остановка, отчёты

function bcStart_(draft) {
  var active = PropertiesService.getScriptProperties().getProperty('BC_ACTIVE');
  if (active) { var ac = bcCamp_(active); if (ac && /^(в очереди|идёт|ждёт утра)$/.test(ac.status)) return 'Уже идёт рассылка ' + active + '. Дождитесь конца или /rassylka stop.'; }
  var aud = bcAudience_(draft.seg);
  if (!aud.list.length) return 'В этом сегменте сейчас никого нет — отправлять некому.';
  var id = 'B' + Date.now().toString(36) + bcRand_(3), now = bcNow_();       // номер не повторится, даже если две рассылки созданы в одну миллисекунду
  bcCampSheet_().appendRow([id, now, bcSegName_(draft.seg), draft.kind, draft.text || '', aud.list.length, 0, 0, 0, 'в очереди', '', '']);
  var rs = bcRcptSheet_(), rows = aud.list.map(function (r) { return [id, r.chat, r.label, 'ждёт', '', '', '', r.lang, r.type, '']; });
  rs.getRange(rs.getLastRow() + 1, 1, rows.length, BC_RCPT_HEADERS.length).setValues(rows);
  PropertiesService.getScriptProperties().setProperty('BC_ACTIVE', id);
  bcScheduleIn_(5000);
  return '🚀 Рассылка <b>' + id + '</b> поставлена в очередь: <b>' + rows.length + '</b> получателей. Отправка идёт порциями' + (bcQuiet_(now) ? ' (сейчас ночь — начнётся утром: 8:30 в будни, 9:30 в выходные)' : '') + '. Итог пришлю сюда.';
}

function bcStop_() {
  var sp = PropertiesService.getScriptProperties(), id = sp.getProperty('BC_ACTIVE');
  if (!id) return 'Активной рассылки нет.';
  var c = bcCamp_(id); if (c) bcCampSet_(c, { status: 'остановлена', ended: bcNow_() });
  sp.deleteProperty('BC_ACTIVE'); bcClearTriggers_();
  return '⏹ Рассылка ' + id + ' остановлена. Что успело уйти — ушло.';
}

function bcCounts_(id) {
  var sh = bcRcptSheet_(), n = sh.getLastRow() - 1, c = { total: 0, sent: 0, blocked: 0, err: 0, skip: 0, wait: 0 };
  if (n < 1) return c;
  sh.getRange(2, 1, n, 4).getValues().forEach(function (r) {
    if (String(r[0]) !== id) return;
    c.total++; var s = String(r[3]);
    if (s === 'отправлено') c.sent++; else if (s === 'заблокирован') c.blocked++; else if (/^ошибка/.test(s)) c.err++; else if (/^пропущено/.test(s)) c.skip++; else c.wait++;
  });
  return c;
}

function bcFeedback_(id) {
  var sh = bcFbSheet_(), n = sh.getLastRow() - 1, out = { opts: {}, texts: [], people: {}, kinds: {} };
  if (n < 1) return out;
  sh.getRange(2, 1, n, BC_FB_HEADERS.length).getValues().forEach(function (r) {
    if (String(r[1]) !== id || String(r[4]) === 'автор') return;
    out.people[String(r[2])] = true;
    out.kinds[String(r[4])] = (out.kinds[String(r[4])] || 0) + 1;
    if (String(r[4]) === 'кнопка') out.opts[String(r[5])] = (out.opts[String(r[5])] || 0) + 1;
    else out.texts.push({ t: r[0], who: String(r[3]), text: String(r[5]) });
  });
  return out;
}

function bcReportText_(id) {
  var camps = bcCamps_(), c = id ? camps.filter(function (x) { return x.id === String(id); })[0] : camps[camps.length - 1];
  if (!c) return 'Рассылок пока не было.';
  var k = bcCounts_(c.id), fb = bcFeedback_(c.id), answered = Object.keys(fb.people).length;
  var lines = ['📣 <b>Рассылка ' + c.id + '</b> — ' + esc_(c.seg), 'Статус: <b>' + esc_(c.status) + '</b>',
    'Получателей: ' + k.total + ' · доставлено: <b>' + k.sent + '</b> · заблокировали бота: ' + k.blocked + ' · ошибки: ' + k.err + ' · пропущено: ' + k.skip + ' · ждут: ' + k.wait,
    'Ответили: <b>' + answered + '</b> (' + fnPct_(answered, k.sent) + ' от доставленных)'];
  var kk = Object.keys(fb.kinds);
  if (kk.length) lines.push('По видам: ' + kk.sort(function (x, y) { return fb.kinds[y] - fb.kinds[x]; }).map(function (x) { return (BC_ICONS[x] || '') + ' ' + x + ' ' + fb.kinds[x]; }).join(' · '));
  if (/ничего не записали/.test(c.seg) && k.sent) { var conv = bcConverted_(c.id); lines.push('🎯 Из получивших теперь записали хотя бы одну трату: <b>' + conv + '</b> (' + fnPct_(conv, k.sent) + ')'); }
  var ok = Object.keys(fb.opts);
  if (ok.length) lines.push('', '<b>Ответы кнопками:</b>', ok.sort(function (a, b) { return fb.opts[b] - fb.opts[a]; }).map(function (o) { return '• ' + esc_(o) + ': ' + fb.opts[o]; }).join('\n'));
  if (fb.texts.length) lines.push('', 'Текстом: ' + fb.texts.length + ' — <code>/rassylka otvety</code>');
  return lines.join('\n');
}

/** Сколько получивших рассылку «ничего не записали» людей теперь записали первую трату (по признаку первой записи). */
function bcConverted_(id) {
  var sh = bcRcptSheet_(), n = sh.getLastRow() - 1, props = PropertiesService.getScriptProperties().getProperties(), c = 0;
  if (n < 1) return 0;
  sh.getRange(2, 1, n, 4).getValues().forEach(function (r) {
    if (String(r[0]) !== id || String(r[3]) !== 'отправлено') return;
    if (props['F' + String(r[1]).replace(/^-/, '') + '|FIRST_SAVE'] !== undefined) c++;
  });
  return c;
}

function bcAnswersText_() {
  var sh = bcFbSheet_(), n = sh.getLastRow() - 1, rows = [];
  if (n > 0) sh.getRange(Math.max(2, sh.getLastRow() - 30), 1, Math.min(31, n), BC_FB_HEADERS.length).getValues().forEach(function (r) { if (String(r[4]) !== 'кнопка' && String(r[4]) !== 'автор') rows.push(r); });
  if (!rows.length) return 'Ответов текстом пока нет.';
  return '💬 <b>Последние ответы</b>\n\n' + rows.slice(-10).reverse().map(function (r) { return '• ' + (BC_ICONS[String(r[4])] || '') + ' <b>' + esc_(r[3]) + '</b>' + (r[7] ? ' — ' + esc_(r[7]) : '') + ' (' + esc_(r[1]) + '): ' + esc_(String(r[5]).slice(0, 300)); }).join('\n\n');
}

// ---------------------------------------------------------------- отправка порциями

function bcTg_(method, payload) {
  for (var i = 0; i < 3; i++) {
    var r = tg_(method, payload);
    if (r && r.ok) return r;
    var wait = r && r.parameters && r.parameters.retry_after;
    if (r && (r.error_code === 429 || wait)) { Utilities.sleep((Number(wait) || 3) * 1000 + 300); continue; }
    return r;
  }
  return { ok: false, description: 'too many retries' };
}

function bcClearTriggers_() { ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'broadcastStep') ScriptApp.deleteTrigger(t); }); }
function bcScheduleIn_(ms) { bcClearTriggers_(); ScriptApp.newTrigger('broadcastStep').timeBased().after(ms).create(); }
function bcScheduleAt_(date) { bcClearTriggers_(); ScriptApp.newTrigger('broadcastStep').timeBased().at(date).create(); }

/** Вызывается триггером (и после «Отправить»). Идёт по получателям порциями, пока не кончится время или не наступит ночь. */
function broadcastStep__() { return bcRun_(); }

function bcRun_() {
  var sp = PropertiesService.getScriptProperties(), cid = sp.getProperty('BC_ACTIVE');
  bcClearTriggers_();
  if (!cid) return 'нет активной рассылки';
  var camp = bcCamp_(cid);
  if (!camp) { sp.deleteProperty('BC_ACTIVE'); return 'рассылка не найдена'; }
  if (camp.status === 'остановлена') { sp.deleteProperty('BC_ACTIVE'); return 'остановлена'; }
  var now = bcNow_();
  if (bcQuiet_(now)) { bcCampSet_(camp, { status: 'ждёт утра' }); bcScheduleAt_(bcMorning_(now)); return 'ночь: пауза до утра'; }
  bcCampSet_(camp, camp.started ? { status: 'идёт' } : { status: 'идёт', started: now });
  var rs = bcRcptSheet_(), n = rs.getLastRow() - 1, all = n > 0 ? rs.getRange(2, 1, n, BC_RCPT_HEADERS.length).getValues() : [], mine = [];
  all.forEach(function (r, i) { if (String(r[0]) === cid) mine.push(i); });
  var props = sp.getProperties(), today = Utilities.formatDate(now, CONFIG.TZ, 'yyyyMMdd'), deadline = Date.now() + BC_SLICE_MS, setProps = {}, nightHit = false;
  mine.forEach(function (i) {
    var r = all[i];
    if (String(r[3]) !== 'ждёт' || nightHit || Date.now() >= deadline) return;
    if (bcQuiet_(bcNow_())) { nightHit = true; return; }
    var chat = String(r[1]);
    if (props['BC_LAST_' + chat] === today || setProps['BC_LAST_' + chat] === today) { r[3] = 'пропущено: уже писали сегодня'; return; }
    var m = bcBuild_(camp, { chat: chat, label: String(r[2]), type: String(r[8]), lang: String(r[7]) });
    var res = bcTg_('sendMessage', { chat_id: chat, text: m.text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, reply_markup: m.kb });
    r[6] = Utilities.formatDate(bcNow_(), CONFIG.TZ, 'dd.MM HH:mm:ss');
    if (res && res.ok) { r[3] = 'отправлено'; r[4] = res.result ? res.result.message_id : ''; r[9] = bcNow_().getTime(); setProps['BC_LAST_' + chat] = today; setProps['BC_LASTSEND'] = String(bcNow_().getTime()); }
    else if (res && res.error_code === 403) { r[3] = 'заблокирован'; r[5] = String(res.description || '').slice(0, 80); }
    else { r[3] = 'ошибка'; r[5] = String(res && res.description || 'нет ответа').slice(0, 80); }
    Utilities.sleep(BC_PAUSE_MS);
  });
  if (mine.length) { var first = mine[0] + 2, vals = mine.map(function (i) { return all[i].slice(0); }); rs.getRange(first, 1, vals.length, BC_RCPT_HEADERS.length).setValues(vals); }
  if (Object.keys(setProps).length) { sp.setProperties(setProps); CacheService.getScriptCache().remove('BCWM'); }
  var cnt = bcCounts_(cid);
  bcCampSet_(camp, { total: cnt.total, sent: cnt.sent, failed: cnt.blocked + cnt.err, skipped: cnt.skip });
  if (cnt.wait > 0) {
    if (nightHit || bcQuiet_(bcNow_())) { bcCampSet_(camp, { status: 'ждёт утра' }); bcScheduleAt_(bcMorning_(bcNow_())); }
    else bcScheduleIn_(60000);
    return 'продолжу: осталось ' + cnt.wait;
  }
  bcCampSet_(camp, { status: 'завершена', ended: bcNow_() });
  sp.deleteProperty('BC_ACTIVE');
  send_(String(CONFIG.ADMIN_ID), '✅ <b>Рассылка ' + cid + ' завершена.</b> Доставлено: ' + cnt.sent + ' из ' + cnt.total + ', заблокировали бота: ' + cnt.blocked + ', ошибки: ' + cnt.err + ', пропущено: ' + cnt.skip + '.\nОтветы: <code>/rassylka otchet</code>');
  return 'завершена';
}

// ---------------------------------------------------------------- кнопки

/** b|t|id тест · b|s|id отправить · b|x|id отмена (руководитель);  b|a|id|N ответ кнопкой · b|r|id «ответить» · b|u|id «не присылать» (получатель). */
function bcCallback_(cq, p, answer) {
  var act = p[1], from = cq.from || {}, chatId = cq.message ? String(cq.message.chat.id) : String(from.id), mid = cq.message ? cq.message.message_id : null;
  var cache = CacheService.getScriptCache();
  if (act === 't' || act === 's' || act === 'x' || act === 'w' || act === 'c') {
    if (!bcIsLead_(from)) { answer('Нет доступа'); return 'рассылка: не руководитель'; }
    var raw = cache.get('BCDR_' + p[2]), draft = null; try { draft = raw ? JSON.parse(raw) : null; } catch (e) {}
    if (act === 'c') { cache.remove('BCW2_' + chatId); answer('Отменено'); if (mid) tg_('deleteMessage', { chat_id: chatId, message_id: mid }); return 'диалог: отмена'; }
    if (act === 'w') { answer(); bcSetTarget_(chatId, bcTargetById_(p[2]), cache); return 'диалог: выбран ' + p[2]; }
    if (act === 'x') { cache.remove('BCDR_' + p[2]); answer('Отменено'); if (mid) tg_('deleteMessage', { chat_id: chatId, message_id: mid }); return 'рассылка: отмена'; }
    if (!draft) { answer('Черновик устарел — начните заново'); return 'рассылка: черновик устарел'; }
    if (act === 't') {
      var samples = draft.kind === 'gift' && typeof wbGiftSamples_ === 'function' ? wbGiftSamples_() : [{ chat: chatId, lang: 'ru' }];
      samples.forEach(function (sm) {
        var m = bcBuild_({ id: 'TEST', kind: draft.kind, text: draft.text }, { chat: sm.chat || chatId, label: 'Анна', type: 'P', lang: sm.lang });
        bcTg_('sendMessage', { chat_id: chatId, text: m.text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, reply_markup: m.kb });
      });
      answer('Тест отправлен вам'); return 'рассылка: тест';
    }
    var msg = bcStart_(draft);
    cache.remove('BCDR_' + p[2]);
    answer(/^🚀/.test(msg) ? 'Поставлено в очередь' : 'Не отправлено');
    if (mid) tg_('editMessageReplyMarkup', { chat_id: chatId, message_id: mid, reply_markup: { inline_keyboard: [] } });
    send_(chatId, msg);
    return 'рассылка: ' + (/^🚀/.test(msg) ? 'старт' : 'отказ');
  }
  var cid = String(p[2] || ''), lang = bcLangOf_(from, chatId), famLabel = bcLabelOf_(chatId, from);
  if (act === 'k') {                                                         // «Спасибо» под уведомлением об изменении семьи
    if (cid !== 'TEST') bcRecordFb_(cid, chatId, famLabel, 'кнопка', 'спасибо');
    answer(L('fm_thanks_toast', null, lang));
    return 'семьи: спасибо';
  }
  if (act === 'u') {
    PropertiesService.getScriptProperties().setProperty('BC_OFF_' + chatId, '1');
    answer(L('bc_off_done', null, lang));
    if (mid) tg_('editMessageReplyMarkup', { chat_id: chatId, message_id: mid, reply_markup: { inline_keyboard: [] } });
    return 'рассылка: отписка';
  }
  if (act === 'a') {
    var i = Number(p[3]), label = BC_OPTIONS[i - 1];
    if (!label) { answer(); return 'рассылка: ?'; }
    if (cid !== 'TEST') bcRecordFb_(cid, chatId, famLabel, 'кнопка', label);
    answer(L('bc_thanks', null, lang));
    if (mid) tg_('editMessageReplyMarkup', { chat_id: chatId, message_id: mid, reply_markup: { inline_keyboard: [] } });
    if (i === 1) send_(chatId, L('bc_help1', null, lang));
    if (i === 4 && cid !== 'TEST') { cache.put('BCR_' + chatId + '_' + from.id, cid, 21600); send_(chatId, L('bc_reply_prompt', null, lang)); }
    return 'рассылка: ответ ' + i;
  }
  if (act === 'r') {
    if (cid !== 'TEST') cache.put('BCR_' + chatId + '_' + from.id, cid, 21600);
    answer(); send_(chatId, L('bc_reply_prompt', null, lang));
    return 'рассылка: жду ответ';
  }
  answer(); return 'рассылка';
}

function bcLangOf_(from, chatId) {
  var l = String(from && from.language_code || '').toLowerCase();
  var fam = null; try { fam = tFamilyByChat_(chatId) || tFamilyByUser_(from.id); } catch (e) {}
  if (fam && fam.lang) return fam.lang;
  return l.indexOf('uz') === 0 ? 'uz' : (l.indexOf('en') === 0 ? 'en' : 'ru');
}
function bcLabelOf_(chatId, from) {
  var fam = null; try { fam = tFamilyByChat_(chatId) || tFamilyByUser_(from.id); } catch (e) {}
  return (fam && fam.label) || [from.first_name, from.last_name].filter(Boolean).join(' ') || String(from.id);
}
function bcRecordFb_(cid, chat, label, kind, answer, msgId, who) {
  bcFbSheet_().appendRow([bcNow_(), cid, chat, label, kind, String(answer).slice(0, 1500), msgId || '', who || '']);
}

// ---------------------------------------------------------------- личное сообщение человеку от имени бота

/** Найти человека: по номеру чата, @нику или имени (часть названия). До 8 вариантов; точное совпадение — первым. */
function bcFind_(query) {
  var q = String(query || '').trim().replace(/^@/, '').toLowerCase();
  if (!q) return [];
  var sh = tAdminSS_().getSheetByName('Семьи'), n = sh ? sh.getLastRow() - 1 : 0, exact = [], part = [];
  if (n < 1) return [];
  sh.getRange(2, 1, n, 17).getValues().forEach(function (r) {
    var chat = String(r[0] || ''), label = String(r[2] || '');
    if (!chat || String(r[9]) === 'отключена') return;
    var item = { chat: chat, label: label, type: String(r[1]), lang: String(r[16] || 'ru') }, l = label.toLowerCase();
    if (chat === q || l === q) exact.push(item); else if (l.indexOf(q) >= 0) part.push(item);
  });
  return exact.concat(part).slice(0, 8);
}

function bcTargetById_(chat) {
  var f = bcFind_(String(chat)).filter(function (x) { return x.chat === String(chat); })[0];
  return f || { chat: String(chat), label: String(chat), type: Number(chat) < 0 ? 'G' : 'P', lang: 'ru' };
}

function bcTargetName_(t) { return '<b>' + esc_(t.label) + '</b>' + (t.type === 'G' ? ' (группа)' : ''); }

/** Включить режим: следующее сообщение руководителя уйдёт этому человеку. */
function bcSetTarget_(leadChat, t, cache) {
  cache.put('BCW2_' + leadChat, JSON.stringify(t), 1800);
  send_(leadChat, '✉ Пишите сообщение для ' + bcTargetName_(t) + '.\nСледующее ваше сообщение (текст, голосовое, фото…) уйдёт ему <b>от имени бота</b>: ваш аккаунт он не увидит. Ответ человека придёт вам сюда.\nОтмена: /otmena', null, { inline_keyboard: [[{ text: '✖ Отмена', callback_data: 'b|c|0' }]] });
}

/** /napisat @ник [текст] — с текстом и одним найденным человеком уходит сразу; иначе бот просит текст следующим сообщением. */
function bcNapisat_(chat, args, cache) {
  if (!args) { send_(chat, '✉ <b>Написать человеку от имени бота</b>\n<code>/napisat @ник Привет! Что не получилось?</code> — отправить сразу\n<code>/napisat @ник</code> — бот попросит текст (можно голосовым или фото)\nНайти можно по @нику, имени или номеру чата. Отмена: /otmena'); return 'написать: подсказка'; }
  var found = bcFind_(args), inlineText = '';
  if (!found.length) {
    var sp = args.search(/\s/);
    if (sp > 0) { found = bcFind_(args.slice(0, sp)); inlineText = args.slice(sp + 1).trim(); }
  }
  if (!found.length) { send_(chat, 'Не нашёл «' + esc_(args.slice(0, 40)) + '». Попробуйте часть имени или номер чата. Нику нужен тот, кто уже запускал бота.'); return 'написать: не найден'; }
  if (found.length > 1 && !(found[0].chat === String(args).replace(/^@/, '') )) {
    var exactFirst = found.filter(function (x) { return x.label.toLowerCase() === String(inlineText ? args.slice(0, args.search(/\s/)) : args).replace(/^@/, '').toLowerCase(); });
    if (exactFirst.length === 1) found = exactFirst;
  }
  if (found.length > 1) {
    send_(chat, 'Нашлось несколько — выберите:', null, { inline_keyboard: found.map(function (x) { return [{ text: x.label.slice(0, 30) + (x.type === 'G' ? ' (группа)' : ''), callback_data: 'b|w|' + x.chat }]; }) });
    return 'написать: выбор';
  }
  if (inlineText) {
    var r = bcDeliver_(found[0], null, inlineText, chat);
    bcDeliverReport_(chat, found[0], r);
    return r.ok ? 'написано человеку' : 'написать: не доставлено';
  }
  bcSetTarget_(chat, found[0], cache);
  return 'написать: жду сообщение';
}

/** Следующее сообщение руководителя (любого вида) уходит человеку. */
function bcDialogSend_(msg, target, cache) {
  var chat = String(msg.chat.id);
  cache.remove('BCW2_' + chat);
  var r = bcDeliver_(target, msg, undefined, chat);
  bcDeliverReport_(chat, target, r);
  return r.ok ? 'написано человеку' : 'написать: не доставлено';
}

function bcDeliverReport_(leadChat, target, r) {
  if (r.ok) send_(leadChat, '✅ Отправлено: ' + bcTargetName_(target) + '. Его ответ придёт вам сюда (в течение 3 суток).', null, { inline_keyboard: [[{ text: '✉ Ещё сообщение', callback_data: 'b|w|' + target.chat }]] });
  else if (r.res && r.res.error_code === 403) send_(leadChat, '⚠️ ' + bcTargetName_(target) + ' заблокировал(а) бота — сообщение не доставлено.');
  else send_(leadChat, '⚠️ Не доставлено: ' + esc_(String(r.res && r.res.description || 'нет ответа').slice(0, 120)));
}

/** Отправка человеку от имени бота: текст с подписью или любое вложение (копией, без «переслано от…»). Открывает окно для его ответа. */
function bcDeliver_(target, leadMsg, textOverride, leadChat) {
  var lang = /^(ru|uz|en)$/.test(target.lang) ? target.lang : 'ru', dcid = 'D' + Date.now().toString(36) + bcRand_(3);
  var kb = { inline_keyboard: [[{ text: L('bc_reply_btn', null, lang), callback_data: 'b|r|' + dcid }]] }, head = L('bc_dialog_head', null, lang);
  var body = textOverride !== undefined ? textOverride : String(leadMsg && leadMsg.text || ''), res;
  if (body) res = bcTg_('sendMessage', { chat_id: target.chat, text: head + '\n' + esc_(body), parse_mode: 'HTML', link_preview_options: { is_disabled: true }, reply_markup: kb });
  else {
    res = bcTg_('sendMessage', { chat_id: target.chat, text: head, parse_mode: 'HTML', reply_markup: kb });
    if (res && res.ok) { var cp = bcTg_('copyMessage', { chat_id: target.chat, from_chat_id: String(leadChat), message_id: leadMsg.message_id }); if (!cp || !cp.ok) res = cp; }
  }
  if (!res || !res.ok) return { ok: false, res: res, cid: dcid };
  var now = bcNow_();
  bcRcptSheet_().appendRow([dcid, target.chat, target.label, 'отправлено', res.result ? res.result.message_id : '', '', Utilities.formatDate(now, CONFIG.TZ, 'dd.MM HH:mm:ss'), lang, target.type, now.getTime()]);
  PropertiesService.getScriptProperties().setProperty('BC_LASTSEND', String(now.getTime()));
  CacheService.getScriptCache().remove('BCWM');
  var kind = leadMsg ? bcKind_(leadMsg, body) : { kind: 'текст', text: body };
  bcRecordFb_(dcid, target.chat, target.label, 'автор', (kind.media ? '[' + kind.kind + '] ' : '') + String(kind.text || body).slice(0, 1000), leadMsg ? leadMsg.message_id : '', 'автор бота');
  return { ok: true, res: res, cid: dcid };
}

// ---------------------------------------------------------------- окно обратной связи: ответ в любой форме

/** Кому недавно (до 3 суток) дошла рассылка: {чат: {cid, t}}. Из кэша на 10 минут; если рассылок давно не было — лист не открывается. */
function bcWindows_() {
  var cache = CacheService.getScriptCache(), c = cache.get('BCWM');
  if (c) { try { return JSON.parse(c); } catch (e) {} }
  var sp = PropertiesService.getScriptProperties(), last = Number(sp.getProperty('BC_LASTSEND') || 0), map = {}, now = bcNow_().getTime();
  if (last && now - last < BC_WINDOW_MS + 3600000) {
    var sh = bcRcptSheet_(), total = sh.getLastRow() - 1, from = Math.max(2, sh.getLastRow() - 3000);
    if (total > 0) sh.getRange(from, 1, sh.getLastRow() - from + 1, BC_RCPT_HEADERS.length).getValues().forEach(function (r) {
      var t = Number(r[9]) || 0;
      if (String(r[3]) !== 'отправлено' || !t || now - t > BC_WINDOW_MS) return;
      var chat = String(r[1]);
      if (!map[chat] || map[chat].t < t) map[chat] = { cid: String(r[0]), t: t };
    });
  }
  try { cache.put('BCWM', JSON.stringify(map), 600); } catch (e) {}
  return map;
}

/** Вид сообщения: текст, голос, кружок, фото… и то, что к нему приложено. */
function bcKind_(msg, text) {
  var kinds = [['voice', 'голос'], ['video_note', 'кружок'], ['audio', 'аудио'], ['photo', 'фото'], ['video', 'видео'], ['animation', 'гиф'], ['document', 'файл'], ['sticker', 'стикер'], ['contact', 'контакт'], ['location', 'место'], ['poll', 'опрос']];
  for (var i = 0; i < kinds.length; i++) if (msg[kinds[i][0]]) {
    var dur = msg[kinds[i][0]].duration, cap = String(msg.caption || '').trim();
    return { kind: kinds[i][1], media: true, text: cap || (dur ? '[' + kinds[i][1] + ' ' + Math.floor(dur / 60) + ':' + ('0' + (dur % 60)).slice(-2) + ']' : '[' + kinds[i][1] + ']') };
  }
  return { kind: 'текст', media: false, text: String(text || '') };
}

/**
 * Любое сообщение человека после рассылки (личка и группа, текст, голос, кружок, фото, файл, стикер, пересланное, ответ-цитата) —
 * обратная связь: в лист и сразу руководителю (голос и видео — пересылкой, чтобы послушать). Обычная трата («кофе 25») остаётся тратой:
 * это не ответ, а успех. Длинное сообщение с суммой (больше 6 слов) — и трата, и обратная связь.
 * @param result строка, которую вернул обработчик сообщения. @return вид ответа или null
 */
function bcCaptureWindow_(msg, result) {
  if (!msg || !msg.chat || !msg.from || msg.from.is_bot || bcIsLead_(msg.from)) return null;
  var text = String(msg.text || msg.caption || '').trim();
  if (text.charAt(0) === '/') return null;
  result = String(result || '');
  if (/^(ответ на рассылку|команда|служебное|удалено строк|отмена ответом|долги:|личка: статус|статус:)/.test(result)) return null;
  var saved = /^записано строк/.test(result), longText = saved && text.split(/\s+/).length > 6;
  if (saved && !longText) return null;
  var chat = String(msg.chat.id), w = bcWindows_()[chat];
  if (!w || bcNow_().getTime() - w.t > BC_WINDOW_MS) return null;
  var k = bcKind_(msg, text);
  if (!k.media && !k.text) return null;
  var group = msg.chat.type !== 'private', label = bcLabelOf_(chat, msg.from), person = [msg.from.first_name, msg.from.last_name].filter(Boolean).join(' ');
  var note = (longText ? ' (записано и как трата)' : '') + (msg.forward_origin || msg.forward_date ? ' (пересланное)' : '') + (msg.reply_to_message && msg.reply_to_message.from && msg.reply_to_message.from.is_bot ? ' (ответ на сообщение бота)' : '');
  bcRecordFb_(w.cid, chat, label, k.kind, k.text + note, msg.message_id, person);
  var cache = CacheService.getScriptCache(), nk = 'BCN_' + chat, n = Number(cache.get(nk) || 0), admin = String(CONFIG.ADMIN_ID);
  if (n < BC_NOTIFY_PER_HOUR) {
    cache.put(nk, String(n + 1), 3600);
    var who = group ? esc_(person) + ' в группе «' + esc_(label) + '»' : esc_(label);
    send_(admin, '💬 <b>Ответ на рассылку ' + esc_(w.cid) + '</b> ' + (BC_ICONS[k.kind] || '') + ' ' + k.kind + '\n<b>' + who + '</b>:\n' + esc_(k.text.slice(0, 1200)) + esc_(note), null, { inline_keyboard: [[{ text: '✉ Ответить от имени бота', callback_data: 'b|w|' + chat }]] });
    if (k.media) { var f = tg_('forwardMessage', { chat_id: admin, from_chat_id: chat, message_id: msg.message_id }); if (!f || !f.ok) tg_('copyMessage', { chat_id: admin, from_chat_id: chat, message_id: msg.message_id }); }
  } else if (n === BC_NOTIFY_PER_HOUR) {
    cache.put(nk, String(n + 1), 3600);
    send_(admin, '⏸ От «' + esc_(label) + '» уже ' + BC_NOTIFY_PER_HOUR + ' ответов за час — дальше только записываю в лист «Обратная связь», уведомлений не будет.');
  }
  if (!group && !cache.get('BCT_' + chat)) { cache.put('BCT_' + chat, '1', 21600); send_(chat, L('bc_thanks', null, bcLangOf_(msg.from, chat)), msg.message_id); }
  return k.kind;
}

/** Следующее сообщение человека после «✍ Ответить» — ответ на рассылку. @return строка для журнала или null */
function bcTakeFeedback_(msg, text) {
  if (!msg || !msg.from || !msg.chat) return null;
  var cache = CacheService.getScriptCache(), key = 'BCR_' + msg.chat.id + '_' + msg.from.id, cid = cache.get(key);
  if (!cid) return null;
  var t = String(text || '').trim();
  if (!t || t.charAt(0) === '/') return null;
  cache.remove(key);
  var chat = String(msg.chat.id), label = bcLabelOf_(chat, msg.from), lang = bcLangOf_(msg.from, chat);
  bcRecordFb_(cid, chat, label, 'текст', t, msg.message_id, [msg.from.first_name, msg.from.last_name].filter(Boolean).join(' '));
  send_(chat, L('bc_thanks', null, lang), msg.message_id);
  if (String(CONFIG.ADMIN_ID) !== String(msg.from.id)) send_(String(CONFIG.ADMIN_ID), '💬 <b>Ответ на рассылку ' + esc_(cid) + '</b>\n' + esc_(label) + ':\n' + esc_(t.slice(0, 1200)), null, { inline_keyboard: [[{ text: '✉ Ответить от имени бота', callback_data: 'b|w|' + chat }]] });
  return 'ответ на рассылку';
}
