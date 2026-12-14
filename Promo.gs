// ============================================================================
// Promo.gs — промокоды и приглашения друзей (этап 3 панели управления)
// ============================================================================
// Промокод: лист NZ_ADMIN «Промокоды». Семья вводит /promo КОД (или открывает ссылку t.me/<бот>?start=promo_КОД).
//   Даёт дни подписки или тариф на N дней; одна семья — один раз; лимит использований и срок действия по желанию.
// Приглашение: /drug (/invite, /dost) даёт ссылку t.me/<бот>?start=ref_<чат>. Новичок по ссылке → строка в листе «Рефералы»;
//   после его первой записи оба получают дни подписки (правила — свойство REF_RULES, меняются в панели).
// Начисление — через fmApply_ (журнал «Изменения семей», «Подарки», аудит).

var PR_HEADERS = ['Код', 'Что', 'Тариф', 'Дней', 'Лимит', 'Использовано', 'До', 'Статус', 'Создал', 'Когда', 'Комментарий'];
var PRU_HEADERS = ['Время', 'Код', 'Чат', 'Семья', 'Кто', 'Итог'];
var RF_HEADERS = ['Время', 'Пригласил (чат)', 'Пригласил', 'Новый (tg)', 'Новая семья (чат)', 'Новая семья', 'Статус', 'Пригласившему', 'Новому', 'Награда'];
var RF_DEFAULT = { on: true, inviter: 7, invitee: 7, cap: 10 };
var RF_WAIT = 'ждёт первой записи';

var PR_TXT = {
  ru: { ok_days: 'Промокод {c} принят: +{n} дн. подписки, оплачено до {d}.', ok_tariff: 'Промокод {c} принят: тариф «{t}» до {d}.',
    bad: 'Такого промокода нет. Проверьте написание.', off: 'Этот промокод больше не действует.', used: 'Вы уже использовали этот промокод.',
    full: 'Этот промокод уже закончился.', longer: 'У вас уже есть подписка дольше, чем даёт этот промокод.', need: 'Напишите код так: /promo КОД',
    nofam: 'Сначала начните учёт: отправьте /start, затем повторите промокод.', saved: 'Промокод {c} сохранён: применю его, как только начнётся ваш учёт.',
    err: 'Не получилось применить промокод, попробуйте позже.',
    ref: 'Пригласите друзей по вашей ссылке:\n{l}\n\nКогда друг сделает первую запись, вы получите +{a} дн. подписки, а он +{b} дн.', refoff: 'Приглашения друзей сейчас выключены.' },
  uz: { ok_days: '{c} promokodi qabul qilindi: +{n} kunlik obuna, {d} gacha toʻlangan.', ok_tariff: '{c} promokodi qabul qilindi: «{t}» tarifi {d} gacha.',
    bad: 'Bunday promokod yoʻq. Yozilishini tekshiring.', off: 'Bu promokod endi amal qilmaydi.', used: 'Siz bu promokoddan allaqachon foydalangansiz.',
    full: 'Bu promokod tugagan.', longer: 'Sizda bu promokod beradiganidan uzoqroq obuna bor.', need: 'Kodni shunday yozing: /promo KOD',
    nofam: 'Avval hisobni boshlang: /start yuboring, keyin promokodni qaytaring.', saved: '{c} promokodi saqlandi: hisobingiz boshlanishi bilan qoʻllayman.',
    err: 'Promokodni qoʻllab boʻlmadi, keyinroq urinib koʻring.',
    ref: 'Doʻstlaringizni shu havola orqali taklif qiling:\n{l}\n\nDoʻstingiz birinchi yozuvni qilganda sizga +{a} kunlik obuna, unga +{b} kun beriladi.', refoff: 'Doʻstlarni taklif qilish hozir oʻchirilgan.' },
  en: { ok_days: 'Promo code {c} accepted: +{n} days of subscription, paid until {d}.', ok_tariff: 'Promo code {c} accepted: the “{t}” plan until {d}.',
    bad: 'There is no such promo code. Please check the spelling.', off: 'This promo code is no longer valid.', used: 'You have already used this promo code.',
    full: 'This promo code has run out.', longer: 'You already have a longer subscription than this promo code gives.', need: 'Write the code like this: /promo CODE',
    nofam: 'Start tracking first: send /start, then enter the promo code again.', saved: 'Promo code {c} saved: I’ll apply it as soon as your tracking starts.',
    err: 'Could not apply the promo code, please try again later.',
    ref: 'Invite friends with your link:\n{l}\n\nWhen a friend makes their first record, you get +{a} days of subscription and they get +{b} days.', refoff: 'Inviting friends is turned off right now.' }
};

