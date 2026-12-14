var T_LOAD0_ = Date.now();   // первый файл проекта: от этой точки до начала doPost — загрузка остального кода (замер perfLog)
/**
 * Нуль Забот — AdminAPI.gs
 * Панель управления в Telegram: вход по одноразовой ссылке от бота, сотрудники, роли и права, приглашения, аудит, песочница.
 *
 * Снаружи (со страницы через google.script.run) доступна ОДНА функция — adminCall().
 * Всё остальное здесь заканчивается на «_»: такие функции со страницы вызвать нельзя.
 * Каждое действие проверяет сеанс и право на сервере; интерфейс только показывает то, что разрешено.
 */

var FILE_VERSION_ADMIN = '2026-11-30.4';

// ================================================================ права и роли

/** Каталог прав. k — ключ, g — раздел, t — название, d — опасное (выделяется красным), b — модуль уже построен. */
var ADM_PERMS = [
  { k: 'tickets.view', g: 'Поддержка', t: 'Видеть тикеты', b: 1 },
  { k: 'tickets.reply', g: 'Поддержка', t: 'Отвечать на тикеты', b: 1 },
  { k: 'tickets.close', g: 'Поддержка', t: 'Закрывать тикеты', b: 1 },
  { k: 'unknowns.view', g: 'Разметка и словарь', t: 'Видеть непонятые фразы', b: 1 },
  { k: 'unknowns.resolve', g: 'Разметка и словарь', t: 'Разбирать непонятые фразы (добавлять в словарь)', b: 1 },
  { k: 'dict.view', g: 'Разметка и словарь', t: 'Смотреть словарь', b: 1 },
  { k: 'dict.moderate', g: 'Разметка и словарь', t: 'Одобрять и отклонять слова (сила толпы)', b: 1 },
  { k: 'dict.edit', g: 'Разметка и словарь', t: 'Править мастер-словарь', d: 1 },
  { k: 'dict.delete', g: 'Разметка и словарь', t: 'Удалять слова из словаря', d: 1 },
  { k: 'sandbox.use', g: 'Инструменты', t: 'Песочница разбора фраз', b: 1 },
  { k: 'families.view', g: 'Семьи', t: 'Видеть список семей', b: 1 },
  { k: 'families.diagnostics', g: 'Семьи', t: 'Диагностика семьи (без записей)' },
  { k: 'families.edit_billing', g: 'Семьи', t: 'Менять тариф и срок семьи', d: 1, b: 1 },
  { k: 'families.open_table', g: 'Семьи', t: 'Открывать таблицу семьи (все финансовые данные)', d: 1, b: 1 },
  { k: 'families.note', g: 'Семьи', t: 'Заметки о семье (без уведомления)', b: 1 },
  { k: 'families.notify_silent', g: 'Семьи', t: 'Менять без уведомления семьи', d: 1, b: 1 },
  { k: 'families.pause', g: 'Семьи', t: 'Приостанавливать и возобновлять семьи', d: 1, b: 1 },
  { k: 'families.disable', g: 'Семьи', t: 'Отключать семьи', d: 1 },
  { k: 'billing.view', g: 'Биллинг и подарки', t: 'Видеть тарифы и услуги' },
  { k: 'billing.manage', g: 'Биллинг и подарки', t: 'Менять тарифы, цены и модули', d: 1 },
  { k: 'gifts.give', g: 'Биллинг и подарки', t: 'Дарить дни и услуги', b: 1 },
  { k: 'promo.manage', g: 'Биллинг и подарки', t: 'Создавать промокоды', b: 1 },
  { k: 'referrals.view', g: 'Рефералы', t: 'Видеть рефералов', b: 1 },
  { k: 'referrals.manage', g: 'Рефералы', t: 'Менять правила и награды', d: 1, b: 1 },
  { k: 'broadcasts.view', g: 'Рассылки', t: 'Видеть рассылки', b: 1 },
  { k: 'broadcasts.send', g: 'Рассылки', t: 'Отправлять рассылки', d: 1, b: 1 },
  { k: 'backups.view', g: 'Бэкапы', t: 'Видеть снимки и делать снимок вручную', b: 1 },
  { k: 'backups.rollback', g: 'Бэкапы', t: 'Откатывать данные семьи', d: 1, b: 1 },
  { k: 'stats.view', g: 'Аналитика', t: 'Дашборд платформы', b: 1 },
  { k: 'stats.personal', g: 'Аналитика', t: 'Личная статистика сотрудника', b: 1 },
  { k: 'audit.view', g: 'Система', t: 'Журнал аудита', b: 1 },
  { k: 'health.view', g: 'Система', t: 'Здоровье семей и нагрузка', b: 1 },
  { k: 'config.view', g: 'Система', t: 'Видеть настройки платформы', b: 1 },
  { k: 'config.edit', g: 'Система', t: 'Менять настройки платформы', d: 1, b: 1 },
  { k: 'staff.manage', g: 'Система', t: 'Доступы: сотрудники, роли, приглашения', d: 1, b: 1 }
];

/** Стартовые роли. Руководитель проекта — все права и неудаляемая; остальные руководитель правит и переименовывает как хочет. */
var ADM_ROLE_SEEDS = [
  { id: 'lead', name: 'Руководитель проекта', perms: ['*'], system: 'да', desc: 'Все права. Выдаёт доступы и создаёт роли.' },
  { id: 'moderator', name: 'Модератор', system: '', desc: 'Поддержка, непонятые фразы, сила толпы, подарки.',
    perms: ['tickets.view', 'tickets.reply', 'tickets.close', 'unknowns.view', 'unknowns.resolve', 'dict.view', 'dict.moderate', 'sandbox.use', 'gifts.give', 'stats.personal'] },
  { id: 'helper', name: 'Хелпер', system: '', desc: 'Тикеты и непонятые фразы.',
    perms: ['tickets.view', 'tickets.reply', 'tickets.close', 'unknowns.view', 'unknowns.resolve', 'stats.personal'] }
];

var ADM_SHEETS = {
  staff: { name: 'Сотрудники', headers: ['ID Telegram', 'Имя', 'Логин', 'Роль', 'Статус', 'Добавил', 'Добавлен', 'Последний вход', 'Заметка'] },
  roles: { name: 'Роли', headers: ['ID роли', 'Название', 'Права', 'Системная', 'Описание', 'Создана', 'Кем'] },
  invites: { name: 'Приглашения', headers: ['ID', 'Хеш', 'Роль', 'Создал', 'Создано', 'Истекает (мс)', 'Статус', 'Кем использовано', 'Когда', 'Заметка'] },
  audit: { name: 'Аудит', headers: ['Время', 'ID Telegram', 'Имя', 'Роль', 'Действие', 'Объект', 'Детали', 'Результат'] }
};

var ADM_READY = false;
var ADM_SH = {};      // листы NZ_ADMIN, уже найденные в этом запросе (открытие таблицы — самая медленная операция Apps Script)
/** 'now' — убирать сообщения /admin и «Панель управления» сразу после открытия панели; 'next' — только при следующем /admin
 *  (запасной вариант, если Telegram закроет окно панели при удалении сообщения с кнопкой). */
var ADM_CLEAN_MODE = 'now';

// ================================================================ вспомогательное

function admFail_(msg) { var e = new Error(msg); e.admMsg = msg; throw e; }
function admRoot_() { return String(CONFIG.ADMIN_ID || ''); }
function admRand_(n) { return (Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, n); }
function admNow_() { return Utilities.formatDate(new Date(), CONFIG.TZ, 'dd.MM.yyyy HH:mm'); }
function admTxt_(v) { return v instanceof Date ? Utilities.formatDate(v, CONFIG.TZ, 'dd.MM.yyyy HH:mm') : String(v === undefined || v === null ? '' : v); }
function admHash_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}
function admKeys_() { return ADM_PERMS.map(function (p) { return p.k; }); }

/** Лист хранилища: создаётся при первом обращении; в «Ролях» появляются стартовые роли. */
function admSheet_(key) {
  var mk = tAdminId_() + '|' + key;
  if (ADM_SH[mk]) return ADM_SH[mk];
  var def = ADM_SHEETS[key], ss = tAdminSS_(), sh = ss.getSheetByName(def.name);
  if (!sh) {
    sh = ss.insertSheet(def.name);
    sh.getRange(1, 1, 1, def.headers.length).setValues([def.headers]);
    try { sh.getRange(1, 1, 1, def.headers.length).setFontWeight('bold').setBackground('#e8eaed'); sh.setFrozenRows(1); } catch (e) {}
    if (key === 'roles') {
      ADM_ROLE_SEEDS.forEach(function (r) { sh.appendRow([r.id, r.name, r.perms.join(','), r.system, r.desc, admNow_(), 'система']); });
    }
  }
  ADM_SH[mk] = sh;
  return sh;
}

function admRows_(key) {
  var sh = admSheet_(key), n = sh.getLastRow() - 1;
  return n > 0 ? sh.getRange(2, 1, n, ADM_SHEETS[key].headers.length).getValues() : [];
}

/** Сотрудники и роли; fresh — минуя кэш (для записи). */
function admData_(fresh) {
  var cache = CacheService.getScriptCache();
  if (!fresh) { var c = cache.get('A_ADM'); if (c) return JSON.parse(c); }
  ['staff', 'roles', 'invites', 'audit'].forEach(admSheet_);   // все четыре листа появляются сразу, а не по мере использования
  var staff = admRows_('staff').map(function (r, i) {
    return { tg: String(r[0]), name: String(r[1] || ''), user: String(r[2] || ''), role: String(r[3] || ''), status: String(r[4] || 'активен'),
      by: String(r[5] || ''), added: admTxt_(r[6]), seen: admTxt_(r[7]), note: String(r[8] || ''), row: i + 2 };
  }).filter(function (s) { return s.tg; });
  var roles = {};
  admRows_('roles').forEach(function (r, i) {
    if (!r[0]) return;
    roles[String(r[0])] = { id: String(r[0]), name: String(r[1] || ''), system: String(r[3]) === 'да', desc: String(r[4] || ''), row: i + 2,
      perms: String(r[2] || '').split(',').map(function (x) { return x.trim(); }).filter(String) };
  });
  if (roles.lead) roles.lead.perms = ['*'];                    // у руководителя права неизменны
  var data = { staff: staff, roles: roles };
  cache.put('A_ADM', JSON.stringify(data), 300);
  return data;
}
function admDrop_() { CacheService.getScriptCache().remove('A_ADM'); }

/** Общая блокировка скрипта. held — вызов уже внутри обработки сообщения бота (блокировка занята им): повторно не берём. */
function admLocked_(fn, held) {
  if (held) return fn();
  var lock = LockService.getScriptLock();
  lock.waitLock(8000);
  try { return fn(); } finally { lock.releaseLock(); }
}

