// ============================================================================
// Receipt.gs — сканирование чеков (премиум-функция receipt_scan)
// ============================================================================
// Как работает:
//  1) человек присылает фото чека без подписи (или с подписью без цифр, например «чек»), либо ссылку ofd.soliq.uz;
//  2) Gemini читает чек: магазин, дата, итог, позиции «название — сколько заплатили». Если на фото удалось прочитать
//     QR-код со ссылкой ofd.soliq.uz — берём позиции со страницы налоговой (там точные суммы), иначе — с фото;
//  3) позиции идут в тот же разбор, что и обычный текст (handleUpdate_ → processMessage_): дата чека — первой строкой,
//     дальше «название сумма»; группы расставляет словарь, как всегда;
//  4) в ответ — карточка: магазин, дата, группы с суммами, итог и сверка с чеком.
// Доступ: подарок функции receipt_scan, тариф с receipt_scan (лист «Тарифы» в NZ_ADMIN) или руководитель проекта.
// Без доступа — RECEIPT_FREE бесплатных чеков за скользящие RECEIPT_WINDOW_DAYS дней (свойство RECEIPT_FREE_TS —
// время записи каждого бесплатного чека). Попытка тратится, только если что-то записано.
// В группе бот молчит, если на фото не чек (семья шлёт не только чеки), и не ставит 👀 до ответа.
// Настройка: та же, что у голоса — свойство скрипта GEMINI_KEY, по желанию GEMINI_MODEL или RECEIPT_MODEL.
// Узбекские тексты должен вычитать носитель языка.

