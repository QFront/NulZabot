/**
 * Здоровье семей и нагрузка Apps Script (этап 5 админки).
 *
 * Здоровье:
 *  - лист «Ошибки» в NZ_ADMIN: сбои обработки сообщений (doPost) и задач по семьям (tForEachFamily_), с чатом семьи;
 *  - лист «Сверки»: каждая сверка с банком — ожидалось, факт, разница, допуск, сошлось ли;
 *  - ночная проверка таблиц (из tickHourly, после HL_HOUR:00, раз в сутки): открывается ли таблица семьи и есть ли лист записей.
 *    Итог по семье — в свойстве HLT_<чат>: [время, 1/0, записей, ошибка].
 *
 * Нагрузка:
 *  - doPost и триггеры обёрнуты ldRun_: время выполнения, число вызовов Telegram (tg_), ошибки — в счётчик часа в кэше;
 *  - раз в час (tickHourly) прошедшие часы переносятся в лист «Нагрузка». Счётчик приблизительный: параллельные
 *    обращения могут затереть друг другу прибавку (без блокировки, чтобы не тормозить ответы).
 */

var HL_ERR_HEADERS = ['Время', 'Чат', 'Семья', 'Где', 'Текст'];
var HL_REC_HEADERS = ['Время', 'Чат', 'Семья', 'Ожидалось', 'Факт', 'Разница', 'Допуск', 'Итог'];
var LD_HEADERS = ['Час', 'Обращений', 'Сумма мс', 'Макс мс', 'Вызовов Telegram', 'Ошибок', 'Триггеры мс', 'Запусков триггеров'];
var HL_KEEP = 3000;            // строк в «Ошибки» и «Сверки»
var HL_HOUR = 5;               // ночная проверка таблиц — после бэкапов (3:00)
var HL_BUDGET_MS = 120000;
var LD_KEEP_DAYS = 60;
// Квоты Apps Script обычного аккаунта Google (Workspace: 100 000 запросов и 6 ч триггеров в сутки).
var LD_QUOTA = { fetch: 20000, trigMin: 90, triggers: 20 };

var LD_ = { tg: 0, err: 0 };

// ---------------------------------------------------------------- журнал ошибок

/** Записать сбой в «Ошибки». Не чаще 30 строк за 10 минут, чтобы шквал ошибок не съел квоты. */
function hlErr_(where, err, fam) {
  LD_.err++;
  try {
    var c = CacheService.getScriptCache(), k = 'HLE_' + Math.floor(Date.now() / 600000), n = Number(c.get(k) || 0);
    if (n >= 30) return;
    c.put(k, String(n + 1), 900);
    fam = fam || (typeof XK_CTX !== 'undefined' ? XK_CTX : null);
    tAdminSheet_('Ошибки', HL_ERR_HEADERS).appendRow([new Date(), fam ? String(fam.chatId) : '', fam ? String(fam.label || '') : '',
      String(where || '').slice(0, 60), String(err && err.message || err).slice(0, 400)]);
  } catch (e) { console.error('журнал ошибок: ' + e); }
}

/** Сверка с банком (Control.gs): в «Сверки». */
function hlRecon_(expected, actual, diff, tol) {
  try {
    var fam = typeof XK_CTX !== 'undefined' ? XK_CTX : null;
    tAdminSheet_('Сверки', HL_REC_HEADERS).appendRow([new Date(), fam ? String(fam.chatId) : '', fam ? String(fam.label || '') : '',
      Math.round(expected), Math.round(actual), Math.round(diff), Math.round(tol), Math.abs(diff) <= tol ? 'сошлось' : 'расхождение']);
  } catch (e) { console.error('журнал сверок: ' + e); }
}

/** Оставить последние HL_KEEP строк. */
function hlTrim_(name) {
  var sh = tAdminSS_().getSheetByName(name);
  if (!sh) return;
  var extra = sh.getLastRow() - 1 - HL_KEEP;
  if (extra > 0) sh.deleteRows(2, extra);
}

