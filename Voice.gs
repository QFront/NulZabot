// ============================================================================
// Voice.gs — голосовые траты (премиум-функция voice)
// ============================================================================
// Как работает:
//  1) человек присылает голосовое (до VOICE_MAX_SEC секунд) — на нём реакция 👀, пока идёт расшифровка;
//  2) Gemini переводит голос в одну строку текста, числа — цифрами («хлеб 10 такси 20»);
//  3) строка идёт в тот же разбор, что и обычный текст (handleUpdate_ → processMessage_): ✍, карточка дня — как всегда;
//  4) в ответ на голосовое бот показывает, что услышал: «🎙 «хлеб 10, такси 20»».
// Доступ: подарок функции voice, тариф с функцией voice (лист «Тарифы» в NZ_ADMIN) или руководитель проекта.
// Без доступа — VOICE_FREE бесплатных голосовых трат на учёт (свойство VOICE_FREE_USED). Попытка тратится,
// только если что-то записано: длинное, непонятое, повтор — не считаются.
// В группе бот молчит, если суммы не нашёл или голосовое длинное (семья переписывается голосом не только о деньгах),
// а «бесплатные закончились» пишет не чаще раза в день.
// Настройка: свойство скрипта GEMINI_KEY (ключ из aistudio.google.com), по желанию GEMINI_MODEL.
// Проверка из редактора: voiceDiag → «Выполнить». Узбекские тексты должен вычитать носитель языка.

var VOICE_FREE = 10;                // бесплатных голосовых трат на учёт без Премиума
var VOICE_MAX_SEC = 60;             // длиннее — не расшифровываем
var VOICE_TRIAL_FULL = false;       // true — пробный период семьи открывает голос без ограничений (как лимиты)
// Модель: свойство скрипта GEMINI_MODEL переопределяет. 15.11.2026: 2.5-flash закрыта для новых ключей,
// 3.8-flash на этом ключе не отвечала минутами — взята лёгкая стабильная lite.
var VOICE_MODEL = 'gemini-3.1-flash-lite';
var VOICE_CUR_ = null;              // голосовое в обработке: { text, prem, lang, group }
var VOICE_PRE_ = null;              // расшифровка, сделанная до общей очереди (voicePre_): { chat, mid, res }

var VOICE_T = {
  heard: { ru: '🎙 «{t}»', uz: '🎙 «{t}»', en: '🎙 “{t}”' },
  left: { ru: '🎁 Бесплатных голосовых осталось: {n} из {max}', uz: '🎁 Bepul ovozli yozuvlar qoldi: {n} / {max}', en: '🎁 Free voice entries left: {n} of {max}' },
  last: { ru: 'Это была последняя бесплатная голосовая трата. Текстом записываю бесплатно, как всегда. Голосом дальше — в Премиуме.',
    uz: 'Bu oxirgi bepul ovozli yozuv edi. Matn bilan har doimgidek bepul yozaman. Ovoz bilan davomi — Premiumda.',
    en: 'That was your last free voice entry. Text entries stay free as always. Voice from now on is part of Premium.' },
  over: { ru: '🎙 Голосовые траты — в Премиуме, бесплатные {max} уже использованы.\nТекстом записываю бесплатно, как всегда: <code>хлеб 10 такси 20</code>',
    uz: '🎙 Ovozli xarajatlar — Premiumda, bepul {max} tasi ishlatib boʻlingan.\nMatn bilan har doimgidek bepul yozaman: <code>non 10 taksi 20</code>',
    en: '🎙 Voice entries are part of Premium; the {max} free ones are used up.\nText entries stay free as always: <code>bread 10 taxi 20</code>' },
  long: { ru: '🎙 Голосовое длиннее минуты — такое не расшифровываю.\nПришлите покороче или разбейте на несколько.',
    uz: '🎙 Ovozli xabar bir daqiqadan uzun — bunday xabarni yozib olmayman.\nQisqaroq yuboring yoki bir nechtaga boʻling.',
    en: '🎙 This voice message is longer than a minute, so I don’t transcribe it.\nSend a shorter one or split it into several.' },
  miss: { ru: '🎙 Услышал: «{t}»\nНо суммы не нашёл. Скажите, например: «вчера такси двадцать тысяч».',
    uz: '🎙 Eshitdim: «{t}»\nLekin summani topmadim. Masalan, shunday deng: «kecha taksi yigirma ming».',
    en: '🎙 I heard: “{t}”\nBut found no amount. Try, for example: “yesterday taxi twenty thousand”.' },
  empty: { ru: '🎙 Не расслышал. Скажите чуть чётче, например: «хлеб десять тысяч».',
    uz: '🎙 Eshitolmadim. Aniqroq ayting, masalan: «non oʻn ming».',
    en: '🎙 I couldn’t make it out. Say it a bit clearer, e.g. “bread ten thousand”.' },
  kept: { ru: 'Бесплатная попытка не потрачена.', uz: 'Bepul urinish sarflanmadi.', en: 'Your free try wasn’t used.' },
  retry: { ru: '🎙 Сервис расшифровки сейчас перегружен — повторю сам через минуту, ничего отправлять заново не нужно.',
    uz: '🎙 Ovozni ochish xizmati band — bir daqiqadan soʻng oʻzim qayta urinaman, qayta yuborish shart emas.',
    en: '🎙 The transcription service is busy — I’ll retry in a minute, no need to resend.' },
  fail: { ru: '🎙 Не получилось расшифровать голосовое. Напишите трату текстом — запишу сразу.',
    uz: '🎙 Ovozli xabarni ochib boʻlmadi. Xarajatni matn bilan yozing — darhol yozaman.',
    en: '🎙 I couldn’t transcribe this voice message. Send the expense as text and I’ll record it right away.' },
  fixbtn: { ru: '✏️ Исправить', uz: '✏️ Tuzatish', en: '✏️ Fix' },
  fixask: { ru: '✏️ Как правильно? Ответьте на это сообщение текстом, например: <code>такси 20000</code>. Прежняя запись заменится.',
    uz: '✏️ Qanday toʻgʻri? Shu xabarga matn bilan javob bering, masalan: <code>taksi 20000</code>. Oldingi yozuv almashtiriladi.',
    en: '✏️ What is the correct text? Reply to this message, e.g. <code>taxi 20000</code>. The earlier entry will be replaced.' },
  fixph: { ru: 'Например: такси 20000', uz: 'Masalan: taksi 20000', en: 'E.g. taxi 20000' },
  fixed: { ru: '🎙 «{t}» ✏️', uz: '🎙 «{t}» ✏️', en: '🎙 “{t}” ✏️' },
  fixmiss: { ru: '✏️ «{t}»\nСуммы не нашёл, прежняя запись убрана. Напишите ещё раз, с суммой.',
    uz: '✏️ «{t}»\nSummani topmadim, oldingi yozuv olib tashlandi. Summa bilan qayta yozing.',
    en: '✏️ “{t}”\nNo amount found, the earlier entry was removed. Write it again with an amount.' },
  btn: { ru: '💎 Подключить Премиум', uz: '💎 Premiumni ulash', en: '💎 Get Premium' },
  pay: { ru: '💎 Премиум: голосовые траты, лимиты по группам и другое.\nОплаты в боте пока нет — напишите <code>/support хочу Премиум</code>, и мы подключим.',
    uz: '💎 Premium: ovozli xarajatlar, guruhlar boʻyicha limitlar va boshqalar.\nBotda toʻlov hozircha yoʻq — <code>/support Premium kerak</code> deb yozing, ulab beramiz.',
    en: '💎 Premium: voice entries, spending limits by group and more.\nThere is no payment in the bot yet — send <code>/support I want Premium</code> and we’ll set it up.' }
};