var RECEIPT_FREE = 10;              // бесплатных чеков за окно без Премиума
var RECEIPT_WINDOW_DAYS = 7;        // окно скользящее: каждый чек освобождается через 7 дней после записи
var RECEIPT_MAX_SIDE = 1600;        // берём размер фото не больше этого (Telegram даёт 90/320/800/1280)
var RECEIPT_CUR_ = null;            // чек в обработке: { r, prem, lang, group, uid }
var RECEIPT_PRE_ = null;            // прочитанный до общей очереди чек (receiptPre_): { chat, mid, res }
var RECEIPT_OFD_RE = /https?:\/\/ofd\.soliq\.uz\/[^\s<>"']+/i;
var RECEIPT_OFD_ON = false;         // база налоговой (new-ofd.soliq.uz) отвечает только узбекским IP — из Apps Script недоступна; QR берём только для даты
var RECEIPT_PART_WAIT = 10 * 60000; // длинный чек частями: сколько ждать следующую часть, потом записываем, что прочитали
var RECEIPT_PARTS_MAX = 4;          // частей одного чека не больше

var RECEIPT_T = {
  head: { ru: '🧾 <b>{m}</b> · {d} · {src}', uz: '🧾 <b>{m}</b> · {d} · {src}', en: '🧾 <b>{m}</b> · {d} · {src}' },
  noname: { ru: 'Чек', uz: 'Chek', en: 'Receipt' },
  by_qr: { ru: 'по QR-коду', uz: 'QR-kod boʻyicha', en: 'from QR code' },
  by_photo: { ru: 'прочитал с фото', uz: 'rasmdan oʻqidim', en: 'read from photo' },
  total_ok: { ru: 'Итого {s} ✓ сходится с чеком', uz: 'Jami {s} ✓ chek bilan mos', en: 'Total {s} ✓ matches the receipt' },
  total_diff: { ru: 'Записал {s} ⚠ в чеке {t}', uz: 'Yozdim {s} ⚠ chekda {t}', en: 'Recorded {s} ⚠ receipt says {t}' },
  total_none: { ru: 'Записал {s} ⚠ итога не видно', uz: 'Yozdim {s} ⚠ jami koʻrinmayapti', en: 'Recorded {s} ⚠ total not visible' },
  part: { ru: 'Часть чека не прочиталась: {why}.', uz: 'Chekning bir qismi oʻqilmadi: {why}.', en: 'Part of the receipt was unreadable: {why}.' },
  rest: { ru: 'Остальное допишите текстом, например: <code>порошок 45000</code>', uz: 'Qolganini matn bilan yozing, masalan: <code>kukun 45000</code>',
    en: 'Add the rest as text, e.g. <code>powder 45000</code>' },
  past: { ru: 'Записал на дату чека, а не на сегодня.', uz: 'Bugunga emas, chek sanasiga yozdim.', en: 'Recorded on the receipt date, not today.' },
  left: { ru: '🎁 Чеки бесплатно ещё {n} из {max} за 7 дней', uz: '🎁 Bepul cheklar: 7 kunda yana {n} / {max}', en: '🎁 Free receipts: {n} of {max} left for 7 days' },
  last: { ru: 'Это был последний бесплатный чек за 7 дней. Следующий бесплатный — {d}. Текстом записываю бесплатно, как всегда.',
    uz: 'Bu 7 kundagi oxirgi bepul chek edi. Keyingi bepul — {d}. Matn bilan har doimgidek bepul yozaman.',
    en: 'That was your last free receipt for 7 days. Next free one: {d}. Text entries stay free as always.' },
  over: { ru: '🧾 Сканирование чеков — в Премиуме, {max} бесплатных за 7 дней уже использованы. Следующий бесплатный — {d}.\nТекстом записываю бесплатно, как всегда: <code>молоко 15000</code>',
    uz: '🧾 Cheklarni skanerlash — Premiumda, 7 kundagi bepul {max} tasi ishlatilgan. Keyingi bepul — {d}.\nMatn bilan har doimgidek bepul yozaman: <code>sut 15000</code>',
    en: '🧾 Receipt scanning is part of Premium; the {max} free ones for 7 days are used. Next free one: {d}.\nText entries stay free as always: <code>milk 15000</code>' },
  bad: { ru: '🧾 Не смог прочитать чек: {why}.\nПереснимите: чек целиком, ровно, при хорошем свете, без бликов. Длинный чек отправьте файлом (📎 → Файл): так фото не сжимается.',
    uz: '🧾 Chekni oʻqiy olmadim: {why}.\nQayta suratga oling: chek toʻliq, tekis, yaxshi yorugʻda, yaltiramasin. Uzun chekni fayl qilib yuboring (📎 → Fayl): rasm siqilmaydi.',
    en: '🧾 I couldn’t read the receipt: {why}.\nRetake it: the whole receipt, flat, in good light, no glare. Send a long receipt as a file (📎 → File) so the photo isn’t compressed.' },
  none: { ru: 'На фото не чек — ничего не записал.', uz: 'Rasmda chek yoʻq — hech narsa yozmadim.', en: 'This photo isn’t a receipt, so nothing was recorded.' },
  miss: { ru: '🧾 Чек прочитал, но записать не получилось. Напишите траты текстом — запишу сразу.',
    uz: '🧾 Chekni oʻqidim, lekin yozib boʻlmadi. Xarajatlarni matn bilan yozing — darhol yozaman.',
    en: '🧾 I read the receipt but couldn’t record it. Send the expenses as text and I’ll record them right away.' },
  fail: { ru: '🧾 Не получилось прочитать чек. Напишите траты текстом — запишу сразу.',
    uz: '🧾 Chekni oʻqib boʻlmadi. Xarajatlarni matn bilan yozing — darhol yozaman.',
    en: '🧾 I couldn’t read this receipt. Send the expenses as text and I’ll record them right away.' },
  kept: { ru: 'Бесплатная попытка не потрачена.', uz: 'Bepul urinish sarflanmadi.', en: 'Your free try wasn’t used.' },
  btn: { ru: '💎 Подключить Премиум', uz: '💎 Premiumni ulash', en: '💎 Get Premium' },
  pay: { ru: '💎 Премиум: сканирование чеков, голосовые траты, лимиты по группам и другое.\nОплаты в боте пока нет — напишите <code>/support хочу Премиум</code>, и мы подключим.',
    uz: '💎 Premium: cheklarni skanerlash, ovozli xarajatlar, guruhlar boʻyicha limitlar va boshqalar.\nBotda toʻlov hozircha yoʻq — <code>/support Premium kerak</code> deb yozing, ulab beramiz.',
    en: '💎 Premium: receipt scanning, voice entries, spending limits by group and more.\nThere is no payment in the bot yet — send <code>/support I want Premium</code> and we’ll set it up.' },
  why_blur: { ru: 'фото размыто', uz: 'rasm xira', en: 'the photo is blurry' },
  why_dark: { ru: 'слишком темно', uz: 'juda qorongʻi', en: 'it’s too dark' },
  why_glare: { ru: 'блики на чеке', uz: 'chek yaltirayapti', en: 'there’s glare on it' },
  why_cut: { ru: 'чек обрезан', uz: 'chek kesilgan', en: 'the receipt is cut off' },
  why_bottom: { ru: 'низ чека размыт', uz: 'chekning pasti xira', en: 'the bottom is blurry' },
  why_crumpled: { ru: 'чек помят', uz: 'chek gʻijimlangan', en: 'the receipt is crumpled' },
  why_far: { ru: 'чек слишком далеко', uz: 'chek juda uzoqda', en: 'the receipt is too far away' },
  why_other: { ru: 'плохо видно', uz: 'yaxshi koʻrinmayapti', en: 'it’s hard to see' },
  seen: { ru: 'вижу позиций: {n} на {s}', uz: '{n} ta mahsulot, {s}', en: '{n} items, {s}' },
  ask: { ru: 'Итога внизу не видно — похоже, чек не целиком. Пришлите нижнюю часть следующим фото, с небольшим захлёстом.\nДлинный чек удобно снимать частями сверху вниз.',
    uz: 'Pastda jami koʻrinmayapti — chek toʻliq emasga oʻxshaydi. Pastki qismini keyingi rasm bilan yuboring, ozgina ustma-ust tushsin.\nUzun chekni yuqoridan pastga qismlab suratga olish qulay.',
    en: 'I can’t see the total at the bottom — the receipt looks incomplete. Send the bottom part as the next photo, with a little overlap.\nA long receipt is easiest to shoot in parts, top to bottom.' },
  whole_btn: { ru: '✓ Это весь чек', uz: '✓ Bu butun chek', en: '✓ That’s the whole receipt' },
  by_parts: { ru: 'склеил {n} фото', uz: '{n} ta rasmni birlashtirdim', en: 'joined {n} photos' },
  glued_bad: { ru: 'склеил {n} фото, но сумма не сходится', uz: '{n} ta rasmni birlashtirdim, lekin summa mos emas', en: 'joined {n} photos, but the sum doesn’t match' },
  mism: { ru: 'По строкам {s}, по чеку {t}. Разница {x}: похоже, одну цену прочитал неверно. Пока ничего не записал.',
    uz: 'Qatorlar boʻyicha {s}, chekda {t}. Farq {x}: bitta narxni notoʻgʻri oʻqiganga oʻxshayman. Hozircha hech narsa yozmadim.',
    en: 'Lines add up to {s}, the receipt says {t}. Difference {x}: I probably misread one price. Nothing recorded yet.' },
  rec_btn: { ru: 'Записать {s}', uz: '{s} yozish', en: 'Record {s}' },
  re_btn: { ru: 'Пересниму', uz: 'Qayta olaman', en: 'I’ll retake it' },
  retake: { ru: 'Хорошо, ничего не записал. Пришлите чек заново — лучше файлом (📎 → Файл), так чётче.',
    uz: 'Mayli, hech narsa yozmadim. Chekni qaytadan yuboring — fayl qilib (📎 → Fayl) yuborsangiz aniqroq.',
    en: 'OK, nothing recorded. Send the receipt again — as a file (📎 → File) it’s sharper.' },
  seam: { ru: 'На двух фото повторилось: {x} — посчитал один раз.', uz: 'Ikki rasmda takrorlandi: {x} — bir marta hisobladim.', en: 'Appeared on two photos: {x} — counted once.' },
  lead_whole: { ru: 'Записал, что прочитал.', uz: 'Oʻqiganimni yozdim.', en: 'Recorded what I could read.' },
  lead_late: { ru: 'Нижнюю часть не дождался — записал, что прочитал.', uz: 'Pastki qismi kelmadi — oʻqiganimni yozdim.', en: 'The bottom part didn’t come, so I recorded what I could read.' },
  gone: { ru: 'Этот чек уже обработан.', uz: 'Bu chek allaqachon ishlangan.', en: 'This receipt has already been handled.' }
};

function rT_(k, v, lang) {
  var row = RECEIPT_T[k] || {}, s = row[lang] || row.ru || k;
  if (v) Object.keys(v).forEach(function (x) { s = s.split('{' + x + '}').join(String(v[x])); });
  return s;
}

function receiptBtn_(lang) { return { inline_keyboard: [[{ text: rT_('btn', null, lang), callback_data: 'rp|pay' }]] }; }
function receiptWhy_(e, lang) { return rT_(RECEIPT_T['why_' + e] ? 'why_' + e : 'why_other', null, lang); }
function receiptMoney_(n) { return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }

/** Сообщение похоже на чек: фото (или картинка файлом) без цифр в подписи, либо ссылка ofd.soliq.uz. */
function receiptIsMsg_(m) {
  if (!m) return false;
  if (m._rtext) return true;                                                 // запись чека по кнопке или таймеру (receiptCommit_)
  var cap = String(m.caption || '');
  if (m.photo && m.photo.length && !/\d/.test(cap)) return true;
  if (m.document && /^image\//.test(String(m.document.mime_type || '')) && !/\d/.test(cap)) return true;
  return !!(m.text && RECEIPT_OFD_RE.test(m.text));
}

/** Чеки открыты без ограничений: подарок receipt_scan, тариф с receipt_scan, руководитель проекта (или тестовый проект с одной семьёй). */
function receiptAllowed_() {
  if (PropertiesService.getScriptProperties().getProperty('RECEIPT_TEST_FREE') === '1') return false;   // проверка бесплатного пути: receiptTestFree
  if (!tMulti_() || !XK_CTX) return true;
  var f = XK_CTX, c = CacheService.getScriptCache(), ck = 'RECEIPT_ALLOW_' + f.chatId, v = c.get(ck);
  if (v) return v === '1';
  var till = f.paidTill ? new Date(f.paidTill).getTime() : 0, ok = false;
  if (String(f.architectId) === String(CONFIG.ADMIN_ID)) ok = true;
  else {
    try { ok = typeof fmFeatureGifts_ === 'function' && !!fmFeatureGifts_(f.chatId).receipt_scan; } catch (e) {}
    if (!ok && !(till && till < Date.now())) ok = dashTariffHas_(f.tariff, 'receipt_scan');
  }
  c.put(ck, ok ? '1' : '0', 600);
  return ok;
}

/** Бесплатные чеки за скользящее окно: { used, left, next: 'dd.MM' — когда освободится самый старый }. */
function receiptFree_() {
  var win = RECEIPT_WINDOW_DAYS * 86400000, now = Date.now(), ts = [];
  try { ts = JSON.parse(P_().getProperty('RECEIPT_FREE_TS') || '[]'); } catch (e) {}
  ts = (Array.isArray(ts) ? ts : []).map(Number).filter(function (t) { return t > now - win; }).sort(function (a, b) { return a - b; });
  var next = ts.length ? Utilities.formatDate(new Date(ts[0] + win), CONFIG.TZ, 'dd.MM') : '';
  return { ts: ts, used: ts.length, left: Math.max(0, RECEIPT_FREE - ts.length), next: next };
}

function receiptSpend_() {
  var f = receiptFree_();
  f.ts.push(Date.now());
  P_().setProperty('RECEIPT_FREE_TS', JSON.stringify(f.ts.slice(-RECEIPT_FREE * 2)));
  return receiptFree_();
}

function receiptErr_(t) {
  console.error('чек: ' + t);
  try { P_().setProperty('LAST_ERROR', Utilities.formatDate(new Date(), CONFIG.TZ, 'dd.MM HH:mm') + ' чек: ' + String(t).slice(0, 280)); } catch (e) {}
  var c = CacheService.getScriptCache();
  if (c.get('RECEIPT_ERR')) return;
  c.put('RECEIPT_ERR', '1', 3600);
  try { send_(String(CONFIG.ADMIN_ID), '⚠️ <b>Чеки</b> (' + esc_(XK_CTX ? XK_CTX.label : '?') + '): ' + esc_(String(t).slice(0, 300))); } catch (e) {}
}

var RECEIPT_LANG_NAME = { ru: 'Russian', uz: 'Uzbek (Latin script)', en: 'English' };

function receiptPrompt_(lang) {
  return [
    'This image should be a shop receipt photo sent to a family expense bot in Uzbekistan. Currency: UZS (so\'m).',
    'Return JSON:',
    's: "ok" — all item lines and the total are readable; "part" — it is a receipt and some items are readable, but some lines are not (cut off, blurred); ' +
      '"bad" — it is a receipt but items cannot be read reliably; "none" — the image shows no receipt at all. ' +
      'A fragment of a receipt (only the totals, the bank slip, bonuses or the QR code) is a receipt: "part" or "bad" with e "cut", never "none".',
    'm: store or brand name as printed, short (e.g. "Korzinka"), "" if unknown.',
    'd: purchase date as dd.mm.yyyy, "" if unreadable.',
    't: total actually paid (ИТОГО / JAMI / To pay, after discounts) as an integer, 0 if unreadable.',
    'q: if a QR code is visible and you can actually decode the URL it encodes, that URL; otherwise "". Never guess a URL.',
    'e: for "part" or "bad" — the main problem, one of: blur, dark, glare, cut, bottom, crumpled, far; otherwise "".',
    'Fiscal fields printed near the bottom of Uzbek receipts (copy exactly, "" if not readable for sure): ' +
      'k — fiscal module number (ФМ / FM / Fiskal modul, letters + digits, e.g. "UZ210317220178"); r — receipt number (Чек № / Chek raqami, digits); ' +
      'b — fiscal sign (ФП / ФБ / FB / Fiskal belgi, 12 digits); w — receipt date and time with seconds as yyyyMMddHHmmss.',
    'i: purchased items, one entry per item line, in receipt order. Uzbek receipts number items ("1.", "2.", …): return every numbered item, none skipped or merged. ' +
      'n — short generic product name, 1–3 words, lowercase, in ' + (RECEIPT_LANG_NAME[lang] || 'Russian') +
      ', no brand, no weight, volume, percent or any digits (e.g. "milk", "bread", "washing powder"). ' +
      'Many items have two names: an Uzbek line and a Russian line below it — take the meaning from both, translate carefully ' +
      '(Uzbek: tovuq — chicken, filesi — fillet, boldiri — drumstick, tuxum — eggs, mol go\'shti — beef, lavlagi — beetroot, sabzi — carrot, piyoz — onion, ' +
      'pyure — puree, yogurt — yogurt, paket — bag). Brand words are not products ("Растишка", "Gipopo" are brands, not oil or apples). ' +
      'If unsure what the product is, use the closest generic word printed on the line, never a guess. ' +
      'a — final price paid for that line in so\'m (quantity × unit price minus the line discount, the amount at the right end of the line), integer; 0-priced lines skip. ' +
      'Skip service lines: VAT/НДС/QQS, subtotal, payment method, cash, change, cashback, bonuses, card numbers, fiscal codes, discounts summary. ' +
      'Never skip cheap lines (a bag/paket/пакет for 500–1000, a service fee): every priced line is an item. ' +
      'Check: the sum of a must equal t (to within a few so\'m of rounding); if not, find the missing or misread line and re-read before answering. ' +
      'Never invent items or amounts: if a line price is unreadable, skip the line and use "part". At most 60 items.'
  ].join('\n');
}

var RECEIPT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    s: { type: 'STRING', enum: ['ok', 'part', 'bad', 'none'] },
    m: { type: 'STRING' }, d: { type: 'STRING' }, t: { type: 'NUMBER' }, q: { type: 'STRING' }, e: { type: 'STRING' },
    k: { type: 'STRING' }, r: { type: 'STRING' }, b: { type: 'STRING' }, w: { type: 'STRING' },
    i: { type: 'ARRAY', items: { type: 'OBJECT', properties: { n: { type: 'STRING' }, a: { type: 'NUMBER' }, p: { type: 'NUMBER' } }, required: ['n', 'a'] } },
    o: { type: 'ARRAY', items: { type: 'STRING' } }, x: { type: 'BOOLEAN' }   // только для чека частями: строки на стыке, «последнее фото — другой чек»
  },
  required: ['s', 'i']
};

