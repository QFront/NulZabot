// ============================================================================
// Ask.gs — сумма без описания не записывается: бот спрашивает «На что 40 000?»
// ============================================================================
// Как работает:
//  1) сообщение «40» (или строка «40» в пачке) разобрано, но описания нет → строка НЕ записывается,
//     бот отвечает на сообщение вопросом (на языке семьи) и запоминает ожидание на 6 часов;
//  2) человек отвечает (reply) на вопрос текстом без цифр («такси») → записывается «40 000 · Такси»
//     на дату и автора исходного сообщения; ответ с цифрами — это уже новая трата, а не описание;
//  3) если сообщение отредактировали, прежнее ожидание снимается;
//  4) любая ошибка в этом файле → строка записывается как раньше («Без описания»), запись не ломается.
// Ограничение первой версии: ожидание живёт 6 часов (предел кеша Apps Script). Напоминание через 24 часа
// и запись «Без описания» через 3 дня — следующий шаг (нужен постоянный список ожиданий).

var ASK_BYPASS_ = false;     // true — записывать суммы без описания как есть (служебные пересчёты)
var ASK_TTL_ = 21600;        // секунд ожидания ответа
var ASK_MAX_ = 5;            // не больше вопросов на одно сообщение
var ASK_PLAIN_MS_ = 10 * 60 * 1000;   // обычное сообщение (не reply) того же автора считается описанием, если пришло в течение 10 минут
// короткие реплики из болтовни — это не описание траты
var ASK_CHATTER_ = /^(?:да|нет|ок|окей|ладно|хорошо|понял|поняла|ясно|ага|угу|хм+|спасибо|привет|пока|ok|okay|yes|no|thanks|thank you|hi|hello|ha|yoq|yo‘q|yo'q|rahmat|salom|xop|xo‘p|mayli|bor)$/i;

function askIsBare_(r) {
  return !!r && r.category === 'Без описания' && r.type !== 'Сверка' && Number(r.amount) > 0;
}

/** Валюта строки по исходному тексту: usd / eur / rub или ''. */
function askCurOf_(r) {
  var o = String((r && r.original) || '').toLowerCase();
  if (!o || !XK_CUR_RE.test(o)) return '';
  if (/\$|usd|долл/.test(o)) return 'usd';
  if (/€|eur|евро/.test(o)) return 'eur';
  if (/rub|руб|₽/.test(o)) return 'rub';
  if (/kzt|тенге|тг|₸/.test(o)) return 'kzt';
  return '';
}

function askQueueKey_(chatId, uid) { return 'ASKQ_' + chatId + '_' + uid; }
function askQueueGet_(chatId, uid) {
  var raw = CacheService.getScriptCache().get(askQueueKey_(chatId, uid));
  if (!raw) return [];
  try { return JSON.parse(raw); } catch (e) { return []; }
}
function askQueuePut_(chatId, uid, list) {
  var c = CacheService.getScriptCache(), k = askQueueKey_(chatId, uid);
  if (list.length) c.put(k, JSON.stringify(list), ASK_TTL_); else c.remove(k);
}
function askQueuePush_(chatId, from, mid) {
  if (!from || !from.id) return;
  var q = askQueueGet_(chatId, from.id); q.push({ mid: mid, ts: Date.now() }); askQueuePut_(chatId, from.id, q);
}
function askQueueRemove_(chatId, uid, mid) {
  if (!uid) return;
  askQueuePut_(chatId, uid, askQueueGet_(chatId, uid).filter(function (e) { return String(e.mid) !== String(mid); }));
}

/** Слишком большая сумма (больше лимита XK_MAX): «100000000», «100 000 000», «100 млн». Номера телефонов и карт не трогаем. */
function askFindTooBig_(msg) {
  var text = String(msg.text || ''), found = 0, m, re;
  re = /(^|[^\d+.,])(\d{8,15})(?!\d)/g;
  while ((m = re.exec(text)) !== null) { var v1 = parseInt(m[2], 10); if (/0{5}$/.test(m[2]) && v1 > XK_MAX) { found = found || v1; } }
  re = /(^|[^\d])(\d{1,3}(?:[ .,]\d{3})+)(?!\d)/g;
  while ((m = re.exec(text)) !== null) { var v2 = parseInt(m[2].replace(/\D/g, ''), 10); if (v2 > XK_MAX && v2 <= 9e15) found = found || v2; }
  re = /(\d+(?:[.,]\d+)?)\s*(?:млрд|миллиард[а-я]*|mlrd|млн|миллион[а-я]*|mln)/gi;
  while ((m = re.exec(text)) !== null) { var v3 = Math.round(xkNum(m[1]) * (/млрд|миллиард|mlrd/i.test(m[0]) ? 1e9 : 1e6)); if (v3 > XK_MAX && v3 <= 9e15) found = found || v3; }
  return found;
}

function askAskTooBig_(msg, chatId) {
  var v = askFindTooBig_(msg);
  if (!v) return 0;
  var r = send_(chatId, L('too_big', { sum: money_(v), max: money_(XK_MAX) }), msg.message_id);
  return r && r.ok ? 1 : 0;
}

function askKey_(chatId, botMsgId) { return 'ASK_' + chatId + '_' + botMsgId; }
function askUserKey_(chatId, userMsgId) { return 'ASKU_' + chatId + '_' + userMsgId; }

/** Сообщение отредактировано или записано иначе — снять его прежние ожидания. */
function askClear_(chatId, userMsgId) {
  var cache = CacheService.getScriptCache(), uk = askUserKey_(chatId, userMsgId), raw = cache.get(uk);
  if (!raw) return;
  try {
    JSON.parse(raw).forEach(function (mid) {
      var k = askKey_(chatId, mid), v = cache.get(k);
      if (v) { try { var p = JSON.parse(v); askQueueRemove_(chatId, p.from && p.from.id, mid); } catch (e) {} }
      cache.remove(k);
    });
  } catch (e) {}
  cache.remove(uk);
}

/**
 * Вызывается из processMessage_ сразу после разбора. Строки без описания убирает из res.add и спрашивает.
 * @return {number} сколько вопросов задано (0 — всё записывается как обычно)
 */
function askFilterBare_(msg, isEdit, res) {
  if (ASK_BYPASS_ || !res || !res.add || !msg || !msg.chat) return 0;
  var chatId = String(msg.chat.id);
  if (isEdit) askClear_(chatId, msg.message_id);
  var bigAsked = 0;
  try { bigAsked = askAskTooBig_(msg, chatId); } catch (e) { console.error('askFilterBare_ big: ' + e); }
  // суммы в валюте не записываем как сумы: один вопрос на сообщение — «Это в долларах? Запишите сумму в сумах»
  var curRows = res.add.filter(function (r) { return !!askCurOf_(r); }), curAsked = 0;
  if (curRows.length) {
    try {
      var cq = send_(chatId, L('ask_cur', { cur: L('cur_' + askCurOf_(curRows[0])) }), msg.message_id);
      if (cq && cq.ok) { res.add = res.add.filter(function (r) { return !askCurOf_(r); }); curAsked = 1; }
    } catch (e) { console.error('askFilterBare_ cur: ' + e); }
  }
  var rangeAsked = 0;
  try { rangeAsked = askAskRanges_(msg, res, chatId); } catch (e) { console.error('askFilterBare_ range: ' + e); }
  var bare = res.add.filter(askIsBare_);
  if (!bare.length) return curAsked + rangeAsked + bigAsked;
  var cache = CacheService.getScriptCache(), ids = [];
  bare.slice(0, ASK_MAX_).forEach(function (r) {
    try {
      var q = send_(chatId, L('ask_desc', { sum: money_(r.amount) }), msg.message_id);
      var mid = q && q.ok && q.result ? q.result.message_id : null;
      if (!mid) return;                                         // спросить не удалось — строка останется «Без описания», как раньше
      cache.put(askKey_(chatId, mid), JSON.stringify({
        amount: r.amount, type: r.type, date: (r.date instanceof Date ? r.date : new Date()).toISOString(),
        from: msg.from || null, userMsgId: msg.message_id, ts: Date.now()
      }), ASK_TTL_);
      ids.push(mid);
      askQueuePush_(chatId, msg.from, mid);
      r.__asked = true;
    } catch (e) { console.error('askFilterBare_: ' + e); }
  });
  if (!ids.length) return curAsked + rangeAsked + bigAsked;
  res.add = res.add.filter(function (r) { return !r.__asked; });
  ids.forEach(function (mid) { askUserPush_(chatId, msg.message_id, mid); });
  return ids.length + curAsked + rangeAsked + bigAsked;
}

/** Текст-описание или '' (не подходит). В обычном сообщении (не reply) требования строже: коротко, без вопросов и болтовни. */
function askAnswerText_(text, plain) {
  text = String(text || '').trim();
  if (!text || /\d/.test(text) || text.charAt(0) === '/' || !/[\p{L}]/u.test(text)) return '';
  if (plain) {
    if (text.length > 60 || text.split(/\s+/).length > 6 || /\?/.test(text)) return '';
    if (ASK_CHATTER_.test(text.replace(/[.!…,\s]+$/g, '').toLowerCase())) return '';
  }
  return text;
}

function askBuildAnswer_(msg, p, text) {
  var m2 = {};
  for (var k in msg) if (Object.prototype.hasOwnProperty.call(msg, k)) m2[k] = msg[k];
  m2.text = String(Math.round(Number(p.amount))) + ' ' + text;               // ≥1000 — берётся как написано, без умножения
  m2.date = Math.floor(new Date(p.date).getTime() / 1000);
  if (p.from) m2.from = p.from;                                             // автор — тот, кто написал сумму
  m2.reply_to_message = undefined;
  return m2;
}

// ---- диапазоны: «такси 50-60», «от 20 до 30 такси» -------------------------------------------------------
var ASK_RANGE_RE_ = /(^|[^\d.,\-–—])(\d+(?:[.,]\d+)?)\s*(к(?![а-яёa-z])|k(?![а-яёa-z])|т(?![а-яёa-z])|тыс[а-я]*\.?)?\s*[-–—]\s*(\d+(?:[.,]\d+)?)\s*(к(?![а-яёa-z])|k(?![а-яёa-z])|т(?![а-яёa-z])|тыс[а-я]*\.?)?(?![\d.,]*\d)(?!\s*[-–—]\s*\d)/i;
var ASK_RANGE2_RE_ = /(^|\s)от\s+(\d+(?:[.,]\d+)?)\s*(к(?![а-яёa-z])|k(?![а-яёa-z])|т(?![а-яёa-z])|тыс[а-я]*\.?)?\s+до\s+(\d+(?:[.,]\d+)?)\s*(к(?![а-яёa-z])|k(?![а-яёa-z])|т(?![а-яёa-z])|тыс[а-я]*\.?)?(?![\d.,]*\d)/i;

function askAmount_(n, u) { var v = xkNum(n); if (u || v < 1000) v *= 1000; return Math.round(v); }
function askEsc_(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function askUserPush_(chatId, userMsgId, mid) {
  var cache = CacheService.getScriptCache(), k = askUserKey_(chatId, userMsgId), list = [];
  try { list = JSON.parse(cache.get(k) || '[]'); } catch (e) {}
  list.push(mid); cache.put(k, JSON.stringify(list), ASK_TTL_);
}

/** Диапазоны в сообщении, которые парсер не превратил в трату: [{a, b, label}] */
function askFindRanges_(msg, res) {
  var out = [];
  String(msg.text || '').split(/\r?\n/).forEach(function (line) {
    var m = line.match(ASK_RANGE2_RE_), a, b, whole, dash = false;
    if (m) { a = askAmount_(m[2], m[3]); b = askAmount_(m[4], m[5]); whole = m[0].trim(); }
    else {
      m = line.match(ASK_RANGE_RE_);
      if (!m) return;
      dash = true; a = askAmount_(m[2], m[3]); b = askAmount_(m[4], m[5]); whole = m[0].slice(m[1].length).trim();
      var n1 = xkNum(m[2]), n2 = xkNum(m[4]);
      if (!m[3] && !m[5] && n1 > n2 && n1 <= 31 && n2 <= 12) return;                 // «12-10» — это дата, а не диапазон сумм
    }
    var idx = line.indexOf(whole);
    var label = (line.slice(0, idx) + ' ' + line.slice(idx + whole.length)).replace(/[\s,.:;–—-]+/g, ' ').trim();
    if (!/[\p{L}]{2,}/u.test(label) || a === b || Math.max(a, b) > XK_MAX) return;     // нужна подпись
    var n2raw = xkNum(m[4]);
    if (xkNonMoneyContext(line.slice(0, idx), line.slice(idx + whole.length), String(n2raw), (m[5] ? 1000 : n2raw), false, false)) return;     // «2-3 дня», «5-6 человек»
    var had = (res.add || []).filter(function (r) { return String(r.original || '').indexOf(whole) >= 0; });
    if (had.length) { if (dash) return; res.add = res.add.filter(function (r) { return had.indexOf(r) < 0; }); }       // «от 20 до 30»: парсер записал одно число — убираем и спрашиваем
    out.push({ a: Math.min(a, b), b: Math.max(a, b), label: label });
  });
  return out;
}

/** Спрашивает по каждому диапазону: «такси: 50 000 или 60 000?» (ответ — число или слово). */
function askAskRanges_(msg, res, chatId) {
  var found = askFindRanges_(msg, res);
  if (!found.length) return 0;
  var cache = CacheService.getScriptCache(), n = 0;
  found.slice(0, ASK_MAX_).forEach(function (rg) {
    try {
      var q = send_(chatId, L('ask_range', { label: askEsc_(rg.label), a: money_(rg.a), b: money_(rg.b), total: money_(rg.a + rg.b) }), msg.message_id);
      var mid = q && q.ok && q.result ? q.result.message_id : null;
      if (!mid) return;
      cache.put(askKey_(chatId, mid), JSON.stringify({
        kind: 'range', a: rg.a, b: rg.b, label: rg.label, amount: 0, type: 'Расход',
        date: new Date((msg.date ? msg.date * 1000 : Date.now())).toISOString(), from: msg.from || null, userMsgId: msg.message_id, ts: Date.now()
      }), ASK_TTL_);
      askQueuePush_(chatId, msg.from, mid);
      askUserPush_(chatId, msg.message_id, mid);
      n++;
    } catch (e) { console.error('askAskRanges_: ' + e); }
  });
  return n;
}

/**
 * Ответ на вопрос про диапазон: число (110, 55к, 110000), «вместе», «среднее», «обе» (две траты), «первая», «вторая».
 * Число, написанное человеком, главнее догадок бота: записывается как есть; если оно не совпало ни с одним
 * из вариантов — мягкая подсказка, а исправить можно правкой сообщения.
 */
function askRangeAnswer_(msg, p, chatId) {
  var t = String(msg.text || '').trim();
  if (!t || t.charAt(0) === '/') return null;
  var low = t.toLowerCase().replace(/[.!…\s]+$/g, '').replace(/[ʻʼ’']/g, '‘');
  var total = p.a + p.b, avg = Math.round(total / 2), amount = null, both = false;
  if (/^(вместе|сумма|итого|всё|все|birga|jami|together|total|sum)$/.test(low)) amount = total;
  else if (/^(среднее|середина|посередине|o‘rta|orta|average|avg)$/.test(low)) amount = avg;
  else if (/^(обе|оба|две траты|две|ikkala|ikkalasi|ikkisi|both|two)$/.test(low)) both = true;
  else if (/^(первая|первое|меньше|меньшая|birinchi|first|lower)$/.test(low)) amount = p.a;
  else if (/^(вторая|второе|больше|большая|ikkinchi|second|higher)$/.test(low)) amount = p.b;
  else if (/^\d{4,9}$/.test(t.replace(/\s/g, ''))) amount = parseInt(t.replace(/\s/g, ''), 10);            // 110000 — как написано
  else if (/^[\d\s.,]+\s*(?:к|k|т|тыс[а-я]*\.?|млн|mln)?$/i.test(t)) { var fa = xkFirstAmount(t); if (fa && fa.amount) amount = fa.amount; }
  if (amount === null && !both) return null;
  var m2 = {};
  for (var k in msg) if (Object.prototype.hasOwnProperty.call(msg, k)) m2[k] = msg[k];
  m2.text = both ? (p.a + ' ' + p.label + '\n' + p.b + ' ' + p.label) : (Math.round(amount) + ' ' + p.label);
  m2.date = Math.floor(new Date(p.date).getTime() / 1000);
  if (p.from) m2.from = p.from;
  m2.reply_to_message = undefined;
  if (!both && [p.a, p.b, avg, total].indexOf(Math.round(amount)) < 0) {
    try { send_(chatId, L('range_note', { sum: money_(Math.round(amount)), a: money_(p.a), b: money_(p.b), total: money_(total) }), msg.message_id); } catch (e) {}
  }
  return m2;
}

/**
 * Вызывается в обработчике сообщений до processMessage_. Описанием считается:
 *  1) ответ (reply) на вопрос бота — от любого члена семьи;
 *  2) просто следующее сообщение того же автора (без цифр, коротко, не болтовня) в течение 10 минут — reply не нужен.
 * Для вопроса про диапазон ответом служит число или слово («вместе», «среднее», «обе»).
 * Возвращает новое сообщение «сумма + описание» (дата и автор — от исходного) или null.
 */
function askTakeAnswer_(msg) {
  if (!msg || !msg.chat || typeof msg.text !== 'string') return null;
  var cache = CacheService.getScriptCache(), chatId = String(msg.chat.id), rep = msg.reply_to_message, p, text, ans;
  if (rep && rep.message_id) {
    var key = askKey_(chatId, rep.message_id), raw = cache.get(key);
    if (!raw) return null;                                                  // ответ на чужое сообщение — не описание
    try { p = JSON.parse(raw); } catch (e) { cache.remove(key); return null; }
    if (p.kind === 'range') ans = askRangeAnswer_(msg, p, chatId);
    else { text = askAnswerText_(msg.text, false); ans = text ? askBuildAnswer_(msg, p, text) : null; }
    if (!ans) return null;
    cache.remove(key);
    askQueueRemove_(chatId, p.from && p.from.id, rep.message_id);
    return ans;
  }
  if (!msg.from || !msg.from.id) return null;
  var q = askQueueGet_(chatId, msg.from.id);
  if (!q.length) return null;
  var now = Date.now(), live = q.filter(function (e) { return now - e.ts <= ASK_PLAIN_MS_ && cache.get(askKey_(chatId, e.mid)); });
  if (!live.length) { askQueuePut_(chatId, msg.from.id, []); return null; }
  var first = live[0], raw2 = cache.get(askKey_(chatId, first.mid));
  try { p = JSON.parse(raw2); } catch (e) { return null; }
  if (p.kind === 'range') ans = askRangeAnswer_(msg, p, chatId);
  else { text = askAnswerText_(msg.text, true); ans = text ? askBuildAnswer_(msg, p, text) : null; }
  if (!ans) return null;
  cache.remove(askKey_(chatId, first.mid));
  askQueuePut_(chatId, msg.from.id, live.slice(1));
  return ans;
}