function vT_(k, v, lang) {
  var row = VOICE_T[k] || {}, s = row[lang] || row.ru || k;
  if (v) Object.keys(v).forEach(function (x) { s = s.split('{' + x + '}').join(String(v[x])); });
  return s;
}

function voiceBtn_(lang) { return { inline_keyboard: [[{ text: vT_('btn', null, lang), callback_data: 'vp|pay' }]] }; }

/** Клавиатура под «🎙 …»: «✏️ Исправить» (mid — сообщение с голосом) и, если нужно, строки из extra (Премиум). */
function voiceKb_(lang, mid, extra) {
  return { inline_keyboard: [[{ text: vT_('fixbtn', null, lang), callback_data: 'vp|fix|' + mid }]].concat(extra && extra.inline_keyboard || []) };
}

/** Запомнить, к какому голосовому относится сообщение бота (6 ч): ответ на него — правка расшифровки. */
function voiceFixSave_(chatId, botMsgId, info) {
  try { CacheService.getScriptCache().put('VF_' + chatId + '_' + botMsgId, JSON.stringify(info), 21600); } catch (e) {}
}

/**
 * Ответ текстом на «🎙 …» или на «✏️ Как правильно?» — это исправленная расшифровка: возвращаем «правку» исходного
 * голосового (то же message_id и дата, новый текст), дальше handleUpdate_ обрабатывает как редактирование сообщения.
 * «Отмена» в таком ответе — отмена самого голосового. Не наш ответ — null.
 */
function voiceFixTake_(msg, text) {
  var rep = msg && msg.reply_to_message;
  if (!rep || !rep.message_id || msg.voice || !String(text || '').trim()) return null;
  var raw = CacheService.getScriptCache().get('VF_' + msg.chat.id + '_' + rep.message_id), i;
  if (!raw) return null;
  try { i = JSON.parse(raw); } catch (e) { return null; }
  if (!i || !i.m) return null;
  if (isCancelWord_(text)) { msg.reply_to_message = { message_id: i.m }; return null; }      // дальше cancelByReply_ уберёт запись голосового
  i.p = rep.message_id;
  return { message_id: i.m, date: i.d || msg.date, from: i.f || msg.from, chat: msg.chat, text: String(text).trim(), _vfix: i };
}