var RECEIPT_THINK_ = false;

function receiptKey_() {
  var sp = PropertiesService.getScriptProperties();
  return { key: sp.getProperty('GEMINI_KEY'), model: sp.getProperty('RECEIPT_MODEL') || sp.getProperty('GEMINI_MODEL') || VOICE_MODEL };
}

function receiptAsk_(parts) {
  var k = receiptKey_();
  if (!k.key) return { error: 'нет свойства GEMINI_KEY' };
  RECEIPT_THINK_ = true;                                                     // чек: модель думает (сверка суммы), не «минимум» как голос
  var res;
  try { res = voiceGemini_(k.key, k.model, parts, 16000, null, RECEIPT_SCHEMA); } finally { RECEIPT_THINK_ = false; }
  if (res.error) return res;
  var js = null;
  try { js = JSON.parse(res.text); } catch (e) {}
  if (!js || typeof js !== 'object') return { error: 'ответ не JSON: ' + String(res.text).slice(0, 150) };
  return { js: js };
}

var RECEIPT_OFD_KEY = 'thisIsPaymentSecretKey123@#';   // ключ подписи из кода страницы ofd.soliq.uz (тот же запрос делает сама страница)

/** Ссылка ofd.soliq.uz (из QR) → { t, r, c, s }: фискальный модуль, номер чека, дата-время yyyyMMddHHmmss, фискальный признак. */
function receiptOfdParams_(url) {
  var p = {};
  String(url || '').replace(/[?&]([a-z]+)=([^&#\s]*)/gi, function (_, k, v) { p[k.toLowerCase()] = decodeURIComponent(v); });
  return p.t && p.r && p.c && p.s ? { t: p.t, r: p.r, c: p.c, s: p.s } : null;
}

/** Дата покупки из ссылки QR (параметр c = yyyyMMddHHmmss) → dd.mm.yyyy или ''. */
function receiptQrDate_(url) {
  var p = url ? receiptOfdParams_(url) : null, m = p && String(p.c).match(/^(20\d{2})(\d{2})(\d{2})/);
  return m ? m[3] + '.' + m[2] + '.' + m[1] : '';
}

/** Реквизиты, напечатанные на чеке (Gemini их читает) → те же { t, r, c, s }. null — не все прочитаны. */
function receiptPrinted_(js) {
  var t = String(js.k || '').replace(/\s/g, '').toUpperCase(), r = String(js.r || '').replace(/\D/g, ''),
    s = String(js.b || '').replace(/\D/g, ''), w = String(js.w || '').replace(/\D/g, ''), m;
  if ((m = w.match(/^(\d{2})(\d{2})(20\d{2})(\d{6})$/))) w = m[3] + m[2] + m[1] + m[4];  // dd.mm.yyyy hh:mm:ss
  if (!/^[A-Z]{2,4}\d{8,16}$/.test(t) || !r || s.length < 8 || !/^20\d{12}$/.test(w)) return null;
  return { t: t, r: r, c: w, s: s };
}

/** Чек из базы налоговой (запрос страницы ofd.soliq.uz). data или null (нет чека, ещё не загружен — до 48 ч, ошибка). */
function receiptOfdApi_(p) {
  var ts = String(Math.floor(Date.now() / 1000));
  var sig = Utilities.computeHmacSha256Signature(p.t + ':' + p.r + ':' + ts, RECEIPT_OFD_KEY)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
  var r;
  try {
    r = UrlFetchApp.fetch('https://new-ofd.soliq.uz/api/payment', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Accept: 'application/json', 'X-Timestamp': ts, 'X-Signature': sig },
      payload: JSON.stringify({ terminalId: p.t, paymentNo: p.r, paymentDate: p.c, paymentType: 'CHECK', fiscalSign: p.s })
    });
  } catch (e) { console.error('чек ofd: ' + e); RECEIPT_TRACE_.push('ofd: ' + e); return null; }
  var js = null;
  try { js = JSON.parse(r.getContentText()); } catch (e) {}
  var d = js && js.data;
  if (r.getResponseCode() !== 200 || !d || !Array.isArray(d.paymentDetails) || !d.paymentDetails.length) {
    console.log('чек ofd: HTTP ' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 200));
    RECEIPT_TRACE_.push('ofd ' + p.t + '/' + p.r + '/' + p.c + ': HTTP ' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 200));
    return null;
  }
  return d;
}