// ---------------------------------------------------------------- проверка таблиц

/** Открыть таблицу семьи: [время, 1/0, записей, ошибка]. */
function hlCheckTable_(fam) {
  var res;
  try {
    var ss = SpreadsheetApp.openById(fam.sheetId), sh = ss.getSheetByName(SHEET_TX);
    res = sh ? [Date.now(), 1, Math.max(0, sh.getLastRow() - 1), ''] : [Date.now(), 0, 0, 'нет листа «' + SHEET_TX + '»'];
  } catch (e) { res = [Date.now(), 0, 0, String(e && e.message || e).slice(0, 150)]; }
  PropertiesService.getScriptProperties().setProperty('HLT_' + fam.chatId, JSON.stringify(res));
  return res;
}

function hlTables_() {
  var all = PropertiesService.getScriptProperties().getProperties(), out = {};
  Object.keys(all).forEach(function (k) { if (k.indexOf('HLT_') === 0) try { out[k.slice(4)] = JSON.parse(all[k]); } catch (e) {} });
  return out;
}

/** Ночной проход (из tickHourly): давно не проверенные — первыми. */
function hlTick_(t0) {
  var h = new Date().getHours();
  if (!tMulti_() || h < HL_HOUR || h >= 9) return;
  var started = Date.now(), budget = Math.min(HL_BUDGET_MS, 300000 - (started - (t0 || started)));   // весь запуск — не дольше 5 минут из 6
  if (budget < 20000) return;                                                                      // не хватило времени — в следующий час
  if (!tOncePer_('HL_DAY', 20 * 3600000)) return;
  var last = hlTables_(), done = 0, bad = 0;
  var fams = tFamilies_().filter(function (f) { return f.status !== 'отключена' && f.sheetId; })
    .sort(function (a, b) { return ((last[a.chatId] || [0])[0]) - ((last[b.chatId] || [0])[0]); });
  for (var i = 0; i < fams.length && Date.now() - started < budget; i++) {
    if (!hlCheckTable_(fams[i])[1]) bad++;
    done++;
  }
  try { hlTrim_('Ошибки'); hlTrim_('Сверки'); } catch (e) { console.error('здоровье, уборка: ' + e); }
  PropertiesService.getScriptProperties().setProperty('HL_RUN', JSON.stringify({ at: Date.now(), done: done, bad: bad, total: fams.length }));
}

// ---------------------------------------------------------------- нагрузка

function ldHourKey_(d) { return Utilities.formatDate(d || new Date(), CONFIG.TZ, 'yyyyMMddHH'); }

/** Прибавить к счётчику текущего часа. kind: 'post' — обращение к боту, иначе имя триггера. */
function ldFlush_(kind, ms) {
  try {
    var c = CacheService.getScriptCache(), k = 'LD_' + ldHourKey_(), o = {};
    try { o = JSON.parse(c.get(k) || '{}'); } catch (e) {}
    if (kind === 'post') { o.n = (o.n || 0) + 1; o.ms = (o.ms || 0) + ms; o.max = Math.max(o.max || 0, ms); }
    else { o.tms = (o.tms || 0) + ms; o.tn = (o.tn || 0) + 1; o.tr = o.tr || {}; o.tr[kind] = (o.tr[kind] || 0) + ms; }
    o.tg = (o.tg || 0) + LD_.tg; o.err = (o.err || 0) + LD_.err;
    LD_.tg = 0; LD_.err = 0;
    c.put(k, JSON.stringify(o), 21600);
  } catch (e) {}
}

/** Выполнить с замером: для doPost и триггеров. */
function ldRun_(kind, fn, arg) {
  var t0 = Date.now();
  try { return fn(arg); }
  catch (e) { if (kind !== 'post') hlErr_('триггер ' + kind, e, null); throw e; }
  finally { ldFlush_(kind, Date.now() - t0); }
}