/** После правки расшифровки: «🎙 «новый текст» ✏️» вместо старого, подсказка «Как правильно?» убирается. */
function voiceFixDone_(msg, result) {
  var i = msg._vfix, chatId = String(msg.chat.id), lang = langOf_(msg), ok = result && result.saved > 0;
  if (i.h) {
    var p = { chat_id: chatId, message_id: i.h, parse_mode: 'HTML', disable_web_page_preview: true,
      text: vT_(ok ? 'fixed' : 'fixmiss', { t: esc_(msg.text) }, lang), reply_markup: voiceKb_(lang, i.m) };
    var r = tg_('editMessageText', p);
    if (!(r && (r.ok || /not modified/i.test(r.description || '')))) send_(chatId, p.text, i.m, p.reply_markup);
  }
  if (i.p && i.p !== i.h) { try { tg_('deleteMessage', { chat_id: chatId, message_id: i.p }); } catch (e) {} }
  fn_('voice', msg.from && msg.from.id, { chat: chatId, type: XK_CTX && XK_CTX.type, note: ok ? 'fix' : 'fix miss', lang: lang });
}

/** Голос открыт без ограничений: подарок функции voice, тариф с voice, руководитель проекта (или тестовый проект с одной семьёй). */
function voiceAllowed_() {
  if (PropertiesService.getScriptProperties().getProperty('VOICE_TEST_FREE') === '1') return false;   // проверка бесплатного пути: voiceTestFree
  if (!tMulti_() || !XK_CTX) return true;
  var f = XK_CTX, c = CacheService.getScriptCache(), ck = 'VOICE_ALLOW_' + f.chatId, v = c.get(ck);
  if (v) return v === '1';
  var till = f.paidTill ? new Date(f.paidTill).getTime() : 0, ok = false;
  if (String(f.architectId) === String(CONFIG.ADMIN_ID)) ok = true;
  else {
    try { ok = typeof fmFeatureGifts_ === 'function' && !!fmFeatureGifts_(f.chatId).voice; } catch (e) {}
    if (!ok && !(till && till < Date.now())) ok = dashTariffHas_(f.tariff, 'voice') || (VOICE_TRIAL_FULL && String(f.status) === 'пробный' && !!till);
  }
  c.put(ck, ok ? '1' : '0', 600);
  return ok;
}

function voiceReact_(chatId, mid, emoji) {
  try { tg_('setMessageReaction', { chat_id: chatId, message_id: mid, reaction: emoji ? [{ type: 'emoji', emoji: emoji }] : [] }); } catch (e) {}
}

/** Сбой расшифровки: в журнал и в /status, руководителю — не чаще раза в час. */
function voiceErr_(t) {
  console.error('голос: ' + t);
  try { P_().setProperty('LAST_ERROR', Utilities.formatDate(new Date(), CONFIG.TZ, 'dd.MM HH:mm') + ' голос: ' + String(t).slice(0, 280)); } catch (e) {}
  var c = CacheService.getScriptCache();
  if (c.get('VOICE_ERR')) return;
  c.put('VOICE_ERR', '1', 3600);
  try { send_(String(CONFIG.ADMIN_ID), '⚠️ <b>Голосовые</b> (' + esc_(XK_CTX ? XK_CTX.label : '?') + '): ' + esc_(String(t).slice(0, 300))); } catch (e) {}
}

/**
 * Голос → одна строка текста. @return {text} (пустая строка — речи нет) или {error}
 * Ключ не печатается и в журнал не попадает.
 */