/** Полные названия из базы налоговой → короткие общие названия на языке семьи. null — не вышло (тогда берём названия как есть). */
function receiptNames_(raw, lang) {
  var k = receiptKey_();
  if (!k.key) return null;
  var prompt = 'Shop receipt item names from Uzbekistan: each line is "printed name (official product category)", Uzbek with Russian brand words.\n' +
    'For each line return a short generic product name, 1–3 words, lowercase, in ' + (RECEIPT_LANG_NAME[lang] || 'Russian') +
    ', no brand, no weight, volume, percent or any digits (e.g. "milk", "bread", "chicken fillet"). Use the category when the name is unclear. ' +
    'Uzbek: tovuq — chicken, filesi — fillet, boldiri — drumstick, tuxum — eggs, mol go\'shti — beef, suyak — bone, lavlagi — beetroot, sabzi — carrot, ' +
    'piyoz — onion, pyure — puree, paket — bag, kornishon — gherkins.\n' +
    'Return JSON {"n": [...]} with exactly ' + raw.length + ' names in the same order.\n\n' +
    raw.map(function (x, i) { return (i + 1) + '. ' + x; }).join('\n');
  var res = voiceGemini_(k.key, k.model, [{ text: prompt }], 4000, null,
    { type: 'OBJECT', properties: { n: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['n'] });
  if (res.error) { console.error('чек названия: ' + res.error); return null; }
  try { var n = JSON.parse(res.text).n; if (Array.isArray(n) && n.length === raw.length) return n; } catch (e) {}
  return null;
}

/** Чек по реквизитам { t, r, c, s } из базы налоговой: точные позиции и суммы. null — налоговая не отдала. */
function receiptFromOfd_(p, lang) {
  if (!p || !RECEIPT_OFD_ON) return null;
  var d = receiptOfdApi_(p);
  if (!d) return null;
  var items = [];
  d.paymentDetails.forEach(function (x) {
    var a = Math.round((Number(x.price) || 0) - (Number(x.discount) || 0) - (Number(x.other) || 0));   // price — уже за всё количество
    if (a > 0) items.push({ raw: String(x.name || '').trim() + (x.productName ? ' (' + String(x.productName).trim() + ')' : ''), a: a });
  });
  if (!items.length) return null;
  var names = receiptNames_(items.map(function (x) { return x.raw; }), lang);
  var co = String(d.extraInfo && d.extraInfo.companyName || ''), q = co.match(/["“«]([^"”»]+)["”»]/);
  return {
    s: 'ok', e: '', src: 'qr',
    m: (q ? q[1] : co).trim().slice(0, 40),
    d: String(d.paymentDate || '').slice(0, 10),
    t: Math.round((Number(d.cardTotal) || 0) + (Number(d.cashTotal) || 0)),
    i: items.map(function (x, i) { return { n: names ? names[i] : x.raw.replace(/\s*\(.*$/, ''), a: x.a }; })
  };
}

/** QR на фото (только JPEG) → ссылка ofd.soliq.uz или ''. Ищем по полосам во всю ширину: середина, низ, верх, весь кадр. */
function receiptQr_(bytes) {
  var t0 = Date.now();
  try {
    if (!bytes || bytes.length < 4 || (bytes[0] & 255) !== 0xFF || (bytes[1] & 255) !== 0xD8) { RECEIPT_TRACE_.push('qr: не JPEG'); return ''; }
    var L = qrLib_(), u = new Uint8Array(bytes.length);
    for (var i = 0; i < bytes.length; i++) u[i] = bytes[i] & 255;
    var im = L.jpeg(u, { useTArray: true, maxResolutionInMP: 12, maxMemoryUsageInMB: 256 }), W = im.width, H = im.height;
    var bands = [[0.3, 0.4], [0.6, 0.4], [0, 0.4], [0, 1]];
    for (var j = 0; j < bands.length; j++) {
      var y0 = Math.floor(H * bands[j][0]), h = Math.min(H - y0, Math.floor(H * bands[j][1]));
      var q = L.jsQR(new Uint8ClampedArray(im.data.buffer, y0 * W * 4, h * W * 4), W, h, { inversionAttempts: 'dontInvert' });
      if (q && RECEIPT_OFD_RE.test(q.data)) { RECEIPT_TRACE_.push('qr ' + W + 'x' + H + ' полоса ' + j + ': ' + q.data); return q.data; }
      if (q) RECEIPT_TRACE_.push('qr не ofd: ' + String(q.data).slice(0, 80));
    }
    RECEIPT_TRACE_.push('qr ' + W + 'x' + H + ' (' + bytes.length + ' байт): не найден');
  } catch (e) { console.error('чек qr: ' + e); RECEIPT_TRACE_.push('qr ошибка: ' + (e && e.stack || e).toString().slice(0, 400)); }
  finally { console.log('чек qr: ' + (Date.now() - t0) + ' ms'); RECEIPT_TRACE_.push('qr время: ' + (Date.now() - t0) + ' ms'); }
  return '';
}

function receiptFile_(fileId) {
  var f = tg_('getFile', { file_id: fileId });
  if (!f || !f.ok || !f.result || !f.result.file_path) return { error: 'getFile: ' + JSON.stringify(f).slice(0, 200) };
  var img = UrlFetchApp.fetch('https://api.telegram.org/file/bot' + CONFIG.BOT_TOKEN + '/' + f.result.file_path, { muteHttpExceptions: true });
  if (img.getResponseCode() !== 200) return { error: 'скачать файл: HTTP ' + img.getResponseCode() };
  return { bytes: img.getBlob().getBytes() };
}

/**
 * Фото чека (или ссылка ofd) → { s, m, d, t, e, i:[{n,a}], src: 'qr'|'photo' } или { error }.
 * Порядок: QR на фото → база налоговой; иначе Gemini читает чек и реквизиты (ФМ, номер, ФП, время) → база налоговой; иначе позиции от Gemini.
 */
var RECEIPT_TRACE_ = [];   // отладка QR и налоговой: шаги чтения, уходят руководителю, если чек не прочитан через налоговую

function receiptRead_(m, lang) {
  RECEIPT_TRACE_ = [];
  var r;
  try { r = receiptRead0_(m, lang); } catch (e) { RECEIPT_TRACE_.push('исключение: ' + (e && e.stack || e)); throw e; }
  finally {
    if (RECEIPT_OFD_ON && (!r || r.src !== 'qr' || r.s !== 'ok')) {
      RECEIPT_TRACE_.push('итог: ' + (r ? (r.error || (r.src + ' ' + r.s + ' k=' + (r.k || '') + ' r=' + (r.r || '') + ' b=' + (r.b || '') + ' w=' + (r.w || ''))) : '—'));
      try { send_(String(CONFIG.ADMIN_ID), '🔎 <b>Чек</b>\n' + esc_(RECEIPT_TRACE_.join('\n').slice(0, 3500))); } catch (e) {}
    }
  }
  return r;
}

function receiptRead0_(m, lang) {
  var link = m.text ? String(m.text).match(RECEIPT_OFD_RE) : null;
  if (link) return receiptFromOfd_(receiptOfdParams_(link[0]), lang) || { s: 'bad', e: 'other', i: [], src: 'qr' };
  var fileId = '', bigId = '';
  if (m.photo && m.photo.length) {
    var pick = null;
    m.photo.forEach(function (p) { if (Math.max(p.width || 0, p.height || 0) <= RECEIPT_MAX_SIDE) pick = p; });
    fileId = (pick || m.photo[m.photo.length - 1]).file_id;
    bigId = m.photo[m.photo.length - 1].file_id;                             // для QR — самое крупное
  } else if (m.document) {
    if (Number(m.document.file_size || 0) > 8 * 1024 * 1024) return { s: 'bad', e: 'far', i: [], src: 'photo' };
    fileId = bigId = m.document.file_id;
  }
  if (!fileId) return { error: 'нет файла' };
  var big = receiptFile_(bigId);
  if (big.error) return big;
  var url = receiptQr_(big.bytes);
  if (url) {
    var byQr = receiptFromOfd_(receiptOfdParams_(url), lang);
    if (byQr) return byQr;
  }
  var img = bigId === fileId ? big : receiptFile_(fileId);
  if (img.error) return img;
  var mime = m.document ? String(m.document.mime_type) : 'image/jpeg';
  var a = receiptAsk_([{ text: receiptPrompt_(lang) }, { inline_data: { mime_type: mime, data: Utilities.base64Encode(img.bytes) } }]);
  if (a.error) return a;
  var js = a.js;
  js.src = 'photo'; js.fid = fileId; js.mime = mime;
  var qd = receiptQrDate_(url);
  if (qd) { js.d = qd; js.dq = true; }                                       // дата из QR точнее напечатанной
  {                                                                          // реквизиты прочитаны: точные позиции из базы налоговой (и при «не чек»: обрывок с QR)
    var p = (!url && RECEIPT_OFD_RE.test(String(js.q || '')) && receiptOfdParams_(js.q)) || receiptPrinted_(js);
    var ofd = p && receiptFromOfd_(p, lang);
    if (ofd) { if (js.m) ofd.m = js.m; return ofd; }               // вывеска с фото (Korzinka) понятнее юрлица
  }
  return js;
}

/**
 * Позиции → текст для общего разбора: дата чека первой строкой (если не сегодня), дальше «название сумма».
 * Суммы с пробелами-разрядами («15 000»): так разбор не умножает их на 1000 и не принимает длинное число за номер счёта.
 * Одинаковые названия складываются; позиции дешевле 1000 сум разбор не принимает — они не пишутся.
 */
function receiptText_(r, msgDate) {
  var sums = {}, order = [];
  (Array.isArray(r.i) ? r.i : []).forEach(function (it) {
    var n = String(it && it.n || '').replace(/[\d%№#*×=:;,.()\[\]«»"“”'+\/\\-]+/g, ' ').toLowerCase()
      .replace(/(^|\s)(л|мл|кг|г|гр|шт|уп|kg|g|gr|ml|l|pcs|dona|ta)(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);      // единицы без чисел: «молоко л»
    var a = Math.round(Number(it && it.a) || 0);
    if (a <= 0) return;
    if (!n) n = 'покупка';
    if (!(n in sums)) { sums[n] = 0; order.push(n); }
    sums[n] += a;
  });
  var lines = order.filter(function (n) { return sums[n] >= XK_MIN; }).map(function (n) { return n + ' ' + receiptMoney_(sums[n]); });
  if (!lines.length) return '';
  var dm = String(r.d || '').match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{2,4})$/), head = '';
  if (dm) {
    var y = +dm[3] < 100 ? 2000 + (+dm[3]) : +dm[3], d = new Date(y, +dm[2] - 1, +dm[1]);
    var days = Math.floor((msgDate.getTime() - d.getTime()) / 86400000);
    var today = Utilities.formatDate(msgDate, CONFIG.TZ, 'dd.MM.yyyy');
    var ds = ('0' + dm[1]).slice(-2) + '.' + ('0' + dm[2]).slice(-2) + '.' + y;
    if (ds !== today && days >= 0 && days <= 60) head = ds;                  // будущая или слишком старая дата — ошибка чтения, пишем на сегодня
  }
  return (head ? head + '\n' : '') + lines.join('\n');
}

/**
 * До общей очереди (из doPost): прочитать чек, пока остальные сообщения идут своим ходом.
 * @return 'busy' — этот же чек уже читается (Telegram прислал повтор)
 */
function receiptPre_(u) {
  RECEIPT_PRE_ = null;
  var m = u && u.message;
  if (!m || !m.chat || !m.from || m.from.is_bot || !receiptIsMsg_(m)) return '';
  if (tMulti_() && !tFamilyByChat_(String(m.chat.id))) return '';
  var c = CacheService.getScriptCache(), bk = 'RBUSY_' + u.update_id;
  if (c.get(bk)) return 'busy';
  c.put(bk, '1', 600);
  if (m.chat.type === 'private') voiceReact_(m.chat.id, m.message_id, '👀');   // в группе 👀 не ставим: фото может оказаться не чеком
  var res;
  try { res = receiptRead_(m, langOf_(m)); } catch (e) { res = { error: String(e && e.message || e) }; }
  RECEIPT_PRE_ = { chat: String(m.chat.id), mid: m.message_id, res: res };
  return '';
}

/**
 * Чек в чате учёта — до общего разбора (из handleUpdate_).
 * @return {done: строка журнала} — обработано здесь; {text} — позиции, разбирать как обычный текст
 */
function receiptIntake_(msg) {
  RECEIPT_CUR_ = null;
  var chatId = String(msg.chat.id), mid = msg.message_id, lang = langOf_(msg), group = msg.chat.type !== 'private';
  var uid = msg.from && msg.from.id, prem = receiptAllowed_(), free = prem ? null : receiptFree_();
  var ev = function (note) { fn_('receipt', uid, { chat: chatId, type: XK_CTX && XK_CTX.type, note: note, lang: lang }); };
  if (msg._rtext) {                                                          // чек частями: запись по кнопке или по таймеру (receiptCommit_)
    var rp = msg._rpart, tx = receiptText_(rp, new Date(msg.date * 1000));
    lang = rp.lang || lang;
    if (!tx) { send_(chatId, rT_('miss', null, lang), mid); ev('miss parts'); return { done: 'чек частями: позиций нет' }; }
    RECEIPT_CUR_ = { r: rp, prem: prem, lang: lang, group: group, uid: uid, past: /^\d\d\.\d\d\.\d{4}\n/.test(tx) };
    msg._receipt = true;
    return { text: tx };
  }
  var r = RECEIPT_PRE_ && RECEIPT_PRE_.chat === chatId && RECEIPT_PRE_.mid === mid ? RECEIPT_PRE_.res : null;
  RECEIPT_PRE_ = null;
  var paywall = function () {
    voiceReact_(chatId, mid, '');
    var c = CacheService.getScriptCache(), ck = 'RECEIPT_OVER_' + chatId;
    if (group && c.get(ck)) return { done: 'чек: бесплатные кончились (сегодня уже говорили)' };
    if (group) c.put(ck, '1', 21600);
    send_(chatId, rT_('over', { max: RECEIPT_FREE, d: free.next }, lang), mid, receiptBtn_(lang));
    ev('paywall');
    return { done: 'чек: бесплатные кончились' };
  };
  if (!prem && free.left <= 0 && !group) return paywall();                   // в личке фото без подписи — почти всегда чек: не читаем зря
  if (!r) {
    if (!group) voiceReact_(chatId, mid, '👀');
    try { r = receiptRead_(msg, lang); } catch (e) { r = { error: String(e && e.message || e) }; }
  }
  if (r.error) {
    receiptErr_(r.error);
    voiceReact_(chatId, mid, '');
    if (!group) send_(chatId, rT_('fail', null, lang), mid);
    ev('error');
    return { done: 'чек: ошибка чтения' };
  }
  if (r.s === 'none') {
    voiceReact_(chatId, mid, '');
    if (!group && !msg.caption) send_(chatId, rT_('none', null, lang), mid);
    ev('none');
    return { done: 'чек: на фото не чек' };
  }
  if (!prem && free.left <= 0) return paywall();
  if (uid) {                                                                 // длинный чек частями: ждём нижнюю часть или склеиваем с ней
    var o = receiptPartsAll_(), st = o[uid] && o[uid].chat === chatId ? o[uid] : null;
    if (st && (st.k !== 'wait' || Date.now() - st.ts >= RECEIPT_PART_WAIT)) {
      delete o[uid]; receiptPartsSave_(o); receiptUnbtn_(st);
      if (st.k === 'wait') receiptCommit_(st, 'late');                       // срок вышел — записываем прошлое; «не сходится» без ответа — это пересъёмка, забываем
      st = null; o = receiptPartsAll_();
    }
    if (st) {
      var nx = receiptPartNext_(msg, st, r, o, lang, ev);
      if (nx.done) return nx;
      if (nx.r) r = nx.r;
    } else if (r.s !== 'bad' && !(Number(r.t) > 0) && receiptItems_(r).length) return receiptPartStart_(msg, r, o, lang, ev);
  }
  var text = r.s === 'bad' ? '' : receiptText_(r, new Date(msg.date * 1000));
  if (!text) {
    voiceReact_(chatId, mid, '🤔');
    send_(chatId, rT_('bad', { why: receiptWhy_(r.e || 'other', lang) }, lang) + (prem ? '' : '\n' + rT_('kept', null, lang)), mid);
    ev('bad ' + (r.e || ''));
    return { done: 'чек: не прочитан (' + (r.e || 'плохо видно') + ')' };
  }
  RECEIPT_CUR_ = { r: r, prem: prem, lang: lang, group: group, uid: uid, past: /^\d\d\.\d\d\.\d{4}\n/.test(text) };
  msg._receipt = true;
  return { text: text };
}

/** После разбора позиций (из handleUpdate_): карточка чека, сверка с итогом, счётчик бесплатных. */
function receiptAfter_(msg, result) {
  var v = RECEIPT_CUR_;
  RECEIPT_CUR_ = null;
  if (!v || !result) return;
  var chatId = String(msg.chat.id), mid = msg.message_id, r = v.r, L_ = v.lang;
  var ev = function (note) { fn_('receipt', v.uid, { chat: chatId, type: XK_CTX && XK_CTX.type, note: note, lang: L_ }); };
  if (result.duplicateOf || result.removed) { voiceReact_(chatId, mid, ''); ev(result.removed ? 'removed' : 'duplicate'); return; }
  if (!(result.saved > 0)) {
    voiceReact_(chatId, mid, '🤔');
    send_(chatId, rT_('miss', null, L_) + (v.prem ? '' : '\n' + rT_('kept', null, L_)), mid);
    ev('miss');
    return;
  }
  if (!CONFIG.REACT_ON_SAVE) voiceReact_(chatId, mid, '');                   // ✍ ставит общий разбор; без него 👀 убираем
  var groups = {}, order = [], sum = 0, day = null;
  (result.rows || []).forEach(function (row) {
    var g = row.group || row.category || '—';
    if (!groups[g]) { groups[g] = { s: 0, items: [] }; order.push(g); }
    groups[g].s += Number(row.amount) || 0;
    if (groups[g].items.indexOf(row.category) < 0) groups[g].items.push(row.category);
    sum += Number(row.amount) || 0;
    if (!day && row.date instanceof Date) day = row.date;
  });
  order.sort(function (a, b) { return groups[b].s - groups[a].s; });
  var lines = [rT_('head', { m: esc_(String(r.m || '').trim().slice(0, 40) || rT_('noname', null, L_)),
    d: Utilities.formatDate(day || new Date(msg.date * 1000), CONFIG.TZ, 'dd.MM'),
    src: r.n > 1 ? rT_('by_parts', { n: r.n }, L_) : rT_(r.src === 'qr' ? 'by_qr' : 'by_photo', null, L_) }, L_), ''];
  if (r.lead) lines.unshift(rT_('lead_' + r.lead, null, L_), '');           // чек частями: записан по кнопке «Это весь чек» или по таймеру
  order.forEach(function (g) {
    var it = groups[g].items, names = it.slice(0, 5).join(', ') + (it.length > 5 ? '…' : '');
    lines.push('<b>' + esc_(g) + '</b> ' + receiptMoney_(groups[g].s) + (names && names !== g ? ' — ' + esc_(names) : ''));
  });
  lines.push('');
  var t = Math.round(Number(r.t) || 0);
  if (t > 0 && Math.abs(t - sum) <= Math.max(30, t * 0.0002)) lines.push(rT_('total_ok', { s: receiptMoney_(sum) }, L_));
  else if (t > 0) lines.push(rT_('total_diff', { s: receiptMoney_(sum), t: receiptMoney_(t) }, L_));
  else lines.push(rT_('total_none', { s: receiptMoney_(sum) }, L_));
  if (r.seam && r.seam.length) lines.push(rT_('seam', { x: esc_(r.seam.map(function (x) { return x.n + ' ' + receiptMoney_(x.a); }).join(', ')) }, L_));
  if (r.lead && !(t > 0)) lines.push(rT_('rest', null, L_));
  else if (r.s === 'part') { lines.push(rT_('part', { why: receiptWhy_(r.e || 'other', L_) }, L_)); lines.push(rT_('rest', null, L_)); }
  else if (t > sum + Math.max(1000, t * 0.005)) lines.push(rT_('rest', null, L_));
  if (v.past) lines.push(rT_('past', null, L_));
  var markup = null;
  if (!v.prem) {
    var f = receiptSpend_();
    lines.push('');
    if (f.left > 0) lines.push(rT_('left', { n: f.left, max: RECEIPT_FREE }, L_));
    else { lines.push(rT_('last', { d: f.next }, L_)); markup = receiptBtn_(L_); }
  }
  var sent = send_(chatId, lines.join('\n'), mid, markup);
  if (sent && sent.ok && sent.result) { try { noteLastMsgId_(sent.result.message_id); } catch (e) {} }
  ev((v.prem ? 'saved ' : 'free ') + r.src + (r.s === 'part' ? ' part' : ''));
}

/** Кнопка «💎 Подключить Премиум» под ответом на чек. */
function receiptCallback_(cq) {
  try { tg_('answerCallbackQuery', { callback_query_id: cq.id }); } catch (e) {}
  var cp = String(cq.data || '').split('|');
  if (/^(w|ok|re)$/.test(cp[1] || '')) return receiptPartBtn_(cq, cp[1], cp[2]);
  var lang = langOf_({ from: cq.from });
  if (cq.message) send_(String(cq.message.chat.id), rT_('pay', null, lang));
  fn_('receipt', cq.from && cq.from.id, { chat: cq.message && String(cq.message.chat.id), type: XK_CTX && XK_CTX.type, note: 'pay', lang: lang });
  return 'чек: как подключить Премиум';
}

/**
 * Только для тестового проекта (receiptTestFree → «Выполнить»): включить/выключить бесплатный режим чеков для всех
 * учётов — Премиум и подарки не учитываются — и обнулить счётчики бесплатных. Повторный запуск выключает.
 */
function receiptTestFree() {
  if (!ownerOnly_('receiptTestFree')) return;
  if (CONFIG.ENV_NAME === 'prod') { console.log('Только для тестового проекта'); return; }
  var sp = PropertiesService.getScriptProperties(), on = sp.getProperty('RECEIPT_TEST_FREE') !== '1';
  if (on) sp.setProperty('RECEIPT_TEST_FREE', '1'); else sp.deleteProperty('RECEIPT_TEST_FREE');
  Object.keys(sp.getProperties()).forEach(function (k) { if (/RECEIPT_FREE_TS$/.test(k)) sp.deleteProperty(k); });
  console.log(on ? '🧾 Бесплатный режим ВКЛ: у каждого учёта ' + RECEIPT_FREE + ' чеков за 7 дней, потом «в Премиуме». Счётчики обнулены.'
    : '🧾 Бесплатный режим ВЫКЛ: чеки снова по Премиуму. Счётчики обнулены.');
}

// ================================================================ длинный чек частями
// Итога на фото не видно → просим нижнюю часть. Части склеиваем: позиции по порядку, на стыке повтор убираем,
// спорный стык решает итог чека. Не сходится — спрашиваем. Не дослали за RECEIPT_PART_WAIT — записываем, что прочитали.
// Ожидание — в свойстве учёта RECEIPT_PARTS { uid: часть }; срок — в общем RECEIPT_PARTS_DUE { chatId: когда } для разового триггера.

function receiptTol_(t) { return Math.max(1000, t * 0.005); }
function receiptSum_(xs) { return xs.reduce(function (s, x) { return s + x.a; }, 0); }
function receiptItems_(r) {
  return (Array.isArray(r && r.i) ? r.i : []).map(function (x) { return { n: String(x && x.n || ''), a: Math.round(Number(x && x.a) || 0) }; })
    .filter(function (x) { return x.a > 0; });
}

function receiptPartsAll_() {
  try { var o = JSON.parse(P_().getProperty('RECEIPT_PARTS') || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; }
}

function receiptPartsSave_(o) {
  var keys = Object.keys(o), next = 0;
  if (keys.length) P_().setProperty('RECEIPT_PARTS', JSON.stringify(o)); else P_().deleteProperty('RECEIPT_PARTS');
  keys.forEach(function (u) { if (o[u].k === 'wait') { var t = o[u].ts + RECEIPT_PART_WAIT; if (!next || t < next) next = t; } });
  var sp = PropertiesService.getScriptProperties(), due = {}, c = XK_CTX ? String(XK_CTX.chatId) : '_';
  try { due = JSON.parse(sp.getProperty('RECEIPT_PARTS_DUE') || '{}') || {}; } catch (e) {}
  if (next) due[c] = next; else delete due[c];
  if (Object.keys(due).length) sp.setProperty('RECEIPT_PARTS_DUE', JSON.stringify(due)); else sp.deleteProperty('RECEIPT_PARTS_DUE');
  if (next) receiptPartsSchedule_(due);
}

/** Разовый триггер на ближайший срок (если ещё не стоит). */
function receiptPartsSchedule_(due) {
  var min = 0;
  Object.keys(due).forEach(function (c) { if (!min || due[c] < min) min = due[c]; });
  if (!min) return;
  try {
    var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'receiptPartsDue'; });
    if (!has) ScriptApp.newTrigger('receiptPartsDue').timeBased().after(Math.max(60000, min - Date.now() + 15000)).create();
  } catch (e) { console.error('чек части, триггер: ' + e); }
}

/** Триггер: у кого срок вышел — записать, что прочитали. */
function receiptPartsDue__() {
  try { ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'receiptPartsDue') ScriptApp.deleteTrigger(t); }); } catch (e) {}
  var sp = PropertiesService.getScriptProperties(), due = {}, now = Date.now();
  try { due = JSON.parse(sp.getProperty('RECEIPT_PARTS_DUE') || '{}') || {}; } catch (e) {}
  Object.keys(due).forEach(function (c) {
    if (due[c] > now) return;
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(20000)) return;
    try {
      XK_CTX = null;
      if (c !== '_' && tMulti_()) {
        var fam = tFamilyByChat_(c);
        if (!fam) { var d2 = JSON.parse(sp.getProperty('RECEIPT_PARTS_DUE') || '{}'); delete d2[c]; sp.setProperty('RECEIPT_PARTS_DUE', JSON.stringify(d2)); return; }
        tEnter_(fam);
      }
      receiptPartsFlush_();
    } catch (e) { console.error('чек части ' + c + ': ' + e); }
    finally { lock.releaseLock(); }
  });
  XK_CTX = null;
  var left = {};
  try { left = JSON.parse(sp.getProperty('RECEIPT_PARTS_DUE') || '{}') || {}; } catch (e) {}
  receiptPartsSchedule_(left);
}