/** Прошедшие часы (до 5 назад) — из кэша в лист «Нагрузка». */
function ldRoll_() {
  var sp = PropertiesService.getScriptProperties(), done = sp.getProperty('LD_LAST') || '', c = CacheService.getScriptCache(), rows = [];
  for (var i = 5; i >= 1; i--) {
    var d = new Date(Date.now() - i * 3600000), hk = ldHourKey_(d);
    if (hk <= done) continue;
    var o = null; try { o = JSON.parse(c.get('LD_' + hk) || 'null'); } catch (e) {}
    if (o) rows.push([Utilities.formatDate(d, CONFIG.TZ, 'yyyy-MM-dd HH') + ':00', o.n || 0, o.ms || 0, o.max || 0, o.tg || 0, o.err || 0, o.tms || 0, o.tn || 0]);
    done = hk;
  }
  sp.setProperty('LD_LAST', done);
  if (!rows.length) return;
  var sh = tAdminSheet_('Нагрузка', LD_HEADERS);
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, LD_HEADERS.length).setValues(rows);
  var extra = sh.getLastRow() - 1 - LD_KEEP_DAYS * 24;
  if (extra > 0) sh.deleteRows(2, extra);
}

// ---------------------------------------------------------------- обёртки точек входа (тела — в своих файлах, имя + '__')

function doPost(e) { return ldRun_('post', doPost__, e); }
function tickHourly() {
  try { ldRoll_(); } catch (e) { console.error('нагрузка: ' + e); }
  var t0 = Date.now();
  return ldRun_('tickHourly', function () {
    tickHourly__();
    try { hlTick_(t0); } catch (e) { console.error('здоровье таблиц: ' + e); }
  });
}
function scheduleReport() { return ldRun_('scheduleReport', scheduleReport__); }
function dailyReport() { return ldRun_('dailyReport', dailyReport__); }
function broadcastStep() { return ldRun_('broadcastStep', broadcastStep__); }
function dashQuoteTick() { return ldRun_('dashQuoteTick', dashQuoteTick__); }
function familyNotifyStep() { return ldRun_('familyNotifyStep', familyNotifyStep__); }
function tJobsRun() { return ldRun_('tJobsRun', tJobsRun__); }
function holidayStep() { return ldRun_('holidayStep', holidayStep__); }
function monthEndStep() { return ldRun_('monthEndStep', monthEndStep__); }
function receiptPartsDue() { return ldRun_('receiptPartsDue', receiptPartsDue__); }

// ---------------------------------------------------------------- админка

function hlDt_(v) { return v instanceof Date ? v : new Date(v); }
function hlFmt_(v) { var d = hlDt_(v); return isNaN(d.getTime()) ? String(v) : Utilities.formatDate(d, CONFIG.TZ, 'dd.MM HH:mm'); }

function hlRows_(name, headers, days) {
  var sh = tAdminSS_().getSheetByName(name), n = sh ? sh.getLastRow() - 1 : 0;
  if (n < 1) return [];
  var from = Math.max(2, sh.getLastRow() - 1999), lim = Date.now() - days * 86400000;
  return sh.getRange(from, 1, sh.getLastRow() - from + 1, headers.length).getValues()
    .filter(function (r) { var d = hlDt_(r[0]); return !isNaN(d.getTime()) && d.getTime() >= lim; });
}