function voiceTranscribe_(voice) {
  var sp = PropertiesService.getScriptProperties(), key = sp.getProperty('GEMINI_KEY'), model = sp.getProperty('GEMINI_MODEL') || VOICE_MODEL;
  if (!key) return { error: 'нет свойства GEMINI_KEY' };
  var f = tg_('getFile', { file_id: voice.file_id });
  if (!f || !f.ok || !f.result || !f.result.file_path) return { error: 'getFile: ' + JSON.stringify(f).slice(0, 200) };
  var audio = UrlFetchApp.fetch('https://api.telegram.org/file/bot' + CONFIG.BOT_TOKEN + '/' + f.result.file_path, { muteHttpExceptions: true });
  if (audio.getResponseCode() !== 200) return { error: 'скачать файл: HTTP ' + audio.getResponseCode() };
  var now = new Date(), today = Utilities.formatDate(now, CONFIG.TZ, 'dd.MM.yyyy') + ', ' + ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'][Number(Utilities.formatDate(now, CONFIG.TZ, 'u')) % 7];
  var parts = [{ text: 'Сегодня ' + today + '.\n' + VOICE_PROMPT }, { inline_data: { mime_type: voice.mime_type || 'audio/ogg', data: Utilities.base64Encode(audio.getBlob().getBytes()) } }];
  var res = voiceGemini_(key, model, parts, 800, null, VOICE_SCHEMA);
  if (res.error) return res;
  var clean = function (s) { return String(s || '').replace(/[«»“”"]/g, '').replace(/[ \t]+/g, ' ').trim(); };
  var js = null;
  try { js = JSON.parse(res.text); } catch (e) {}
  if (!js || typeof js !== 'object') { var raw = clean(res.text).slice(0, 500); return { text: raw, parse: raw }; }      // модель ответила не JSON — разбираем как есть
  var heard = clean(js.heard).replace(/\s*\n\s*/g, ' ').slice(0, 500);
  var lines = (Array.isArray(js.lines) ? js.lines : []).map(clean).filter(Boolean).slice(0, 40);
  return { text: heard, parse: lines.length ? lines.join('\n') : heard };
}

/**
 * Что просим у Gemini: heard — дословно, для человека; lines — то же самое в формате, который понимает разбор трат
 * (Parser.gs, Debts.gs): по записи в строке, «название сумма», дата — отдельной первой строкой.
 */
var VOICE_PROMPT = [
  'Это голосовое сообщение для бота учёта семейных расходов в Узбекистане (валюта — сум). Говорят по-русски, по-узбекски ' +
  '(латиницей или кириллицей) или по-английски, бывает смесь языков. Верни JSON с двумя полями.',
  '',
  'heard — сказанное дословно, на языке оригинала, без перевода, одной строкой. Числа — цифрами, ровно как сказали: ' +
  '«десять» → 10, «десять тысяч» → 10000, «полтора миллиона» → 1500000, «oʻn ming» → 10000. Слова-паразиты можно убрать.',
  '',
  'lines — те же записи для программы учёта, по одной в строке, на языке оригинала:',
  '• трата: «название сумма» — название в начальной форме, без предлогов «на/за/для», без глаголов «купил/потратил/заплатил»: ' +
  '«на базар потратил пятьсот тысяч» → «базар 500000»; «купила хлеб за десять» → «хлеб 10»; «bozorga 500 ming» → «bozor 500000»;',
  '• несколько трат в одной фразе — несколько строк, у каждой своя сумма; одну трату не дроби;',
  '• сумма — как сказали, цифрами: «десять» → 10 (так и оставь 10, программа сама поймёт тысячи), «десять тысяч» → 10000;',
  '• валюта: если сказали доллары, евро, рубли или тенге — оставь знак рядом с числом и не пересчитывай: «кофе пять долларов» → «кофе 5$», «такси пятьсот рублей» → «такси 500₽», «двадцать евро» → «20€», «пять тысяч тенге» → «5000₸»; сумы знаком не помечай;',
  '• приход денег (зарплата, аванс, вернули, пришло): «+сумма название» — «пришла зарплата 5 миллионов» → «+5000000 зарплата»;',
  '• дата трат («вчера», «позавчера», «в четверг», «16 октября» → «16.10») — отдельной ПЕРВОЙ строкой, только если сказали, КОГДА были траты. ' +
  'Траты не бывают в будущем: дата позже сегодняшней — не дата трат. Нет такой даты — строки с датой нет;',
  '• долги — одной строкой со словами о долге как сказали («долг», «должен», «в долг», «вернул», «qarz»), имя человека с большой буквы: ' +
  '«сын должен мне пятьсот тысяч» → «Сын должен 500000»; «дал в долг Амиру 200 тысяч до пятницы» → «долг Амир 200000 до пятницы»;',
  '• дата во фразе о долге — это срок долга, а не дата трат: оставь её в строке долга как «до 16.11» ' +
  '(«Сабина должна мне сто тысяч за 16 ноября» → «Сабина должна 100000 до 16.11»);',
  '• название траты — что купили или на что потратили, существительным: «купил сыну покушать 15000» → «еда сыну 15000»;',
  '• депозит и вклад — глагол и предлог НЕ убирай, сумму цифрами: «положил на депозит пять миллионов» → «положил на депозит 5000000»; ' +
  '«открыл вклад десять миллионов» → «открыл вклад 10000000»; «снял с депозита триста тысяч на ремонт» → «снял с депозита 300000 ремонт»; ' +
  '«с депозита купили холодильник за миллион двести» → «с депозита холодильник 1200000»; сколько лежит на депозите — «остаток на депозите 15400000». ' +
  'Слово «депозит» без суммы и без этих слов не пиши;',
  '• планы и цены («надо купить», «стоит», «хочу») — строкой как сказали, не превращай их в траты;',
  '• не придумывай траты, суммы и названия, которых не было; без суммы — строкой как сказали.',
  '',
  'Если речи нет или её не разобрать — heard и lines пустые.'
].join('\n');

var VOICE_SCHEMA = { type: 'OBJECT', properties: { heard: { type: 'STRING' }, lines: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['heard', 'lines'] };

/** «Размышления» модели: расшифровке не нужны — быстрее и дешевле. У разных поколений Gemini свой параметр. */
function voiceThinking_(model) {
  if (typeof RECEIPT_THINK_ !== 'undefined' && RECEIPT_THINK_) {             // чек: нужна сверка позиций с итогом
    if (/^gemini-2\.5/.test(model)) return { thinkingBudget: 4096 };
    if (/^gemini-[3-9]/.test(model) || /^gemini-flash(-lite)?-latest$/.test(model)) return { thinkingLevel: 'medium' };
  }
  if (/^gemini-2\.5/.test(model)) return { thinkingBudget: 0 };
  if (/^gemini-[3-9]/.test(model) || /^gemini-flash(-lite)?-latest$/.test(model)) return { thinkingLevel: 'minimal' };   // -latest — псевдоним текущей модели; не поймёт параметр — 400 и повтор без него
  return null;
}

/**
 * Запасные модели по порядку: основная не ответила (перегрузка, закрыта, любая ошибка) — пробуем следующую.
 * Свойство GEMINI_MODEL_FALLBACK (модели через запятую) заменяет список; '-' — не переключаться.
 */
var GEMINI_FALLBACK_MODELS = ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-2.5-flash-lite', 'gemini-2.5-flash'];
var GEMINI_CHAIN_SEC = 150;         // дольше по цепочке не ходим: у Apps Script 6 минут на запуск

/**
 * Запрос к Gemini с цепочкой моделей: model, затем запасные, пока какая-то не ответит. @return {text, model} или {error} последней
 */
function voiceGemini_(key, model, parts, maxTokens, retried, schema) {
  var fb = PropertiesService.getScriptProperties().getProperty('GEMINI_MODEL_FALLBACK');
  var list = [model].concat(fb === '-' ? [] : fb ? fb.split(',') : GEMINI_FALLBACK_MODELS), seen = {}, t0 = Date.now(), res = null, busy = null;
  for (var i = 0; i < list.length; i++) {
    var m = String(list[i]).trim();
    if (!m || seen[m]) continue;
    seen[m] = true;
    if (res && Date.now() - t0 > GEMINI_CHAIN_SEC * 1000) break;
    if (res) console.error('gemini: ' + res.error.slice(0, 120) + ' — пробую ' + m);
    res = geminiOne_(key, m, parts, maxTokens, i ? 'fallback' : retried, schema);
    if (!res.error) return res;
    if (!busy && /HTTP (429|500|503|504)\b/.test(res.error)) busy = res;
  }
  return busy || res;   // была перегрузка — вернём её, а не 404 закрытой запасной: AiLabel по ней ставит паузу и не шлёт алерт
}

/**
 * Запрос к одной модели Gemini. Основная модель закрыта (404 с подсказкой «use models/…») — пробуем предложенную и запоминаем
 * её в GEMINI_MODEL. Модель не знает параметр «размышлений» (400) — повторяем без него. Перегрузка — один повтор
 * только у основной модели. @return {text, model} или {error}
 */
function geminiOne_(key, model, parts, maxTokens, retried, schema) {
  var gen = { temperature: 0, maxOutputTokens: maxTokens || 400 }, th = /nothink/.test(retried || '') ? null : voiceThinking_(model);
  if (th) gen.thinkingConfig = th;
  if (schema) { gen.responseMimeType = 'application/json'; gen.responseSchema = schema; }
  var t0 = Date.now();
  var r;
  try {
    r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
      method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': key },
      payload: JSON.stringify({ contents: [{ parts: parts }], generationConfig: gen }), muteHttpExceptions: true });
  } catch (e) {   // сетевой сбой Apps Script («Address unavailable», таймаут) — не HTTP-ответ: один повтор, дальше цепочка как при перегрузке
    console.error('gemini ' + model + ': ' + e);
    if (!retried || retried === 'model') { Utilities.sleep(2000); return geminiOne_(key, model, parts, maxTokens, 'busy', schema); }
    return { error: 'Gemini ' + model + ' HTTP 503: ' + String(e).slice(0, 150) };
  }
  var code = r.getResponseCode(), js = null;
  console.log('gemini ' + model + (th ? '' : ' без thinking') + ': HTTP ' + code + ' за ' + (Date.now() - t0) + ' мс');
  try { js = JSON.parse(r.getContentText()); } catch (e) {}
  var em = String(js && js.error && js.error.message || r.getContentText());
  if (code === 404 && !retried) {
    var nm = em.match(/use models\/([\w.-]+)/);
    if (nm && nm[1] !== model) {
      console.error('голос: модель ' + model + ' закрыта, перехожу на ' + nm[1]);
      var res = geminiOne_(key, nm[1], parts, maxTokens, 'model', schema);
      if (!res.error) PropertiesService.getScriptProperties().setProperty('GEMINI_MODEL', nm[1]);
      return res;
    }
  }
  if (code === 400 && th && /thinking/i.test(em)) return geminiOne_(key, model, parts, maxTokens, retried === 'fallback' ? 'fallback-nothink' : 'nothink', schema);
  if (/^(429|500|503|504)$/.test(code) && (!retried || retried === 'model')) {   // перегрузка Gemini обычно на секунды — один повтор, дальше цепочка
    Utilities.sleep(2500);
    return geminiOne_(key, model, parts, maxTokens, 'busy', schema);
  }
  if (code !== 200 || !js) return { error: 'Gemini ' + model + ' HTTP ' + code + ': ' + em.slice(0, 200) };
  var out = (js.candidates && js.candidates[0] && js.candidates[0].content && js.candidates[0].content.parts) || [];
  return { text: out.map(function (p) { return p.thought ? '' : (p.text || ''); }).join(' '), model: model };
}


var VOICE_RETRY_MAX = 4;            // сколько раз повторяем голосовое, пока Gemini перегружен
var VOICE_RETRY_SEC = 90;

/** Голосовое в очередь повтора (свойство VOICE_RETRY) + одноразовый триггер voiceRetryStep. @return true — поставили */
function voiceRetryQueue_(msg, n) {
  try {
    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      var sp = P_(), q = [];
      try { q = JSON.parse(sp.getProperty('VOICE_RETRY') || '[]'); } catch (e) {}
      var m = JSON.parse(JSON.stringify(msg));
      m._vretry = n;
      q.push(m);
      sp.setProperty('VOICE_RETRY', JSON.stringify(q.slice(-30)));
      var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'voiceRetryStep'; });
      if (!has) ScriptApp.newTrigger('voiceRetryStep').timeBased().after(VOICE_RETRY_SEC * 1000).create();
    } finally { lock.releaseLock(); }
    return true;
  } catch (e) { console.error('voiceRetryQueue_: ' + e); return false; }
}

