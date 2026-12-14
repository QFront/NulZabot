// ============================================================================
// Funnel.gs — воронка: где люди останавливаются между «нажал Start» и «записал первую трату»
// ============================================================================
// Шаги личного пути:  start → lang → here → msg1 → first_record
//   start        — нажал /start (приветствие показано)
//   lang         — выбрал язык
//   here         — нажал «Вести траты здесь»
//   msg1         — написал первое сообщение после призыва (может быть и непонятное боту)
//   first_record — бот записал первую трату (для групп Тип = G)
//   group        — бота добавили в группу
// События копятся в кэше и раз в час пишутся пачкой в лист «Воронка» (NZ_ADMIN): ответ человеку не замедляется.
// Что хранится: время, Telegram-ID, шаг, язык, тип. Текст сообщений не хранится.
// Команды руководителя в личке с ботом: /voronka [дни] — отчёт; срез по семьям считается сразу, по уже накопленным данным.

var FN_HEADERS = ['Время', 'ID', 'Шаг', 'Язык', 'Чат', 'Тип', 'Доп'];
var FN_BUF_KEY = 'FN_BUF';

function fnLang_() { return String(XK_LANG_FORCE || (typeof XK_CTX !== 'undefined' && XK_CTX && XK_CTX.lang) || ''); }

/** Записать событие воронки (в кэш). Любой сбой молча игнорируется: воронка не должна мешать работе бота. */
function fnEvent_(step, uid, extra) {
  try {
    if (!tMulti_() || !uid) return;
    var cache = CacheService.getScriptCache(), raw = cache.get(FN_BUF_KEY), buf = [];
    try { buf = raw ? JSON.parse(raw) : []; } catch (e) { buf = []; }
    extra = extra || {};
    buf.push([Date.now(), String(uid), String(step), String(extra.lang || fnLang_()), extra.chat ? String(extra.chat) : '', String(extra.type || ''), extra.note === undefined ? '' : String(extra.note)]);
    if (buf.length > 150) buf = buf.slice(-150);
    cache.put(FN_BUF_KEY, JSON.stringify(buf), 21600);
    if (buf.length >= 120) fnFlush_();                       // обычно события уносит почасовая задача; сразу пишем, только если их очень много
  } catch (e) { console.error('fn: ' + e); }
}

/** Перенести накопленные события в лист. Вызывается из почасовой задачи (под общей блокировкой) и при 120 событиях. */
function fnFlush_() {
  var cache = CacheService.getScriptCache(), raw = cache.get(FN_BUF_KEY);
  if (!raw) return 0;
  var buf; try { buf = JSON.parse(raw); } catch (e) { cache.remove(FN_BUF_KEY); return 0; }
  if (!buf.length) { cache.remove(FN_BUF_KEY); return 0; }
  var sh = tAdminSheet_('Воронка', FN_HEADERS);
  var rows = buf.map(function (b) { return [new Date(b[0]), b[1], b[2], b[3], b[4], b[5], b[6]]; });
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, FN_HEADERS.length).setValues(rows);
  cache.remove(FN_BUF_KEY);
  return rows.length;
}

function fnRows_(sinceMs) {
  fnFlush_();
  var sh = tAdminSheet_('Воронка', FN_HEADERS), last = sh.getLastRow(), from = Math.max(2, last - 20000), out = [];
  if (last < 2) return out;
  sh.getRange(from, 1, last - from + 1, FN_HEADERS.length).getValues().forEach(function (r) {
    var t = r[0] instanceof Date ? r[0].getTime() : Number(r[0]);
    if (t >= sinceMs) out.push({ t: t, uid: String(r[1]), step: String(r[2]), lang: String(r[3]), chat: String(r[4]), type: String(r[5]), note: r[6] });
  });
  return out;
}

function fnPct_(a, b) { return b ? Math.round(a * 100 / b) + '%' : '—'; }
function fnMedian_(arr) { if (!arr.length) return null; var s = arr.slice().sort(function (x, y) { return x - y; }), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); }
function fnDur_(min) { return min === null ? '—' : (min < 90 ? min + ' мин' : (min < 2880 ? Math.round(min / 60) + ' ч' : Math.round(min / 1440) + ' сут')); }