/** Здоровье: семьи с проблемами (или все), последние ошибки и сверки. */
function admHealthList_(c, p) {
  var fams = admRegistry_().filter(function (f) { return f.status !== 'отключена'; });
  var tables = hlTables_(), errs = hlRows_('Ошибки', HL_ERR_HEADERS, 7), recs = hlRows_('Сверки', HL_REC_HEADERS, 30);
  var errBy = {}, recBy = {}, tixBy = {};
  errs.forEach(function (r) { var k = String(r[1]); if (k) errBy[k] = (errBy[k] || 0) + 1; });
  recs.forEach(function (r) { recBy[String(r[1])] = r; });                          // последняя сверка семьи
  admTickets_().forEach(function (t) { if (t.status !== 'закрыт' && t.famId) tixBy[t.famId] = (tixBy[t.famId] || 0) + 1; });
  var st = { families: fams.length, ok: 0, warn: 0, bad: 0, tableBad: 0, unchecked: 0, errors: errs.length, reconBad: 0 };
  var items = fams.map(function (f) {
    var t = tables[f.chat], probs = [], lvl = 0, rc = recBy[f.chat];
    if (!t) { probs.push('таблица ещё не проверялась'); st.unchecked++; }
    else if (!t[1]) { probs.push('таблица недоступна: ' + t[3]); lvl = 2; st.tableBad++; }
    if (errBy[f.chat]) { probs.push('ошибок за 7 дней: ' + errBy[f.chat]); lvl = Math.max(lvl, errBy[f.chat] >= 5 ? 2 : 1); }
    if (rc && rc[7] !== 'сошлось') { probs.push('сверка не сошлась ' + hlFmt_(rc[0]) + ': разница ' + rc[5]); lvl = Math.max(lvl, 1); st.reconBad++; }
    if (tixBy[f.chat]) { probs.push('открытых обращений: ' + tixBy[f.chat]); lvl = Math.max(lvl, 1); }
    if (f.hasRec && f.idleDays !== null && f.idleDays >= 14 && !tPaused_(f)) { probs.push('нет активности ' + f.idleDays + ' дн.'); lvl = Math.max(lvl, 1); }
    if (lvl === 2) st.bad++; else if (lvl === 1) st.warn++; else st.ok++;
    return { chat: f.chat, label: f.label, lvl: lvl, probs: probs, act: admDay_(f.act), records: t ? t[2] : f.records,
      checked: t ? hlFmt_(t[0]) : '', errors: errBy[f.chat] || 0, recon: rc ? { at: hlFmt_(rc[0]), diff: rc[5], ok: rc[7] === 'сошлось' } : null };
  });
  var all = String(p.filter) === 'all';
  items = items.filter(function (x) { return all || x.lvl > 0; }).sort(function (a, b) { return b.lvl - a.lvl || b.errors - a.errors || String(a.label).localeCompare(String(b.label)); });
  var pg = admPaging_(items.length, p.page), run = null;
  try { run = JSON.parse(PropertiesService.getScriptProperties().getProperty('HL_RUN') || 'null'); } catch (e) {}
  if (run) run.at = hlFmt_(run.at);
  return {
    stats: st, run: run, items: items.slice(pg.from, pg.to), page: pg.page, pages: pg.pages, total: pg.total,
    errors: errs.slice(-30).reverse().map(function (r) { return { at: hlFmt_(r[0]), chat: String(r[1]), family: String(r[2]), where: String(r[3]), text: String(r[4]) }; }),
    recons: recs.slice(-20).reverse().map(function (r) { return { at: hlFmt_(r[0]), chat: String(r[1]), family: String(r[2]), exp: r[3], fact: r[4], diff: r[5], tol: r[6], ok: r[7] === 'сошлось' }; }),
    canCheck: admCan_(c, 'families.view')
  };
}

/** Проверить таблицу одной семьи сейчас. */
function admHealthCheck_(c, p) {
  var f = tFamilies_().filter(function (x) { return x.chatId === String(p.chat); })[0];
  if (!f) admFail_('Семья не найдена');
  if (!f.sheetId) admFail_('У семьи нет таблицы');
  var r = hlCheckTable_(f);
  admAudit_(c, 'health.check', f.chatId, r[1] ? 'ok' : r[3]);
  return { ok: !!r[1], rows: r[2], error: r[3] };
}