/** Не расшифровалось окончательно — сохраняем сообщение (с file_id) в VOICE_LOST, последние 20: file_id в Telegram живёт, аудио можно взять заново. */
function voiceLostSave_(msg, err) {
  try {
    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      var sp = P_(), q = [];
      try { q = JSON.parse(sp.getProperty('VOICE_LOST') || '[]'); } catch (e) {}
      var m = JSON.parse(JSON.stringify(msg));
      m._vretry = 0;
      m._verr = String(err).slice(0, 120);
      q.push(m);
      sp.setProperty('VOICE_LOST', JSON.stringify(q.slice(-20)));
    } finally { lock.releaseLock(); }
  } catch (e) { console.error('voiceLostSave_: ' + e); }
}

/** Ручной запуск из редактора: прогнать все потерянные голосовые заново (по одному разу), список очищается. Возвращает сколько запущено. */
function voiceReplayLost() {
  var sp = P_(), q = [], lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { q = JSON.parse(sp.getProperty('VOICE_LOST') || '[]'); sp.deleteProperty('VOICE_LOST'); } catch (e) { q = []; } finally { lock.releaseLock(); }
  var secret = sp.getProperty('WEBHOOK_SECRET');
  q.forEach(function (m) {
    try { doPost__({ parameter: secret ? { s: secret } : {}, postData: { contents: JSON.stringify({ update_id: Date.now() * 10 + Math.floor(Math.random() * 10), message: m }) } }); }
    catch (e) { console.error('voiceReplayLost: ' + e); }
  });
  return q.length;
}

