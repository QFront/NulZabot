/**
 * Нуль Забот — Tenant.gs
 * Мультисемейность: реестр семей в NZ_ADMIN, своя таблица у каждой семьи, контекст семьи на каждый запрос,
 * общий словарь (NZ_ADMIN) + семейный словарь, сила толпы с одобрением администратора.
 *
 * Если NZ_ADMIN ещё не создан (не запускали setupMultiFamily), бот работает как раньше — одна семья.
 */

var FILE_VERSION_TENANT = '2026-11-03.2';   // должна совпадать с VERSION в Main.gs — иначе /status покажет «файлы разных версий»


var XK_CTX = null;   // текущая семья: {chatId, type, label, sheetId, architectId, users, model, status, prefix, row}

var T_FAMILY_HEADERS = ['ID чата', 'Тип', 'Метка', 'ID файла', 'Ссылка', 'Архитектор ID', 'Архитектор', 'Участники',
  'Модель денег', 'Статус', 'Тариф', 'Оплачено до', 'Подключена', 'Активность', 'Префикс', 'Почта', 'Язык',
  'Записей', 'Первая запись', 'Теги', 'Заметка', 'Приостановлена'];
// Личные слова вашей семьи — при переходе не уходят в общий словарь
var T_PERSONAL_RE = /^(иса|исе|ису|исы|исой|газли|дорога газли|миттивой|муниса|ойжон|фатим|миршод|ляле|ляля|лял|эмм|саид|мунини)$/;

var T_CAND_HEADERS = ['Слово', 'Группа', 'Семей', 'Согласие', 'Статус', 'Найдено', 'Решено'];

// ================================================================ настройки «своя у каждой семьи»

/** Хранилище настроек текущей семьи. У семьи №1 (подключённой до мультисемейности) приставки нет. */
var P_CACHE_ = {};      // свойства, уже прочитанные или записанные в этом запросе (каждое чтение — отдельное обращение к Google)

function P_() {
  var sp = PropertiesService.getScriptProperties(), pre = (XK_CTX && XK_CTX.prefix) || '';
  var k = function (key) { return (!pre || /^(LANG_|ADMIN_|A_)/.test(key)) ? key : pre + key; };
  return {
    getProperty: function (key) {
      var kk = k(key);
      if (Object.prototype.hasOwnProperty.call(P_CACHE_, kk)) return P_CACHE_[kk];
      var v = sp.getProperty(kk);
      P_CACHE_[kk] = v;
      return v;
    },
    setProperty: function (key, v) { var kk = k(key); sp.setProperty(kk, v); P_CACHE_[kk] = String(v); return this; },
    deleteProperty: function (key) { var kk = k(key); sp.deleteProperty(kk); P_CACHE_[kk] = null; return this; },
    getProperties: function () {
      var all = sp.getProperties(), out = {};
      Object.keys(all).forEach(function (x) {
        if (pre) { if (x.indexOf(pre) === 0) out[x.slice(pre.length)] = all[x]; }
        else if (!/^F\d+\|/.test(x)) out[x] = all[x];
      });
      return out;
    }
  };
}

function tAdminId_() { return PropertiesService.getScriptProperties().getProperty('ADMIN_ID'); }
function tMulti_() { return !!tAdminId_(); }
var T_ADMIN_SS = null, T_ADMIN_SS_ID = '';
/** NZ_ADMIN: открывается один раз за запрос (открытие таблицы — самая медленная операция Apps Script). */
function tAdminSS_() {
  var id = tAdminId_();
  if (!T_ADMIN_SS || T_ADMIN_SS_ID !== id) { T_ADMIN_SS = SpreadsheetApp.openById(id); T_ADMIN_SS_ID = id; }
  return T_ADMIN_SS;
}

// ================================================================ реестр семей

function tFamilies_() {
  if (!tMulti_()) return [];
  var cache = CacheService.getScriptCache(), c = cache.get('A_FAMILIES');
  if (c) return JSON.parse(c);
  var sh = tAdminSS_().getSheetByName('Семьи'), n = sh.getLastRow() - 1, out = [];
  if (n > 0) sh.getRange(2, 1, n, T_FAMILY_HEADERS.length).getValues().forEach(function (r, i) {
    if (!r[0]) return;
    var users = {}; try { users = JSON.parse(r[7] || '{}'); } catch (e) {}
    out.push({ chatId: String(r[0]), type: r[1], label: r[2], sheetId: r[3], architectId: String(r[5]), architect: r[6], users: users,
      model: r[8] || 'one_pot', status: r[9] || 'активна', tariff: r[10], paidTill: r[11], prefix: String(r[14] || ''), email: r[15], lang: r[16] || '', paused: String(r[21] || ''), row: i + 2 });
  });
  try { cache.put('A_FAMILIES', JSON.stringify(out), 600); } catch (e) { cache.remove('A_FAMILIES'); console.error('список семей не влез в кэш: ' + e); }      // лимит значения 100 КБ: без кэша работаем медленнее, но не падаем
  return out;
}

/** Семья на паузе? Колонка «Приостановлена»: «бессрочно» или «до dd.MM.yyyy» (после этой даты пауза снимается сама). */
function tPaused_(fam) {
  var p = String((fam && fam.paused) || '').trim();
  if (!p) return false;
  var m = p.match(/(\d{2})\.(\d{2})\.(\d{4})/);
  if (!m) return true;
  var today = Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyyMMdd');
  return m[3] + m[2] + m[1] >= today;
}

/** Ответ на апдейт семьи на паузе. null — пропустить в обычную обработку (/help и поддержка). */
function tPausedReply_(u) {
  var fam = XK_CTX, lang = (fam && fam.lang) || 'ru';
  var m = String(fam.paused || '').match(/(\d{2}\.\d{2}\.\d{4})/), till = m ? m[1] : '';
  var txt = {
    ru: '⏸ Учёт этой семьи приостановлен' + (till ? ' до ' + till : '') + '. Сообщения сейчас не записываются. Вопрос — /help.',
    uz: '⏸ Bu oila hisobi to‘xtatilgan' + (till ? ' (' + till + ' gacha)' : '') + '. Xabarlar hozir yozilmaydi. Savol — /help.',
    en: '⏸ Tracking for this family is paused' + (till ? ' until ' + till : '') + '. Messages are not recorded now. Questions — /help.'
  }[lang] || '';
  if (!txt) txt = '⏸ Учёт этой семьи приостановлен' + (till ? ' до ' + till : '') + '. Сообщения сейчас не записываются. Вопрос — /help.';
  if (u.callback_query) {
    try { tg_('answerCallbackQuery', { callback_query_id: u.callback_query.id, text: txt.slice(0, 190), show_alert: true }); } catch (e) {}
    return 'пауза: кнопка';
  }
  var msg = u.message;
  if (!msg) return 'пауза: пропущено';
  var text = String(msg.text || '');
  if (/^\/(help|помощь|pomosh|yordam|start|команды|commands|support|поддержка|podderzhka|admin)/i.test(text)) return null;
  var cache = CacheService.getScriptCache(), ck = 'PAUSE_NOTE_' + msg.chat.id;
  if (!cache.get(ck)) { cache.put(ck, '1', 21600); try { send_(msg.chat.id, txt); } catch (e2) { console.error('pause note: ' + e2); } }
  return 'пауза: не записано';
}

function tFamilyByChat_(chatId) { return tFamilies_().filter(function (f) { return f.chatId === String(chatId) && f.status !== 'отключена'; })[0] || null; }
function tFamilyByUser_(userId) {
  var fams = tFamilies_().filter(function (f) { return f.status !== 'отключена' && f.users[String(userId)]; });
  return fams.filter(function (f) { return f.type === 'G'; })[0] || fams[0] || null;
}

/** Записать поля семьи в реестр. */
function tUpdateFamily_(fam, fields) {
  var sh = tAdminSS_().getSheetByName('Семьи'), map = { label: 3, users: 8, model: 9, status: 10, tariff: 11, paidTill: 12, activity: 14, email: 16, sheetId: 4, link: 5, lang: 17, paused: 22 };
  if (fields.lang !== undefined && !sh.getRange(1, 17).getValue()) sh.getRange(1, 17).setValue('Язык');   // в старых реестрах колонки «Язык» ещё нет
  if (fields.paused !== undefined && !sh.getRange(1, 22).getValue()) sh.getRange(1, 22).setValue('Приостановлена');
  Object.keys(fields).forEach(function (k) {
    var v = k === 'users' ? JSON.stringify(fields[k]) : fields[k];
    sh.getRange(fam.row, map[k]).setValue(v);
    if (k !== 'activity' && k !== 'link') fam[k] = fields[k];
  });
  tCacheFamilyUpdate_(fam, fields);
}

/** Реестр семей в кэше обновляем на месте (а не сбрасываем): следующий запрос не перечитывает таблицу. */
function tCacheFamilyUpdate_(fam, fields) {
  var cache = CacheService.getScriptCache(), c = cache.get('A_FAMILIES');
  if (!c) return;
  try {
    var arr = JSON.parse(c), hit = false;
    arr.forEach(function (f) {
      if (f.row !== fam.row) return;
      hit = true;
      Object.keys(fields).forEach(function (k) { if (k !== 'activity' && k !== 'link') f[k] = fields[k]; });
    });
    if (hit) cache.put('A_FAMILIES', JSON.stringify(arr), 600); else cache.remove('A_FAMILIES');
  } catch (e) { cache.remove('A_FAMILIES'); }
}

/** Переключить бота на семью: таблица, участники, архитектор, модель денег. */
function tEnter_(fam) {
  XK_LANG_FORCE = '';                               // язык семьи берётся из её настроек, а не из прошлого шага
  XK_CTX = fam;
  CONFIG.FAMILY_CHAT_ID = fam.chatId;
  CONFIG.USERS = fam.users || {};
  CONFIG.ARCHITECT_ID = fam.architectId;
  CONFIG.MONEY_MODEL = fam.model || 'one_pot';
  CONFIG.BALANCE_ONE_POT = CONFIG.MONEY_MODEL !== 'no_shared';
  if (fam.lang && P_().getProperty('FAMILY_LANG') !== fam.lang) P_().setProperty('FAMILY_LANG', fam.lang);        // не пишем то, что уже записано
  XD_CACHE = null;
}

// ================================================================ маршрутизация входящих

/**
 * Определяет семью для апдейта и входит в её контекст. Возвращает строку-результат, если апдейт обработан здесь целиком,
 * иначе null (дальше работает обычная обработка).
 */