/** Отчёт по событиям: когорта — те, кто нажал Start за период. */
function fnReportText_(days) {
  days = Math.max(1, Math.min(90, Number(days) || 7));
  var rows = fnRows_(Date.now() - days * 86400000), first = { start: {}, lang: {}, here: {}, msg1: {}, rec: {} }, langOf = {}, groups = { add: {}, rec: {} };
  rows.forEach(function (r) {
    if (r.step === 'group') { if (!groups.add[r.uid]) groups.add[r.uid] = r.t; return; }
    if (r.step === 'first_record' && r.type === 'G') { if (!groups.rec[r.uid]) groups.rec[r.uid] = r.t; return; }
    var key = r.step === 'first_record' ? 'rec' : r.step;
    if (first[key] && (!first[key][r.uid] || r.t < first[key][r.uid])) first[key][r.uid] = r.t;
    if (r.step === 'lang' && r.note) langOf[r.uid] = String(r.note);
  });
  var cohort = Object.keys(first.start), n = cohort.length;
  if (!n && !Object.keys(groups.add).length) return '📊 <b>Воронка за ' + days + ' дн.</b>\nСобытий пока нет: воронка копится с момента этого обновления (события записываются раз в час).';
  var has = function (step) { return cohort.filter(function (u) { return first[step][u]; }); };
  var lang = has('lang'), here = has('here'), msg1 = has('msg1'), rec = has('rec');
  var mins = rec.map(function (u) { return Math.max(0, Math.round((first.rec[u] - first.start[u]) / 60000)); });
  var lines = ['📊 <b>Воронка за ' + days + ' дн.</b> (личные чаты)', '',
    '1️⃣ Нажали Start: <b>' + n + '</b>',
    '2️⃣ Выбрали язык: <b>' + lang.length + '</b> (' + fnPct_(lang.length, n) + ')',
    '3️⃣ «Вести траты здесь»: <b>' + here.length + '</b> (' + fnPct_(here.length, lang.length) + ' от выбравших язык)',
    '4️⃣ Написали первое сообщение: <b>' + msg1.length + '</b> (' + fnPct_(msg1.length, here.length) + ' от нажавших)',
    '5️⃣ Бот записал первую трату: <b>' + rec.length + '</b> (' + fnPct_(rec.length, msg1.length) + ' от написавших)',
    '', '🎯 От Start до первой траты: <b>' + fnPct_(rec.length, n) + '</b>' + (rec.length ? ', обычно через ' + fnDur_(fnMedian_(mins)) : ''), '', '<b>Где остановились:</b>',
    '• не выбрали язык: ' + (n - lang.length),
    '• выбрали язык, но не написали ни разу: ' + cohort.filter(function (u) { return first.lang[u] && !first.msg1[u] && !first.rec[u]; }).length,
    '• написали, но бот ничего не записал: ' + cohort.filter(function (u) { return first.msg1[u] && !first.rec[u]; }).length + ' <i>(смотрите «Непонятые фразы» в панели)</i>'];
  var byLang = {};
  cohort.forEach(function (u) { var l = langOf[u] || '?'; byLang[l] = byLang[l] || { n: 0, rec: 0 }; byLang[l].n++; if (first.rec[u]) byLang[l].rec++; });
  var lk = Object.keys(byLang).sort();
  if (lk.length) lines.push('', '<b>По языкам:</b> ' + lk.map(function (l) { return l + ' ' + byLang[l].n + ' → ' + byLang[l].rec + ' (' + fnPct_(byLang[l].rec, byLang[l].n) + ')'; }).join(' · '));
  var ab = { A: { n: 0, r: 0 }, B: { n: 0, r: 0 } }, armOf = {};
  rows.forEach(function (r) { if (r.step === 'lesson' && (r.note === 'A' || r.note === 'B') && !armOf[r.uid]) armOf[r.uid] = String(r.note); });
  Object.keys(armOf).forEach(function (u) { var g = ab[armOf[u]]; g.n++; if (first.rec[u]) g.r++; });
  if (ab.A.n || ab.B.n) lines.push('', '🧪 <b>Урок-виджет против текста:</b>', '• с уроком: ' + ab.A.n + ' → записали ' + ab.A.r + ' (' + fnPct_(ab.A.r, ab.A.n) + ')', '• без урока: ' + ab.B.n + ' → записали ' + ab.B.r + ' (' + fnPct_(ab.B.r, ab.B.n) + ')' + (ab.A.n + ab.B.n < 40 ? '\n<i>Людей пока мало: разница может быть случайной.</i>' : ''));
  var ga = Object.keys(groups.add).length, gr = Object.keys(groups.rec).length;
  if (ga) lines.push('', '👨‍👩‍👧 Добавили бота в группу: <b>' + ga + '</b>, записали первую трату: <b>' + gr + '</b>');
  return lines.join('\n');
}