/** Триггер: прогнать отложенные голосовые заново через обычный doPost (семья, лимиты и разбор — как у нового сообщения). */
function voiceRetryStep() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'voiceRetryStep') ScriptApp.deleteTrigger(t); });
  var sp = P_(), q = [], lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { q = JSON.parse(sp.getProperty('VOICE_RETRY') || '[]'); sp.deleteProperty('VOICE_RETRY'); } catch (e) { q = []; } finally { lock.releaseLock(); }
  var secret = sp.getProperty('WEBHOOK_SECRET');
  q.forEach(function (m) {
    try { doPost__({ parameter: secret ? { s: secret } : {}, postData: { contents: JSON.stringify({ update_id: Date.now() * 10 + Math.floor(Math.random() * 10), message: m }) } }); }
    catch (e) { console.error('voiceRetryStep: ' + e); }
  });
}

/**
 * До общей очереди (из doPost): расшифровать голосовое, пока остальные сообщения идут своим ходом —
 * медленный ответ Gemini не должен держать очередь всего бота. Только для чатов, где есть учёт, и до VOICE_MAX_SEC.
 * Платный доступ здесь не проверяем (для этого нужен контекст семьи) — это сделает voiceIntake_.
 * @return 'busy' — это же голосовое уже расшифровывается (Telegram прислал повтор), отвечать не нужно
 */
function voicePre_(u) {
  VOICE_PRE_ = null;
  var m = u && u.message;
  if (!m || !m.voice || !m.chat || !m.from || m.from.is_bot) return '';
  if (Number(m.voice.duration || 0) > VOICE_MAX_SEC) return '';
  if (tMulti_() && !tFamilyByChat_(String(m.chat.id))) return '';
  var c = CacheService.getScriptCache(), bk = 'VBUSY_' + u.update_id;
  if (c.get(bk)) return 'busy';
  c.put(bk, '1', 600);
  voiceReact_(m.chat.id, m.message_id, '👀');
  var res;
  try { res = voiceTranscribe_(m.voice); } catch (e) { res = { error: String(e && e.message || e) }; }
  VOICE_PRE_ = { chat: String(m.chat.id), mid: m.message_id, res: res };
  return '';
}

/**
 * Голосовое в чате учёта — до общего разбора (из handleUpdate_).
 * @return {done: строка журнала} — обработано здесь, дальше не идём; {text} — расшифровка, разбирать как обычный текст
 */