function tRoute_(u) {
  XK_LANG_FORCE = '';
  if (!tMulti_()) {
    // одна семья: чужую группу не обслуживаем, но и не молчим
    var gm = u.my_chat_member || null, m0 = u.message || u.edited_message;
    var gchat = gm ? gm.chat : (m0 && m0.chat);
    var st0 = m0 && /^\/(status|статус|holat|id|bind|привязать)(@\w+)?\s*$/i.test(m0.text || '');
    var bound = familyChatId_();
    // неподключённая группа: в боевом — тревога, в тестовом с одной семьёй — подключение по /bind, как раньше
    var foreign = bound ? String(gchat && gchat.id) !== String(bound) : CONFIG.ENV_NAME === 'prod';
    if (gchat && gchat.type !== 'private' && foreign && !st0) {
      if (gm && !/^(member|administrator)$/.test(gm.new_chat_member && gm.new_chat_member.status)) return 'удалён из чужой группы';
      return tGuard_(gchat, 'мультисемейный режим не включён — в редакторе запустите setupProduction (боевой) или setupMultiFamily (тестовый)');
    }
    return null;
  }
  if (u.my_chat_member) return tMembership_(u.my_chat_member);
  var cq = u.callback_query;
  if (cq && /^(c|m|mi|h|o|s|i|b|wb)\|/.test(String(cq.data || ''))) {
    var cf = cq.message ? (cq.message.chat.type === 'private' ? (tFamilyByChat_(String(cq.from.id)) || tFamilyByUser_(cq.from.id)) : tFamilyByChat_(cq.message.chat.id)) : null;
    if (cf) tEnter_(cf);
    return tCallback_(cq);
  }
  var msg = u.message || u.edited_message || (cq && cq.message);
  if (!msg || !msg.chat) return null;
  var chat = msg.chat, from = cq ? cq.from : msg.from;
  if (chat.type === 'private' && u.message && from && !from.is_bot) tCtaDrop_(chat.id);        // первое сообщение человека — технический призыв исчезает
  // служебные апдейты — не люди: бот «знакомится» только с живым человеком, а закрепление своей карточки в личке убирает
  if (chat.type === 'private') {
    var sm = u.message || {};
    if (from && from.is_bot) { if (sm.pinned_message) tg_('deleteMessage', { chat_id: chat.id, message_id: sm.message_id }); return 'служебное: от бота'; }
    if (T_SERVICE_KEYS.some(function (k) { return sm[k] !== undefined; })) return 'служебное: сообщение Telegram';
  }
  if (chat.type === 'private') {
    var text = (u.message && u.message.text) || '';
    if (from && String(from.id) === String(CONFIG.ADMIN_ID) && /^\/(semi|families)(@\w+)?\s*$/i.test(text)) return tAdminList_(chat.id);
    if (from && isLead_(from) && typeof bcLeadCommand_ === 'function' && /^\/(rass?[iy]lka|рассылка|broadcast|voron?ka|воронка|funnel|ottok|отток|churn|napisat|написать|msg|otmena|отмена)(@\w+)?(\s|$)/i.test(bcFixMixed_(text))) {
      var lcr = null;
      try { lcr = bcLeadCommand_(u.message, text); } catch (e) { send_(String(chat.id), '⚠️ Рассылка: ошибка — ' + esc_(String(e && e.message || e)) + '\nПришлите этот текст разработчику.'); return 'рассылка: ошибка'; }       // руководитель никогда не остаётся без ответа
      if (lcr) return lcr;
    }      // рассылка и воронка — руководителю, даже если у него нет своего учёта
    if (from && isLead_(from) && typeof fmLeadCommand_ === 'function' && /^\/(podarok|подарок|izmeneniya|изменения|shablony|шаблоны)(@\w+)?(\s|$)/i.test(typeof bcFixMixed_ === 'function' ? bcFixMixed_(text) : text)) {
      try { var fmr = fmLeadCommand_(u.message, text); if (fmr) return fmr; } catch (e) { send_(String(chat.id), '⚠️ Семьи: ошибка — ' + esc_(String(e && e.message || e))); return 'семьи: ошибка'; }
    }      // подарки и журнал семьи — руководителю, даже без своего учёта
    if (from && typeof admBotCommand_ === 'function') {                       // панель управления: /admin и приглашение сотрудника
      if (/^\/admin(@\w+)?\s*$/i.test(text)) return admBotCommand_(chat, from, u.message && u.message.message_id);
      var stf = text.match(/^\/start\s+staff_([A-Za-z0-9]{16,64})\s*$/);
      if (stf) return admBotInvite_(chat, from, stf[1]);
    }
    if (from && typeof prBotCommand_ === 'function' && /^\/(start\s+(promo|ref)_|promo|промо|drug|druzya|invite|referr?al|do.?st|друг|друзья|пригласить)/i.test(text)) {      // промокод, приглашение друга
      var pf = tFamilyByChat_(String(from.id)) || tFamilies_().filter(function (f) { return f.type === 'G' && f.status !== 'отключена' && f.users[String(from.id)]; })[0] || null;
      var prr = prBotCommand_(u, chat, from, pf); if (prr) return prr;
      text = (u.message && u.message.text) || '';
    }
    var sg = text.match(/^\/start\s+g(\d+)/);
    if (sg && from) {
      var gf = tFamilyByChat_('-' + sg[1]) || tFamilyByChat_(sg[1]);
      if (gf && !gf.users[String(from.id)]) { var us = JSON.parse(JSON.stringify(gf.users)); us[String(from.id)] = from.first_name || 'Участник'; tUpdateFamily_(gf, { users: us }); }
      if (gf) { tEnter_(gf); return null; }
    }
    var own = from ? tFamilyByChat_(String(from.id)) : null;                      // личный учёт этого человека
    if (from && isLead_(from) && /^\/(novichok|новичок)(@\w+)?\s*$/i.test(text)) {         // руководитель: «начать как новый человек» одной командой (для проверки знакомства)
      if (!own) { send_(String(chat.id), 'Личного учёта нет — вы и так новичок. Отправьте /start'); return 'новичок: учёта нет'; }
      tEnter_(own);
      var sp0 = PropertiesService.getScriptProperties(), uid0 = String(from.id);
      ['CTA_MID_' + chat.id, 'PEND_' + uid0].forEach(function (k) { sp0.deleteProperty(k); });
      CacheService.getScriptCache().remove('PRECREATE_' + uid0); CacheService.getScriptCache().remove('START_' + uid0);
      ['DASH_MID', 'PINNED_DIGEST'].forEach(function (k) { var m0 = P_().getProperty(k); if (m0) { try { tg_('deleteMessage', { chat_id: chat.id, message_id: Number(m0) }); } catch (e) {} } });   // старый виджет и карточку — из чата
      tFreshPersonal_(String(chat.id), from, u.message && u.message.message_id);
      return 'новичок: учёт сброшен, знакомство заново';
    }
    var grp = from ? tFamilies_().filter(function (f) { return f.type === 'G' && f.status !== 'отключена' && f.users[String(from.id)]; })[0] : null;
    var fresh = from && Number(PropertiesService.getScriptProperties().getProperty('FRESH_' + from.id) || 0) > Date.now() - 7 * 86400000;
    if (!own && fresh) return tWelcomePrivate_(chat.id, from, u.message);       // «Начать сначала»: знакомство как у нового, даже если человек состоит в семейной группе
    if (own && grp) {
      // личка = личный учёт: команды, отчёты и кнопки — личной таблице; семье — только /email и дашборд
      // (и кнопки старого окна «Мирфайзу», если оно ещё висит в личке)
      var toFamily = /^\/(email|pochta|почта|dashboard|dashbord|дашборд)(@\w+)?(\s|$)/i.test(text);
      if (cq) {
        var gw = PropertiesService.getScriptProperties().getProperty((grp.prefix || '') + 'WIZ_A');
        if (gw && String(JSON.parse(gw).msgId) === String(cq.message && cq.message.message_id)) toFamily = true;
      }
      tEnter_(toFamily ? grp : own); return null;
    }
    if (own) { tEnter_(own); return null; }
    if (grp) { tEnter_(grp); return null; }
    // язык уже выбран, человек пишет трату, а таблица так и не появилась (сбой создания) — создаём сразу, а не знакомим заново
    if (from && text && text.charAt(0) !== '/' && PropertiesService.getScriptProperties().getProperty('ULANG_' + from.id)) {
      try {
        var nf = tCreateFamily_({ id: from.id, type: 'private', first_name: from.first_name }, from); tEnter_(nf);
        try { tReplayPending_(from.id); tEnter_(nf); } catch (e2) { console.error('отложенные: ' + e2); }     // сначала траты, отложенные раньше, потом эта
        return null;
      }
      catch (e) { console.error('create on message: ' + e); }
    }
    return tWelcomePrivate_(chat.id, from, u.message);
  }
  var fam = tFamilyByChat_(chat.id);
  if (!fam) { var found2 = tReactivate_(chat.id, from); if (found2) { tEnter_(found2); return null; } }
  if (!fam) {
    try { fam = tCreateFamily_(chat, from); }
    catch (e) { return tGuard_(chat, 'не получилось создать таблицу семьи: ' + (e.message || e)); }
  }
  if (!fam) return 'не удалось создать семью';
  tEnter_(fam);
  if (u.message && u.message.new_chat_title) { tRenameFile_(fam, u.message.new_chat_title); return 'группа переименована'; }
  // кот прибирает служебные сообщения: «бота добавили» и «бот закрепил сообщение»
  var m1 = u.message, botId = tBotId_();
  if (m1 && m1.pinned_message && m1.from && String(m1.from.id) === botId) { tg_('deleteMessage', { chat_id: chat.id, message_id: m1.message_id }); return 'служебное: закрепление убрано'; }
  if (m1 && m1.new_chat_members && m1.new_chat_members.some(function (x) { return String(x.id) === botId; })) {
    if (tOnb_() === 'done') tg_('deleteMessage', { chat_id: chat.id, message_id: m1.message_id }); else tTrash_(m1.message_id);
    return 'служебное: бота добавили';
  }
  // права выдали раньше, чем бот начал следить, — проверяем при сообщениях (не чаще раза в 10 минут)
  if (tOnb_() === 'ask') {
    var lastChk = Number(P_().getProperty('ONB_CHK') || 0);
    if (Date.now() - lastChk > 600000) { P_().setProperty('ONB_CHK', String(Date.now())); if (tIsBotAdmin_(chat.id)) tOnboardAdminGranted_(String(chat.id)); }
  }
  // новый участник пишет впервые — добавляем в семью
  if (from && !from.is_bot && !fam.users[String(from.id)]) {
    var users = JSON.parse(JSON.stringify(fam.users)); users[String(from.id)] = from.first_name || from.username || 'Участник';
    tUpdateFamily_(fam, { users: users }); CONFIG.USERS = users;
  }
  if (u.message && typeof prBotCommand_ === 'function' && /^\/(start\s+(promo|ref)_|promo|промо|drug|druzya|invite|referr?al|do.?st|друг|друзья|пригласить)/i.test(u.message.text || '')) { var gpr = prBotCommand_(u, chat, from, fam); if (gpr) return gpr; }
  var today = Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyyMMdd');
  if (P_().getProperty('ACTIVITY') !== today) { P_().setProperty('ACTIVITY', today); tUpdateFamily_(fam, { activity: new Date() }); }
  return null;
}

/** Бота добавили в группу или удалили из неё. */
function tMembership_(m) {
  var st = m.new_chat_member && m.new_chat_member.status, chat = m.chat;
  if (chat.type === 'private') return 'личка: статус';
  var fam = tFamilyByChat_(chat.id);
  if (st === 'member' || st === 'administrator') {
    if (!fam) {
      // Бот вернулся в группу или перешёл из группы в супергруппу — ищем старую семью по казначею
      var found = tReactivate_(chat.id, m.from);
      if (found) { tEnter_(found); try { tReturnPrompt_(found); } catch (e) { console.error('return prompt: ' + e); } return 'бот возвращён: ' + found.label; }
    }
    if (!fam) {
      var c2 = JSON.parse(JSON.stringify(chat)); c2._botIsAdmin = st === 'administrator';
      try { fam = tCreateFamily_(c2, m.from); } catch (e) { return tGuard_(chat, 'не получилось создать таблицу семьи: ' + (e.message || e)); }
      return fam ? 'бот добавлен: ' + fam.label : 'не удалось создать';
    }
    tEnter_(fam);
    if (st === 'administrator' && tOnboardAdminGranted_(String(chat.id))) return 'права выданы — настройка';
    return 'статус бота: ' + st;
  }
  if ((st === 'left' || st === 'kicked') && fam) {
    try { DriveApp.getFileById(fam.sheetId).moveTo(DriveApp.getFolderById(tFolders_().archive)); } catch (e) { console.error('archive: ' + e); }
    tUpdateFamily_(fam, { status: 'отключена' });
    return 'бот удалён: ' + fam.label;
  }
  return 'статус: ' + st;
}

function tFindDisabled_(chatId, from) {
  var old = tFamilies_().filter(function (f) { return f.chatId === String(chatId) && f.status === 'отключена'; });
  if (old.length) return old.sort(function (a, b) { return tTxCount_(b.sheetId) - tTxCount_(a.sheetId); })[0];
  if (!from || from.is_bot) return null;
  var archId = String(from.id);
  var byArch = tFamilies_().filter(function (f) { return f.status === 'отключена' && f.architectId === archId; });
  if (!byArch.length) return null;
  return byArch.sort(function (a, b) { return tTxCount_(b.sheetId) - tTxCount_(a.sheetId); })[0];
}

function mergeFamilyTables_() {
  if (!tMulti_()) { console.log('Режим одной семьи — объединять нечего'); return; }
  tResetGlobalCache_();
  var sp = PropertiesService.getScriptProperties(), legacyId = CONFIG.ENV_NAME === 'prod' ? '' : sp.getProperty('SHEET_ID');
  var legacyChat = sp.getProperty('ENV_FAMILY_CHAT_ID') || sp.getProperty('FAMILY_CHAT_ID') || '';
  var byChat = {};
  tFamilies_().forEach(function (f) { (byChat[f.chatId] = byChat[f.chatId] || []).push(f); });
  var report = [];
  Object.keys(byChat).forEach(function (chatId) {
    var rows = byChat[chatId], files = {};
    rows.forEach(function (f) { files[f.sheetId] = true; });
    var withLegacy = legacyId && !files[legacyId] && (legacyChat ? legacyChat === chatId : Object.keys(byChat).length === 1);
    if (withLegacy) files[legacyId] = true;
    var ids = Object.keys(files);
    if (ids.length < 2) return;
    var counts = {}; ids.forEach(function (id) { counts[id] = tTxCount_(id); });
    ids = ids.filter(function (id) { return counts[id] >= 0; }).sort(function (a, b) { return counts[b] - counts[a]; });
    var mainId = ids[0], main = SpreadsheetApp.openById(mainId), mtx = main.getSheetByName(SHEET_TX);
    var have = {};
    readStored_(mtx).forEach(function (r) { have[r.msgId + '|' + r.key] = true; });
    var addRows = [], addWords = [], md = main.getSheetByName('Словарь'), haveW = {};
    if (md && md.getLastRow() > 1) md.getRange(2, 1, md.getLastRow() - 1, 1).getValues().forEach(function (r) { haveW[xdKey_(r[0])] = true; });
    ids.slice(1).forEach(function (id) {
      var ss = SpreadsheetApp.openById(id), tx = ss.getSheetByName(SHEET_TX);
      if (tx) readStored_(tx).forEach(function (r) {
        var k = r.msgId + '|' + r.key;
        if (have[k] || r.key === 'S|archive') return;
        have[k] = true; addRows.push(r.values);
      });
      var d = ss.getSheetByName('Словарь');
      if (d && md && d.getLastRow() > 1) d.getRange(2, 1, d.getLastRow() - 1, XD_DICT_HEADERS.length).getValues().forEach(function (r) {
        var w = xdKey_(r[0]); if (!w || haveW[w]) return; haveW[w] = true; addWords.push(r);
      });
    });
    if (addRows.length) {
      addRows.sort(function (a, b) { return a[COL.date] - b[COL.date]; });
      mtx.getRange(mtx.getLastRow() + 1, 1, addRows.length, HEADERS.length).setValues(addRows);
    }
    if (addWords.length) md.getRange(md.getLastRow() + 1, 1, addWords.length, XD_DICT_HEADERS.length).setValues(addWords);
    // реестр: одна активная строка — с основной таблицей
    var keepRow = rows.filter(function (f) { return f.sheetId === mainId; })[0] || rows.filter(function (f) { return f.status !== 'отключена'; })[0] || rows[0];
    rows.forEach(function (f) {
      if (f === keepRow) tUpdateFamily_(f, { sheetId: mainId, link: main.getUrl(), status: 'активна' });
      else if (f.status !== 'отключена') tUpdateFamily_(f, { status: 'отключена' });
    });
    try { DriveApp.getFileById(mainId).moveTo(DriveApp.getFolderById(tFolders_().families)); } catch (e) {}
    report.push('Группа ' + chatId + ': основная таблица — ' + main.getName() + ' (' + counts[mainId] + ' записей), дописано записей: ' +
      addRows.length + ', слов словаря: ' + addWords.length + ', проверено таблиц: ' + ids.length);
  });
  tResetGlobalCache_();
  console.log(report.length ? report.join('\n') : 'Повторов не найдено: у каждой группы одна таблица');
  return report.join('\n');
}

/** Запуск вручную (редактор / меню): только владелец проекта. */
function mergeFamilyTables() { if (!ownerOnly_('mergeFamilyTables')) return; return mergeFamilyTables_(); }