// ================================================================ кто есть кто

/** Активный сотрудник по Telegram ID. Корневой руководитель (ENV_ADMIN_TG) — всегда, даже если листы пусты. */
function admStaffByTg_(tg) {
  tg = String(tg || '');
  if (!tg) return null;
  var data = admData_(), s = null;
  data.staff.forEach(function (x) { if (x.tg === tg) s = x; });
  if (tg === admRoot_()) return { tg: tg, name: s ? s.name : 'Руководитель', user: s ? s.user : '', role: 'lead', status: 'активен', root: true, row: s ? s.row : 0 };
  if (!s || s.status !== 'активен' || !data.roles[s.role]) return null;
  return s;
}

function admCtx_(st) {
  var data = admData_(), role = data.roles[st.role] || { id: st.role, name: '—', perms: [] }, all = role.perms.indexOf('*') >= 0;
  return { tg: st.tg, name: st.name, user: st.user, role: role.id, roleName: role.name, all: all, root: !!st.root,
    perms: all ? admKeys_() : role.perms.filter(function (p) { return admKeys_().indexOf(p) >= 0; }) };
}
function admCan_(ctx, perm) { return ctx.all || ctx.perms.indexOf(perm) >= 0; }
/** perms ⊆ того, что есть у самого сотрудника (нельзя выдать больше, чем имеешь). */
function admSubset_(ctx, perms) { return ctx.all || perms.every(function (p) { return ctx.perms.indexOf(p) >= 0; }); }

// ================================================================ аудит

function admAudit_(actor, action, target, details, result) {
  try {
    var data = admData_(), role = actor && data.roles[actor.role];
    admSheet_('audit').appendRow([new Date(), String(actor && actor.tg || ''), String(actor && actor.name || ''), role ? role.name : String(actor && actor.roleName || ''),
      action, String(target || '').slice(0, 120), String(details || '').slice(0, 400), result || 'ок']);
  } catch (e) { console.error('аудит: ' + e); }
}

// ================================================================ вход

/** Одноразовая ссылка на панель: действует 10 минут, открывается один раз; не чаще 5 ссылок за 10 минут. */
function admIssueLink_(st) {
  var cache = CacheService.getScriptCache(), rk = 'adm_rl_' + st.tg, rl = Number(cache.get(rk) || 0);
  if (rl >= 5) return null;
  cache.put(rk, String(rl + 1), 600);
  var token = admRand_(32);
  cache.put('adm_t_' + admHash_(token), JSON.stringify({ tg: st.tg }), 600);
  return CONFIG.WEBAPP_URL + '?page=admin&t=' + token;
}

/** Одноразовый вход по токену. @return {st, meta} или null; meta — какие сообщения чата потом убрать. */
function admRedeem_(token) {
  if (!/^[a-f0-9]{32}$/.test(String(token || ''))) return null;
  var cache = CacheService.getScriptCache(), k = 'adm_t_' + admHash_(token), c = cache.get(k);
  if (!c) return null;
  cache.remove(k);                                             // одноразовая
  var rec = JSON.parse(c), st = admStaffByTg_(rec.tg);
  return st ? { st: st, meta: rec.meta || null } : null;
}

/** Дописать к выданному токену, какие сообщения чата убрать после входа (токен хранится хешем). */
function admTokenMeta_(token, meta) {
  var cache = CacheService.getScriptCache(), k = 'adm_t_' + admHash_(token), c = cache.get(k);
  if (!c) return;
  var rec = JSON.parse(c); rec.meta = meta;
  cache.put(k, JSON.stringify(rec), 600);
}

/** Удалить сообщения чата (ошибки Telegram игнорируем: сообщение могли убрать руками). */
function admDeleteMsgs_(meta) {
  (meta && meta.msgs || []).forEach(function (id) { try { tg_('deleteMessage', { chat_id: meta.chat, message_id: Number(id) }); } catch (e) {} });
}