function voiceIntake_(msg) {
  VOICE_CUR_ = null;
  var chatId = String(msg.chat.id), mid = msg.message_id, lang = langOf_(msg), group = msg.chat.type !== 'private';
  var uid = msg.from && msg.from.id, prem = voiceAllowed_(), used = Number(P_().getProperty('VOICE_FREE_USED') || 0);
  var ev = function (note) { fn_('voice', uid, { chat: chatId, type: XK_CTX && XK_CTX.type, note: note, lang: lang }); };
  var pre = VOICE_PRE_ && VOICE_PRE_.chat === chatId && VOICE_PRE_.mid === mid ? VOICE_PRE_.res : null;
  VOICE_PRE_ = null;
  if (Number(msg.voice.duration || 0) > VOICE_MAX_SEC) {
    if (group) return { done: 'голос: длинное, в группе молчим' };
    send_(chatId, vT_('long', null, lang) + (prem ? '' : '\n' + vT_('kept', null, lang)), mid);
    ev('long');
    return { done: 'голос: длиннее ' + VOICE_MAX_SEC + ' с' };
  }
  if (!prem && used >= VOICE_FREE) {
    var c = CacheService.getScriptCache(), ck = 'VOICE_OVER_' + chatId;
    if (pre) voiceReact_(chatId, mid, '');                                   // 👀 поставил voicePre_ — убираем
    if (group && c.get(ck)) return { done: 'голос: бесплатные кончились (сегодня уже говорили)' };
    if (group) c.put(ck, '1', 21600);
    send_(chatId, vT_('over', { max: VOICE_FREE }, lang), mid, voiceBtn_(lang));
    ev('paywall');
    return { done: 'голос: бесплатные кончились' };
  }
  var tr = pre;
  if (!tr) {                                                                 // не расшифровано до очереди (одна семья, повтор) — здесь
    voiceReact_(chatId, mid, '👀');
    try { tr = voiceTranscribe_(msg.voice); } catch (e) { tr = { error: String(e && e.message || e) }; }
  }
  if (tr.error) {
    var vr = Number(msg._vretry || 0);
    if (/HTTP (429|500|503|504)\b/.test(tr.error) && vr < VOICE_RETRY_MAX && voiceRetryQueue_(msg, vr + 1)) {   // Gemini перегружен — не теряем голосовое, повторим сами
      console.error('голос: Gemini занят, повтор ' + (vr + 1) + '/' + VOICE_RETRY_MAX + ' через ' + VOICE_RETRY_SEC + ' с');
      if (!vr && !group) send_(chatId, vT_('retry', null, lang), mid);
      ev('retry');
      return { done: 'голос: Gemini занят, повтор позже' };
    }
    voiceLostSave_(msg, tr.error);
    voiceErr_(tr.error);
    voiceReact_(chatId, mid, '');
    if (!group) send_(chatId, vT_('fail', null, lang), mid);
    ev('error');
    return { done: 'голос: ошибка расшифровки' };
  }
  if (!tr.text) {
    voiceReact_(chatId, mid, group ? '' : '🤔');
    if (!group) send_(chatId, vT_('empty', null, lang) + (prem ? '' : '\n' + vT_('kept', null, lang)), mid);
    ev('empty');
    return { done: 'голос: речи нет' };
  }
  VOICE_CUR_ = { text: tr.text, prem: prem, used: used, lang: lang, group: group, uid: uid, hid: 0 };
  voiceReact_(chatId, mid, '');                                              // 👀 больше не нужна: дальше ✍ или 🤔 (долг и лимит отвечают сообщением)
  if (!group) {                                                              // в личке «что услышал» — сразу, до разбора: его видно при любом исходе (трата, долг, лимит)
    var hs = send_(chatId, vT_('heard', { t: esc_(tr.text) }, lang), mid, voiceKb_(lang, mid));
    if (hs && hs.ok && hs.result) {
      VOICE_CUR_.hid = hs.result.message_id; noteLastMsgId_(hs.result.message_id);
      voiceFixSave_(chatId, hs.result.message_id, { m: mid, d: msg.date, f: msg.from && { id: msg.from.id, first_name: msg.from.first_name, last_name: msg.from.last_name }, h: hs.result.message_id });
    }
  }
  return { text: tr.parse || tr.text };
}

/** После разбора расшифровки (из handleUpdate_): что услышал, счётчик бесплатных, «не нашёл суммы». */
function voiceAfter_(msg, result) {
  var v = VOICE_CUR_;
  VOICE_CUR_ = null;
  if (!v || !result) return;
  var chatId = String(msg.chat.id), mid = msg.message_id, heard = vT_('heard', { t: esc_(v.text) }, v.lang);
  var ev = function (note) { fn_('voice', v.uid, { chat: chatId, type: XK_CTX && XK_CTX.type, note: note, lang: v.lang }); };
  var show = function (html, markup) {                                       // в личке «что услышал» уже отправлен — дописываем в него, иначе новое сообщение
    if (v.hid) {
      var p = { chat_id: chatId, message_id: v.hid, text: html, parse_mode: 'HTML', disable_web_page_preview: true };
      p.reply_markup = markup || voiceKb_(v.lang, mid);                      // без reply_markup Telegram снял бы кнопку «✏️ Исправить»
      var r = tg_('editMessageText', p);
      if (r && (r.ok || /not modified/i.test(r.description || ''))) return;
    }
    send_(chatId, html, mid, markup || (v.group ? null : voiceKb_(v.lang, mid)));
  };
  if (result.saved > 0) {
    if (!CONFIG.REACT_ON_SAVE) voiceReact_(chatId, mid, '');                 // ✍ ставит общий разбор; без него 👀 убираем
    var note = '', markup = null;
    if (!v.prem) {
      var used = v.used + 1, left = Math.max(0, VOICE_FREE - used);
      P_().setProperty('VOICE_FREE_USED', String(used));
      if (left > 0) note = vT_('left', { n: left, max: VOICE_FREE }, v.lang);
      else { note = vT_('last', null, v.lang); markup = voiceKb_(v.lang, mid, voiceBtn_(v.lang)); }
    }
    if (note || !v.hid) show(heard + (note ? '\n' + note : ''), markup);
    ev(v.prem ? 'saved' : 'free ' + Math.min(v.used + 1, VOICE_FREE));
    return;
  }
  if (result.asked) { voiceReact_(chatId, mid, ''); if (!v.hid) send_(chatId, heard, mid); ev('asked'); return; }      // бот переспросил «На что?» — «что услышал» уже видно
  if (result.duplicateOf || result.removed) { ev(result.removed ? 'removed' : 'duplicate'); return; }
  voiceReact_(chatId, mid, v.group ? '' : '🤔');
  if (!v.group) show(vT_('miss', { t: esc_(v.text) }, v.lang) + (v.prem ? '' : '\n' + vT_('kept', null, v.lang)));
  ev('miss');
}