/** В контексте учёта: недосланные части с вышедшим сроком — записать; «не сходится» без ответа сутки — забыть. */
function receiptPartsFlush_() {
  var o = receiptPartsAll_(), now = Date.now(), late = [], changed = false;
  Object.keys(o).forEach(function (u) {
    var st = o[u];
    if (st.k === 'wait' && now - st.ts >= RECEIPT_PART_WAIT) { late.push(st); delete o[u]; changed = true; }
    else if (st.k !== 'wait' && now - st.ts > 86400000) { delete o[u]; changed = true; }
  });
  if (changed) receiptPartsSave_(o);
  late.forEach(function (st) { receiptUnbtn_(st); receiptCommit_(st, 'late'); });
}

/** Записать прочитанное частями: как фото чека, но позиции уже готовы (receiptIntake_ → общий разбор → receiptAfter_). */
function receiptCommit_(st, lead) {
  var r = { s: st.t > 0 ? 'ok' : (st.s === 'part' ? 'part' : 'ok'), e: st.e || '', m: st.m, d: st.d, t: st.t || 0, i: st.i,
    src: 'photo', n: st.mids.length, seam: st.seam || [], lead: lead || '', lang: st.lang };
  var fake = { message_id: st.mids[0], chat: { id: Number(st.chat), type: st.ctype }, from: st.from, date: st.date, _rtext: true, _rpart: r };
  try { return handleUpdate_({ message: fake }); } catch (e) { console.error('чек частями, запись: ' + e); }
}