/** «С возвращением!» — продолжить с историей или начать заново. */
function tReturnPrompt_(fam) {
  var n = 0, first = null;
  try {
    readStored_(SpreadsheetApp.openById(fam.sheetId).getSheetByName(SHEET_TX)).forEach(function (r) {
      if (r.type === 'Сверка') return; n++;
      if (r.date instanceof Date && (!first || r.date < first)) first = r.date;
    });
  } catch (e) {}
  send_(fam.chatId, L('return_prompt', { n: n, w: recWord_(n), since: first ? L('return_since', { date: Utilities.formatDate(first, CONFIG.TZ, 'dd.MM.yyyy') }) : '' }), null,
    { inline_keyboard: [[{ text: L('return_keep'), callback_data: 'o|keep' }, { text: L('return_fresh'), callback_data: 'o|fresh' }]] });
  tSetMenu_();
}

function tFreshStart_(chatId, from, mid) {
  var old = XK_CTX;
  try { DriveApp.getFileById(old.sheetId).moveTo(DriveApp.getFolderById(tFolders_().archive)); } catch (e) { console.error('fresh archive: ' + e); }
  tUpdateFamily_(old, { status: 'отключена' });
  // настройки старой книги не должны достаться новой (у семьи, подключённой до мультисемейности, приставки нет — её настройки не трогаем)
  if (old.prefix) {
    var sp = PropertiesService.getScriptProperties();
    Object.keys(sp.getProperties()).forEach(function (k) { if (k.indexOf(old.prefix) === 0) sp.deleteProperty(k); });
    P_CACHE_ = {};
  }
  if (mid) tg_('deleteMessage', { chat_id: chatId, message_id: mid });
  CacheService.getScriptCache().remove('A_FAMILIES');
  if (old.lang) PropertiesService.getScriptProperties().setProperty('ULANG_' + old.architectId, old.lang);
  XK_CTX = null;
  return tCreateFamily_({ id: Number(chatId), type: 'supergroup', title: old.label }, from);
}

function tReactivate_(chatId, from) {
  var old = [tFindDisabled_(chatId, from)].filter(Boolean);
  if (!old.length) return null;
  var best = old[0], bestN = -1;
  old.forEach(function (f) { var n = tTxCount_(f.sheetId); if (n > bestN) { bestN = n; best = f; } });
  try { DriveApp.getFileById(best.sheetId).moveTo(DriveApp.getFolderById(tFolders_().families)); } catch (e) { console.error('reactivate move: ' + e); }
  tUpdateFamily_(best, { status: 'активна' });
  CacheService.getScriptCache().remove('A_FAMILIES');
  return tFamilyByChat_(chatId);
}

function tTxCount_(sheetId) {
  try { var sh = SpreadsheetApp.openById(sheetId).getSheetByName(SHEET_TX); return sh ? Math.max(0, sh.getLastRow() - 1) : 0; } catch (e) { return -1; }
}

// ================================================================ файлы семей

/** Папки на Диске администратора: <ENV_DRIVE_FOLDER> / Семьи, Архив. */
function tFolders_() {
  var sp = PropertiesService.getScriptProperties(), saved = sp.getProperty('A_FOLDERS');
  if (saved) {
    var f0 = JSON.parse(saved);
    // окружению задали другое имя папки — переименовываем (файлы и ссылки не меняются)
    try { var r0 = DriveApp.getFolderById(f0.root); if (r0.getName() !== CONFIG.DRIVE_FOLDER) r0.setName(CONFIG.DRIVE_FOLDER); } catch (e) {}
    return f0;
  }
  var get = function (parent, name) { var it = parent.getFoldersByName(name); return it.hasNext() ? it.next() : parent.createFolder(name); };
  var root = get(DriveApp.getRootFolder(), CONFIG.DRIVE_FOLDER);
  var f = { root: root.getId(), families: get(root, 'Семьи').getId(), archive: get(root, 'Архив').getId() };
  sp.setProperty('A_FOLDERS', JSON.stringify(f));
  return f;
}