/** Нагрузка: сутки по часам, 14 дней по дням, триггеры, квоты, подсказки. */
function admLoadStats_(c) {
  var sh = tAdminSS_().getSheetByName('Нагрузка'), n = sh ? sh.getLastRow() - 1 : 0;
  var rows = n > 0 ? sh.getRange(Math.max(2, sh.getLastRow() - 14 * 24 + 1), 1, Math.min(n, 14 * 24), LD_HEADERS.length).getValues() : [];
  var cache = CacheService.getScriptCache(), cur = null;
  try { cur = JSON.parse(cache.get('LD_' + ldHourKey_()) || 'null'); } catch (e) {}
  if (cur) rows.push([Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy-MM-dd HH') + ':00', cur.n || 0, cur.ms || 0, cur.max || 0, cur.tg || 0, cur.err || 0, cur.tms || 0, cur.tn || 0]);
  var days = {}, order = [];
  rows.forEach(function (r) {
    var d = String(r[0]).slice(0, 10);
    if (!days[d]) { days[d] = { day: d, posts: 0, ms: 0, max: 0, tg: 0, err: 0, tms: 0, tn: 0 }; order.push(d); }
    var x = days[d];
    x.posts += Number(r[1]) || 0; x.ms += Number(r[2]) || 0; x.max = Math.max(x.max, Number(r[3]) || 0);
    x.tg += Number(r[4]) || 0; x.err += Number(r[5]) || 0; x.tms += Number(r[6]) || 0; x.tn += Number(r[7]) || 0;
  });
  var daily = order.map(function (d) { var x = days[d]; return { day: d.slice(8, 10) + '.' + d.slice(5, 7), posts: x.posts, avg: x.posts ? Math.round(x.ms / x.posts) : 0, max: x.max, tg: x.tg, err: x.err, trigMin: Math.round(x.tms / 6000) / 10, trigRuns: x.tn }; });
  var hours = rows.slice(-24).map(function (r) { return { h: String(r[0]).slice(11, 13), posts: Number(r[1]) || 0, avg: r[1] ? Math.round(r[2] / r[1]) : 0, tg: Number(r[4]) || 0, err: Number(r[5]) || 0 }; });
  var trig = {};
  try { ScriptApp.getProjectTriggers().forEach(function (t) { var h = t.getHandlerFunction(); trig[h] = (trig[h] || 0) + 1; }); } catch (e) {}
  var trigList = Object.keys(trig).sort().map(function (k) { return { name: k, n: trig[k] }; }), trigTotal = trigList.reduce(function (s, t) { return s + t.n; }, 0);
  var today = daily.length ? daily[daily.length - 1] : null, perf = [], sp = PropertiesService.getScriptProperties();
  try { perf = JSON.parse(cache.get('PERF_LOG') || '[]').slice(0, 10); } catch (e) {}
  var hints = [];
  if (today) {
    if (today.tg > LD_QUOTA.fetch * 0.6) hints.push('Вызовов Telegram сегодня ' + today.tg + ' — больше 60% суточной квоты запросов (' + LD_QUOTA.fetch + '; в неё входят и ИИ, и чеки).');
    if (today.trigMin > LD_QUOTA.trigMin * 0.6) hints.push('Триггеры сегодня работали ' + today.trigMin + ' мин — больше 60% квоты ' + LD_QUOTA.trigMin + ' мин в сутки.');
    if (today.avg > 4000) hints.push('Среднее время ответа ' + today.avg + ' мс: людям заметно медленно. Смотрите «Последние обращения».');
    if (today.err > 20) hints.push('Ошибок сегодня ' + today.err + ' — подробности во вкладке «Здоровье».');
  }
  if (trigTotal >= LD_QUOTA.triggers - 3) hints.push('Триггеров ' + trigTotal + ' из ' + LD_QUOTA.triggers + ' возможных: новые фоновые задачи скоро некуда будет ставить.');
  return { daily: daily, hours: hours, triggers: trigList, trigTotal: trigTotal, quota: LD_QUOTA, today: today, perf: perf,
    lastError: sp.getProperty('LAST_ERROR') || '', hints: hints };
}