/** Убрать кнопки с вопроса «пришлите нижнюю часть». */
function receiptUnbtn_(st) {
  if (!st || !st.ask) return;
  try { tg_('editMessageReplyMarkup', { chat_id: st.chat, message_id: st.ask, reply_markup: { inline_keyboard: [] } }); } catch (e) {}
}

function receiptPartHead_(st, lang) {
  return '🧾 <b>' + esc_(String(st.m || '').trim().slice(0, 40) || rT_('noname', null, lang)) + '</b>' + (st.d ? ' · ' + esc_(String(st.d).slice(0, 5)) : '');
}

/** Первое фото без итога: запомнить и попросить нижнюю часть. */
function receiptPartStart_(msg, r, o, lang, ev) {
  var chatId = String(msg.chat.id), mid = msg.message_id, uid = msg.from.id, f = msg.from;
  var st = { chat: chatId, ctype: msg.chat.type, from: { id: f.id, first_name: f.first_name, last_name: f.last_name, username: f.username, language_code: f.language_code },
    date: msg.date, mids: [mid], fids: [r.fid || ''], mimes: [r.mime || 'image/jpeg'], i: receiptItems_(r),
    m: r.m || '', d: r.d || '', t: 0, s: r.s, e: r.e || '', ts: Date.now(), lang: lang, k: 'wait' };
  voiceReact_(chatId, mid, '');
  var sent = send_(chatId, receiptPartHead_(st, lang) + ' · ' + rT_('seen', { n: st.i.length, s: receiptMoney_(receiptSum_(st.i)) }, lang) + '\n\n' + rT_('ask', null, lang), mid,
    { inline_keyboard: [[{ text: rT_('whole_btn', null, lang), callback_data: 'rp|w|' + uid }]] });
  if (sent && sent.ok && sent.result) st.ask = sent.result.message_id;
  o[uid] = st;
  receiptPartsSave_(o);
  ev('wait');
  return { done: 'чек: жду нижнюю часть' };
}