/** Кириллица → латиница, пробелы → дефисы, до 30 знаков. */
function tSlug_(s) {
  var map = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
    п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
    ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h' };
  var t = String(s || '').toLowerCase().split('').map(function (c) { return map[c] !== undefined ? map[c] : c; }).join('');
  t = t.replace(/[ʻʼ'`]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-+$/, '');
  return t || 'noname';
}

/** NZ_<тип>_<ID>_<дата>_<метка> */
function tFileName_(type, chatId, date, label) {
  return 'NZ_' + type + '_' + String(chatId).replace(/^-/, '') + '_' + Utilities.formatDate(date, CONFIG.TZ, 'yyyy-MM-dd') + '_' + tSlug_(label);
}

function tLabel_(chat, from) {
  if (chat.type !== 'private' && chat.title) return chat.title;
  if (from && from.username) return from.username;
  if (from) return [from.first_name, from.last_name].filter(Boolean).join(' ');
  return 'noname';
}

/**
 * Новая семья: таблица, запись в реестре, приветствие. Таблица берётся из запаса готовых (tPoolTake_: только переименовать,
 * 1–2 с), а если запас пуст — создаётся и настраивается с нуля (10–15 с). Запас пополняется в фоне (tJobsRun).
 */
function tCreateFamily_(chat, from) {
  if (!from || from.is_bot) return null;
  var type = chat.type === 'private' ? 'P' : 'G', now = new Date(), label = tLabel_(chat, from), name = tFileName_(type, chat.id, now, label);
  var id = '', ss = null, pid = tPoolTake_();
  if (pid) { try { DriveApp.getFileById(pid).setName(name); id = pid; } catch (e) { console.error('запас: таблица ' + pid + ' недоступна: ' + e); } }
  if (!id) {
    ss = SpreadsheetApp.create(name); id = ss.getId();
    DriveApp.getFileById(id).moveTo(DriveApp.getFolderById(tFolders_().families));
  }
  var url = 'https://docs.google.com/spreadsheets/d/' + id + '/edit';
  var users = {}; users[String(from.id)] = from.first_name || from.username || 'Архитектор';
  var prefix = 'F' + String(chat.id).replace(/^-/, '') + '|';
  var sh = tAdminSS_().getSheetByName('Семьи');
  var tgLang = from && from.language_code ? (String(from.language_code).indexOf('uz') === 0 ? 'uz' : (String(from.language_code).indexOf('en') === 0 ? 'en' : 'ru')) : 'ru';
  var defLang = PropertiesService.getScriptProperties().getProperty('ULANG_' + from.id) || tgLang;     // выбранный в личке язык важнее языка Telegram
  var paidTill = new Date(now.getTime() + 14 * 86400000);
  sh.appendRow([String(chat.id), type, label, id, url, String(from.id), users[String(from.id)], JSON.stringify(users),
    'no_shared', 'пробный', 'Семья', paidTill, now, now, prefix, '', defLang]);
  var fam = { chatId: String(chat.id), type: type, label: label, sheetId: id, architectId: String(from.id), architect: users[String(from.id)], users: users,
    model: 'no_shared', status: 'пробный', tariff: 'Семья', paidTill: paidTill, prefix: prefix, email: '', lang: defLang, row: sh.getLastRow() };
  var cache = CacheService.getScriptCache(), c = cache.get('A_FAMILIES');       // реестр в кэше дополняем новой строкой, а не перечитываем весь лист
  if (c) { try { var arr = JSON.parse(c); arr.push(JSON.parse(JSON.stringify(fam))); cache.put('A_FAMILIES', JSON.stringify(arr), 600); } catch (e) { cache.remove('A_FAMILIES'); } }
  tEnter_(fam);
  if (ss) { FAM_SS_ = ss; FAM_SS_ID_ = id; tInitFamilySheets_(ss); }   // таблица из запаса уже настроена
  tPoolSoon_();
  if (type === 'G') fn_('group', from.id, { chat: chat.id, type: 'G' });
  try { tOnboardStart_(fam, !!(chat && chat._botIsAdmin)); } catch (e) { console.error('onboard: ' + e); }
  try { if (typeof rfOnCreate_ === 'function') rfOnCreate_(fam, from); } catch (e) { console.error('приглашение/промокод: ' + e); }
  return fam;
}

/** Листы новой семьи (без вашего архива, без общего словаря — он в NZ_ADMIN). */
function tInitFamilySheets_(ss) {
  ss.setSpreadsheetTimeZone(CONFIG.TZ);
  var first = ss.getSheets()[0];
  var sh = ss.getSheetByName(SHEET_TX) || first.setName(SHEET_TX);
  sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold').setBackground('#e8eaed');
  sh.setFrozenRows(1);
  sh.getRange('A:A').setNumberFormat('dd.mm.yyyy hh:mm:ss'); sh.getRange('C:C').setNumberFormat('#,##0'); sh.getRange('G:G').setNumberFormat('0');
  sh.hideColumns(COL.key + 1);
  sh.setConditionalFormatRules([SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=$J2<>""').setBackground('#fff4c2')
    .setRanges([sh.getRange('A2:J')]).build()]);
  logSheet_();
  setupDictionary_();
  if (CONFIG.BUILD_ANALYTICS) { try { buildAnalytics_(ss); } catch (e) { console.error('analytics: ' + e); } }      // лист «Аналитика» нужен только владельцу таблицы; на создание семьи он тратит секунды
}

function tRenameFile_(fam, title) {
  try {
    var f = DriveApp.getFileById(fam.sheetId), name = f.getName(), m = name.match(/^(?:XK|NZ)_([GP]_\d+_\d{4}-\d{2}-\d{2})_/);
    if (m) f.setName('NZ_' + m[1] + '_' + tSlug_(title));
    tUpdateFamily_(fam, { label: title });
  } catch (e) { console.error('rename: ' + e); }
}

// ================================================================ приветствие и модель денег

function tAdminName_() { return 'NZ_ADMIN' + (CONFIG.ENV_NAME === 'test' ? ' test' : ''); }

/** Имя бота (@...) — для ссылок «Открыть бота» и «Добавить в группу». */
function tBotName_() {
  var sp = PropertiesService.getScriptProperties(), n = sp.getProperty('A_BOTNAME');
  if (n) return n;
  var me = tg_('getMe', {});
  if (me.ok) { sp.setProperty('A_BOTNAME', me.result.username); return me.result.username; }
  return '';
}

// ================================================================ знакомство: права → настройка → приветствие (всё в группе, кот прибирает)

/** Языки интерфейса и режимы денег. Тексты — в Dict.gs (L_STRINGS). */
var T_LANGS = [['ru', 'Русский'], ['uz', 'Oʻzbekcha'], ['en', 'English']];
var T_MODEL_KEYS = ['one_pot', 'pot_cards', 'no_shared', 'split'];
/** Служебные сообщения Telegram (закрепили, сменили название, добавили участника…): это не человек, отвечать на них не нужно. */
var T_SERVICE_KEYS = ['pinned_message', 'new_chat_members', 'left_chat_member', 'new_chat_title', 'new_chat_photo', 'delete_chat_photo',
  'group_chat_created', 'supergroup_chat_created', 'channel_chat_created', 'message_auto_delete_timer_changed', 'migrate_to_chat_id',
  'migrate_from_chat_id', 'video_chat_started', 'video_chat_ended', 'video_chat_scheduled', 'video_chat_participants_invited',
  'forum_topic_created', 'forum_topic_closed', 'forum_topic_reopened', 'write_access_allowed', 'users_shared', 'chat_shared', 'boost_added'];

// ================================================================ знакомство: права → настройка → приветствие (всё в группе, кот прибирает)

var T_GREETING = '🐾 Привет! Беру финансы под свой пушистый контроль.\nПиши траты как удобно — я аккуратно разложу всё по полочкам.\nКакую сумму запишем первой?';
var T_ASK_ADMIN = '🐾 Привет! Чтобы навести порядок, мне нужны права администратора: удалять сообщения и закреплять карточку дня.\n\n' +
  'Как только выдадите — начнём настройку. Траты можно писать уже сейчас.';
var T_ADMIN_HOWTO = 'Название группы → «Участники» → бот → «Назначить администратором». Оставьте два права: «Удаление сообщений» и «Закрепление».';
var T_MODEL_TEXT = '⚙️ <b>Настройка, шаг 1 из 2.</b> Как устроены деньги в семье?\n\n' +
  '🏦 <b>Один общий счёт</b> — все траты с него, покажу остаток\n' +
  '🏦👛 <b>Общий счёт + свои карты</b> — общее здесь, личное в личке\n' +
  '👛 <b>Без общего счёта</b> — покажу, сколько пришло и ушло\n' +
  '🤝 <b>Делим траты</b> — кто кому сколько должен';
var T_DIGEST_TEXT = '⚙️ <b>Шаг 2 из 2.</b> Куда присылать вечернюю сводку и вопросы по разметке?';
var T_MODEL_BTN = [['one_pot', '🏦 Один общий счёт'], ['pot_cards', '🏦👛 Общий + свои карты'], ['no_shared', '👛 Без общего счёта'],
  ['split', '🤝 Делим траты'], ['unknown', '🤷 Решу потом']];

function tBotId_() { return String(CONFIG.BOT_TOKEN || '').split(':')[0]; }

/** Состояние знакомства: lang — ждём выбор языка, ask — просили права, done — всё. Старое «wiz» считаем законченным. */
function tOnb_() { var v = P_().getProperty('ONB') || ''; return v === 'wiz' ? 'done' : v; }

/** Бот — администратор группы? */
function tIsBotAdmin_(chatId) {
  var cm = tg_('getChatMember', { chat_id: chatId, user_id: Number(tBotId_()) });
  return !!(cm && cm.ok && cm.result && cm.result.status === 'administrator');
}

/** Может ли человек настраивать семью: тот, кто добавил бота, или администратор группы. */
function tCanSetup_(userId, chatId) {
  if (!XK_CTX) return false;
  if (String(userId) === String(XK_CTX.architectId)) return true;
  if (XK_CTX.type === 'P') return String(userId) === String(XK_CTX.chatId);
  var cm = tg_('getChatMember', { chat_id: chatId, user_id: Number(userId) });
  return !!(cm && cm.ok && cm.result && /^(creator|administrator)$/.test(cm.result.status));
}

/** Системные сообщения, которые кот уберёт по окончании настройки. */
function tTrash_(id) { if (!id) return; var p = P_(), cur = p.getProperty('ONB_TRASH'); p.setProperty('ONB_TRASH', (cur ? cur + ',' : '') + id); }
function tCleanup_(chatId) {
  var p = P_(), ids = String(p.getProperty('ONB_TRASH') || '').split(',').filter(String);
  ids.forEach(function (id) { tg_('deleteMessage', { chat_id: chatId, message_id: Number(id) }); });
  p.deleteProperty('ONB_TRASH');
}

/** Новая семья: сначала язык (если человек не выбирал его раньше в личке), потом приветствие и необязательная просьба о правах. */
function tOnboardStart_(fam, isAdmin) {
  P_().setProperty('NEWBIE_START', String(Date.now()));                  // отсчёт «тихого старта»: вопросов о незнакомых словах пока нет
  if (fam.type === 'P') { P_().setProperty('ONB', 'done'); return; }
  P_().setProperty('BAL_ASK', '1');                                    // вопрос «показывать остаток?» — один раз, при первом приходе
  var pre = PropertiesService.getScriptProperties().getProperty('ULANG_' + fam.architectId);
  // язык в группе спрашиваем всегда, первым делом (даже если в личке он уже выбран): сначала язык, потом всё остальное
  P_().setProperty('ONB', 'lang');
  var r = send_(fam.chatId, L('lang_pick'), null, tLangKb_('o|lang|'));
  if (r && r.ok && r.result) P_().setProperty('ONB_WIZ', String(r.result.message_id));
}

/** Права выданы — убираем просьбу. Приветствие уже было, больше ничего не нужно. */
function tOnboardAdminGranted_(chatId) {
  if (tOnb_() !== 'ask') return false;
  tOnboardDone_(chatId);
  return true;
}

function tOnboardDone_(chatId) { tCleanup_(chatId); P_().setProperty('ONB', 'done'); }

/** Три кнопки выбора языка; prefix — 'o|lang|' (группа) или 's|lang|' (личка). */
function tLangKb_(prefix) {
  return { inline_keyboard: [T_LANGS.map(function (l) { return { text: l[1], callback_data: prefix + l[0] }; })] };
}

/** Язык выбран: запоминаем за семьёй, одно короткое приветствие и (если нет прав) мягкая просьба — с кнопкой «Позже». */
function tOnboardLangPicked_(chatId, mid, lang) {
  XK_LANG_FORCE = lang;
  P_().setProperty('FAMILY_LANG', lang);
  if (XK_CTX) tUpdateFamily_(XK_CTX, { lang: lang });
  tSetMenu_(lang);
  if (mid) tg_('deleteMessage', { chat_id: chatId, message_id: mid });
  P_().deleteProperty('ONB_WIZ');
  tGreeting_(chatId);
  if (tIsBotAdmin_(chatId)) { tOnboardDone_(chatId); return; }
  P_().setProperty('ONB', 'ask');
  P_().setProperty('ASK_ADMIN_LATER', '1');                         // просьбу о правах пришлём после первой записи, а не вместе с приветствием
}

/** Мягкая просьба о правах администратора: один раз, сразу после первой записи семьи. */
function tAskAdminLater_(chatId) {
  if (!XK_CTX || XK_CTX.type !== 'G' || !P_().getProperty('ASK_ADMIN_LATER') || tOnb_() !== 'ask') return;
  P_().deleteProperty('ASK_ADMIN_LATER');
  if (tIsBotAdmin_(chatId)) { tOnboardDone_(chatId); return; }
  var r = send_(chatId, L('ask_admin'), null, { inline_keyboard: [[
    { text: L('btn_howto'), callback_data: 'o|howto' }, { text: L('btn_later'), callback_data: 'o|later' }]] });
  if (r && r.ok && r.result) tTrash_(r.result.message_id);
}

/** Настройки (/nastroyki): одно сообщение, меняется на месте; после выбора — исчезает. */
function tSettings_(chatId, screen, mid) {
  var text, kb, back = [{ text: L('btn_back'), callback_data: 'o|menu' }];
  if (screen === 'lang') {
    text = L('lang_title'); kb = tLangKb_('o|lang|').inline_keyboard.concat([back]);
  } else if (screen === 'money') {
    text = L('money_title');
    kb = T_MODEL_KEYS.map(function (k) { return [{ text: L('m_' + k), callback_data: 'o|m|' + k }]; }).concat([back]);
  } else {
    var group = XK_CTX && XK_CTX.type === 'G';
    text = L('settings_title');
    kb = [[{ text: L('set_lang'), callback_data: 'o|set|lang' }]];
    kb.push([{ text: L('set_money'), callback_data: 'o|set|money' }]);
    if (group && !tIsBotAdmin_(chatId)) kb.push([{ text: L('set_rights'), callback_data: 'o|howto' }]);
    if (group) kb.push([{ text: L('newbook_btn'), callback_data: 'o|newbook' }]);
    kb.push([{ text: L('btn_close'), callback_data: 'o|close' }]);
  }
  var p = { chat_id: chatId, text: text, parse_mode: 'HTML', reply_markup: { inline_keyboard: kb } };
  if (mid) { p.message_id = mid; tg_('editMessageText', p); return; }
  var r = tg_('sendMessage', p);
  if (r && r.ok && r.result) P_().setProperty('ONB_WIZ', String(r.result.message_id));
}

/** Вопрос «показывать остаток на счёте?» — один раз, когда в новой семье впервые записан приход. */
function tAskBalance_(chatId, rows) {
  if (!XK_CTX || XK_CTX.type !== 'G') return;
  var props = P_();
  if (props.getProperty('BAL_ASK') !== '1' || props.getProperty('BAL_ASKED') || CONFIG.MONEY_MODEL !== 'no_shared') return;
  var inc = (rows || []).filter(function (r) { return r.type === 'Доход'; });
  if (!inc.length) return;
  props.setProperty('BAL_ASKED', '1');
  send_(chatId, L('bal_ask', { sum: money_(inc.reduce(function (s, r) { return s + r.amount; }, 0)) }), null,
    { inline_keyboard: [[{ text: L('bal_yes'), callback_data: 'o|bal|y' }, { text: L('bal_no'), callback_data: 'o|bal|n' }]] });
}

/** Короткое приветствие: три строки, одна подсказка; «Что я умею» и связь с администратором — кнопками. */
function tGreeting_(chatId, mid) {
  var personal = XK_CTX && XK_CTX.type === 'P';
  var p = { chat_id: chatId, text: L(personal ? 'greet_private' : 'greet_group'), parse_mode: 'HTML',
    reply_markup: personal ? tPrivateKb_() : { inline_keyboard: [[{ text: L('btn_more'), callback_data: 'o|more' }, { text: L('btn_questions'), callback_data: 'o|q' }]] } };
  if (mid) { p.message_id = mid; return tg_('editMessageText', p); }
  if (personal) return tWelcomeSend_(chatId, p.text, p.reply_markup);             // в личке всегда одно приветствие: прежнее заменяется, а не копится
  return tg_('sendMessage', p);
}

/** /nastroyki — меню настроек. */
function tSettingsCommand_(msg) {
  var chatId = String(msg.chat.id);
  if (!XK_CTX) return 'настройки: нет семьи';
  if (!tCanSetup_(msg.from && msg.from.id, chatId)) {
    send_(chatId, L('no_rights', { name: esc_(XK_CTX.architect || L('treasurer')) }) + '.', msg.message_id);
    return 'настройки: нет прав';
  }
  tSettings_(chatId, 'menu');
  return 'настройки: меню';
}

/** Меню «/» для этого чата — на языке бота (Telegram сам показывает меню по языку приложения человека). */
function tSetMenu_(lang) {
  if (!XK_CTX) return;
  var cid = Number(XK_CTX.chatId), lg = lang || fLang_();
  try {
    if (XK_CTX.type === 'P') { tg_('setMyCommands', { commands: menu_('private', lg), scope: { type: 'chat', chat_id: cid } }); return; }
    tg_('setMyCommands', { commands: menu_('group', lg), scope: { type: 'chat', chat_id: cid } });
    tg_('setMyCommands', { commands: menu_('admins', lg), scope: { type: 'chat_administrators', chat_id: cid } });
  } catch (e) { console.error('menu: ' + e); }
}

/** /start у человека, который уже вёл личный учёт: «Продолжить» или «Начать сначала». */
function tReturnGate_(chatId) {
  var n = 0, first = null;
  try {
    readStored_(txSheet_()).forEach(function (r) {
      if (r.type === 'Сверка') return; n++;
      if (r.date instanceof Date && (!first || r.date < first)) first = r.date;
    });
  } catch (e) {}
  if (!n) { tGreeting_(chatId); return; }                  // записей ещё нет — обычное короткое приветствие
  tWelcomeSend_(chatId, L('ret_text', { n: n, w: recWord_(n), since: first ? L('return_since', { date: Utilities.formatDate(first, CONFIG.TZ, 'dd.MM.yyyy') }) : '' }),
    { inline_keyboard: [[{ text: L('return_keep'), callback_data: 'o|pkeep' }, { text: L('return_fresh'), callback_data: 'o|pfresh' }]] });
}

/**
 * «Начать сначала» в личке: личная таблица уходит в «Архив» (не удаляется), язык и настройки сбрасываются,
 * знакомство начинается с выбора языка, как у нового человека. Семейная группа и её история не затрагиваются.
 */
function tFreshPersonal_(chatId, from, mid) {
  var old = XK_CTX, sp = PropertiesService.getScriptProperties(), uid = String(from.id);
  try { DriveApp.getFileById(old.sheetId).moveTo(DriveApp.getFolderById(tFolders_().archive)); } catch (e) { console.error('fresh personal archive: ' + e); }
  tUpdateFamily_(old, { status: 'отключена' });
  if (old.prefix) Object.keys(sp.getProperties()).forEach(function (k) { if (k.indexOf(old.prefix) === 0) sp.deleteProperty(k); });
    P_CACHE_ = {};
  var wm = sp.getProperty('WELCOME_MID_' + uid); if (wm) tg_('deleteMessage', { chat_id: chatId, message_id: Number(wm) });
  sp.deleteProperty('ULANG_' + uid); sp.deleteProperty('WELCOME_MID_' + uid); sp.setProperty('FRESH_' + uid, String(Date.now()));
  if (mid) tg_('deleteMessage', { chat_id: chatId, message_id: mid });
  CacheService.getScriptCache().remove('A_FAMILIES');
  XK_CTX = null; XK_LANG_FORCE = '';
  tg_('deleteMyCommands', { scope: { type: 'chat', chat_id: Number(chatId) } });          // меню снова по языку приложения
  return tWelcomePrivate_(chatId);
}

/**
 * Каждую ночь: группа жива? Если Telegram два дня подряд отвечает «чат не найден / бота исключили / бот не участник»,
 * семья отключается (таблица — в «Архив»), казначею — одно сообщение, сводки и отчёты прекращаются.
 * Сбой связи за «мёртвую группу» не считается. @return false, если семья отключена.
 */
function tCheckGroupAlive_() {
  if (!XK_CTX || XK_CTX.type !== 'G') return true;
  var props = P_(), today = Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyyMMdd');
  if (props.getProperty('DEAD_DAY') === today) return true;                   // сегодня уже проверяли
  var r; try { r = tg_('getChat', { chat_id: XK_CTX.chatId }); } catch (e) { return true; }
  props.setProperty('DEAD_DAY', today);
  if (r && r.ok) { props.deleteProperty('DEAD_N'); return true; }
  if (!r || !/chat not found|kicked|not a member|was deleted|deactivated/i.test(String(r.description || ''))) return true;
  var n = Number(props.getProperty('DEAD_N') || 0) + 1; props.setProperty('DEAD_N', String(n));
  if (n < 2) return true;
  var fam = XK_CTX;
  try { DriveApp.getFileById(fam.sheetId).moveTo(DriveApp.getFolderById(tFolders_().archive)); } catch (e) { console.error('dead group archive: ' + e); }
  tUpdateFamily_(fam, { status: 'отключена' });
  try { send_(String(fam.architectId), L('dead_group', { title: esc_(fam.label) })); } catch (e) {}
  return false;
}

function tPrivateKb_() {
  var bot = tBotName_(), kb = [[{ text: L('btn_here'), callback_data: 's|p' }]];
  if (bot) kb.push([{ text: L('btn_group'), url: 'https://t.me/' + bot + '?startgroup=nz&admin=delete_messages+pin_messages' }]);
  kb.push([{ text: L('btn_questions'), callback_data: 's|q' }]);
  return { inline_keyboard: kb };
}

/** Новичок видит ровно одно приветствие: прежнее удаляется, приходит свежее. */
function tWelcomeSend_(chatId, text, kb) {
  var sp = PropertiesService.getScriptProperties(), key = 'WELCOME_MID_' + chatId, old = sp.getProperty(key);
  if (old) tg_('deleteMessage', { chat_id: chatId, message_id: Number(old) });
  var r = send_(String(chatId), text, null, kb);
  if (r && r.ok && r.result) sp.setProperty(key, String(r.result.message_id));
  return r;
}

/** После первого сообщения человека технический призыв («пишите расходы…») убираем — после ответа, вне очереди. */
function tCtaDrop_(chatId) {
  var sp = PropertiesService.getScriptProperties(), key = 'CTA_MID_' + chatId, mid = sp.getProperty(key);
  if (!mid) return;
  sp.deleteProperty(key);
  fn_('msg1', chatId, { chat: chatId, type: 'P' });
  T_POST_.push(function () { try { tg_('deleteMessage', { chat_id: chatId, message_id: Number(mid) }); } catch (e) {} });
}

/**
 * Второй /start подряд (двойное нажатие, повторная доставка, нетерпеливый повтор) не должен рождать второе приветствие:
 * в течение 20 секунд повторный /start только убирается из чата. @return {boolean} true — это повтор, больше ничего не делаем
 */
function tDupStart_(update) {
  var m = update && update.message;
  if (!m || !m.chat || m.chat.type !== 'private' || !m.from || m.from.is_bot || !/^\/start(@\w+)?\s*$/.test(String(m.text || ''))) return false;
  var cache = CacheService.getScriptCache(), k = 'START_' + m.from.id;
  if (cache.get(k)) { tDropStart_(m.chat.id, m); return true; }
  cache.put(k, '1', 20);
  return false;
}

/** В чате должно быть одно приветствие: если нажали кнопку на устаревшем (уже заменённом), текущее тоже убираем. */
function tWelcomeClear_(chatId, exceptMid) {
  var sp = PropertiesService.getScriptProperties(), key = 'WELCOME_MID_' + chatId, cur = sp.getProperty(key);
  if (cur && String(cur) !== String(exceptMid)) { try { tg_('deleteMessage', { chat_id: chatId, message_id: Number(cur) }); } catch (e) {} }
  sp.deleteProperty(key);
}

/** Команду /start в личке после ответа убираем: в чате остаётся одно сообщение бота, без «/start» и дублей. */
function tDropStart_(chatId, msg) {
  if (!msg || !msg.message_id || !/^\/start(@\w+)?\s*$/.test(String(msg.text || ''))) return;
  try { tg_('deleteMessage', { chat_id: chatId, message_id: msg.message_id }); } catch (e) {}
}

/** Личка, первое знакомство: сначала язык, потом короткое приветствие с тремя кнопками. */
function tWelcomePrivate_(chatId, from, msg) {
  var lang = PropertiesService.getScriptProperties().getProperty('ULANG_' + chatId);
  tPrecreate_(from);                                              // таблица начинает создаваться сразу, пока человек выбирает язык и пишет трату
  if (from) fn_('start', from.id, { chat: chatId, type: 'P', lang: lang || '' });
  if (!lang) { tWelcomeSend_(chatId, L('lang_pick'), tLangKb_('s|lang|')); tDropStart_(chatId, msg); return 'личка: выбор языка'; }
  XK_LANG_FORCE = lang;
  tWelcomeSend_(chatId, L('greet_private'), tPrivateKb_());
  tDropStart_(chatId, msg);
  return 'личка: приветствие';
}

/** Кнопки после выбора языка: только то, что нужно сразу. Меню «Что я умею» убрано из первого пути. */
function tPrivateReadyKb_() {
  var bot = tBotName_(), kb = [];
  if (bot) kb.push([{ text: L('btn_group'), url: 'https://t.me/' + bot + '?startgroup=nz&admin=delete_messages+pin_messages' }]);
  kb.push([{ text: L('btn_questions'), callback_data: 's|q' }]);
  return { inline_keyboard: kb };
}

// ---------------------------------------------------------------- личная таблица создаётся при /start, а не при нажатии кнопки

var T_POST_ = [];                // работа после ответа человеку и после освобождения очереди (см. doPost → tRunPost_)

/**
 * Личная таблица новичка готовится, пока он выбирает язык. Есть готовая в запасе — привязываем сразу после ответа
 * (1–3 с, человек их не ждёт). Запас пуст — фоновая задача (tJobsRun, разовый триггер): кнопки отвечают сразу,
 * а траты, написанные до готовности таблицы, бот принимает (✍) и записывает, как только она появится (tWaitPrecreate_).
 */
function tPrecreate_(from) {
  if (!from || from.is_bot || !from.id) return;
  var cache = CacheService.getScriptCache(), k = 'PRECREATE_' + from.id;
  if (cache.get(k) || tFamilyByChat_(String(from.id))) return;                       // уже создаётся или уже есть
  var who = { id: from.id, first_name: from.first_name || '', last_name: from.last_name || '', username: from.username || '', language_code: from.language_code || '' };
  if (tPoolIds_().length) { cache.put(k, 'now', 900); T_POST_.push(function () { tMakePersonal_(who); }); }
  else { cache.put(k, 'job', 900); tJobAdd_(who); }
}

/** Создать личный учёт (если его ещё нет) и записать траты, пришедшие до готовности таблицы. Берёт общую очередь сам. */
function tMakePersonal_(from) {
  var cache = CacheService.getScriptCache(), k = 'PRECREATE_' + from.id, lock = LockService.getScriptLock();
  try { lock.waitLock(30000); } catch (e) { console.error('precreate: очередь занята, переношу в фон'); cache.put(k, 'job', 900); tJobAdd_(from); return; }
  try {
    if (!tFamilyByChat_(String(from.id))) {
      var chosen = PropertiesService.getScriptProperties().getProperty('ULANG_' + from.id);
      XK_LANG_FORCE = chosen || '';
      tCreateFamily_({ id: from.id, type: 'private', first_name: from.first_name }, from);
      PropertiesService.getScriptProperties().deleteProperty('FRESH_' + from.id);
      tSetMenu_();
      tWarmFamily_();
    }
    cache.remove(k);                                                       // дальше новые сообщения идут обычным путём
    tReplayPending_(from.id);
  } catch (e) {
    console.error('precreate: ' + e);
    if (!T_IN_JOB_) { cache.put(k, 'job', 900); tJobAdd_(from); }          // не получилось сразу — повторит фоновая задача (отложенные траты не теряются)
    else cache.remove(k);
  }
  finally { lock.releaseLock(); }
}

/**
 * «Разбудить» новую таблицу, пока человек выбирает язык: первое открытие файла и чтение его словаря у Google медленные
 * (первая трата ждала их ~4 с). После этого первая запись идёт так же быстро, как следующие.
 */
function tWarmFamily_() {
  try {
    var sh = txSheet_();
    readStored_(sh);
    if (typeof xdReady_ === 'function' && xdReady_()) { if (typeof xdFamRules_ === 'function') xdFamRules_(); if (typeof xdQuestions_ === 'function') xdQuestions_(); }
  } catch (e) { console.error('прогрев таблицы: ' + e); }
}

/** Траты, которые человек написал, пока его таблица готовилась: записываются по порядку, как обычные сообщения. */
function tReplayPending_(uid) {
  var sp = PropertiesService.getScriptProperties(), key = 'PEND_' + uid, raw = sp.getProperty(key);
  if (!raw) return 0;
  sp.deleteProperty(key);
  var list = []; try { list = JSON.parse(raw); } catch (e) { return 0; }
  list.forEach(function (u) {
    try {
      var routed = tRoute_(u), result = routed !== null ? routed : (handleUpdate_(u) || '');
      try { logEvent_(u, result); } catch (e) {}
      usEvent_(u, result);
      console.log('отложенное сообщение записано: ' + result);
    } catch (e) { console.error('отложенное сообщение: ' + e); }
  });
  return list.length;
}

// ---------------------------------------------------------------- запас готовых таблиц и фоновая работа

var T_POOL_SIZE = 5;            // сколько готовых пустых таблиц держать в запасе
var T_POOL_PREFIX = 'POOL|';    // приставка настроек на время подготовки таблицы (семьи ещё нет)

function tPoolIds_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('A_POOL') || '[]'); } catch (e) { return []; } }
function tPoolSave_(ids) { PropertiesService.getScriptProperties().setProperty('A_POOL', JSON.stringify(ids)); }