/** JSON для вставки в <script>: символы < > & и разделители строк экранируются, чужое имя не выйдет из тега. */
function admJson_(v) {
  return JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

function admNewSession_(st) {
  var key = admRand_(32);
  CacheService.getScriptCache().put('adm_s_' + key, JSON.stringify({ tg: st.tg }), 21600);
  return key;
}

/** Сеанс → контекст сотрудника (права берутся заново: отозвали доступ — действует сразу). */
function admSession_(key) {
  if (!/^[a-f0-9]{32}$/.test(String(key || ''))) return null;
  var cache = CacheService.getScriptCache(), c = cache.get('adm_s_' + key);
  if (!c) return null;
  var st = admStaffByTg_(JSON.parse(c).tg);
  if (!st) return null;
  cache.put('adm_s_' + key, c, 21600);                          // сеанс продлевается, пока работают
  return admCtx_(st);
}

function admTouch_(st) {
  try {
    if (!st || !st.row) return;
    var sh = admSheet_('staff'), cur = sh.getRange(st.row, 8).getValue();
    if (cur instanceof Date && Date.now() - cur.getTime() < 600000) return;
    sh.getRange(st.row, 8).setValue(new Date());
  } catch (e) {}
}

/** Страница панели. Открывается только по токену из бота. */
function admPage_(e) {
  var red = null, st = null;
  try { red = admRedeem_(String((e && e.parameter && e.parameter.t) || '')); st = red && red.st; } catch (err) { console.error('admPage_: ' + err); }
  if (!st) {
    return HtmlService.createHtmlOutput('<meta name="viewport" content="width=device-width, initial-scale=1"><body style="font-family:sans-serif;padding:28px">' +
      '<h3>Ссылка устарела</h3><p>Напишите боту <b>/admin</b> — он пришлёт новую.</p></body>').setTitle('Нуль Забот');
  }
  var key = admNewSession_(st);
  admTouch_(st);
  admAudit_({ tg: st.tg, name: st.name, role: st.role }, 'admin.login', '', '');
  var tpl;
  try { tpl = HtmlService.createTemplateFromFile('AdminApp'); }
  catch (err) { return HtmlService.createHtmlOutput('В проекте нет файла AdminApp.html — добавьте его (Файл → Создать → HTML) и сделайте новое развёртывание.'); }
  var clean = !!(red.meta && ADM_CLEAN_MODE === 'now');
  if (clean) CacheService.getScriptCache().put('adm_c_' + key, JSON.stringify(red.meta), 3600);
  tpl.SESSION_JSON = admJson_(key);
  tpl.ME_JSON = admJson_(admMe_(admCtx_(st)));                  // данные для первого экрана — сразу в странице, без лишнего обращения к серверу
  tpl.CLEAN_JSON = clean ? 'true' : 'false';
  return tpl.evaluate().setTitle('Нуль Забот | Управление').addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// ================================================================ бот: /admin и приглашения

function admBotCommand_(chat, from, userMsgId) {
  var st = admStaffByTg_(from.id);
  if (!st) return 'админка: нет доступа';                       // посторонним не отвечаем вовсе
  var cache = CacheService.getScriptCache(), lk = 'adm_last_' + st.tg, prev = cache.get(lk);
  if (prev) { try { admDeleteMsgs_(JSON.parse(prev)); } catch (e) {} cache.remove(lk); }      // прошлая неоткрытая ссылка и её /admin — убираем
  var url = admIssueLink_(st);
  if (!url) { send_(String(chat.id), '⏳ Слишком много запросов. Подождите несколько минут.'); return 'админка: лимит ссылок'; }
  var r = send_(String(chat.id), '🔐 <b>Панель управления</b>\nСсылка действует 10 минут и открывается один раз.', null,
    { inline_keyboard: [[{ text: 'Открыть панель', web_app: { url: url } }]] });
  var meta = { chat: String(chat.id), msgs: [userMsgId, r && r.ok && r.result ? r.result.message_id : null].filter(Boolean) };
  admTokenMeta_(url.match(/t=([a-f0-9]{32})/)[1], meta);
  cache.put(lk, JSON.stringify(meta), 21600);
  return 'админка: ссылка выдана';
}

/** /start staff_<токен> — человек принимает приглашение руководителя. */
function admBotInvite_(chat, from, token) {
  var cid = String(chat.id), hash = admHash_(token), res = null;
  admLocked_(function () {
    var sh = admSheet_('invites'), rows = admRows_('invites'), data = admData_(true), idx = -1;
    rows.forEach(function (r, i) { if (String(r[1]) === hash) idx = i; });
    var r = idx >= 0 ? rows[idx] : null;
    if (!r || String(r[6]) !== 'активно' || Number(r[5]) < Date.now() || !data.roles[String(r[2])]) { res = { bad: true }; return; }
    if (admStaffByTg_(from.id)) { res = { already: true }; return; }
    var name = [from.first_name, from.last_name].filter(Boolean).join(' ') || 'Без имени', user = from.username ? '@' + from.username : '';
    var existing = null; data.staff.forEach(function (s) { if (s.tg === String(from.id)) existing = s; });
    if (existing) {
      var ssh = admSheet_('staff');
      ssh.getRange(existing.row, 2, 1, 4).setValues([[name, user, String(r[2]), 'активен']]);
    } else {
      admSheet_('staff').appendRow([String(from.id), name, user, String(r[2]), 'активен', String(r[3]), new Date(), '', String(r[9] || '')]);
    }
    sh.getRange(idx + 2, 7, 1, 3).setValues([['использовано', String(from.id), new Date()]]);
    admDrop_();
    res = { ok: true, role: data.roles[String(r[2])], by: String(r[3]), name: name, user: user };
  }, true);
  if (res.bad) { send_(cid, '⚠️ Приглашение недействительно или истекло. Попросите руководителя создать новое.'); return 'приглашение: недействительно'; }
  if (res.already) { send_(cid, 'Вы уже в команде. Чтобы открыть панель, напишите /admin.'); return 'приглашение: уже сотрудник'; }
  admAudit_({ tg: String(from.id), name: res.name, role: res.role.id }, 'invite.used', res.role.name, 'принял приглашение ' + res.user);
  send_(cid, '✅ Готово! Вы в команде как «' + esc_(res.role.name) + '».\nЧтобы открыть панель, напишите /admin.');
  try { send_(res.by, '👤 Новый сотрудник: <b>' + esc_(res.name) + '</b> ' + esc_(res.user) + ' — роль «' + esc_(res.role.name) + '».'); } catch (e) {}
  return 'приглашение: принято';
}

// ================================================================ единственная точка входа со страницы

var ADM_ACTIONS = {
  'me': { perm: '', fn: function (c, p) { return admMe_(c); } },
  'chat.cleanup': { perm: '', fn: function (c, p, s) { return admCleanup_(c, s); } },
  'perms.catalog': { perm: 'staff.manage', fn: function (c, p) { return { perms: ADM_PERMS }; } },
  'staff.list': { perm: 'staff.manage', fn: function (c, p) { return admStaffList_(c); } },
  'staff.setRole': { perm: 'staff.manage', fn: function (c, p) { return admStaffSetRole_(c, p); } },
  'staff.setStatus': { perm: 'staff.manage', fn: function (c, p) { return admStaffSetStatus_(c, p); } },
  'roles.list': { perm: 'staff.manage', fn: function (c, p) { return admRolesList_(c); } },
  'roles.save': { perm: 'staff.manage', fn: function (c, p) { return admRoleSave_(c, p); } },
  'roles.delete': { perm: 'staff.manage', fn: function (c, p) { return admRoleDelete_(c, p); } },
  'invite.create': { perm: 'staff.manage', fn: function (c, p) { return admInviteCreate_(c, p); } },
  'invite.list': { perm: 'staff.manage', fn: function (c, p) { return admInviteList_(c); } },
  'invite.revoke': { perm: 'staff.manage', fn: function (c, p) { return admInviteRevoke_(c, p); } },
  'audit.list': { perm: 'audit.view', fn: function (c, p) { return admAuditList_(c, p); } },
  'sandbox.parse': { perm: 'sandbox.use', fn: function (c, p) { return admSandbox_(c, p); } },
  'tickets.list': { perm: 'tickets.view', fn: function (c, p) { return admTicketsList_(c, p); } },
  'tickets.reply': { perm: 'tickets.reply', fn: function (c, p) { return admTicketsReply_(c, p); } },
  'tickets.close': { perm: 'tickets.close', fn: function (c, p) { return admTicketsClose_(c, p); } },
  'unknowns.list': { perm: 'unknowns.view', fn: function (c, p) { return admUnknownsList_(c, p); } },
  'unknowns.resolve': { perm: 'unknowns.resolve', fn: function (c, p) { return admUnknownsResolve_(c, p); } },
  'unknowns.dismiss': { perm: 'unknowns.resolve', fn: function (c, p) { return admUnknownsDismiss_(c, p); } },
  'dict.list': { perm: 'dict.view', fn: function (c, p) { return admDictList_(c, p); } },
  'dict.moderate': { perm: 'dict.moderate', fn: function (c, p) { return admDictModerate_(c, p); } },
  'families.list': { perm: 'families.view', fn: function (c, p) { return admFamiliesList_(c, p); } },
  'families.get': { perm: 'families.view', fn: function (c, p) { return admFamilyGet_(c, p); } },
  'families.catalog': { perm: 'families.view', fn: function (c, p) { return admFamiliesCatalog_(c); } },
  'families.apply': { perm: 'families.view', fn: function (c, p) { return admFamilyApply_(c, p); } },
  'families.pause': { perm: 'families.pause', fn: function (c, p) { return admFamilyPause_(c, p); } },
  'config.list': { perm: 'config.view', fn: function (c, p) { return admConfigList_(c); } },
  'config.save': { perm: 'config.edit', fn: function (c, p) { return admConfigSave_(c, p); } },
  'promo.list': { perm: 'promo.manage', fn: function (c, p) { return admPromoList_(c); } },
  'promo.create': { perm: 'promo.manage', fn: function (c, p) { return admPromoCreate_(c, p); } },
  'promo.toggle': { perm: 'promo.manage', fn: function (c, p) { return admPromoToggle_(c, p); } },
  'referrals.list': { perm: 'referrals.view', fn: function (c, p) { return admRefList_(c); } },
  'referrals.rules': { perm: 'referrals.manage', fn: function (c, p) { return admRefRules_(c, p); } },
  'health.list': { perm: 'health.view', fn: function (c, p) { return admHealthList_(c, p); } },
  'health.check': { perm: 'health.view', fn: function (c, p) { return admHealthCheck_(c, p); } },
  'load.stats': { perm: 'health.view', fn: function (c, p) { return admLoadStats_(c, p); } },
  'backups.list': { perm: 'backups.view', fn: function (c, p) { return admBackupsList_(c, p); } },
  'backups.snap': { perm: 'backups.view', fn: function (c, p) { return admBackupsSnap_(c, p); } },
  'backups.restore': { perm: 'backups.rollback', fn: function (c, p) { return admBackupsRestore_(c, p); } },
  'stats.dashboard': { perm: 'stats.view', fn: function (c, p) { return admStatsDashboard_(c); } },
  'stats.analytics': { perm: 'stats.view', fn: function (c, p) { return admAnalytics_(c, p); } },
  'broadcasts.list': { perm: 'broadcasts.view', fn: function (c, p) { return admBroadcastsList_(c, p); } },
  'broadcasts.preview': { perm: 'broadcasts.view', fn: function (c, p) { return admBroadcastPreview_(c, p); } },
  'broadcasts.start': { perm: 'broadcasts.send', fn: function (c, p) { return admBroadcastStart_(c, p); } },
  'broadcasts.stop': { perm: 'broadcasts.send', fn: function (c, p) { return admBroadcastStop_(c); } },
  'broadcasts.report': { perm: 'broadcasts.view', fn: function (c, p) { return admBroadcastReport_(c, p); } }
};

/** ЕДИНСТВЕННАЯ публичная функция панели: проверяет сеанс и право, выполняет действие, пишет аудит. */
function adminCall(session, action, payload) {
  try {
    var ctx = admSession_(session);
    if (!ctx) return { ok: false, code: 'session', error: 'Сеанс истёк. Напишите боту /admin.' };
    var def = ADM_ACTIONS[String(action)];
    if (!def) return { ok: false, code: 'unknown', error: 'Неизвестное действие' };
    if (def.perm && !admCan_(ctx, def.perm)) {
      admAudit_(ctx, 'denied', String(action), 'нет права ' + def.perm, 'отказ');
      return { ok: false, code: 'forbidden', error: 'Недостаточно прав' };
    }
    return { ok: true, data: def.fn(ctx, payload || {}, session) };
  } catch (err) {
    var known = err && err.admMsg;
    if (!known) console.error('adminCall ' + action + ': ' + (err && err.stack || err));
    return { ok: false, code: known ? 'invalid' : 'error', error: known || 'Ошибка сервера' };
  }
}

// ================================================================ действия

/** Страница открылась — убираем из чата сообщение /admin и «Панель управления…» (один раз на сеанс). */
function admCleanup_(c, session) {
  var cache = CacheService.getScriptCache(), k = 'adm_c_' + session, v = cache.get(k), n = 0;
  if (!v) return { deleted: 0 };
  cache.remove(k);
  var meta = JSON.parse(v), last = cache.get('adm_last_' + c.tg);
  if (last && last === JSON.stringify(meta)) cache.remove('adm_last_' + c.tg);          // запись о более новой ссылке не трогаем
  admDeleteMsgs_(meta); n = (meta.msgs || []).length;
  return { deleted: n };
}

function admMe_(c) {
  var today = admNow_().slice(0, 10), mine = 0, by = {};
  try {
    var sh = admSheet_('audit'), last = sh.getLastRow(), from = Math.max(2, last - 400), n = last - from + 1;
    if (n > 0) sh.getRange(from, 1, n, 8).getValues().forEach(function (r) {
      if (String(r[1]) === c.tg && admTxt_(r[0]).slice(0, 10) === today && r[4] !== 'admin.login' && r[4] !== 'denied') { mine++; by[r[4]] = (by[r[4]] || 0) + 1; }
    });
  } catch (e) {}
  return { tg: c.tg, name: c.name, role: { id: c.role, name: c.roleName }, root: c.root, all: c.all, perms: c.perms,
    bot: tBotName_(), version: VERSION, today: { actions: mine, by: by },
    tickets: admSafeTickets_(c),
    soon: [] };
}

function admStaffList_(c) {
  var data = admData_(), list = [], seen = {};
  list.push({ tg: admRoot_(), name: 'Руководитель', user: '', role: 'lead', status: 'активен', root: true, seen: '', added: '', note: 'Корневой доступ (ENV_ADMIN_TG)' });
  data.staff.forEach(function (s) {
    if (s.tg === admRoot_()) { list[0].name = s.name || list[0].name; list[0].user = s.user; list[0].seen = s.seen; return; }
    list.push({ tg: s.tg, name: s.name, user: s.user, role: s.role, status: s.status, root: false, seen: s.seen, added: s.added, note: s.note });
  });
  return { staff: list, roles: Object.keys(data.roles).map(function (id) { return { id: id, name: data.roles[id].name }; }) };
}

function admTarget_(c, tg, data) {
  tg = String(tg || '');
  if (tg === admRoot_()) admFail_('Корневого руководителя менять нельзя');
  if (tg === c.tg) admFail_('Свой доступ менять нельзя');
  var s = null; data.staff.forEach(function (x) { if (x.tg === tg) s = x; });
  if (!s) admFail_('Сотрудник не найден');
  var cur = data.roles[s.role];
  if (!c.all && cur && cur.perms.indexOf('*') >= 0) admFail_('Менять руководителей может только руководитель');
  return s;
}

function admStaffSetRole_(c, p) {
  return admLocked_(function () {
    var data = admData_(true), s = admTarget_(c, p.tg, data), role = data.roles[String(p.role)];
    if (!role) admFail_('Такой роли нет');
    if (!admSubset_(c, role.perms.indexOf('*') >= 0 ? ['*'] : role.perms) && !c.all) admFail_('Нельзя выдать больше прав, чем есть у вас');
    var old = data.roles[s.role] ? data.roles[s.role].name : s.role;
    admSheet_('staff').getRange(s.row, 4).setValue(role.id); admDrop_();
    admAudit_(c, 'staff.setRole', s.name + ' (' + s.tg + ')', old + ' → ' + role.name);
    return { ok: true };
  });
}

function admStaffSetStatus_(c, p) {
  return admLocked_(function () {
    var data = admData_(true), s = admTarget_(c, p.tg, data), st = String(p.status);
    if (st !== 'активен' && st !== 'отключён') admFail_('Неверный статус');
    admSheet_('staff').getRange(s.row, 5).setValue(st); admDrop_();
    admAudit_(c, st === 'активен' ? 'staff.restore' : 'staff.revoke', s.name + ' (' + s.tg + ')', '');
    return { ok: true };
  });
}

function admRolesList_(c) {
  var data = admData_(), count = {};
  data.staff.forEach(function (s) { count[s.role] = (count[s.role] || 0) + 1; });
  return { roles: Object.keys(data.roles).map(function (id) {
    var r = data.roles[id];
    return { id: id, name: r.name, desc: r.desc, system: r.system, all: r.perms.indexOf('*') >= 0, perms: r.perms, members: count[id] || 0 };
  }), perms: ADM_PERMS };
}

function admRoleSave_(c, p) {
  return admLocked_(function () {
    var data = admData_(true), id = String(p.id || ''), isNew = !id, name = String(p.name || '').replace(/\s+/g, ' ').trim(), desc = String(p.desc || '').trim().slice(0, 140);
    if (name.length < 2 || name.length > 40) admFail_('Название роли — от 2 до 40 знаков');
    Object.keys(data.roles).forEach(function (rid) { if (rid !== id && data.roles[rid].name.toLowerCase() === name.toLowerCase()) admFail_('Роль с таким названием уже есть'); });
    var perms = (Array.isArray(p.perms) ? p.perms : []).map(String).filter(function (x, i, a) { return a.indexOf(x) === i; });
    perms.forEach(function (k) { if (admKeys_().indexOf(k) < 0) admFail_('Неизвестное право: ' + k); });
    var sh = admSheet_('roles'), old = isNew ? null : data.roles[id];
    if (!isNew && !old) admFail_('Роль не найдена');
    if (id === 'lead') {                                          // руководителю можно менять только название и описание
      if (!c.all) admFail_('Роль руководителя меняет только руководитель');
      sh.getRange(old.row, 2).setValue(name); sh.getRange(old.row, 5).setValue(desc); admDrop_();
      admAudit_(c, 'role.save', name, 'переименована/описание (права неизменны)');
      return { id: 'lead' };
    }
    if (!c.all) {
      if (!admSubset_(c, perms)) admFail_('Нельзя выдать права, которых нет у вас');
      if (old && !admSubset_(c, old.perms)) admFail_('Эта роль содержит права, которых нет у вас');
    }
    if (isNew) {
      id = 'r' + admRand_(8);
      sh.appendRow([id, name, perms.join(','), '', desc, new Date(), c.name]);
    } else {
      sh.getRange(old.row, 2, 1, 4).setValues([[name, perms.join(','), old.system ? 'да' : '', desc]]);
    }
    admDrop_();
    var added = perms.filter(function (k) { return !old || old.perms.indexOf(k) < 0; }), removed = old ? old.perms.filter(function (k) { return perms.indexOf(k) < 0; }) : [];
    admAudit_(c, isNew ? 'role.create' : 'role.save', name, (added.length ? '+' + added.join(',') : '') + (removed.length ? ' −' + removed.join(',') : '') || 'без изменения прав');
    return { id: id };
  });
}

function admRoleDelete_(c, p) {
  return admLocked_(function () {
    var data = admData_(true), id = String(p.id || ''), r = data.roles[id];
    if (!r) admFail_('Роль не найдена');
    if (id === 'lead' || r.system) admFail_('Роль руководителя удалить нельзя');
    if (!c.all && !admSubset_(c, r.perms)) admFail_('Эта роль содержит права, которых нет у вас');
    var members = data.staff.filter(function (s) { return s.role === id; }).length;
    if (members) admFail_('В роли есть сотрудники (' + members + ') — сначала переведите их в другую');
    admSheet_('roles').deleteRow(r.row); admDrop_();
    admAudit_(c, 'role.delete', r.name, '');
    return { ok: true };
  });
}

function admInviteCreate_(c, p) {
  return admLocked_(function () {
    var data = admData_(true), role = data.roles[String(p.role)], hours = Math.max(1, Math.min(168, Number(p.hours) || 24)), note = String(p.note || '').trim().slice(0, 60);
    if (!role) admFail_('Выберите роль');
    if (!c.all && !admSubset_(c, role.perms)) admFail_('Нельзя пригласить в роль с правами, которых нет у вас');
    var active = admRows_('invites').filter(function (r) { return String(r[6]) === 'активно' && Number(r[5]) > Date.now(); }).length;
    if (active >= 20) admFail_('Слишком много активных приглашений — отзовите ненужные');
    var token = admRand_(32), id = 'i' + admRand_(6);
    admSheet_('invites').appendRow([id, admHash_(token), role.id, c.tg, new Date(), Date.now() + hours * 3600000, 'активно', '', '', note]);
    admAudit_(c, 'invite.create', role.name, hours + ' ч' + (note ? ', ' + note : ''));
    return { id: id, link: 'https://t.me/' + tBotName_() + '?start=staff_' + token, role: role.name, hours: hours };
  });
}

function admInviteList_(c) {
  var data = admData_(), out = [];
  admRows_('invites').forEach(function (r) {
    var status = String(r[6]);
    if (status === 'активно' && Number(r[5]) < Date.now()) status = 'истекло';
    out.push({ id: String(r[0]), role: data.roles[String(r[2])] ? data.roles[String(r[2])].name : String(r[2]), status: status, created: admTxt_(r[4]),
      expires: Utilities.formatDate(new Date(Number(r[5])), CONFIG.TZ, 'dd.MM.yyyy HH:mm'), usedBy: String(r[7] || ''), note: String(r[9] || '') });
  });
  return { invites: out.reverse().slice(0, 50) };
}

function admInviteRevoke_(c, p) {
  return admLocked_(function () {
    var rows = admRows_('invites'), idx = -1;
    rows.forEach(function (r, i) { if (String(r[0]) === String(p.id)) idx = i; });
    if (idx < 0) admFail_('Приглашение не найдено');
    if (String(rows[idx][6]) !== 'активно') admFail_('Приглашение уже не действует');
    admSheet_('invites').getRange(idx + 2, 7).setValue('отозвано');
    admAudit_(c, 'invite.revoke', String(p.id), '');
    return { ok: true };
  });
}

/** Журнал: новые сверху; page — страница (по limit, по умолчанию 50). Смотрятся последние 2000 записей. */
function admAuditList_(c, p) {
  var sh = admSheet_('audit'), last = sh.getLastRow(), size = Math.max(10, Math.min(300, Number(p.limit) || ADM_PAGE)), all = [];
  var from = Math.max(2, last - 2000 + 1), n = last - from + 1, tgF = String(p.tg || ''), actF = String(p.action || '').toLowerCase();
  if (n > 0) {
    var v = sh.getRange(from, 1, n, 8).getValues();
    for (var i = v.length - 1; i >= 0; i--) {
      var r = v[i];
      if (tgF && String(r[1]) !== tgF) continue;
      if (actF && String(r[4]).toLowerCase().indexOf(actF) < 0) continue;
      all.push({ time: admTxt_(r[0]), tg: String(r[1]), name: String(r[2]), role: String(r[3]), action: String(r[4]), target: String(r[5]), details: String(r[6]), result: String(r[7]) });
    }
  }
  var pg = admPaging_(all.length, p.page, size);
  var data = admData_(), people = {};
  people[admRoot_()] = 'Руководитель';
  data.staff.forEach(function (s) { people[s.tg] = s.name; });
  return { rows: all.slice(pg.from, pg.to), page: pg.page, pages: pg.pages, total: pg.total, people: Object.keys(people).map(function (t) { return { tg: t, name: people[t] }; }) };
}

/** Песочница: как бот разберёт фразу по общему словарю (без записи куда-либо). */
function admSandbox_(c, p) {
  var text = String(p.text || '').slice(0, 2000), lang = /^(ru|uz|en)$/.test(String(p.lang)) ? String(p.lang) : 'ru';
  if (!text.trim()) admFail_('Введите фразу');
  var G = xdGroups_(), groups = {}, rules = [];
  G.list.forEach(function (g) { groups[g.gid] = g; });
  tGlobalRules_().forEach(function (r) {
    var g = r[2] ? G.byName[xdKey_(r[2])] : null;
    rules.push({ word: r[0], match: r[1], gid: g ? g.gid : '', who: r[3], where: r[4], fb: xdKey_(r[5]) === 'да',
      exc: String(r[6] || '').split(',').map(function (x) { return x.trim(); }).filter(String), author: r[7], status: 'постоянное', object: r[8] || '', row: 0 });
  });
  var comp = xdCompile(rules, groups);
  try { xkSetExtraUnits(tExtraUnits_()); } catch (e) {}
  var res = xkApplyMessage([], { id: 'sandbox', date: new Date(), author: 'Песочница', text: text }, { isEdit: false, force: true, editDate: null });
  var rows = res.add.map(function (r) {
    var cl = xdClassify(r.category, r.type === 'Доход' ? 'приход' : 'трата', 'Песочница', comp);
    return { date: Utilities.formatDate(r.date, CONFIG.TZ, 'dd.MM.yyyy'), type: r.type, amount: r.amount, amountText: xkFmt(r.amount) + ' сум', category: String(r.category),
      group: (cl.gid && cl.gid !== XD_UNLABELED) ? xdGroupName_(cl.gid, lang) : '', gid: cl.gid || '', typo: !!cl.typo,
      mixed: (cl.mixed || []).map(function (g) { return xdGroupName_(g, lang); }), unknown: cl.unknown || [],
      rules: (cl.rules || []).map(function (x) { return x.word; }).filter(function (w, i, a) { return a.indexOf(w) === i; }), flag: String(r.flag || '') };
  });
  return { rows: rows, note: rows.length ? '' : 'Суммы не найдено или это план (например «надо купить…»): бот такое не записывает.' };
}


// ================================================================ ПАКЕТ 2: поддержка, непонятые фразы, словарь

/** Уведомить сотрудников, у которых есть право perm (не больше 10 человек). Ошибки доставки не мешают работе. */
function admNotify_(perm, html) {
  var data = admData_(), seen = {}, n = 0, ids = [admRoot_()];
  data.staff.forEach(function (s) { ids.push(s.tg); });
  ids.forEach(function (tg) {
    if (!tg || seen[tg] || n >= 10) return;
    seen[tg] = true;
    var st = admStaffByTg_(tg);
    if (!st || !admCan_(admCtx_(st), perm)) return;
    try { send_(tg, html); n++; } catch (e) {}
  });
}

function admTickets_() {
  var sh = tTicketSheet_(), n = sh.getLastRow() - 1;
  if (n < 1) return [];
  var from = Math.max(2, sh.getLastRow() - 2999);               // последние 3000 обращений: старше — давно закрыты
  return sh.getRange(from, 1, sh.getLastRow() - from + 1, T_TICKET_HEADERS.length).getValues().map(function (r, i) {
    return { row: from + i, id: String(r[0]), time: admTxt_(r[1]), famId: String(r[2]), famName: String(r[3]), chatId: String(r[4]), userId: String(r[5]),
      text: String(r[6]), status: String(r[7]), reply: String(r[8] || ''), by: String(r[9] || ''), msgId: r[11], author: String(r[12] || ''), lang: String(r[13] || '') };
  }).filter(function (t) { return t.id; });
}

/** Счётчик для значка вкладки; сбой листа «Тикеты» не должен ронять всю панель. */
function admSafeTickets_(c) {
  try { return admCan_(c, 'tickets.view') ? admTicketCounts_().open : 0; } catch (e) { console.error('tickets count: ' + e); return 0; }
}

/** Сколько обращений в каждом статусе — читается один столбец «Статус», а не весь лист. */
function admTicketCounts_() {
  var out = { open: 0, work: 0, closed: 0 }, sh = tTicketSheet_(), n = sh.getLastRow() - 1;
  if (n > 0) sh.getRange(2, 8, n, 1).getValues().forEach(function (r) { var s = String(r[0]); if (s === 'открыт') out.open++; else if (s === 'в работе') out.work++; else if (s) out.closed++; });
  return out;
}

var ADM_PAGE = 50;
/** Номер страницы (с 1), число страниц и границы среза. */
function admPaging_(total, page, size) {
  size = size || ADM_PAGE;
  var pages = Math.max(1, Math.ceil(total / size)), pg = Math.min(Math.max(1, Number(page) || 1), pages);
  return { page: pg, pages: pages, from: (pg - 1) * size, to: Math.min(total, pg * size), total: total };
}

/** Читает указанные строки листа (номера строк): подряд идущие куски — одним чтением, «дыры» до 30 строк тоже. */
function admReadRows_(sh, rows, ncols) {
  var out = {}, sorted = rows.slice().sort(function (a, b) { return a - b; }), i = 0;
  while (i < sorted.length) {
    var start = sorted[i], end = start;
    i++;
    while (i < sorted.length && sorted[i] - end <= 30) { end = sorted[i]; i++; }
    sh.getRange(start, 1, end - start + 1, ncols).getValues().forEach(function (v, k) { out[start + k] = v; });
  }
  return out;
}

/** Очередь поддержки: сначала новые («открыт»), потом «в работе»; внутри — по времени обращения (старые выше). */
function admTicketsList_(c, p) {
  var all = admTickets_(), closed = String(p.filter) === 'closed', counts = { open: 0, work: 0, closed: 0 };
  all.forEach(function (t) { if (t.status === 'открыт') counts.open++; else if (t.status === 'в работе') counts.work++; else counts.closed++; });
  var list = all.filter(function (t) { return closed ? t.status === 'закрыт' : (t.status === 'открыт' || t.status === 'в работе'); });
  if (closed) list = list.reverse(); else list.sort(function (a, b) { return (a.status === b.status ? a.row - b.row : (a.status === 'открыт' ? -1 : 1)); });
  var pg = admPaging_(list.length, p.page);
  return { tickets: list.slice(pg.from, pg.to).map(function (t) {
    return { id: t.id, time: t.time, famId: t.famId, famName: t.famName, group: /^-/.test(t.chatId), author: t.author, text: t.text, status: t.status, reply: t.reply, by: t.by };
  }), counts: counts, page: pg.page, pages: pg.pages, total: pg.total, canReply: admCan_(c, 'tickets.reply'), canClose: admCan_(c, 'tickets.close') };
}

function admTicketFind_(sh, id) {
  var n = sh.getLastRow() - 1, rows = n > 0 ? sh.getRange(2, 1, n, T_TICKET_HEADERS.length).getValues() : [];
  for (var i = 0; i < rows.length; i++) if (String(rows[i][0]) === String(id)) return { row: i + 2, v: rows[i] };
  admFail_('Обращение не найдено');
}

/** Ответ уходит в тот же чат ответом на сообщение человека, на языке его семьи. Закрыть вместе с ответом — только с правом tickets.close. */
function admTicketsReply_(c, p) {
  return admLocked_(function () {
    var text = String(p.text || '').trim(), close = !!p.close;
    if (!text) admFail_('Текст ответа пуст');
    if (text.length > 1500) admFail_('Ответ слишком длинный (до 1500 знаков)');
    if (close && !admCan_(c, 'tickets.close')) admFail_('Закрывать обращения вам нельзя — отправьте ответ без закрытия');
    var sh = tTicketSheet_(), t = admTicketFind_(sh, p.id), v = t.v;
    if (String(v[7]) === 'закрыт') admFail_('Обращение уже закрыто');
    var lang = /^(ru|uz|en)$/.test(String(v[13])) ? String(v[13]) : 'ru';
    var r = send_(String(v[4]), '👨‍💻 <b>' + L('ticket_reply_head', null, lang) + ':</b>\n' + esc_(text), Number(v[11]) || null);
    if (!r || !r.ok) admFail_('Telegram не принял ответ' + (r && r.description ? ': ' + r.description : '') + '. Возможно, бота удалили из чата.');
    var status = close ? 'закрыт' : 'в работе', prev = String(v[8] || '');
    sh.getRange(t.row, 8, 1, 4).setValues([[status, (prev ? prev + '\n— ' : '') + text, c.name, new Date()]]);
    admAudit_(c, 'ticket.reply', 'Тикет ' + p.id, (close ? 'ответил и закрыл' : 'ответил') + ' — ' + String(v[3]));
    return { status: status };
  });
}

function admTicketsClose_(c, p) {
  return admLocked_(function () {
    var sh = tTicketSheet_(), t = admTicketFind_(sh, p.id);
    if (String(t.v[7]) === 'закрыт') admFail_('Обращение уже закрыто');
    sh.getRange(t.row, 8).setValue('закрыт');
    sh.getRange(t.row, 10, 1, 2).setValues([[c.name, new Date()]]);
    admAudit_(c, 'ticket.close', 'Тикет ' + p.id, 'закрыт без ответа — ' + String(t.v[3]));
    return { ok: true };
  });
}

function admUnknownSheet_() { return tAdminSheet_('Непонятые фразы', ['Когда', 'Семья', 'Фраза', 'Что не так', 'Разобрано']); }

/** Фразы, которые бот не записал (новые сверху, по 50). Название семьи видят только те, у кого есть право видеть семьи. */
function admUnknownsList_(c, p) {
  var sh = admUnknownSheet_(), n = sh.getLastRow() - 1, seeFam = admCan_(c, 'families.view'), open = [];
  if (n > 0) sh.getRange(2, 3, n, 3).getValues().forEach(function (r, i) { if (r[0] && !r[2]) open.push(i + 2); });   // столбцы «Фраза … Разобрано»
  open.reverse();
  var pg = admPaging_(open.length, p.page), want = open.slice(pg.from, pg.to), got = want.length ? admReadRows_(sh, want, 5) : {};
  var out = want.map(function (row) {
    var r = got[row];
    return { row: row, time: admTxt_(r[0]), family: seeFam ? String(r[1]) : '', phrase: String(r[2]), error: String(r[3]) };
  });
  var groups = [];
  xdGroups_().list.forEach(function (g) { if (g.kind === 'трата' || g.kind === 'приход') groups.push({ id: g.gid, name: g.names.ru, kind: g.kind }); });
  return { unknowns: out, total: pg.total, page: pg.page, pages: pg.pages, groups: groups };
}

function admGlobalWords_() {
  var have = {};
  tGlobalRules_().forEach(function (r) { have[xdKey_(r[0])] = true; });
  return have;
}

function admUnknownRow_(sh, row) {
  row = Number(row);
  if (!row || row < 2 || row > sh.getLastRow()) admFail_('Строка не найдена');
  return sh.getRange(row, 1, 1, 5).getValues()[0];
}

/** Слово или фраза → общий словарь со статусом «испытательное» (его видят все семьи, модератор может проверить в «Словаре»). */
function admUnknownsResolve_(c, p) {
  return admLocked_(function () {
    var word = xdNorm(p.word).trim(), G = xdGroups_(), g = G.byName[xdKey_(p.groupName)];
    if (word.length < 2 || word.length > 40) admFail_('Слово — от 2 до 40 знаков');
    if (!g || (g.kind !== 'трата' && g.kind !== 'приход')) admFail_('Выберите группу из списка');
    var sh = admUnknownSheet_(), r = admUnknownRow_(sh, p.row);
    if (r[4]) admFail_('Эту фразу уже разобрали');
    if (admGlobalWords_()[xdKey_(word)]) admFail_('Слово «' + word + '» уже есть в общем словаре');
    var match = word.indexOf(' ') >= 0 ? 'фраза' : (word.length <= 4 ? 'точное' : 'начало');
    tAdminSS_().getSheetByName('Общий словарь').appendRow([word, match, g.names.ru, '', '', '', '', c.name, 'испытательное', new Date(), 0, 0, '']);
    sh.getRange(Number(p.row), 5).setValue('в словарь: ' + word + ' → ' + g.names.ru + ' (' + c.name + ')');
    tResetGlobalCache_();
    admAudit_(c, 'unknown.resolve', word, '→ ' + g.names.ru);
    return { ok: true };
  });
}

/** «Пропустить»: фраза не нужна словарю (болтовня, план, ошибка ввода). */
function admUnknownsDismiss_(c, p) {
  return admLocked_(function () {
    var sh = admUnknownSheet_(), r = admUnknownRow_(sh, p.row);
    if (r[4]) admFail_('Эту фразу уже разобрали');
    sh.getRange(Number(p.row), 5).setValue('пропущено (' + c.name + ')');
    admAudit_(c, 'unknown.dismiss', String(r[2]).slice(0, 60), '');
    return { ok: true };
  });
}

/** Кандидаты «силы толпы» и общий словарь (новые сверху, по 50; q — поиск по слову или группе по всему словарю). */
function admDictList_(c, p) {
  var ss = tAdminSS_(), cs = ss.getSheetByName('Кандидаты'), cands = [], candTotal = 0, cn = cs ? cs.getLastRow() - 1 : 0;
  if (cn > 0) cs.getRange(2, 1, cn, T_CAND_HEADERS.length).getValues().forEach(function (r, i) {
    if (String(r[4]) !== 'новый') return;
    candTotal++;
    if (cands.length < 5) cands.push({ row: i + 2, word: String(r[0]), group: String(r[1]), total: r[2], agree: String(r[3]) });
  });
  var ds = ss.getSheetByName('Общий словарь'), dn = ds ? ds.getLastRow() - 1 : 0, q = xdKey_(p.q || ''), rows = [], pg;
  var mk = function (r) { return { word: String(r[0]), match: String(r[1]), group: String(r[2]), status: String(r[8]), author: String(r[7]), hits: Number(r[10]) || 0 }; };
  if (dn > 0 && q) {
    var idx = [];
    ds.getRange(2, 1, dn, 3).getValues().forEach(function (r, i) { if (r[0] && (xdKey_(r[0]).indexOf(q) >= 0 || xdKey_(r[2]).indexOf(q) >= 0)) idx.push(i + 2); });
    idx.reverse(); pg = admPaging_(idx.length, p.page);
    var want = idx.slice(pg.from, pg.to), got = want.length ? admReadRows_(ds, want, XD_DICT_HEADERS.length) : {};
    rows = want.map(function (r) { return mk(got[r]); });
  } else {
    pg = admPaging_(Math.max(0, dn), p.page);
    if (dn > 0) {
      var hi = dn + 1 - pg.from, lo = dn + 2 - pg.to;               // номера строк листа: новые — в конце
      ds.getRange(lo, 1, hi - lo + 1, XD_DICT_HEADERS.length).getValues().reverse().forEach(function (r) { if (r[0]) rows.push(mk(r)); });
    }
  }
  return { candidates: cands, candidatesTotal: candTotal, dict: rows, total: pg.total, all: Math.max(0, dn), page: pg.page, pages: pg.pages, search: !!q };
}

/** Решение по кандидату: ok — в общий словарь («постоянное»), no — отклонить, never — больше не предлагать. */
function admDictModerate_(c, p) {
  return admLocked_(function () {
    var action = String(p.action);
    if (['ok', 'no', 'never'].indexOf(action) < 0) admFail_('Неизвестное решение');
    var ss = tAdminSS_(), cs = ss.getSheetByName('Кандидаты'), row = Number(p.row);
    if (!cs || !row || row < 2 || row > cs.getLastRow()) admFail_('Кандидат не найден');
    var r = cs.getRange(row, 1, 1, T_CAND_HEADERS.length).getValues()[0];
    if (String(r[4]) !== 'новый') admFail_('По этому слову уже приняли решение');
    var word = String(r[0]);
    if (action === 'ok') {
      var g = xdGroups_().byName[xdKey_(r[1])];
      if (!g) admFail_('Группа «' + r[1] + '» не найдена — исправьте её в листе «Группы»');
      if (admGlobalWords_()[xdKey_(word)]) admFail_('Слово «' + word + '» уже есть в общем словаре');
      ss.getSheetByName('Общий словарь').appendRow([word, word.length <= 4 ? 'точное' : 'начало', g.names.ru, '', '', '', '', 'толпа', 'постоянное', new Date(), 0, 0, '']);
      tResetGlobalCache_();
    }
    cs.getRange(row, 5).setValue(action === 'ok' ? 'принят' : (action === 'no' ? 'отклонён' : 'никогда'));
    cs.getRange(row, 7).setValue(new Date());
    admAudit_(c, 'dict.moderate', word, action === 'ok' ? 'принято → ' + r[1] : (action === 'no' ? 'отклонено' : 'больше не предлагать'));
    return { ok: true };
  });
}

// ================================================================ семьи (этап 1): реестр, карточка, изменения через fmApply_

var ADM_DAY = 86400000;
/** Дата из ячейки реестра: Date, ISO-строка или «дд.мм.гггг». */
function admDate_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  var s = String(v || '').trim(), m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (!s) return null;
  var d = m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : new Date(s);
  return isNaN(d.getTime()) ? null : d;
}
function admDay_(d) { return d ? Utilities.formatDate(d, CONFIG.TZ, 'dd.MM.yyyy') : ''; }

/** Весь реестр «Семьи» (22 колонки) одним чтением + признак первой записи. Без кэша: список должен быть свежим. */
function admRegistry_() {
  var sh = tAdminSS_().getSheetByName('Семьи'), n = sh ? sh.getLastRow() - 1 : 0;
  if (n < 1) return [];
  var w = Math.min(22, sh.getLastColumn()), props = PropertiesService.getScriptProperties().getProperties(), now = Date.now();
  return sh.getRange(2, 1, n, w).getValues().map(function (r, i) {
    while (r.length < 22) r.push('');
    var chat = String(r[0] || '');
    if (!chat) return null;
    var users = {}; try { users = JSON.parse(r[7] || '{}'); } catch (e) {}
    var paid = admDate_(r[11]), created = admDate_(r[12]), act = admDate_(r[13]) || created, prefix = String(r[14] || '');
    return { row: i + 2, chat: chat, group: String(r[1]) === 'G', label: String(r[2] || ''), sheetId: String(r[3] || ''), link: String(r[4] || ''),
      architectId: String(r[5] || ''), architect: String(r[6] || ''), users: users, members: Object.keys(users).length, model: String(r[8] || 'one_pot'),
      status: String(r[9] || 'активна'), tariff: String(r[10] || 'free'), paid: paid, created: created, act: act, prefix: prefix, email: String(r[15] || ''),
      lang: String(r[16] || 'ru'), records: Number(r[17]) || 0, first: admDate_(r[18]), tags: String(r[19] || ''), note: String(r[20] || ''), paused: String(r[21] || ''),
      hasRec: prefix ? props[prefix + 'FIRST_SAVE'] !== undefined : false,
      paidLeft: paid ? Math.ceil((paid.getTime() - now) / ADM_DAY) : null,
      idleDays: act ? Math.floor((now - act.getTime()) / ADM_DAY) : null };
  }).filter(Boolean);
}

function admFamRow_(f) {
  return { chat: f.chat, label: f.label, group: f.group, architect: f.architect, members: f.members, status: f.status, tariff: f.tariff,
    paid: admDay_(f.paid), paidLeft: f.paidLeft, created: admDay_(f.created), act: admDay_(f.act), idleDays: f.idleDays, lang: f.lang,
    records: f.records, hasRec: f.hasRec, tags: f.tags, paused: f.paused, pausedOn: tPaused_(f) };
}

/** Список семей: поиск, фильтры, сортировка, страницы. */
function admFamiliesList_(c, p) {
  var all = admRegistry_(), q = String(p.q || '').trim().toLowerCase(), flag = String(p.flag || ''), tariff = String(p.tariff || ''), type = String(p.type || '');
  var counts = { all: 0, active: 0, off: 0, paused: 0, expiring: 0, expired: 0, zero: 0, idle: 0 };
  var on = function (f) { return f.status !== 'отключена'; };
  var is = {
    active: on, off: function (f) { return !on(f); },
    paused: function (f) { return on(f) && tPaused_(f); },
    expiring: function (f) { return on(f) && f.paidLeft !== null && f.paidLeft >= 0 && f.paidLeft <= 7; },
    expired: function (f) { return on(f) && f.paidLeft !== null && f.paidLeft < 0 && f.paidLeft >= -30; },
    zero: function (f) { return on(f) && !f.hasRec; },
    idle: function (f) { return on(f) && f.hasRec && f.idleDays !== null && f.idleDays >= 7; }
  };
  all.forEach(function (f) { counts.all++; Object.keys(is).forEach(function (k) { if (is[k](f)) counts[k]++; }); });
  var list = all.filter(function (f) {
    if (flag && is[flag] && !is[flag](f)) return false;
    if (tariff && f.tariff !== tariff) return false;
    if (type === 'g' && !f.group) return false;
    if (type === 'p' && f.group) return false;
    if (q && (f.label + ' ' + f.chat + ' ' + f.architect + ' ' + f.email + ' ' + f.tags).toLowerCase().indexOf(q) < 0) return false;
    return true;
  });
  var sort = String(p.sort || 'act'), t = function (d) { return d ? d.getTime() : 0; };
  list.sort(sort === 'created' ? function (a, b) { return t(b.created) - t(a.created); }
    : sort === 'paid' ? function (a, b) { return (a.paid ? t(a.paid) : 9e15) - (b.paid ? t(b.paid) : 9e15); }
    : sort === 'name' ? function (a, b) { return a.label.localeCompare(b.label); }
    : function (a, b) { return t(b.act) - t(a.act); });
  var pg = admPaging_(list.length, p.page), tariffs = {};
  all.forEach(function (f) { tariffs[f.tariff] = (tariffs[f.tariff] || 0) + 1; });
  return { items: list.slice(pg.from, pg.to).map(admFamRow_), counts: counts, tariffs: tariffs, page: pg.page, pages: pg.pages, total: pg.total };
}

/** Карточка семьи: реестр, участники, подарки, история изменений, что можно сделать. */
function admFamilyGet_(c, p) {
  var chat = String(p.chat || ''), f = admRegistry_().filter(function (x) { return x.chat === chat; })[0];
  if (!f) admFail_('Семья не найдена');
  var gifts = [], log = [];
  fmRows_('Подарки', FM_GIFT_HEADERS).forEach(function (r) {
    if (String(r[1]) === chat) gifts.push({ type: String(r[3]), what: String(r[4]), from: admDay_(admDate_(r[5])), until: admDay_(admDate_(r[6])), reason: String(r[7]), by: String(r[8]), status: String(r[10]) });
  });
  fmRows_('Изменения семей', FM_LOG_HEADERS).forEach(function (r) {
    if (String(r[2]) === chat) log.push({ time: admTxt_(r[0]), by: String(r[1]), action: String(r[4]), before: String(r[5]), after: String(r[6]), reason: String(r[7]), mode: String(r[9]), delivered: String(r[10]), comment: String(r[15] || '') });
  });
  var feats = fmFeatureGifts_(chat), active = Object.keys(feats).map(function (k) { return { key: k, until: admDay_(feats[k].until) }; });
  var out = admFamRow_(f);
  out.members = Object.keys(f.users).map(function (id) { return { id: id, name: String(f.users[id]), architect: id === f.architectId }; });
  out.model = f.model; out.email = f.email; out.note = f.note; out.first = admDay_(f.first);
  out.link = admCan_(c, 'families.open_table') ? (f.link || (f.sheetId ? 'https://docs.google.com/spreadsheets/d/' + f.sheetId : '')) : '';
  out.gifts = gifts.slice(-20).reverse(); out.log = log.slice(-20).reverse(); out.features = active;
  out.monthDays = fmMonthDays_(chat);
  return out;
}

/** Справочники для формы изменений: тарифы, функции, шаблоны причин и права текущего сотрудника. */
function admFamiliesCatalog_(c) {
  fmSetup_();
  var feats = fmFeatures_(), tpls = fmTemplates_(), tariffs = fmTariffs_();
  return {
    tariffs: Object.keys(tariffs).map(function (k) { return tariffs[k]; }),
    features: Object.keys(feats).filter(function (k) { return feats[k].status === 'работает'; }).map(function (k) { return { key: k, name: feats[k].names.ru }; }),
    templates: Object.keys(tpls).filter(function (k) { return tpls[k].active; }).map(function (k) { return { key: k, name: tpls[k].name, acts: tpls[k].acts, voice: tpls[k].voice }; }),
    actions: Object.keys(FM_ACTIONS).map(function (k) { return { key: k, title: FM_ACTIONS[k].title, perm: FM_ACTIONS[k].perm, reason: FM_ACTIONS[k].reason, silentOnly: !!FM_ACTIONS[k].silentOnly }; }),
    can: { gift: admCan_(c, 'gifts.give') || admCan_(c, 'families.edit_billing'), billing: admCan_(c, 'families.edit_billing'), note: admCan_(c, 'families.note'),
      silent: admCan_(c, 'families.notify_silent'), urgent: !!c.all, pause: admCan_(c, 'families.pause') },
    limits: { once: FM_MOD_ONCE, month: FM_MOD_MONTH, lead: !!c.all }
  };
}

/** Изменение семьи. Права, лимиты, шаблон и уведомление проверяет fmApply_; повтор с тем же opKey не выполняется дважды. */
function admFamilyApply_(c, p) {
  var action = String(p.action || '');
  if (!FM_ACTIONS[action]) admFail_('Неизвестное действие');
  if (!p.opKey || !/^[A-Za-z0-9_-]{6,40}$/.test(String(p.opKey))) admFail_('Нет ключа операции');
  var params = p.params || {}, clean = {};
  ['days', 'feature', 'tariff', 'lang', 'text'].forEach(function (k) { if (params[k] !== undefined && params[k] !== '') clean[k] = k === 'days' ? Number(params[k]) : String(params[k]).slice(0, 500); });
  var res = admLocked_(function () {
    return fmApply_(c, String(p.chat || ''), action, clean, { notify: p.notify !== false, reason: p.reason ? String(p.reason) : '', voice: p.voice ? String(p.voice) : '',
      comment: p.comment ? String(p.comment).slice(0, 1000) : '', urgent: !!p.urgent, opKey: 'adm_' + c.tg + '_' + p.opKey });
  });
  if (!res || !res.ok) admFail_(res && res.error || 'Не получилось');
  return { op: res.op, before: res.before, after: res.after, delivered: res.delivered, duplicate: !!res.duplicate };
}

/** Пауза семьи: {chat, until: 'yyyy-MM-dd' | forever: true | resume: true, reason, notify}. На паузе бот не записывает и не шлёт отчёты. */
function admFamilyPause_(c, p) {
  var chat = String(p.chat || ''), reason = String(p.reason || '').trim().slice(0, 300), resume = !!p.resume;
  if (!reason) admFail_('Укажите причину');
  var value = '';
  if (!resume) {
    if (p.forever) value = 'бессрочно';
    else {
      var m = String(p.until || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) admFail_('Укажите дату «до» или «бессрочно»');
      if (m[1] + m[2] + m[3] < Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyyMMdd')) admFail_('Дата в прошлом');
      value = 'до ' + m[3] + '.' + m[2] + '.' + m[1];
    }
  }
  return admLocked_(function () {
    CacheService.getScriptCache().remove('A_FAMILIES');
    var fam = tFamilies_().filter(function (f) { return f.chatId === chat; })[0];
    if (!fam) admFail_('Семья не найдена');
    if (fam.status === 'отключена') admFail_('Семья отключена');
    var before = tPaused_(fam) ? fam.paused : 'работает';
    if (resume && before === 'работает') admFail_('Семья не на паузе');
    tUpdateFamily_(fam, { paused: value });
    var after = value || 'работает', delivered = 'без уведомления';
    if (p.notify !== false) {
      var lang = fam.lang || 'ru', till = value.replace(/^до /, '');
      var txt = resume ? { ru: '▶️ Учёт снова работает — пишите траты как обычно.', uz: '▶️ Hisob yana ishlayapti — xarajatlarni odatdagidek yozing.', en: '▶️ Tracking is back on — send expenses as usual.' }
        : value === 'бессрочно' ? { ru: '⏸ Учёт этой семьи приостановлен. Сообщения сейчас не записываются. Вопрос — /help.', uz: '⏸ Bu oila hisobi to‘xtatilgan. Xabarlar hozir yozilmaydi. Savol — /help.', en: '⏸ Tracking for this family is paused. Messages are not recorded now. Questions — /help.' }
        : { ru: '⏸ Учёт этой семьи приостановлен до ' + till + '. Сообщения сейчас не записываются. Вопрос — /help.', uz: '⏸ Bu oila hisobi ' + till + ' gacha to‘xtatilgan. Xabarlar hozir yozilmaydi. Savol — /help.', en: '⏸ Tracking for this family is paused until ' + till + '. Messages are not recorded now. Questions — /help.' };
      try { send_(fam.chatId, txt[lang] || txt.ru); delivered = 'доставлено'; } catch (e) { delivered = 'не доставлено: ' + String(e.message || e).slice(0, 80); }
      if (!resume) CacheService.getScriptCache().put('PAUSE_NOTE_' + fam.chatId, '1', 21600);
    }
    var title = resume ? 'Возобновление' : 'Приостановка';
    tAdminSheet_('Изменения семей', FM_LOG_HEADERS).appendRow([new Date(), c.name || '', String(fam.chatId), fam.label, title, before, after, reason, '',
      p.notify !== false ? 'уведомлено' : 'без уведомления', delivered, '', '', 'да', '', '', '']);
    admAudit_(c, resume ? 'family.resume' : 'family.pause', fam.label + ' (' + fam.chatId + ')', before + ' → ' + after + '; ' + reason + '; ' + delivered);
    CacheService.getScriptCache().remove('A_ADM_STATS');
    return { paused: value, pausedOn: !!value, delivered: delivered };
  });
}

// ================================================================ настройки платформы

function admConfigList_(c) {
  var ov = {};
  try { ov = JSON.parse(PropertiesService.getScriptProperties().getProperty('CFG_OVERRIDES') || '{}'); } catch (e) {}
  var items = Object.keys(CFG_EDITABLE).map(function (k) {
    var d = CFG_EDITABLE[k], def = CONFIG_DEFAULTS ? CONFIG_DEFAULTS[k] : CONFIG[k];
    var has = Object.prototype.hasOwnProperty.call(ov, k);
    return { key: k, g: d.g, t: d.t, type: d.type, min: d.min, max: d.max, value: has ? ov[k] : def, def: def, changed: has };
  });
  return { items: items, canEdit: admCan_(c, 'config.edit') };
}

/** {changes: {KEY: value | null}} — null или значение по умолчанию убирает переопределение. */
function admConfigSave_(c, p) {
  var ch = p.changes || {}, keys = Object.keys(ch);
  if (!keys.length) admFail_('Нет изменений');
  var clean = {};
  keys.forEach(function (k) {
    var d = CFG_EDITABLE[k];
    if (!d) admFail_('Настройку ' + k + ' менять нельзя');
    var v = ch[k];
    if (v === null || v === '') { clean[k] = null; return; }
    if (d.type === 'bool') { if (typeof v !== 'boolean') admFail_(d.t + ': нужно да/нет'); clean[k] = v; return; }
    v = Number(v);
    if (!isFinite(v)) admFail_(d.t + ': нужно число');
    if (d.type === 'int' && Math.floor(v) !== v) admFail_(d.t + ': нужно целое число');
    if (v < d.min || v > d.max) admFail_(d.t + ': от ' + d.min + ' до ' + d.max);
    clean[k] = v;
  });
  return admLocked_(function () {
    var sp = PropertiesService.getScriptProperties(), ov = {};
    try { ov = JSON.parse(sp.getProperty('CFG_OVERRIDES') || '{}'); } catch (e) {}
    var done = [];
    Object.keys(clean).forEach(function (k) {
      var def = CONFIG_DEFAULTS[k], had = Object.prototype.hasOwnProperty.call(ov, k), old = had ? ov[k] : def, nv = clean[k] === null ? def : clean[k];
      if (clean[k] === null || nv === def) delete ov[k]; else ov[k] = nv;
      if (String(old) !== String(nv)) { done.push(k); admAudit_(c, 'config.set', k, String(old) + ' → ' + String(nv) + (nv === def ? ' (по умолчанию)' : '')); }
    });
    if (Object.keys(ov).length) sp.setProperty('CFG_OVERRIDES', JSON.stringify(ov)); else sp.deleteProperty('CFG_OVERRIDES');
    cfgApplyOverrides_(JSON.stringify(ov));
    return { saved: done };
  });
}

// ================================================================ дашборд платформы

function admStatsDashboard_(c) {
  var cache = CacheService.getScriptCache(), hit = cache.get('A_ADM_STATS');
  if (hit) return JSON.parse(hit);
  var all = admRegistry_(), now = Date.now(), day0 = new Date(Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy/MM/dd')).getTime();
  var s = { total: 0, off: 0, personal: 0, groups: 0, members: 0, active1: 0, active7: 0, active30: 0, new7: 0, new30: 0, zero: 0, idle7: 0,
    paid: 0, expiring7: 0, expired30: 0, tariffs: {}, langs: {}, series: [] };
  var series = {}; for (var i = 13; i >= 0; i--) series[Utilities.formatDate(new Date(day0 - i * ADM_DAY), CONFIG.TZ, 'dd.MM')] = 0;
  all.forEach(function (f) {
    if (f.status === 'отключена') { s.off++; return; }
    s.total++; if (f.group) s.groups++; else s.personal++;
    s.members += f.members;
    s.tariffs[f.tariff] = (s.tariffs[f.tariff] || 0) + 1;
    s.langs[f.lang] = (s.langs[f.lang] || 0) + 1;
    if (f.hasRec && f.idleDays !== null) { if (f.idleDays < 1) s.active1++; if (f.idleDays < 7) s.active7++; if (f.idleDays < 30) s.active30++; if (f.idleDays >= 7) s.idle7++; }
    if (!f.hasRec) s.zero++;
    if (f.created) {
      var age = now - f.created.getTime(); if (age < 7 * ADM_DAY) s.new7++; if (age < 30 * ADM_DAY) s.new30++;
      var k = Utilities.formatDate(f.created, CONFIG.TZ, 'dd.MM'); if (series[k] !== undefined && age < 15 * ADM_DAY) series[k]++;
    }
    if (f.paidLeft !== null) { if (f.paidLeft >= 0) s.paid++; if (f.paidLeft >= 0 && f.paidLeft <= 7) s.expiring7++; if (f.paidLeft < 0 && f.paidLeft >= -30) s.expired30++; }
  });
  s.series = Object.keys(series).map(function (k) { return { d: k, n: series[k] }; });
  s.at = admNow_();
  cache.put('A_ADM_STATS', JSON.stringify(s), 300);
  return s;
}

// ================================================================ продуктовая аналитика (Funnel.gs + Usage.gs)

/** Воронка «Start → первая трата» за период: те же события, что в /voronka, но числами для страницы. */
function admAnFunnel_(days) {
  var rows = fnRows_(Date.now() - days * ADM_DAY), first = { start: {}, lang: {}, here: {}, msg1: {}, rec: {} }, langOf = {}, g = { add: {}, rec: {} };
  rows.forEach(function (r) {
    if (r.step === 'group') { if (!g.add[r.uid]) g.add[r.uid] = 1; return; }
    if (r.step === 'first_record' && r.type === 'G') { g.rec[r.uid] = 1; return; }
    var key = r.step === 'first_record' ? 'rec' : r.step;
    if (first[key] && (!first[key][r.uid] || r.t < first[key][r.uid])) first[key][r.uid] = r.t;
    if (r.step === 'lang' && r.note) langOf[r.uid] = String(r.note);
  });
  var cohort = Object.keys(first.start), has = function (s) { return cohort.filter(function (u) { return first[s][u]; }); };
  var rec = has('rec'), mins = rec.map(function (u) { return Math.max(0, Math.round((first.rec[u] - first.start[u]) / 60000)); }), by = {};
  cohort.forEach(function (u) { var l = langOf[u] || '?'; by[l] = by[l] || { l: l, n: 0, rec: 0 }; by[l].n++; if (first.rec[u]) by[l].rec++; });
  return { n: cohort.length, lang: has('lang').length, here: has('here').length, msg1: has('msg1').length, rec: rec.length, medianMin: fnMedian_(mins),
    noLang: cohort.filter(function (u) { return !first.lang[u]; }).length,
    noMsg: cohort.filter(function (u) { return first.lang[u] && !first.msg1[u] && !first.rec[u]; }).length,
    noRec: cohort.filter(function (u) { return first.msg1[u] && !first.rec[u]; }).length,
    byLang: Object.keys(by).sort().map(function (k) { return by[k]; }), groupsAdded: Object.keys(g.add).length, groupsRec: Object.keys(g.rec).length };
}

/** Функции бота за период (популярность) + недельные когорты удержания + связь функций с удержанием на 5-й неделе. */
function admAnUsage_(days) {
  var now = Date.now(), start = Number(PropertiesService.getScriptProperties().getProperty('US_START')) || 0;
  var all = usRows_(now - 90 * ADM_DAY), rows = all.filter(function (r) { return r.t >= now - days * ADM_DAY; });
  var st = {}, fams = {}, users = {};
  US_FEATURES.forEach(function (f) { st[f] = { n: 0, u: {}, fam: {} }; });
  rows.forEach(function (r) { var s = st[r.f] || (st[r.f] = { n: 0, u: {}, fam: {} }); s.n++; s.u[r.uid] = 1; s.fam[r.fam] = 1; fams[r.fam] = 1; users[r.uid] = 1; });
  var cnt = function (o) { return Object.keys(o).length; }, nf = cnt(fams);
  var feats = Object.keys(st).map(function (f) { return { f: f, fams: cnt(st[f].fam), users: cnt(st[f].u), n: st[f].n }; })
    .sort(function (a, b) { return b.fams - a.fams || b.n - a.n; });

  // когорты по неделе создания: Wn = была ли семья активна в неделе n после недели регистрации
  var created = usFamCreated_(), byFam = {};
  all.forEach(function (r) { (byFam[r.fam] = byFam[r.fam] || []).push(r); });
  var weeks = [];
  for (var k = 0; k < 8; k++) weeks.push({ k: k, from: now - (k + 1) * 7 * ADM_DAY, n: 0, w: [{ e: 0, a: 0 }, { e: 0, a: 0 }, { e: 0, a: 0 }, { e: 0, a: 0 }] });
  var ret = { n: 0, kept: 0, feats: {} };
  Object.keys(created).forEach(function (p) {
    var c = created[p]; if (!start || c < start) return;
    var k = Math.floor((now - c) / (7 * ADM_DAY)), evs = byFam[p] || [], wk = k < 8 ? weeks[k] : null;
    if (wk) wk.n++;
    for (var n = 1; n <= 4; n++) {
      if (!wk || c + (n + 1) * 7 * ADM_DAY > now) continue;
      wk.w[n - 1].e++;
      if (evs.some(function (r) { var d = (r.t - c) / ADM_DAY; return d >= 7 * n && d < 7 * n + 7; })) wk.w[n - 1].a++;
    }
    if (c <= now - 35 * ADM_DAY) {
      var w1 = {}, kept = false;
      evs.forEach(function (r) { var d = (r.t - c) / ADM_DAY; if (d >= 0 && d < 7) w1[r.f] = 1; if (d >= 28 && d < 35) kept = true; });
      ret.n++; if (kept) ret.kept++;
      US_FEATURES.forEach(function (f) { var x = ret.feats[f] = ret.feats[f] || { a: 0, ak: 0, b: 0, bk: 0 }; if (w1[f]) { x.a++; if (kept) x.ak++; } else { x.b++; if (kept) x.bk++; } });
    }
  });
  var rf = ret.n < 10 ? [] : Object.keys(ret.feats).map(function (f) { var x = ret.feats[f]; return { f: f, a: x.a, ak: x.ak, b: x.b, bk: x.bk }; })
    .filter(function (x) { return x.a >= 3 && x.b >= 3; }).sort(function (x, y) { return (y.ak / y.a - y.bk / y.b) - (x.ak / x.a - x.bk / x.b); });
  return { nf: nf, users: cnt(users), events: rows.length, since: start ? Utilities.formatDate(new Date(start), CONFIG.TZ, 'dd.MM.yyyy') : '', feats: feats,
    cohorts: weeks.filter(function (x) { return x.n; }).map(function (x) { return { from: Utilities.formatDate(new Date(x.from), CONFIG.TZ, 'dd.MM'), n: x.n, w: x.w }; }),
    ret: { n: ret.n, kept: ret.kept, ready: start ? Utilities.formatDate(new Date(start + 35 * ADM_DAY), CONFIG.TZ, 'dd.MM.yyyy') : '', feats: rf } };
}

function admAnalytics_(c, p) {
  var days = [7, 30, 90].indexOf(Number(p.days)) >= 0 ? Number(p.days) : 30, ck = 'A_ADM_AN' + days, cache = CacheService.getScriptCache(), hit = cache.get(ck);
  if (hit) return JSON.parse(hit);
  var plat = admStatsDashboard_(c), out = { days: days, at: admNow_(), funnel: admAnFunnel_(days), usage: admAnUsage_(days),
    plat: { total: plat.total, new7: plat.new7, active30: plat.active30 }, macro: mnMacro_(plat.total) };
  try { cache.put(ck, JSON.stringify(out), 300); } catch (e) {}
  return out;
}

// ================================================================ рассылки (Broadcast.gs)

/** Сегмент со страницы → {key, n, lang, kind} или ошибка. */
function admSeg_(p) {
  var seg = p.seg || {}, key = String(seg.key || ''), kind = String(seg.kind || 'p'), lang = String(seg.lang || ''), n = Number(seg.n) || 0;
  if (['zero', 'idle', 'all'].indexOf(key) < 0) admFail_('Выберите сегмент');
  if (['p', 'g', 'pg'].indexOf(kind) < 0) admFail_('Неизвестный тип чатов');
  if (lang && ['ru', 'uz', 'en'].indexOf(lang) < 0) admFail_('Неизвестный язык');
  if (n < 0 || n > 720) admFail_('Число вне диапазона');
  if (!n) n = key === 'zero' ? 3 : (key === 'idle' ? 5 : 0);
  return { key: key, n: n, lang: lang, kind: kind };
}
function admDraft_(p) {
  var kind = String(p.kind || 'custom'), text = String(p.text || '').trim().slice(0, 3000);
  if (kind !== 'survey' && kind !== 'custom') admFail_('Неизвестный вид рассылки');
  if (kind === 'custom' && !text) admFail_('Напишите текст рассылки');
  return { seg: admSeg_(p), kind: kind, text: kind === 'custom' ? text : '' };
}
/** Telegram-HTML → простой текст для предпросмотра. */
function admPlain_(html) {
  return String(html || '').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
}
function admBcActive_() {
  var id = PropertiesService.getScriptProperties().getProperty('BC_ACTIVE'), cp = id ? bcCamp_(id) : null;
  return cp && /^(в очереди|идёт|ждёт утра)$/.test(cp.status) ? cp : null;
}
function admCampRow_(x) {
  return { id: x.id, created: admTxt_(x.created), seg: x.seg, kind: x.kind, text: x.text.slice(0, 300), total: x.total, sent: x.sent, failed: x.failed, skipped: x.skipped,
    status: x.status, started: admTxt_(x.started), ended: admTxt_(x.ended) };
}

function admBroadcastsList_(c, p) {
  var camps = bcCamps_().reverse(), pg = admPaging_(camps.length, p.page, 20), act = admBcActive_();
  return { items: camps.slice(pg.from, pg.to).map(admCampRow_), active: act ? admCampRow_(act) : null, activeCounts: act ? bcCounts_(act.id) : null,
    page: pg.page, pages: pg.pages, total: pg.total, canSend: admCan_(c, 'broadcasts.send'), quiet: bcQuiet_(new Date()) };
}

function admBroadcastPreview_(c, p) {
  var d = admDraft_(p), aud = bcAudience_(d.seg);
  var sample = bcBuild_({ id: 'TEST', kind: d.kind, text: d.text }, { chat: '0', label: 'Анна', type: 'P', lang: d.seg.lang || 'ru' });
  return { count: aud.list.length, off: aud.off, segName: bcSegName_(d.seg), sample: admPlain_(sample.text),
    langs: aud.list.reduce(function (m, r) { m[r.lang] = (m[r.lang] || 0) + 1; return m; }, {}), quiet: bcQuiet_(new Date()) };
}

function admBroadcastStart_(c, p) {
  var d = admDraft_(p);
  return admLocked_(function () {
    if (admBcActive_()) admFail_('Уже идёт другая рассылка — дождитесь конца или остановите её');
    var msg = bcStart_(d), id = PropertiesService.getScriptProperties().getProperty('BC_ACTIVE');
    if (!/^🚀/.test(msg)) admFail_(admPlain_(msg));
    admAudit_(c, 'broadcast.start', id, bcSegName_(d.seg) + '; ' + (d.kind === 'survey' ? 'опрос' : d.text.slice(0, 120)));
    return { id: id, msg: admPlain_(msg) };
  });
}

function admBroadcastStop_(c) {
  return admLocked_(function () {
    var act = admBcActive_();
    if (!act) admFail_('Активной рассылки нет');
    var msg = bcStop_();
    admAudit_(c, 'broadcast.stop', act.id, act.seg);
    return { msg: admPlain_(msg) };
  });
}

function admBroadcastReport_(c, p) {
  var cp = bcCamp_(String(p.id || ''));
  if (!cp) admFail_('Рассылка не найдена');
  var k = bcCounts_(cp.id), fb = bcFeedback_(cp.id), answered = Object.keys(fb.people).length;
  return { camp: admCampRow_(cp), counts: k, answered: answered, kinds: fb.kinds, opts: fb.opts,
    texts: fb.texts.slice(-30).reverse().map(function (t) { return { t: admTxt_(t.t), who: t.who, text: t.text.slice(0, 500) }; }),
    converted: /ничего не записали/.test(cp.seg) && k.sent ? bcConverted_(cp.id) : null };
}