/**
 * Срез «как есть» по уже созданным семьям — без ожидания, по тому, что бот уже хранит:
 * реестр семей + признак «первая запись сохранена» (FIRST_SAVE) + дата активности.
 */
function fnSnapshotText_() {
  var sh = tAdminSS_().getSheetByName('Семьи'), n = sh ? sh.getLastRow() - 1 : 0;
  if (n < 1) return '🧮 Семей пока нет.';
  var props = PropertiesService.getScriptProperties().getProperties(), now = Date.now(), day = 86400000;
  var s = { all: 0, p: 0, g: 0, off: 0, rec: 0, zero: 0, zeroOld: 0, active3: 0, idle: 0 }, byLang = {}, zeroList = [], chatsWithFamily = {};
  sh.getRange(2, 1, n, 17).getValues().forEach(function (r) {
    if (!r[0]) return;
    chatsWithFamily[String(r[0])] = true;
    if (String(r[9]) === 'отключена') { s.off++; return; }
    s.all++; if (r[1] === 'G') s.g++; else s.p++;
    var prefix = String(r[14] || ''), hasRec = props[prefix + 'FIRST_SAVE'] !== undefined;
    var created = r[12] instanceof Date ? r[12].getTime() : 0, act = r[13] instanceof Date ? r[13].getTime() : 0, lang = String(r[16] || '?');
    byLang[lang] = byLang[lang] || { n: 0, rec: 0 }; byLang[lang].n++;
    if (hasRec) { s.rec++; byLang[lang].rec++; if (act && now - act <= 3 * day) s.active3++; else if (act && now - act > 7 * day) s.idle++; }
    else {
      s.zero++;
      if (created && now - created > day) { s.zeroOld++; if (zeroList.length < 8) zeroList.push(String(r[2] || r[0]).slice(0, 22) + ' (' + (r[1] === 'G' ? 'группа' : 'лично') + ', ' + Math.floor((now - created) / day) + ' дн., ' + lang + ')'); }
    }
  });
  var started = {};
  Object.keys(props).forEach(function (k) { var m = k.match(/^(?:ULANG_|WELCOME_MID_)(\d+)$/); if (m && !chatsWithFamily[m[1]]) started[m[1]] = true; });
  var lines = ['🧮 <b>Срез по семьям</b>', '',
    'Всего активных: <b>' + s.all + '</b> (личных ' + s.p + ', групп ' + s.g + '), отключено ' + s.off,
    '✅ Записали хотя бы одну трату: <b>' + s.rec + '</b> (' + fnPct_(s.rec, s.all) + ')',
    '❌ Ни одной траты: <b>' + s.zero + '</b>, из них прошло больше суток: <b>' + s.zeroOld + '</b>',
    '🟢 Писали за последние 3 дня: ' + s.active3 + ' · 💤 не писали больше недели: ' + s.idle];
  var lk = Object.keys(byLang).sort();
  if (lk.length) lines.push('', '<b>По языкам (записали / всего):</b> ' + lk.map(function (l) { return l + ' ' + byLang[l].rec + '/' + byLang[l].n; }).join(' · '));
  var lost = Object.keys(started).length;
  if (lost) lines.push('', '👻 Получили приветствие, но учёт не создан (ушли до создания таблицы): <b>' + lost + '</b>');
  if (zeroList.length) lines.push('', '<b>Старше суток, без записей:</b>', zeroList.map(function (x) { return '• ' + esc_(x); }).join('\n'));
  return lines.join('\n');
}

/** Запуск вручную из редактора: отчёт и срез приходят руководителю в Telegram. */
function funnelReport() {
  if (!ownerOnly_('funnelReport')) return;
  var admin = String(CONFIG.ADMIN_ID);
  send_(admin, fnSnapshotText_()); send_(admin, fnReportText_(7));
  return 'отправлено';
}

function fnTrim_() { return usTrimSheet_('Воронка', FN_HEADERS); }