/** Взять готовую таблицу из запаса (вызывать под общей очередью). Пусто — ''. */
function tPoolTake_() {
  if (!tMulti_()) return '';
  var ids = tPoolIds_(), id = ids.shift() || '';
  if (id) tPoolSave_(ids);
  return id;
}

/** Одна запасная таблица: создана, лежит в «Семьи», листы, словарь и оформление уже настроены. */
function tPoolMakeOne_() {
  var ss = SpreadsheetApp.create('NZ_резерв_' + Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy-MM-dd_HHmmss')), id = ss.getId();
  DriveApp.getFileById(id).moveTo(DriveApp.getFolderById(tFolders_().families));
  var saveCtx = XK_CTX;
  XK_CTX = { chatId: '', type: 'P', label: 'резерв', sheetId: id, prefix: T_POOL_PREFIX, users: {} };
  FAM_SS_ = ss; FAM_SS_ID_ = id; XD_CACHE = null;
  try { tInitFamilySheets_(ss); SpreadsheetApp.flush(); }
  finally { XK_CTX = saveCtx; FAM_SS_ = null; FAM_SS_ID_ = ''; XD_CACHE = null; }
  return id;
}

/** Довести запас до T_POOL_SIZE (не дольше budgetMs). Общую очередь не занимает: таблицы ещё ничьи. */
function tPoolFill_(budgetMs) {
  if (!tMulti_()) return 0;
  var cache = CacheService.getScriptCache();
  if (cache.get('A_POOL_FILLING')) return 0;                               // уже пополняется в другом запуске
  cache.put('A_POOL_FILLING', '1', 360);
  var t0 = Date.now(), made = 0;
  try {
    while (tPoolIds_().length < T_POOL_SIZE && Date.now() - t0 < budgetMs) {
      var id = tPoolMakeOne_(), ids = tPoolIds_();
      ids.push(id); tPoolSave_(ids); made++;
    }
  } catch (e) { console.error('запас таблиц: ' + e); }
  finally { cache.remove('A_POOL_FILLING'); }
  if (tPoolIds_().length < T_POOL_SIZE) tJobSchedule_();                   // не успели — продолжим следующим запуском
  return made;
}

/** Запас неполный — запланировать пополнение в фоне (из самой фоновой задачи не нужно: она пополнит запас в конце). */
var T_IN_JOB_ = false;
function tPoolSoon_() { try { if (!T_IN_JOB_ && tMulti_() && tPoolIds_().length < T_POOL_SIZE) tJobSchedule_(); } catch (e) { console.error('запас: ' + e); } }

/** Новичок в очередь фоновой задачи «создать учёт». */
function tJobAdd_(from) {
  var sp = PropertiesService.getScriptProperties(), jobs = {};
  try { jobs = JSON.parse(sp.getProperty('A_JOBS') || '{}'); } catch (e) {}
  jobs[String(from.id)] = from;
  sp.setProperty('A_JOBS', JSON.stringify(jobs));
  tJobSchedule_();
}

/** Разовый триггер tJobsRun через секунду; второй не ставим, пока первый не отработал (не больше одного в 5 минут). */
function tJobSchedule_() {
  var sp = PropertiesService.getScriptProperties(), at = Number(sp.getProperty('A_JOB_AT') || 0);
  if (Date.now() - at < 5 * 60000) return;
  sp.setProperty('A_JOB_AT', String(Date.now()));
  ScriptApp.newTrigger('tJobsRun').timeBased().after(1000).create();
}

/** Фоновая работа (разовый триггер): создать учёт новичкам из очереди, затем пополнить запас таблиц. */
function tJobsRun__() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'tJobsRun') ScriptApp.deleteTrigger(t); });
  var sp = PropertiesService.getScriptProperties();
  sp.deleteProperty('A_JOB_AT');
  var jobs = {};
  try { jobs = JSON.parse(sp.getProperty('A_JOBS') || '{}'); } catch (e) {}
  sp.deleteProperty('A_JOBS');
  T_IN_JOB_ = true;
  Object.keys(jobs).forEach(function (id) { try { tMakePersonal_(jobs[id]); } catch (e) { console.error('фон: учёт ' + id + ': ' + e); } });
  XK_CTX = null; T_IN_JOB_ = false;
  tPoolFill_(4 * 60000);
}

/** Запуск вручную (редактор): сразу наполнить запас готовых таблиц. */
function poolFill() { if (!ownerOnly_('poolFill')) return; var n = tPoolFill_(5 * 60000); console.log('Запас таблиц: сделано ' + n + ', всего ' + tPoolIds_().length + ' из ' + T_POOL_SIZE); }

/** Выполнить отложенную работу (вызывается из doPost после освобождения общей очереди). */
function tRunPost_() {
  var jobs = T_POST_; T_POST_ = [];
  jobs.forEach(function (fn) { try { fn(); } catch (e) { console.error('post: ' + e); } });
}

/**
 * Человек из личного чата написал трату, пока его таблица ещё готовится: не ждём её. Сообщение откладываем (PEND_<id>),
 * сразу ставим ✍, а запишется оно, как только таблица будет готова (tMakePersonal_ → tReplayPending_).
 * @return {boolean} true — сообщение отложено, дальше в doPost его не обрабатываем
 */
function tWaitPrecreate_(update) {
  var m = update.message;          // только когда человек ПИШЕТ: кнопкам языка, приветствия и «Вопросы» таблица не нужна
  if (!tMulti_() || !m || !m.chat || m.chat.type !== 'private' || !m.from || m.from.is_bot || !m.from.id) return false;
  var text = String(m.text || m.caption || '');
  if (!text || text.charAt(0) === '/') return false;                      // команды и не текст — обычным путём
  var id = String(m.from.id), state = CacheService.getScriptCache().get('PRECREATE_' + id);
  if (!state || tFamilyByChat_(id)) return false;                         // таблица не готовится или уже есть
  var sp = PropertiesService.getScriptProperties(), key = 'PEND_' + id, list = [];
  try { list = JSON.parse(sp.getProperty(key) || '[]'); } catch (e) {}
  list.push({ update_id: update.update_id, message: m });
  var body = JSON.stringify(list);
  if (list.length > 20 || Utilities.newBlob(body).getBytes().length > 8500) return false;   // не влезает в хранилище — обычным путём
  sp.setProperty(key, body);
  try { tg_('setMessageReaction', { chat_id: m.chat.id, message_id: m.message_id, reaction: [{ type: 'emoji', emoji: '✍' }] }); } catch (e) {}
  if (state === 'job') tJobSchedule_();                                   // на случай, если фоновая задача не запустилась
  console.log('сообщение отложено до готовности таблицы: ' + id);
  return true;
}