function prT_(lang, key, vars) {
  var X = PR_TXT[/^(ru|uz|en)$/.test(lang) ? lang : 'ru'], s = X[key] || PR_TXT.ru[key] || key;
  Object.keys(vars || {}).forEach(function (k) { s = s.split('{' + k + '}').join(String(vars[k])); });
  return s;
}
function prUserLang_(from) {
  var l = from && PropertiesService.getScriptProperties().getProperty('ULANG_' + from.id);
  if (l) return l;
  var c = String(from && from.language_code || '');
  return c.indexOf('uz') === 0 ? 'uz' : c.indexOf('en') === 0 ? 'en' : 'ru';
}
function prCode_(s) { return String(s || '').trim().toUpperCase(); }
function prSys_(name) { return { all: true, name: name, tg: '', role: '', perms: [] }; }

// ---------------------------------------------------------------- бот: команды

/**
 * Вызывается из tRoute_ (личка и группа) до обычной обработки. Возвращает строку-результат, если сообщение обработано здесь.
 * /start promo_КОД и /start ref_ЧАТ у новичка запоминаются и не мешают знакомству (текст сводится к /start).
 */
function prBotCommand_(u, chat, from, fam) {
  var m = u.message;
  if (!m || !from || from.is_bot) return null;
  var text = String(m.text || ''), sp = PropertiesService.getScriptProperties(), lang = fam ? fam.lang : prUserLang_(from);
  var sv = text.match(/^\/start\s+promo_([A-Za-z0-9_-]{3,24})\s*$/), sr = text.match(/^\/start\s+ref_(-?\d{3,20})\s*$/);
  if (sv || sr) {
    m.text = '/start';                                                         // дальше — обычный /start (знакомство новичка или возврат)
    if (sr && !fam && chat.type === 'private' && String(sr[1]) !== String(from.id) && fmFamily_(sr[1])) sp.setProperty('REFBY_' + from.id, String(sr[1]));
    if (sv) {
      if (!fam) { sp.setProperty('PROMO_PEND_' + from.id, prCode_(sv[1])); return null; }
      send_(String(chat.id), esc_(prRedeem_(fam, prCode_(sv[1]), from).text));
      return 'промокод по ссылке';
    }
    return null;
  }
  var pm = text.match(/^\/(promo|promokod|промокод|промо)(@\w+)?(?:\s+(\S+))?\s*$/i);
  if (pm) {
    if (!pm[3]) { send_(String(chat.id), esc_(prT_(lang, 'need')), m.message_id); return 'промокод: нет кода'; }
    if (!fam) { send_(String(chat.id), esc_(prT_(lang, 'nofam')), m.message_id); return 'промокод: нет учёта'; }
    send_(String(chat.id), esc_(prRedeem_(fam, prCode_(pm[3]), from).text), m.message_id);
    return 'промокод';
  }
  if (/^\/(drug|druzya|invite|referal|referral|dost|do'st|doʻst|друг|друзья|пригласить)(@\w+)?\s*$/i.test(text)) {
    if (!fam) { send_(String(chat.id), esc_(prT_(lang, 'nofam')), m.message_id); return 'приглашение: нет учёта'; }
    var R = rfRules_(), bot = tBotName_();
    if (!R.on || !bot) { send_(String(chat.id), esc_(prT_(lang, 'refoff')), m.message_id); return 'приглашение: выключено'; }
    send_(String(chat.id), esc_(prT_(lang, 'ref', { l: 'https://t.me/' + bot + '?start=ref_' + fam.chatId, a: R.inviter, b: R.invitee })), m.message_id);
    return 'приглашение: ссылка';
  }
  return null;
}

// ---------------------------------------------------------------- промокоды

function prRows_() {
  var sh = tAdminSheet_('Промокоды', PR_HEADERS), n = sh.getLastRow() - 1;
  return { sh: sh, rows: n > 0 ? sh.getRange(2, 1, n, PR_HEADERS.length).getValues() : [] };
}
function prUses_() {
  var sh = tAdminSheet_('Использования промокодов', PRU_HEADERS), n = sh.getLastRow() - 1;
  return { sh: sh, rows: n > 0 ? sh.getRange(2, 1, n, PRU_HEADERS.length).getValues() : [] };
}

/** Применить промокод к семье. Вызывать под общей блокировкой (бот уже держит её в doPost). @return {ok, text} */
function prRedeem_(fam, code, from) {
  var lang = fam.lang, uid = String(from && from.id || '');
  var P = prRows_(), idx = -1;
  P.rows.forEach(function (r, i) { if (prCode_(r[0]) === code) idx = i; });
  var log = function (res) { try { prUses_().sh.appendRow([new Date(), code, String(fam.chatId), fam.label, uid, res]); } catch (e) {} };
  if (idx < 0) return { ok: false, text: prT_(lang, 'bad') };
  var r = P.rows[idx], now = new Date();
  if (String(r[7]) !== 'активен' || (r[6] instanceof Date && r[6] < now)) { log('отказ: не действует'); return { ok: false, text: prT_(lang, 'off') }; }
  var limit = Number(r[4]) || 0, used = Number(r[5]) || 0;
  if (limit && used >= limit) { log('отказ: исчерпан'); return { ok: false, text: prT_(lang, 'full') }; }
  var before = prUses_().rows.some(function (u) { return prCode_(u[1]) === code && String(u[2]) === String(fam.chatId) && String(u[5]).indexOf('ок') === 0; });
  if (before) return { ok: false, text: prT_(lang, 'used') };
  var days = Number(r[3]) || 0, kind = String(r[1]) === 'тариф' ? 'tariff' : 'days', tariff = String(r[2] || '');
  if (kind === 'tariff') {
    var pt = fam.paidTill ? new Date(fam.paidTill) : null, nu = new Date(now.getTime() + days * 86400000);
    var T = fmTariffs_(), t = T[tariff];
    if (pt && pt >= nu && t && (fam.tariff === t.name || fam.tariff === t.key)) { log('отказ: подписка дольше'); return { ok: false, text: prT_(lang, 'longer') }; }
  }
  var res = fmApply_(prSys_('Промокод ' + code), fam.chatId, kind === 'tariff' ? 'set_tariff' : 'gift_days', { days: days, tariff: tariff },
    { notify: false, reasonInternal: 'промокод ' + code, opKey: 'PR_' + code + '_' + fam.chatId });
  if (!res.ok) { log('ошибка: ' + String(res.error).slice(0, 80)); return { ok: false, text: prT_(lang, 'err') }; }
  if (!res.duplicate) { P.sh.getRange(idx + 2, 6).setValue(used + 1); log('ок: ' + res.after); }
  var d = (String(res.after).match(/(\d\d\.\d\d\.\d{4})/) || [])[1] || '';
  try { var c = CacheService.getScriptCache(); c.remove('VOICE_ALLOW_' + fam.chatId); c.remove('DASH_ALLOW_' + fam.chatId); } catch (e) {}
  return { ok: true, text: kind === 'tariff' ? prT_(lang, 'ok_tariff', { c: code, t: (fmTariffs_()[tariff] || { name: tariff }).name, d: d }) : prT_(lang, 'ok_days', { c: code, n: days, d: d }) };
}

// ---------------------------------------------------------------- приглашения

function rfRules_() {
  var r = {}; try { r = JSON.parse(PropertiesService.getScriptProperties().getProperty('REF_RULES') || '{}') || {}; } catch (e) {}
  Object.keys(RF_DEFAULT).forEach(function (k) { if (r[k] === undefined) r[k] = RF_DEFAULT[k]; });
  return r;
}
function rfSheet_() { return tAdminSheet_('Рефералы', RF_HEADERS); }

/** Новая семья создана (tCreateFamily_): привязать к пригласившему и применить сохранённый промокод. */
function rfOnCreate_(fam, from) {
  if (!fam || !from || fam.type !== 'P') return;
  var sp = PropertiesService.getScriptProperties(), uid = String(from.id);
  var by = sp.getProperty('REFBY_' + uid);
  if (by) {
    sp.deleteProperty('REFBY_' + uid);
    var inv = fmFamily_(by);
    if (inv && String(inv.chatId) !== String(fam.chatId) && inv.status !== 'отключена')
      rfSheet_().appendRow([new Date(), String(inv.chatId), inv.label, uid, String(fam.chatId), fam.label, RF_WAIT, '', '', '']);
  }
  var pc = sp.getProperty('PROMO_PEND_' + uid);
  if (pc) {
    sp.deleteProperty('PROMO_PEND_' + uid);
    var r = prRedeem_(fam, pc, from);
    try { send_(String(fam.chatId), esc_(r.text)); } catch (e) {}
  }
}

/** Первая запись семьи (Main.gs, FIRST_SAVE): наградить пригласившего и новичка. */
function rfOnFirstSave_(fam) {
  if (!fam || fam.type !== 'P') return;
  var sh = rfSheet_(), n = sh.getLastRow() - 1;
  if (n < 1) return;
  var rows = sh.getRange(2, 1, n, RF_HEADERS.length).getValues(), idx = -1;
  rows.forEach(function (r, i) { if (String(r[4]) === String(fam.chatId) && String(r[6]) === RF_WAIT) idx = i; });
  if (idx < 0) return;
  var R = rfRules_(), row = rows[idx], now = new Date(), month = Utilities.formatDate(now, CONFIG.TZ, 'yyyyMM');
  if (!R.on) { sh.getRange(idx + 2, 7).setValue('без награды: выключено'); return; }
  var got = rows.filter(function (r) { return String(r[1]) === String(row[1]) && String(r[6]) === 'награждён' && r[9] instanceof Date && Utilities.formatDate(r[9], CONFIG.TZ, 'yyyyMM') === month; }).length;
  var a = '', b = '';
  if (R.inviter > 0 && (!R.cap || got < R.cap)) {
    var ra = fmApply_(prSys_('Приглашение'), row[1], 'gift_days', { days: R.inviter }, { reason: 'referral', opKey: 'RFA_' + fam.chatId });
    a = ra.ok ? '+' + R.inviter + ' дн.' : 'ошибка: ' + String(ra.error).slice(0, 60);
  } else if (R.inviter > 0) a = 'лимит ' + R.cap + ' в месяц';
  if (R.invitee > 0) {
    var rb = fmApply_(prSys_('Приглашение'), fam.chatId, 'gift_days', { days: R.invitee }, { reason: 'gift_days', opKey: 'RFB_' + fam.chatId });
    b = rb.ok ? '+' + R.invitee + ' дн.' : 'ошибка: ' + String(rb.error).slice(0, 60);
  }
  sh.getRange(idx + 2, 7, 1, 4).setValues([['награждён', a, b, now]]);
}

// ---------------------------------------------------------------- панель: промокоды

function admPromoList_(c) {
  var P = prRows_(), U = prUses_(), now = new Date(), T = fmTariffs_();
  var items = P.rows.filter(function (r) { return r[0]; }).map(function (r) {
    return { code: prCode_(r[0]), kind: String(r[1]) === 'тариф' ? 'tariff' : 'days', tariff: String(r[2] || ''), tariffName: (T[String(r[2])] || { name: String(r[2] || '') }).name,
      days: Number(r[3]) || 0, limit: Number(r[4]) || 0, used: Number(r[5]) || 0, until: r[6] instanceof Date ? admDay_(r[6]) : '',
      expired: r[6] instanceof Date && r[6] < now, on: String(r[7]) === 'активен', by: String(r[8] || ''), at: r[9] instanceof Date ? admDay_(r[9]) : '', comment: String(r[10] || '') };
  }).reverse();
  var uses = U.rows.slice(-50).reverse().map(function (r) {
    return { at: r[0] instanceof Date ? Utilities.formatDate(r[0], CONFIG.TZ, 'dd.MM HH:mm') : '', code: String(r[1]), family: String(r[3] || r[2]), result: String(r[5]) };
  });
  return { items: items, uses: uses, tariffs: Object.keys(T).map(function (k) { return { key: k, name: T[k].name }; }), bot: tBotName_() };
}

function admPromoCreate_(c, p) {
  var code = prCode_(p.code);
  if (!/^[A-Z0-9_-]{3,24}$/.test(code)) admFail_('Код: 3–24 символа, латинские буквы, цифры, _ и -');
  var kind = p.kind === 'tariff' ? 'tariff' : 'days', days = fmDays_(Number(p.days));
  if (!days) admFail_('Дней: целое число от 1 до 365');
  var tariff = '';
  if (kind === 'tariff') { tariff = String(p.tariff || ''); if (!fmTariffs_()[tariff]) admFail_('Нет такого тарифа'); }
  var limit = Number(p.limit || 0); if (Math.floor(limit) !== limit || limit < 0 || limit > 100000) admFail_('Лимит: целое число от 0 (без лимита) до 100000');
  var until = '';
  if (p.until) { var m = String(p.until).match(/^(\d{4})-(\d\d)-(\d\d)$/); if (!m) admFail_('Дата «до»: ГГГГ-ММ-ДД'); until = new Date(+m[1], +m[2] - 1, +m[3], 23, 59, 59); if (until < new Date()) admFail_('Дата «до» уже прошла'); }
  var comment = String(p.comment || '').trim().slice(0, 200);
  return admLocked_(function () {
    var P = prRows_();
    if (P.rows.some(function (r) { return prCode_(r[0]) === code; })) admFail_('Такой код уже есть');
    P.sh.appendRow([code, kind === 'tariff' ? 'тариф' : 'дни', tariff, days, limit, 0, until, 'активен', c.name, new Date(), comment]);
    P.sh.getRange(P.sh.getLastRow(), 1).setNumberFormat('@').setValue(code);
    admAudit_(c, 'promo.create', code, (kind === 'tariff' ? 'тариф ' + tariff + ' на ' : '+') + days + ' дн.; лимит ' + (limit || 'нет') + (until ? '; до ' + admDay_(until) : ''));
    return { code: code };
  });
}

function admPromoToggle_(c, p) {
  var code = prCode_(p.code), on = !!p.on;
  return admLocked_(function () {
    var P = prRows_(), idx = -1;
    P.rows.forEach(function (r, i) { if (prCode_(r[0]) === code) idx = i; });
    if (idx < 0) admFail_('Код не найден');
    P.sh.getRange(idx + 2, 8).setValue(on ? 'активен' : 'выключен');
    admAudit_(c, on ? 'promo.on' : 'promo.off', code, '');
    return { code: code, on: on };
  });
}

// ---------------------------------------------------------------- панель: приглашения

function admRefList_(c) {
  var sh = rfSheet_(), n = sh.getLastRow() - 1, rows = n > 0 ? sh.getRange(2, 1, n, RF_HEADERS.length).getValues() : [];
  var month = Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyyMM'), st = { total: rows.length, wait: 0, done: 0, month: 0 }, top = {};
  rows.forEach(function (r) {
    if (String(r[6]) === RF_WAIT) st.wait++;
    if (String(r[6]) === 'награждён') st.done++;
    if (r[0] instanceof Date && Utilities.formatDate(r[0], CONFIG.TZ, 'yyyyMM') === month) st.month++;
    var k = String(r[1]); if (!top[k]) top[k] = { chat: k, label: String(r[2] || k), invited: 0, done: 0 };
    top[k].invited++; if (String(r[6]) === 'награждён') top[k].done++;
  });
  var list = rows.slice(-200).reverse().map(function (r) {
    return { at: r[0] instanceof Date ? admDay_(r[0]) : '', inviter: String(r[2] || r[1]), inviterChat: String(r[1]), family: String(r[5] || r[4]), familyChat: String(r[4]),
      status: String(r[6]), a: String(r[7] || ''), b: String(r[8] || '') };
  });
  var tops = Object.keys(top).map(function (k) { return top[k]; }).sort(function (x, y) { return y.invited - x.invited; }).slice(0, 10);
  return { rules: rfRules_(), stats: st, list: list, top: tops, canManage: admCan_(c, 'referrals.manage'), bot: tBotName_() };
}

function admRefRules_(c, p) {
  var num = function (v, max, name) { var x = Number(v); if (Math.floor(x) !== x || x < 0 || x > max) admFail_(name + ': целое число от 0 до ' + max); return x; };
  var R = { on: !!p.on, inviter: num(p.inviter, 90, 'Дней пригласившему'), invitee: num(p.invitee, 90, 'Дней новичку'), cap: num(p.cap, 1000, 'Лимит в месяц') };
  var old = rfRules_();
  PropertiesService.getScriptProperties().setProperty('REF_RULES', JSON.stringify(R));
  admAudit_(c, 'referrals.rules', 'правила', JSON.stringify(old) + ' → ' + JSON.stringify(R));
  return { rules: R };
}