/** Похожие названия на стыке: одно и то же, одно внутри другого или одинаковое начало. */
function receiptSimilar_(a, b) {
  var f = function (s) { return String(s || '').toLowerCase().replace(/[^a-zа-яёʻʼ']+/g, ' ').trim(); };
  a = f(a); b = f(b);
  return a === b || !!(a && b && (a.indexOf(b) >= 0 || b.indexOf(a) >= 0 || (a.length >= 4 && a.slice(0, 4) === b.slice(0, 4))));
}

/**
 * Склейка A (верх) + B (следующая часть). Повтор ищем только на стыке: последние строки A = первые строки B (та же сумма, похожее название).
 * Итог решает: без повтора сходится — убираем; с повтором сходится — это две покупки; иначе ok=false.
 * @return { i, sum, seam: убранные строки, ok: true | false | null (итога нет) }
 */
function receiptSeam_(A, B, t) {
  var L = 0;
  for (var n = Math.min(3, A.length, B.length); n >= 1 && !L; n--) {
    var same = true;
    for (var j = 0; j < n && same; j++) { var x = A[A.length - n + j], y = B[j]; same = x.a === y.a && receiptSimilar_(x.n, y.n); }
    if (same) L = n;
  }
  var drop = A.concat(B.slice(L)), keep = A.concat(B), seam = B.slice(0, L);
  if (!(t > 0)) return { i: drop, sum: receiptSum_(drop), seam: seam, ok: null };
  if (L && Math.abs(receiptSum_(drop) - t) <= receiptTol_(t)) return { i: drop, sum: receiptSum_(drop), seam: seam, ok: true };
  if (Math.abs(receiptSum_(keep) - t) <= receiptTol_(t)) return { i: keep, sum: receiptSum_(keep), seam: [], ok: true };
  return { i: drop, sum: receiptSum_(drop), seam: seam, ok: false };
}

/** Запасной путь при «не сходится»: все части одним запросом к Gemini. js или null. */
function receiptJoint_(st, lang) {
  var parts = [{ text: receiptPrompt_(lang) + '\n\nThe ' + st.fids.length + ' images are consecutive parts of ONE long receipt, top to bottom. ' +
    'Neighbouring photos may overlap: the same lines can appear at the bottom of one photo and the top of the next — list each real line once. ' +
    'Two identical purchases printed as separate numbered lines are two lines. The total t is near the end of the last part.' }];
  for (var k = 0; k < st.fids.length; k++) {
    if (!st.fids[k]) return null;
    var f = receiptFile_(st.fids[k]);
    if (f.error) return null;
    parts.push({ inline_data: { mime_type: st.mimes[k] || 'image/jpeg', data: Utilities.base64Encode(f.bytes) } });
  }
  var a = receiptAsk_(parts);
  return a.error ? null : a.js;
}

/**
 * Следующая часть пришла. @return {done} — ответили здесь; {r} — склеено и сходится, дальше обычный путь;
 * {} — это отдельный целый чек: прошлое записано, текущее фото идёт обычным путём.
 */
function receiptPartNext_(msg, st, r, o, lang, ev) {
  var chatId = String(msg.chat.id), mid = msg.message_id, uid = msg.from.id;
  var B = receiptItems_(r), t = Math.round(Number(r.t) || 0), mg = receiptSeam_(st.i, B, t);
  if (mg.ok === false && B.length && Math.abs(receiptSum_(B) - t) <= receiptTol_(t)) {    // сам по себе целый чек — значит, другой
    delete o[uid]; receiptPartsSave_(o); receiptUnbtn_(st);
    receiptCommit_(st, 'whole');
    return {};
  }
  receiptUnbtn_(st);
  st.mids.push(mid); st.fids.push(r.fid || ''); st.mimes.push(r.mime || 'image/jpeg'); st.ts = Date.now();
  if (!st.m && r.m) st.m = r.m;
  if (r.d && (r.dq || !st.d)) st.d = r.d;
  if (r.s === 'part' || st.s === 'part') { st.s = 'part'; st.e = st.e || r.e || ''; } else st.s = 'ok';
  if (mg.ok === false && st.fids.length <= 3) {                               // стык спорный: перечитать все части разом
    var js = receiptJoint_(st, lang), ji = js ? receiptItems_(js) : [], jt = js ? Math.round(Number(js.t) || 0) || t : 0;
    if (ji.length && jt > 0 && Math.abs(receiptSum_(ji) - jt) <= receiptTol_(jt)) { mg = { i: ji, sum: receiptSum_(ji), seam: [], ok: true }; t = jt; }
  }
  st.i = mg.i; st.t = t; st.seam = mg.seam;
  if (mg.ok === null && st.mids.length < RECEIPT_PARTS_MAX) {                 // итога всё ещё нет — ждём следующую часть
    voiceReact_(chatId, mid, '');
    var s1 = send_(chatId, receiptPartHead_(st, lang) + ' · ' + rT_('seen', { n: st.i.length, s: receiptMoney_(mg.sum) }, lang) + '\n\n' + rT_('ask', null, lang), mid,
      { inline_keyboard: [[{ text: rT_('whole_btn', null, lang), callback_data: 'rp|w|' + uid }]] });
    st.ask = s1 && s1.ok && s1.result ? s1.result.message_id : 0;
    o[uid] = st; receiptPartsSave_(o);
    ev('wait more');
    return { done: 'чек: жду ещё часть' };
  }
  if (mg.ok === false) {                                                      // не сходится: спросить, ничего не записывать
    voiceReact_(chatId, mid, '🤔');
    st.k = 'mism';
    var rec = receiptMoney_(mg.sum);
    var s2 = send_(chatId, receiptPartHead_(st, lang) + ' · ' + rT_('glued_bad', { n: st.mids.length }, lang) + '\n\n' +
      rT_('mism', { s: rec, t: receiptMoney_(t), x: receiptMoney_(Math.abs(t - mg.sum)) }, lang), mid,
      { inline_keyboard: [[{ text: rT_('rec_btn', { s: rec }, lang), callback_data: 'rp|ok|' + uid }, { text: rT_('re_btn', null, lang), callback_data: 'rp|re|' + uid }]] });
    st.ask = s2 && s2.ok && s2.result ? s2.result.message_id : 0;
    o[uid] = st; receiptPartsSave_(o);
    ev('mismatch');
    return { done: 'чек частями: не сходится, спросил' };
  }
  delete o[uid]; receiptPartsSave_(o);
  ev('glued ' + st.mids.length);
  return { r: { s: st.s, e: st.e, m: st.m, d: st.d, t: t, i: st.i, src: 'photo', n: st.mids.length, seam: mg.seam } };
}

/** Кнопки чека частями: w — «Это весь чек», ok — «Записать N», re — «Пересниму». */
function receiptPartBtn_(cq, act, uid) {
  var chat = cq.message ? String(cq.message.chat.id) : '', o = receiptPartsAll_(), st = o[uid];
  var lang = st ? st.lang : langOf_({ from: cq.from });
  if (cq.message) { try { tg_('editMessageReplyMarkup', { chat_id: chat, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } }); } catch (e) {} }
  if (!st || st.chat !== chat || (act === 'w') !== (st.k === 'wait')) { if (chat) send_(chat, rT_('gone', null, lang)); return 'чек частями: кнопка устарела'; }
  delete o[uid]; receiptPartsSave_(o);
  fn_('receipt', cq.from && cq.from.id, { chat: chat, type: XK_CTX && XK_CTX.type, note: 'btn ' + act, lang: lang });
  if (act === 're') {
    send_(chat, rT_('retake', null, lang) + (receiptAllowed_() ? '' : '\n' + rT_('kept', null, lang)), st.mids[st.mids.length - 1]);
    return 'чек частями: пересниму';
  }
  receiptCommit_(st, act === 'w' ? 'whole' : '');
  return 'чек частями: записан по кнопке (' + act + ')';
}

// ================================================================ выпуск на проде
// Один раз (из tickHourly). До 2026-11-30 статистика /stat (Usage.gs) писала события в тот же лист NZ_ADMIN «Функции»,
// где каталог функций. Здесь лист делится: события (дата в первой колонке) — в «Статистика функций» (US_SHEET),
// в «Функции» остаётся каталог; недостающие строки каталога — из FM_FEAT_SEED; receipt_scan — «работает».
var RECEIPT_REL_TAG = '2026-11-30';
function receiptReleaseOnce_() {
  var sp = PropertiesService.getScriptProperties();
  if (sp.getProperty('RECEIPT_REL_ONCE') === RECEIPT_REL_TAG) return;
  if (!tMulti_()) { sp.setProperty('RECEIPT_REL_ONCE', RECEIPT_REL_TAG); return; }
  var lock = LockService.getScriptLock(); if (!lock.tryLock(30000)) return;
  try {
    if (sp.getProperty('RECEIPT_REL_ONCE') === RECEIPT_REL_TAG) return;
    usFlush_();
    var ss = tAdminSS_(), sh = ss.getSheetByName('Функции'), W = FM_FEAT_HEADERS.length, feats = {}, order = [], events = [];
    if (sh && sh.getLastRow() > 1) {
      sh.getRange(2, 1, sh.getLastRow() - 1, W).getValues().forEach(function (r) {
        if (Object.prototype.toString.call(r[0]) === '[object Date]') { events.push(r.slice(0, US_HEADERS.length)); return; }
        var k = String(r[0]).trim();
        if (k && !feats[k]) { feats[k] = r.slice(0, W); order.push(k); }
      });
    }
    FM_FEAT_SEED.forEach(function (r) { if (!feats[r[0]]) { feats[r[0]] = r.slice(0, W); order.push(r[0]); } });
    feats.receipt_scan[4] = 'работает';
    if (events.length) {
      var us = tAdminSheet_(US_SHEET, US_HEADERS);
      us.getRange(us.getLastRow() + 1, 1, events.length, US_HEADERS.length).setValues(events);
    }
    if (!sh) sh = ss.insertSheet('Функции');
    sh.clearContents();
    sh.getRange(1, 1, 1, W).setValues([FM_FEAT_HEADERS]).setFontWeight('bold');
    sh.getRange(2, 1, order.length, W).setValues(order.map(function (k) { return feats[k]; }));
    sp.setProperty('RECEIPT_REL_ONCE', RECEIPT_REL_TAG);
    console.log('выпуск чеков: функций ' + order.length + ', событий перенесено ' + events.length);
  } finally { lock.releaseLock(); }
}