/** Кнопки старта в личке: выбор языка и «Вести траты здесь» (личный учёт). */
function tStartCallback_(cq, p, answer) {
  if (p[1] === 'q') { answer(L('questions_hint'), true); return 'личка: вопросы'; }
  var from = cq.from, chatId = String(cq.message.chat.id), mid = cq.message.message_id;
  var sp = PropertiesService.getScriptProperties(), chosen = sp.getProperty('ULANG_' + from.id);
  if (p[1] === 'lang') {
    sp.setProperty('ULANG_' + from.id, p[2]); XK_LANG_FORCE = p[2]; answer();
    tg_('editMessageText', { chat_id: chatId, message_id: mid, text: L('greet_private'), parse_mode: 'HTML', reply_markup: tPrivateKb_() });
    tWelcomeClear_(chatId, mid); sp.setProperty('WELCOME_MID_' + chatId, String(mid));        // одно приветствие: другие окна убираем, это становится текущим
    tg_('setMyCommands', { commands: menu_('private', p[2]), scope: { type: 'chat', chat_id: Number(chatId) } });   // меню «/» — на выбранном языке (после ответа человеку)
    tPrecreate_(from);                                            // старое окно выбора языка или сбой раньше — таблицу всё равно готовим
    fn_('lang', from.id, { chat: chatId, type: 'P', lang: p[2], note: p[2] });
    return 'язык (личка): ' + p[2];
  }
  if (chosen) XK_LANG_FORCE = chosen;
  answer('✅');                                                       // нажатие подтверждаем сразу: таблица уже создаётся (с /start), ждать её не нужно
  fn_('here', from.id, { chat: chatId, type: 'P' });
  sp.deleteProperty('FRESH_' + from.id);
  if (!tFamilyByChat_(String(from.id))) tPrecreate_(from);            // на случай старого окна или сбоя: создание — после ответа
  else if (XK_CTX) tSetMenu_();
  var oldCta = sp.getProperty('CTA_MID_' + chatId);
  var lsn = null;
  if (typeof lsnTry_ === 'function') { try { lsn = lsnTry_(chatId, from, chosen || fLang_()); } catch (e) { console.error('lesson: ' + e); } }
  var cta = lsn || send_(chatId, L('cta_first'));                     // сначала появляется урок-виджет или призыв к действию…
  if (cta && cta.ok && cta.result) {
    if (!lsn) sp.setProperty('CTA_MID_' + chatId, String(cta.result.message_id));      // урок не удаляется после первого сообщения: он превращается в «Готово!»
    tg_('deleteMessage', { chat_id: chatId, message_id: mid });       // …и только потом исчезает сообщение с кнопками: чат ни на миг не остаётся пустым
    tWelcomeClear_(chatId, mid);                                      // текущее приветствие тоже, если нажали на устаревшее
    if (oldCta && String(oldCta) !== String(cta.result.message_id)) { try { tg_('deleteMessage', { chat_id: chatId, message_id: Number(oldCta) }); } catch (e) {} }        // призыв всегда один
  }                                                                   // не удалось отправить призыв — приветствие остаётся, кнопку можно нажать ещё раз
  return 'старт: личный учёт';
}

/** Через сутки права так и не выданы — одно мягкое напоминание (уберётся вместе с остальным). */
function tStepsReminder_() {
  if (!XK_CTX || XK_CTX.type !== 'G' || P_().getProperty('STEPS_REMINDED') || tOnb_() !== 'ask') return;
  var fam = tFamilies_().filter(function (f) { return f.chatId === XK_CTX.chatId; })[0];
  if (!fam) return;
  var created = tAdminSS_().getSheetByName('Семьи').getRange(fam.row, 13).getValue();
  if (!(created instanceof Date) || Date.now() - created.getTime() < 86400000) return;
  P_().setProperty('STEPS_REMINDED', '1');
  if (tIsBotAdmin_(fam.chatId)) { tOnboardAdminGranted_(fam.chatId); return; }
  var r = send_(fam.chatId, L('ask_remind'), null, { inline_keyboard: [[
    { text: L('btn_howto'), callback_data: 'o|howto' }, { text: L('btn_later'), callback_data: 'o|later' }]] });
  if (r && r.ok && r.result) tTrash_(r.result.message_id);
}

/** Бот не может обслужить группу — не молчим: короткий ответ в группе и тревога администратору (один раз на группу). */
function tGuard_(chat, reason) {
  var sp = PropertiesService.getScriptProperties(), key = 'A_GUARD_' + String(chat.id).replace(/^-/, '');
  if (sp.getProperty(key)) return 'не обслуживаю: ' + reason;
  sp.setProperty(key, '1');
  send_(String(chat.id), L('guard_msg'));
  send_(String(CONFIG.ADMIN_ID), '🚨 Меня добавили в группу «' + esc_(chat.title || chat.id) + '» (' + chat.id + '), но я не могу её обслужить: ' + esc_(reason));
  return 'не обслуживаю: ' + reason;
}

/** Переименовать уже созданные файлы под бренд: NZ_ADMIN → NZ_ADMIN, XK_G_… → NZ_G_… Запустить один раз. */
function renameToNulZabot_() {
  if (!tMulti_()) { console.log('Мультисемейный режим не включён — переименовывать нечего'); return; }
  var n = 0;
  try { tFolders_(); } catch (e) { console.error('папка: ' + e); }   // папка → название из ENV_DRIVE_FOLDER
  try { var a = DriveApp.getFileById(tAdminId_()); if (a.getName() !== tAdminName_()) { a.setName(tAdminName_()); n++; } } catch (e) { console.error('admin: ' + e); }
  tFamilies_().forEach(function (f) {
    try { var file = DriveApp.getFileById(f.sheetId), nm = file.getName(); if (/^XK_/.test(nm)) { file.setName(nm.replace(/^XK_/, 'NZ_')); n++; } } catch (e) {}
  });
  console.log('Переименовано файлов: ' + n + ' · папка бота: «' + CONFIG.DRIVE_FOLDER + '»');
}

/** Запуск вручную (редактор / меню): только владелец проекта. */
function renameToNulZabot() { if (!ownerOnly_('renameToNulZabot')) return; return renameToNulZabot_(); }

/** Кнопки знакомства, настроек и одобрения кандидатов. */
function tCallback_(cq) {
  var data = String(cq.data || ''), p = data.split('|'), from = cq.from || {};
  var chatId = cq.message ? String(cq.message.chat.id) : '', mid = cq.message ? cq.message.message_id : null;
  var answer = function (t, alert) { tg_('answerCallbackQuery', { callback_query_id: cq.id, text: t || '', show_alert: !!alert }); };
  if (p[0] === 'c') return tCandidateCallback_(cq, p, answer);
  if (p[0] === 'wb' && typeof wbCallback_ === 'function') return wbCallback_(cq, p, answer);       // /премиум (Winback.gs)
  if (p[0] === 'b') { if (typeof bcCallback_ !== 'function') { answer(); return 'рассылка: модуль не подключён'; } return bcCallback_(cq, p, answer); }        // рассылка и обратная связь
  if (p[0] === 's') return tStartCallback_(cq, p, answer);
  if (!XK_CTX) { answer(); return 'кнопка: нет семьи'; }
  if (p[0] === 'i') return xdInviteCallback_(cq, p, answer, chatId, mid, from);
  // старые кнопки приветствия → новые
  if (p[0] === 'h') p = ['o', { admin: 'howto', more: 'more', back: 'back', setup: 'menu' }[p[1]] || p[1]];
  if (p[0] === 'o') return tOnboardCallback_(cq, p, answer, chatId, mid, from);
  answer(); return 'кнопка';
}

function tOnboardCallback_(cq, p, answer, chatId, mid, from) {
  var act = p[1], del = function () { if (mid) tg_('deleteMessage', { chat_id: chatId, message_id: mid }); };
  // доступно всем участникам
  if (act === 'more') {
    answer();
    tg_('editMessageText', { chat_id: chatId, message_id: mid, text: L('more'), parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [
        [{ text: L('mk_spend'), callback_data: 'o|i|spend' }, { text: L('mk_income'), callback_data: 'o|i|income' }],
        [{ text: L('mk_dates'), callback_data: 'o|i|dates' }, { text: L('mk_fix'), callback_data: 'o|i|fix' }],
        [{ text: L('mk_lang'), callback_data: 'o|i|lang' }, { text: L('mk_set'), callback_data: 'o|i|set' }],
        [{ text: L('mk_debt'), callback_data: 'o|i|debt' }],
        [{ text: L('btn_try'), callback_data: 'o|try' }],
        [{ text: L('btn_questions'), callback_data: 'o|q' }, { text: L('btn_back'), callback_data: 'o|back' }]] } });
    return 'знакомство: что я умею';
  }
  if (act === 'i') {                                              // карточка раздела «Что я умею»
    var topic = p[2];
    answer();
    if (!/^(spend|income|dates|fix|lang|set|debt)$/.test(String(topic))) return 'знакомство: тема?';
    tg_('editMessageText', { chat_id: chatId, message_id: mid, text: L('mc_' + topic), parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: L('btn_back'), callback_data: 'o|more' }]] } });
    return 'знакомство: ' + topic;
  }
  if (act === 'q') { answer(L('questions_hint'), true); return 'знакомство: вопросы'; }
  if (act === 'back') { answer(); tGreeting_(chatId, mid); return 'знакомство: назад'; }
  if (act === 'try') { answer(L('try_toast')); return 'знакомство: первая трата'; }
  if (act === 'howto') { answer(L('howto', { bot: '@' + tBotName_() }), true); return 'знакомство: как сделать админом'; }
  // дальше — только казначей или администратор группы
  if (!tCanSetup_(from.id, chatId)) { answer(L('no_rights', { name: XK_CTX.architect || L('treasurer') }), true); return 'настройка: нет прав'; }
  if (act === 'lang') {
    var lg = p[2];
    if (tOnb_() === 'lang') { answer(); tOnboardLangPicked_(chatId, mid, lg); return 'язык: ' + lg + ' (знакомство)'; }
    XK_LANG_FORCE = lg; P_().setProperty('FAMILY_LANG', lg); tUpdateFamily_(XK_CTX, { lang: lg });
    tSetMenu_(lg);
    answer(L('saved')); del(); return 'язык: ' + lg;
  }
  if (act === 'later') { answer(L('later_toast')); tOnboardDone_(chatId); del(); return 'права: позже'; }
  if (act === 'menu') { answer(); tSettings_(chatId, 'menu', mid); return 'настройки: меню'; }
  if (act === 'set') { answer(); tSettings_(chatId, p[2], mid); return 'настройки: ' + p[2]; }
  if (act === 'close') { answer(); del(); return 'настройки: закрыто'; }
  if (act === 'm') {
    if (T_MODEL_KEYS.indexOf(p[2]) < 0) { answer(); return 'модель: ?'; }
    tUpdateFamily_(XK_CTX, { model: p[2] }); CONFIG.MONEY_MODEL = p[2]; CONFIG.BALANCE_ONE_POT = p[2] !== 'no_shared';
    answer(L('saved')); del(); return 'настройка: модель ' + p[2];
  }
  if (act === 'bal') {
    if (p[2] === 'y') {
      tUpdateFamily_(XK_CTX, { model: 'one_pot' }); CONFIG.MONEY_MODEL = 'one_pot'; CONFIG.BALANCE_ONE_POT = true;
      answer(L('saved'));
      tg_('editMessageText', { chat_id: chatId, message_id: mid, text: L('bal_on'), parse_mode: 'HTML' });
    } else { answer(L('bal_off_toast')); del(); }
    return 'остаток: ' + p[2];
  }
  if (act === 'keep' || act === 'pkeep') { answer(L('return_kept')); del(); return 'возвращение: с историей'; }
  if (act === 'pfresh') {
    answer();
    tg_('editMessageText', { chat_id: chatId, message_id: mid, parse_mode: 'HTML', text: L('newbook_confirm'),
      reply_markup: { inline_keyboard: [[{ text: L('newbook_yes'), callback_data: 'o|pyes' }, { text: L('newbook_cancel'), callback_data: 'o|pno' }]] } });
    return 'личный учёт: подтверждение';
  }
  if (act === 'pno') { answer(); del(); return 'личный учёт: отмена'; }
  if (act === 'pyes') { answer(L('newbook_done')); tFreshPersonal_(chatId, from, mid); return 'личный учёт: сначала'; }
  if (act === 'newbook') {
    answer();
    tg_('editMessageText', { chat_id: chatId, message_id: mid, parse_mode: 'HTML', text: L('newbook_confirm'),
      reply_markup: { inline_keyboard: [[{ text: L('newbook_yes'), callback_data: 'o|fresh' }, { text: L('newbook_cancel'), callback_data: 'o|cancel' }]] } });
    return 'новая книга: подтверждение';
  }
  if (act === 'cancel') { answer(); tSettings_(chatId, 'menu', mid); return 'новая книга: отмена'; }
  if (act === 'fresh') {
    answer(L('newbook_done'));
    var nf = tFreshStart_(chatId, from, mid);
    return nf ? 'новая книга: ' + nf.label : 'новая книга: не удалось';
  }
  answer(); return 'кнопка';
}

// ================================================================ общий словарь (NZ_ADMIN)

/** Правила общего словаря — кэшируются на 30 минут, чтобы не открывать NZ_ADMIN на каждое сообщение. */
function tGlobalRules_() {
  if (!tMulti_()) return [];
  var cache = CacheService.getScriptCache(), meta = cache.get('A_GRULES_N');
  if (meta) {
    var keys = []; for (var i = 0; i < Number(meta); i++) keys.push('A_GRULES_' + i);
    var got = cache.getAll(keys), parts = keys.map(function (k) { return got[k]; });
    if (parts.every(Boolean)) return JSON.parse(parts.join(''));
  }
  var sh = tAdminSS_().getSheetByName('Общий словарь'), n = sh.getLastRow() - 1, out = [];
  if (n > 0) sh.getRange(2, 1, n, XD_DICT_HEADERS.length).getValues().forEach(function (r) {
    if (r[0]) out.push([String(r[0]), String(r[1] || ''), String(r[2] || ''), String(r[3] || ''), String(r[4] || ''), String(r[5] || ''), String(r[6] || ''), String(r[7] || ''), String(r[12] || '')]);
  });
  var json = JSON.stringify(out), chunks = {}, cnt = Math.ceil(json.length / 90000);
  for (var j = 0; j < cnt; j++) chunks['A_GRULES_' + j] = json.slice(j * 90000, (j + 1) * 90000);
  cache.putAll(chunks, 1800); cache.put('A_GRULES_N', String(cnt), 1800);
  return out;
}

function tResetGlobalCache_() { var c = CacheService.getScriptCache(); c.remove('A_GRULES_N'); c.remove('A_FAMILIES'); c.remove('A_GROUPS'); }

// ================================================================ сила толпы

/**
 * Ночью: собирает правила, которые семьи добавили ответами, считает, сколько семей и насколько согласно,
 * и предлагает администратору кандидатов в общий словарь. Личное (для кого / где / объект) не уходит никогда.
 */