/** Кнопка «💎 Подключить Премиум» под ответом на голосовое. */
function voiceCallback_(cq) {
  try { tg_('answerCallbackQuery', { callback_query_id: cq.id }); } catch (e) {}
  var lang = langOf_({ from: cq.from }), parts = String(cq.data || '').split('|');
  if (parts[1] === 'fix') return voiceFixAsk_(cq, Number(parts[2]), lang);
  if (cq.message) send_(String(cq.message.chat.id), vT_('pay', null, lang));
  fn_('voice', cq.from && cq.from.id, { chat: cq.message && String(cq.message.chat.id), type: XK_CTX && XK_CTX.type, note: 'pay', lang: lang });
  return 'голос: как подключить Премиум';
}

/** Кнопка «✏️ Исправить»: просим текст ответом (ForceReply), запоминаем, к какому голосовому он относится. */
function voiceFixAsk_(cq, mid, lang) {
  var m = cq.message;
  if (!m || !mid) return 'голос: правка без сообщения';
  var chatId = String(m.chat.id), vm = m.reply_to_message || {}, f = vm.from || cq.from;
  var pr = send_(chatId, vT_('fixask', null, lang), m.message_id, { force_reply: true, input_field_placeholder: vT_('fixph', null, lang) });
  if (pr && pr.ok && pr.result)
    voiceFixSave_(chatId, pr.result.message_id, { m: mid, d: vm.date || m.date, f: f && { id: f.id, first_name: f.first_name, last_name: f.last_name }, h: m.message_id });
  fn_('voice', cq.from && cq.from.id, { chat: chatId, type: XK_CTX && XK_CTX.type, note: 'fix ask', lang: lang });
  return 'голос: исправить расшифровку';
}

/**
 * Только для тестового проекта (voiceTestFree → «Выполнить»): включить/выключить бесплатный режим голосовых
 * для всех учётов — Премиум и подарки не учитываются — и обнулить счётчики бесплатных. Повторный запуск выключает.
 */
function voiceTestFree() {
  if (!ownerOnly_('voiceTestFree')) return;
  if (CONFIG.ENV_NAME === 'prod') { console.log('Только для тестового проекта'); return; }
  var sp = PropertiesService.getScriptProperties(), on = sp.getProperty('VOICE_TEST_FREE') !== '1';
  if (on) sp.setProperty('VOICE_TEST_FREE', '1'); else sp.deleteProperty('VOICE_TEST_FREE');
  Object.keys(sp.getProperties()).forEach(function (k) { if (/VOICE_FREE_USED$/.test(k)) sp.deleteProperty(k); });
  console.log(on ? '🎙 Бесплатный режим ВКЛ: у каждого учёта ' + VOICE_FREE + ' голосовых, потом «в Премиуме». Счётчики обнулены.'
    : '🎙 Бесплатный режим ВЫКЛ: голос снова по Премиуму. Счётчики обнулены.');
}

/**
 * Проверка из редактора (voiceDiag → «Выполнить»): есть ли ключ, отвечает ли модель. Ключ не печатается.
 * Модели с поддержкой generateContent — в журнале, если нужная пропала (тогда задайте свойство GEMINI_MODEL).
 */
function voiceDiag() {
  if (!ownerOnly_('voiceDiag')) return;
  var sp = PropertiesService.getScriptProperties(), key = sp.getProperty('GEMINI_KEY'), model = sp.getProperty('GEMINI_MODEL') || VOICE_MODEL;
  console.log('GEMINI_KEY: ' + (key ? 'задан' : 'НЕ ЗАДАН — Настройки проекта → Свойства скрипта') + ' · модель: ' + model);
  if (!key) return;
  var r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) { console.log('Gemini не отвечает: HTTP ' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 300)); return; }
  var names = (JSON.parse(r.getContentText()).models || []).filter(function (m) { return (m.supportedGenerationMethods || []).indexOf('generateContent') >= 0; })
    .map(function (m) { return String(m.name).replace(/^models\//, ''); });
  console.log((names.indexOf(model) >= 0 ? 'модель в списке' : '❌ модели «' + model + '» нет в списке') + '\nflash-модели: ' +
    names.filter(function (n) { return /flash/.test(n); }).join(', '));
  var t0 = Date.now(), res = voiceGemini_(key, model, [{ text: 'Ответь одним словом: ок' }], 20);   // список бывает шире, чем доступно ключу: проверяем запросом
  console.log(res.error ? '❌ пробный запрос: ' + res.error
    : '✅ пробный запрос: «' + String(res.text).trim().slice(0, 30) + '» за ' + (Date.now() - t0) + ' мс, модель ' + res.model);
}