function tCrowdLearn_() {
  if (!tMulti_()) return 0;
  var votes = {}, global = {}, G = xdGroups_();
  tGlobalRules_().forEach(function (r) { global[xdKey_(r[0])] = true; });
  tFamilies_().forEach(function (fam) {
    if (fam.status === 'отключена') return;
    try {
      var ds = SpreadsheetApp.openById(fam.sheetId).getSheetByName('Словарь'), n = ds ? ds.getLastRow() - 1 : 0;
      if (n < 1) return;
      ds.getRange(2, 1, n, XD_DICT_HEADERS.length).getValues().forEach(function (r) {
        var w = xdKey_(r[0]), g = G.byName[xdKey_(r[2])];
        if (!w || !g || r[3] || r[4] || r[12] || w.length < 3 || global[w]) return;
        if (/^(словарь v2|справочник брендов|толпа)$/.test(String(r[7]))) return;
        if (String(r[1]) !== 'точное' && String(r[1]) !== 'начало') return;
        votes[w] = votes[w] || {}; votes[w][g.gid] = votes[w][g.gid] || {}; votes[w][g.gid][fam.chatId] = true;
      });
    } catch (e) { console.error('crowd ' + fam.label + ': ' + e); }
  });
  var cs = tAdminSS_().getSheetByName('Кандидаты'), seen = {};
  if (cs.getLastRow() > 1) cs.getRange(2, 1, cs.getLastRow() - 1, 1).getValues().forEach(function (r) { seen[xdKey_(r[0])] = true; });
  var added = 0;
  Object.keys(votes).forEach(function (w) {
    if (seen[w]) return;
    var byG = votes[w], fams = {}, best = null, bestN = 0;
    Object.keys(byG).forEach(function (gid) { var k = Object.keys(byG[gid]); k.forEach(function (c) { fams[c] = true; }); if (k.length > bestN) { bestN = k.length; best = gid; } });
    var total = Object.keys(fams).length, agree = bestN / total;
    if (total < CONFIG.CROWD_MIN_FAMILIES || agree < CONFIG.CROWD_AGREEMENT) return;
    cs.appendRow([w, xdGroupName_(best, 'ru'), total, Math.round(agree * 100) + '%', 'новый', new Date(), '']);
    var row = cs.getLastRow();
    send_(String(CONFIG.ADMIN_ID), '🧠 Кандидат в общий словарь: <b>' + esc_(w) + ' → ' + esc_(xdGroupName_(best, 'ru')) + '</b>\n' +
      total + ' ' + plural_(total, 'семья', 'семьи', 'семей') + ', согласие ' + Math.round(agree * 100) + '%', null, { inline_keyboard: [[
        { text: '✅ Принять', callback_data: 'c|' + row + '|ok' }, { text: '✏️ Другая группа', callback_data: 'c|' + row + '|other' }],
        [{ text: '❌ Отклонить', callback_data: 'c|' + row + '|no' }, { text: '🚫 Никогда', callback_data: 'c|' + row + '|never' }]] });
    added++;
  });
  return added;
}

function tCandidateCallback_(cq, p, answer) {
  if (String(cq.from.id) !== String(CONFIG.ADMIN_ID)) { answer('Только администратор'); return 'кандидат: не админ'; }
  var cs = tAdminSS_().getSheetByName('Кандидаты'), row = Number(p[1]), r = cs.getRange(row, 1, 1, T_CAND_HEADERS.length).getValues()[0];
  var chatId = String(cq.message.chat.id), mid = cq.message.message_id;
  var done = function (status, text) { cs.getRange(row, 5).setValue(status); cs.getRange(row, 7).setValue(new Date());
    tg_('editMessageText', { chat_id: chatId, message_id: mid, text: text, parse_mode: 'HTML' }); };
  if (r[4] !== 'новый') { answer('Уже решено'); return 'кандидат: решён'; }
  var addGlobal = function (groupName) {
    var gs = tAdminSS_().getSheetByName('Общий словарь'), w = String(r[0]);
    gs.appendRow([w, w.length <= 4 ? 'точное' : 'начало', groupName, '', '', '', '', 'толпа', 'постоянное', new Date(), 0, 0, '']);
    tResetGlobalCache_();
  };
  if (p[2] === 'ok') { addGlobal(r[1]); answer('Принято'); done('принят', '✅ <b>' + esc_(r[0]) + ' → ' + esc_(r[1]) + '</b> — в общем словаре, работает у всех семей.'); return 'кандидат: принят'; }
  if (p[2] === 'no') { answer('Отклонено'); done('отклонён', '❌ ' + esc_(r[0]) + ' — отклонено.'); return 'кандидат: отклонён'; }
  if (p[2] === 'never') { answer('Больше не предложу'); done('никогда', '🚫 ' + esc_(r[0]) + ' — больше не предлагаю.'); return 'кандидат: никогда'; }
  if (p[2] === 'other') {
    var kb = [], list = xdGroups_().list.filter(function (g) { return g.kind === 'трата' || g.kind === 'приход'; });
    for (var i = 0; i < list.length; i += 2) kb.push(list.slice(i, i + 2).map(function (g) { return { text: g.names.ru, callback_data: 'c|' + row + '|g|' + g.gid }; }));
    answer(); tg_('editMessageText', { chat_id: chatId, message_id: mid, text: 'Куда отнести «' + esc_(r[0]) + '»?', reply_markup: { inline_keyboard: kb } });
    return 'кандидат: выбор группы';
  }
  if (p[2] === 'g') { var name = xdGroupName_(p[3], 'ru'); addGlobal(name); answer('Принято'); done('принят (изменена группа)', '✅ <b>' + esc_(r[0]) + ' → ' + esc_(name) + '</b> — в общем словаре.'); return 'кандидат: принят в ' + name; }
  answer(); return 'кандидат';
}

/**
 * Дополнить общий словарь NZ_ADMIN недостающими словами: стартовые правила, бренды, языковой пакет.
 * Ничего не перезаписывает — только добавляет слова, которых в словаре ещё нет. Можно запускать в любом проекте.
 */
function updateGlobalDictionary_() {
  if (!tMulti_()) { console.log('Нет NZ_ADMIN — пополнять нечего'); return 0; }
  var gd = tAdminSS_().getSheetByName('Общий словарь'), n = gd.getLastRow() - 1, have = {};
  if (n > 0) gd.getRange(2, 1, n, 1).getValues().forEach(function (r) { have[xdNorm(r[0]).trim()] = true; });
  var names = {}; XD_SEED_GROUPS.forEach(function (g) { names[g[0]] = g[1]; });
  var now = new Date(), add = [];
  var push = function (r, author) {
    var k = xdNorm(r[0]).trim();
    if (!k || have[k] || T_PERSONAL_RE.test(k) || r[4] === 'Газли') return;
    have[k] = true;
    add.push([r[0], r[1], r[2] ? names[r[2]] : '', xdPublicWho_(r[3]), r[4], r[5], r[6], author, 'постоянное', now, 0, 0, '']);   // общие метки «Для кого» (Мама, Брат) — да, личные имена — нет
  };
  XD_SEED_RULES.forEach(function (r) { push(r, 'словарь v2'); });
  XD_BRAND_RULES.forEach(function (r) { push(r, 'справочник брендов'); });
  XD_LANG_RULES.forEach(function (r) { push(r, 'языковой пакет'); });
  if (add.length) gd.getRange(gd.getLastRow() + 1, 1, add.length, XD_DICT_HEADERS.length).setValues(add);
  tResetGlobalCache_();
  console.log('Общий словарь пополнен: +' + add.length + ' слов');
  return add.length;
}

/** Запуск вручную (редактор / меню): только владелец проекта. */
function updateGlobalDictionary() { if (!ownerOnly_('updateGlobalDictionary')) return; return updateGlobalDictionary_(); }

// ================================================================ единицы и непонятые фразы (NZ_ADMIN)

/** Лист в NZ_ADMIN: найти или создать с заголовками. */
var T_TICKET_HEADERS = ['ID', 'Время', 'Семья ID', 'Семья Имя', 'Чат ID', 'Юзер ID', 'Текст', 'Статус', 'Ответ', 'Кто ответил', 'Время ответа', 'Msg ID', 'Автор', 'Язык'];

/** Лист «Тикеты» в NZ_ADMIN; в старых листах недостающие колонки заголовка дописываются. */
function tTicketSheet_() {
  var sh = tAdminSheet_('Тикеты', T_TICKET_HEADERS);
  if (!sh.getRange(1, T_TICKET_HEADERS.length).getValue()) sh.getRange(1, 1, 1, T_TICKET_HEADERS.length).setValues([T_TICKET_HEADERS]).setFontWeight('bold').setBackground('#e8eaed');
  return sh;
}

/**
 * Обращение в поддержку → лист «Тикеты». Не чаще раза в минуту и пяти за шесть часов с человека.
 * @return 'ok' | 'short' | 'fast' | 'many'
 */
function tTicketCreate_(msg, text) {
  var uid = msg.from ? String(msg.from.id) : '', cache = CacheService.getScriptCache();
  text = String(text || '').replace(/\s+/g, ' ').trim();
  if (text.length < 5) return 'short';
  if (cache.get('tkt_fast_' + uid)) return 'fast';
  var cnt = Number(cache.get('tkt_n_' + uid) || 0);
  if (cnt >= 5) return 'many';
  var label = XK_CTX ? XK_CTX.label : (msg.chat.type === 'private' ? 'Личка ' + (msg.from && msg.from.first_name || '') : (msg.chat.title || ''));
  var id = 'T' + Date.now().toString(36) + Math.floor(Math.random() * 36).toString(36);
  tTicketSheet_().appendRow([id, new Date(), XK_CTX ? XK_CTX.chatId : '', label, String(msg.chat.id), uid, text.slice(0, 1500), 'открыт', '', '', '', msg.message_id,
    authorName_(msg.from), fLang_()]);
  cache.put('tkt_fast_' + uid, '1', 60); cache.put('tkt_n_' + uid, String(cnt + 1), 21600);
  try { if (typeof admNotify_ === 'function') admNotify_('tickets.view', '📨 <b>Новое обращение</b> — ' + esc_(label) + '\n' + esc_(text.slice(0, 200)) + '\n<i>Откройте /admin → Поддержка</i>'); } catch (e) { console.error('ticket notify: ' + e); }
  return 'ok';
}

function tAdminSheet_(name, headers) {
  var ss = tAdminSS_(), sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#e8eaed'); sh.setFrozenRows(1); }
  return sh;
}

/** Дополнительные единицы из листа «Единицы» (слово → множитель): кэш 30 минут. Новое местное слово — без нового кода. */
function tExtraUnits_() {
  if (!tMulti_()) return {};
  var cache = CacheService.getScriptCache(), c = cache.get('A_UNITS');
  if (c) return JSON.parse(c);
  var out = {};
  try {
    var sh = tAdminSheet_('Единицы', ['Слово', 'Множитель (1000, 1000000 или 1)', 'Комментарий']), n = sh.getLastRow() - 1;
    if (n > 0) sh.getRange(2, 1, n, 2).getValues().forEach(function (r) { var k = xkUnitKey(r[0]), v = Number(r[1]); if (k && v > 0) out[k] = v; });
  } catch (e) { console.error('units: ' + e); }
  cache.put('A_UNITS', JSON.stringify(out), 1800);
  return out;
}

/** Фраза, которую бот не смог записать, — в «Непонятые фразы»: раз в неделю видно, как люди реально пишут. */
function tLogUnknown_(text, reason) {
  if (!tMulti_() || !text) return;
  try {
    var sh = tAdminSheet_('Непонятые фразы', ['Когда', 'Семья', 'Фраза', 'Что не так', 'Разобрано']);
    sh.appendRow([new Date(), XK_CTX ? XK_CTX.label : '', String(text).slice(0, 300), reason || '', '']);
  } catch (e) { console.error('unknown log: ' + e); }
}

// ================================================================ ночные задачи по всем семьям

/** Выполнить fn для каждой активной семьи (или один раз, если мультисемейность не включена). */
function tForEachFamily_(fn, label) {
  if (!tMulti_()) { fn(); return; }
  var started = Date.now(), sp = PropertiesService.getScriptProperties(), ck = label ? 'FAM_CUR_' + label : '', fams = tFamilies_(), from = 0, last = '', cut = false;
  if (ck) {                                   // прошлый запуск не успел всех: продолжаем с места остановки, а не с первой семьи (иначе последние никогда не обработаются)
    var cur = sp.getProperty(ck);
    for (var k = 0; cur && k < fams.length; k++) if (fams[k].chatId === cur) { from = k + 1; break; }
    if (from >= fams.length) from = 0;
  }
  for (var i = from; i < fams.length; i++) {
    var fam = fams[i];
    if (Date.now() - started > 5 * 60000) { console.error(label + ': не успел всех — продолжу в следующий запуск с места остановки'); cut = true; break; }
    last = fam.chatId;
    if (fam.status === 'отключена' || tPaused_(fam)) continue;
    try { tEnter_(fam); fn(); } catch (e) { console.error(label + ' ' + fam.label + ': ' + e); try { hlErr_(label, e, fam); } catch (e2) {} }
  }
  if (ck) { if (cut && last) sp.setProperty(ck, last); else sp.deleteProperty(ck); }
  XK_CTX = null;
}

/** Администратору: список семей. */
function tAdminList_(chatId) {
  var fams = tFamilies_(), lines = ['👥 <b>Семьи: ' + fams.length + '</b>', ''];
  fams.slice(0, 30).forEach(function (f) {
    lines.push((f.status === 'отключена' ? '⚪️ ' : '🟢 ') + esc_(f.label) + ' · ' + Object.keys(f.users).length + ' чел. · ' + f.model + ' · ' + f.status);
  });
  send_(String(chatId), lines.join('\n'));
  return 'админ: список семей';
}

// ================================================================ чистая установка боевого бота

/**
 * Боевой бот: УСТАНОВИТЬ ИЛИ ПОЧИНИТЬ. Можно запускать сколько угодно раз.
 * Проверяет токен и адрес, вычищает хвосты старой одиночной семьи, проверяет, что админка именно боевая
 * (иначе создаёт новую NZ_ADMIN), ставит вебхук, меню и триггеры. В конце — понятный итог в журнале.
 */
function setupProduction_() {
  var sp = PropertiesService.getScriptProperties(), out = [], bad = 0;
  var ok = function (m) { out.push('✅ ' + m); }, fail = function (m) { bad++; out.push('❌ ' + m); };
  var finish = function () {
    out.unshift(bad ? '=== Нужно исправить: ' + bad + ' ===' : '=== Боевой бот готов ===');
    console.log(out.join('\n'));
    return out.join('\n');
  };
  // 1. окружение
  if (CONFIG.ENV_NAME === 'test') { fail('Это ТЕСТОВЫЙ проект (свойство ENV_NAME = test). setupProduction запускается только в боевом.'); return finish(); }
  if (CONFIG.ENV_NAME !== 'prod') { sp.setProperty('ENV_NAME', 'prod'); CONFIG.ENV_NAME = 'prod'; ok('Свойство ENV_NAME = prod (было пусто — задал)'); }
  if (!sp.getProperty('ENV_DRIVE_FOLDER')) { sp.setProperty('ENV_DRIVE_FOLDER', 'NulZabot'); CONFIG.DRIVE_FOLDER = 'NulZabot'; }
  if (!sp.getProperty('ENV_ADMIN_TG') && CONFIG.ADMIN_ID) sp.setProperty('ENV_ADMIN_TG', String(CONFIG.ADMIN_ID));
  // 2. токен
  if (!CONFIG.BOT_TOKEN) { fail('Нет токена. «Настройки проекта» → «Свойства скрипта» → ENV_BOT_TOKEN = токен из @BotFather.'); return finish(); }
  var me = tg_('getMe', {});
  if (!me.ok) { fail('Telegram не принимает токен (' + me.description + '). Возьмите свежий токен в @BotFather и вставьте ТОЛЬКО в свойство ENV_BOT_TOKEN, потом снова setupProduction.'); return finish(); }
  ok('Токен работает: бот @' + me.result.username);
  if (me.result.can_read_all_group_messages === false) fail('У бота включён режим приватности: @BotFather → Bot Settings → Group Privacy → выключить.');
  sp.setProperty('A_BOTNAME', me.result.username);
  // 3. адрес веб-приложения
  if (!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/.test(CONFIG.WEBAPP_URL)) {
    fail('Свойство ENV_WEBAPP_URL пустое или неверное. «Развертывание» → «Управление развертываниями» → скопируйте «URL веб-приложения» (…/exec).');
    return finish();
  }
  // 4. уборка хвостов старой одиночной семьи
  var legacyChat = sp.getProperty('FAMILY_CHAT_ID') || sp.getProperty('ENV_FAMILY_CHAT_ID') || '';
  var keep = /^(ENV_NAME|ENV_BOT_TOKEN|ENV_WEBAPP_URL|ENV_DRIVE_FOLDER|ENV_ADMIN_TG|ENV_LOOKER_TEMPLATE_ID|ADMIN_ID|A_FOLDERS|A_BOTNAME|F\d+\|.*|LANG_\d+)$/;
  var removed = Object.keys(sp.getProperties()).filter(function (k) { return !keep.test(k); });
  removed.forEach(function (k) { sp.deleteProperty(k); });
  ok(removed.length ? 'Убрал старые настройки (' + removed.length + '): ' + removed.slice(0, 8).join(', ') + (removed.length > 8 ? '…' : '') : 'Старых настроек нет');
  // 5. админка: только боевая
  var adminId = sp.getProperty('ADMIN_ID'), useOld = false;
  if (adminId) {
    try {
      var adm = SpreadsheetApp.openById(adminId), fs0 = adm.getSheetByName('Семьи');
      var hasDict = !!adm.getSheetByName('Общий словарь');
      var rows = fs0 && fs0.getLastRow() > 1 ? fs0.getRange(2, 1, fs0.getLastRow() - 1, T_FAMILY_HEADERS.length).getValues() : [];
      var testLike = /test|XK_/i.test(adm.getName()) || rows.some(function (r) { return r[0] && (String(r[14] || '') === '' || (legacyChat && String(r[0]) === legacyChat)); });
      useOld = !!fs0 && hasDict && !testLike;
      if (!useOld) ok('Найденная админка «' + adm.getName() + '» — тестовая или неполная, создаю отдельную боевую');
    } catch (e) {
      fail('Не могу открыть админку из свойства ADMIN_ID (' + (e.message || e) + '). Новую НЕ создаю, чтобы не плодить копии. ' +
        'Если этой админки больше нет — удалите свойство ADMIN_ID и запустите setupProduction ещё раз.');
      return finish();
    }
  }
  if (!useOld) {
    sp.deleteProperty('ADMIN_ID'); sp.deleteProperty('A_FOLDERS');
    var folders = tFolders_(), admin = SpreadsheetApp.create(tAdminName_());
    DriveApp.getFileById(admin.getId()).moveTo(DriveApp.getFolderById(folders.root));
    admin.setSpreadsheetTimeZone(CONFIG.TZ);
    var mk = function (name, headers, first) {
      var s = first ? admin.getSheets()[0].setName(name) : (admin.getSheetByName(name) || admin.insertSheet(name));
      s.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#e8eaed'); s.setFrozenRows(1); return s;
    };
    mk('Семьи', T_FAMILY_HEADERS, true);
    var gs = mk('Группы', XD_GROUP_HEADERS);
    gs.getRange(2, 1, XD_SEED_GROUPS.length, 7).setValues(XD_SEED_GROUPS.map(function (g) { return [g[0], g[1], g[2], g[3], g[4], '', '']; }));
    var names = {}; XD_SEED_GROUPS.forEach(function (g) { names[g[0]] = g[1]; });
    var now = new Date(), seen = {};
    var rules = XD_SEED_RULES.filter(function (r) { return !T_PERSONAL_RE.test(r[0]) && r[4] !== 'Газли'; }).map(function (r) {
      seen[r[0]] = true;
      return [r[0], r[1], r[2] ? names[r[2]] : '', xdPublicWho_(r[3]), r[4], r[5], r[6], 'словарь v2', 'постоянное', now, 0, 0, ''];
    }).concat(XD_BRAND_RULES.filter(function (r) { return !seen[r[0]] && (seen[r[0]] = true); }).map(function (r) {
      return [r[0], r[1], names[r[2]], r[3], r[4], r[5], r[6], 'справочник брендов', 'постоянное', now, 0, 0, ''];
    })).concat(XD_LANG_RULES.filter(function (r) { return !seen[r[0]] && (seen[r[0]] = true); }).map(function (r) {
      return [r[0], r[1], names[r[2]], r[3], r[4], r[5], r[6], 'языковой пакет', 'постоянное', now, 0, 0, ''];
    }));
    mk('Общий словарь', XD_DICT_HEADERS).getRange(2, 1, rules.length, XD_DICT_HEADERS.length).setValues(rules);
    mk('Кандидаты', T_CAND_HEADERS);
    sp.setProperty('ADMIN_ID', admin.getId());
    ok('Создал ' + tAdminName_() + ' (правил в общем словаре: ' + rules.length + '): ' + admin.getUrl());
  } else {
    ok('Админка на месте: ' + SpreadsheetApp.openById(sp.getProperty('ADMIN_ID')).getName() + ', семей: ' + (tFamilies_().length));
    var addN = updateGlobalDictionary_();
    ok(addN ? 'Общий словарь пополнен: +' + addN + ' слов (стартовые, бренды, языковой пакет)' : 'Общий словарь: все стартовые слова на месте');
  }
  tAdminSheet_('Единицы', ['Слово', 'Множитель (1000, 1000000 или 1)', 'Комментарий']);
  tAdminSheet_('Непонятые фразы', ['Когда', 'Семья', 'Фраза', 'Что не так', 'Разобрано']);
  tResetGlobalCache_();
  var fo = tFolders_();
  ok('Папка на Диске: «' + DriveApp.getFolderById(fo.root).getName() + '» (внутри «Семьи» и «Архив»)');
  // 6. вебхук, меню, триггеры
  var wh = null;
  try { wh = setWebhook_(); } catch (e) { wh = { ok: false, description: String(e.message || e) }; }          // адрес с секретом — иначе бот не примет сообщения
  if (wh && wh.ok) ok('Вебхук установлен (с секретом); меню команд обновлено'); else fail('Вебхук не установился: ' + (wh && wh.description));
  try { installTriggers_(); ok('Ночные задачи включены (22:00, итоги в 21:00, каждый час)'); } catch (e) { fail('Триггеры: ' + e); }
  // 7. развёрнута ли эта версия кода
  try {
    var page = UrlFetchApp.fetch(CONFIG.WEBAPP_URL, { muteHttpExceptions: true, followRedirects: true }).getContentText();
    var m = page.match(/версия\s+([\w.\-]+)/);
    if (!m) fail('Веб-приложение не отвечает. «Развертывание» → «Управление развертываниями»: тип «Веб-приложение», выполнять от моего имени, доступ «Все».');
    else if (m[1] !== VERSION) fail('Развёрнута старая версия (' + m[1] + '). «Управление развертываниями» → ✏️ → «Новая версия» → «Развернуть», затем снова setupProduction.');
    else ok('Развёрнута текущая версия ' + VERSION);
  } catch (e) { fail('Не удалось открыть адрес веб-приложения: ' + e.message); }
  var mism = fileVersionMismatch_();
  if (mism) fail('Файлы разных версий: ' + mism + ' — замените все файлы проекта.');
  if (!bad) out.push('', 'Проверка: добавьте @' + me.result.username + ' в любую группу — придёт приветствие с тремя шагами.');
  return finish();
}

/** Запуск вручную (редактор / меню): только владелец проекта. */
function setupProduction() { if (!ownerOnly_('setupProduction')) return; return setupProduction_(); }

// ================================================================ миграция: включить мультисемейность

/**
 * Запустить ОДИН раз из редактора. Создаёт папки и NZ_ADMIN, переносит общий словарь из вашей таблицы,
 * переименовывает и переносит вашу таблицу в «Семьи», регистрирует вашу семью №1 (без приставки — все ваши данные работают как раньше).
 */
function setupMultiFamily_() {
  var sp = PropertiesService.getScriptProperties();
  if (sp.getProperty('ADMIN_ID')) { console.log('Мультисемейность уже включена: NZ_ADMIN ' + sp.getProperty('ADMIN_ID')); return; }
  var legacy = SpreadsheetApp.openById(sheetId_()), folders = tFolders_();
  // NZ_ADMIN
  var admin = SpreadsheetApp.create(tAdminName_());
  DriveApp.getFileById(admin.getId()).moveTo(DriveApp.getFolderById(folders.root));
  var mk = function (name, headers) {
    var s = admin.getSheetByName(name) || admin.insertSheet(name);
    s.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#e8eaed'); s.setFrozenRows(1); return s;
  };
  var fs = admin.getSheets()[0].setName('Семьи'); fs.getRange(1, 1, 1, T_FAMILY_HEADERS.length).setValues([T_FAMILY_HEADERS]).setFontWeight('bold').setBackground('#e8eaed'); fs.setFrozenRows(1);
  // группы — из вашей таблицы (с вашими правками), иначе стартовые
  var gsh = mk('Группы', XD_GROUP_HEADERS), lg = legacy.getSheetByName('Группы');
  var gv = lg && lg.getLastRow() > 1 ? lg.getRange(2, 1, lg.getLastRow() - 1, 7).getValues()
    : XD_SEED_GROUPS.map(function (g) { return [g[0], g[1], g[2], g[3], g[4], '', '']; });
  gsh.getRange(2, 1, gv.length, 7).setValues(gv);
  // общий словарь: правила словаря v2, справочника брендов и толпы — из вашего словаря переезжают в NZ_ADMIN
  var gd = mk('Общий словарь', XD_DICT_HEADERS), ld = legacy.getSheetByName('Словарь'), keep = [], moved = [];
  if (ld && ld.getLastRow() > 1) {
    ld.getRange(2, 1, ld.getLastRow() - 1, XD_DICT_HEADERS.length).getValues().forEach(function (r) {
      if (!r[0]) return;
      if (!/^(словарь v2|справочник брендов|толпа)$/.test(String(r[7]))) { keep.push(r); return; }
      // личное (имена, места семьи) — остаётся только в семейном словаре
      if (T_PERSONAL_RE.test(xdKey_(r[0])) || String(r[4]) === 'Газли') { keep.push(r); return; }
      // правило с конкретным человеком: в общий — без имени, в семейный — как есть
      if (r[3] && r[3] !== '@автор') { var g = r.slice(); g[3] = ''; moved.push(g); keep.push(r); return; }
      moved.push(r);
    });
    if (moved.length) gd.getRange(2, 1, moved.length, XD_DICT_HEADERS.length).setValues(moved);
    ld.getRange(2, 1, ld.getLastRow() - 1, XD_DICT_HEADERS.length).clearContent();
    if (keep.length) ld.getRange(2, 1, keep.length, XD_DICT_HEADERS.length).setValues(keep);
  }
  mk('Кандидаты', T_CAND_HEADERS);
  if (lg) lg.setName('Группы (теперь в NZ_ADMIN)');
  // ваша таблица → семья №1
  var chatId = familyChatId_(), now = new Date();
  var title = 'novenkaya-kvartira';
  try { var ch = tg_('getChat', { chat_id: chatId }); if (ch.ok && ch.result.title) title = ch.result.title; } catch (e) {}
  var file = DriveApp.getFileById(legacy.getId());
  file.setName(tFileName_('G', chatId, now, title));
  file.moveTo(DriveApp.getFolderById(folders.families));
  var arch = CONFIG.USERS[String(CONFIG.ARCHITECT_ID)] || 'Архитектор';
  fs.appendRow([chatId, 'G', title, legacy.getId(), legacy.getUrl(), String(CONFIG.ARCHITECT_ID), arch, JSON.stringify(CONFIG.USERS),
    CONFIG.MONEY_MODEL || 'one_pot', 'активна', 'Семья', '', now, now, '', '']);
  sp.setProperty('ADMIN_ID', admin.getId());
  tResetGlobalCache_();
  console.log('Мультисемейность включена. NZ_ADMIN: ' + admin.getUrl() + ' · перенесено в общий словарь: ' + moved.length + ', осталось в вашем словаре: ' + keep.length);
  try { setWebhook_(); } catch (e) { console.error('setWebhook: ' + e); }
}

/** Запуск вручную (редактор / меню): только владелец проекта. */
function setupMultiFamily() { if (!ownerOnly_('setupMultiFamily')) return; return setupMultiFamily_(); }
