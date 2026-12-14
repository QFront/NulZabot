// ============================================================================
// Usage.gs — какими функциями бота пользуются
// ============================================================================
// Каждое обращение к боту (сообщение, правка, нажатие кнопки) = одно событие с крупной «функцией»:
// трата текстом, голосом, лимиты, сверка, урок, меню и т. д. (US_FEATURES).
// События копятся в кэше и раз в час пишутся пачкой в лист «Функции» (NZ_ADMIN): ответ человеку не замедляется.
// Что хранится: время, Telegram-ID, семья (префикс учёта), функция, тип чата. Текст сообщений не хранится.
// Команда руководителя в личке с ботом: /stat [дни] — популярность, кандидаты на удаление, связь с удержанием.

var US_HEADERS = ['Время', 'ID', 'Семья', 'Функция', 'Чат'];
var US_BUF_KEY = 'US_BUF';
var US_SHEET = 'Статистика функций';   // не «Функции»: там каталог функций (Families.gs); старые события перенёс receiptReleaseOnce_

/** Все функции, которые показывает отчёт (в т. ч. с нулём использований). Порядок — как в отчёте при равенстве. */
var US_FEATURES = [
  'Трата текстом', 'Трата голосом', 'Трата с фото', 'Правка сообщения', 'Удаление траты', 'Отмена ответом',
  'Непонятое сообщение', 'Ответ «на что?»', 'Мастер категорий', 'Сверка', 'Дубли', 'Лимиты', 'Мой бюджет',
  'Отчёты (/today, /month…)', 'Долги', 'Урок', 'Подсказки «как записывать»', 'Меню и настройки', 'Язык',
  'Новая книга', 'Приглашение в группу', 'Голос: Премиум', 'Ответ на рассылку', 'Старт и знакомство'
];

/** Разложить обращение на функцию. '' — не считать (служебное, повтор, команды руководителя). */
function usFeature_(u, result) {
  var r = String(result || '');
  if (/^(пропущено|повтор|рассылка|семьи|премиум|воронка|диалог|статистика|отток|callback: чужой)/.test(r)) return '';
  if (u.callback_query) {
    var p = String(u.callback_query.data || '').split('|'), a = p[1] || '';
    switch (p[0]) {
      case 'lm': return 'Лимиты';
      case 'vp': return 'Голос: Премиум';
      case 'r': return 'Сверка';
      case 'd': return 'Дубли';
      case 'w': return 'Мастер категорий';
      case 'l': return 'Язык';
      case 'i': return 'Приглашение в группу';
      case 'b': return a === 'r' ? 'Ответ на рассылку' : '';             // остальные b| — кнопки руководителя
      case 'c': case 'wb': return '';                                     // модерация категорий и «Премиум в подарок» — руководитель
      case 's': return a === 'lang' ? 'Язык' : 'Старт и знакомство';
      case 'o':
        if (a === 'i') return 'Подсказки «как записывать»';
        if (a === 'fresh' || a === 'keep' || a === 'newbook' || a === 'pfresh' || a === 'pkeep' || a === 'cancel') return 'Новая книга';
        if (a === 'more' || a === 'q' || a === 'try' || a === 'later' || a === 'howto') return 'Старт и знакомство';
        return 'Меню и настройки';
    }
    return 'Меню и настройки';
  }
  var m = u.message || u.edited_message;
  if (!m) return '';
  if (u.edited_message) return 'Правка сообщения';
  var text = String(m.text || m.caption || ''), cmd = text.charAt(0) === '/' ? text.split(/[\s@]/)[0].toLowerCase() : '';
  if (/^лимит|\/limit/.test(r)) return 'Лимиты';
  if (/^виджет|\/widget|\/dashboard/.test(r)) return 'Мой бюджет';
  if (/^отмена ответом/.test(r)) return 'Отмена ответом';
  if (/^дубль|\/дубли/.test(r)) return 'Дубли';
  if (/^урок/.test(r) || /^\/(urok|урок)$/.test(cmd)) return 'Урок';
  if (/долги/.test(r) || /^\/(dolg|долг)/.test(cmd)) return 'Долги';
  if (/\/(сверка|sverka)/.test(r)) return 'Сверка';
  if (/\/(today|month|status|svodka|расходы)/.test(r)) return 'Отчёты (/today, /month…)';
  if (/\/(язык)/.test(r)) return 'Язык';
  if (/\/start|^личный учёт/.test(r) || cmd === '/start') return 'Старт и знакомство';
  if (/^команда \/записать: [1-9]/.test(r)) return 'Трата текстом';
  if (cmd) return 'Меню и настройки';
  if (m.voice || m.audio) return 'Трата голосом';
  var saved = /^записано строк/.test(r);
  if (m.photo || m.document) return saved ? 'Трата с фото' : 'Непонятое сообщение';
  if (saved) return 'Трата текстом';
  if (/^удалено строк/.test(r)) return 'Удаление траты';
  if (/^нет сумм/.test(r)) return 'Непонятое сообщение';
  return 'Непонятое сообщение';
}

var US_ASKED_ = false;          // handleUpdate_ ставит true, если сообщение — ответ на «На что?» (askTakeAnswer_)

/** Записать событие (в кэш). Любой сбой молча игнорируется: статистика не должна мешать работе бота. */
function usEvent_(u, result) {
  try {
    var feat = US_ASKED_ && /^записано строк/.test(String(result || '')) ? 'Ответ «на что?»' : usFeature_(u, result);
    US_ASKED_ = false;
    if (!feat) return;
    var cq = u.callback_query, m = cq ? cq.message : (u.message || u.edited_message), from = cq ? cq.from : (m && m.from);
    if (!from || !from.id || from.is_bot) return;
    var chat = m && m.chat ? m.chat : {}, fam = (typeof XK_CTX !== 'undefined' && XK_CTX && XK_CTX.prefix) || ('chat:' + (chat.id || from.id));
    var cache = CacheService.getScriptCache(), raw = cache.get(US_BUF_KEY), buf = [];
    try { buf = raw ? JSON.parse(raw) : []; } catch (e) { buf = []; }
    buf.push([Date.now(), String(from.id), String(fam), feat, chat.type === 'private' ? 'P' : 'G']);
    if (buf.length > 400) buf = buf.slice(-400);
    cache.put(US_BUF_KEY, JSON.stringify(buf), 21600);
    if (buf.length >= 300) usFlush_();                        // обычно события уносит почасовая задача; сразу пишем, только если их очень много
  } catch (e) { console.error('us: ' + e); }
}

/** Перенести накопленные события в лист. Вызывается из почасовой задачи и при 300 событиях. */
function usFlush_() {
  var cache = CacheService.getScriptCache(), raw = cache.get(US_BUF_KEY);
  if (!raw) return 0;
  var buf; try { buf = JSON.parse(raw); } catch (e) { cache.remove(US_BUF_KEY); return 0; }
  cache.remove(US_BUF_KEY);
  if (!buf.length) return 0;
  var sp = PropertiesService.getScriptProperties();
  if (!sp.getProperty('US_START')) sp.setProperty('US_START', String(buf[0][0]));     // с какого момента копится статистика
  var sh = tAdminSheet_(US_SHEET, US_HEADERS);
  var rows = buf.map(function (b) { return [new Date(b[0]), b[1], b[2], b[3], b[4]]; });
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, US_HEADERS.length).setValues(rows);
  return rows.length;
}

function usRows_(sinceMs) {
  usFlush_();
  var sh = tAdminSheet_(US_SHEET, US_HEADERS), last = sh.getLastRow(), from = Math.max(2, last - 80000), out = [];
  if (last < 2) return out;
  sh.getRange(from, 1, last - from + 1, US_HEADERS.length).getValues().forEach(function (r) {
    var t = r[0] instanceof Date ? r[0].getTime() : Number(r[0]);
    if (t >= sinceMs) out.push({ t: t, uid: String(r[1]), fam: String(r[2]), f: String(r[3]) });
  });
  return out;
}

/** Дата создания каждой семьи по реестру «Семьи»: префикс учёта → мс. */
function usFamCreated_() {
  var sh = tAdminSS_().getSheetByName('Семьи'), n = sh ? sh.getLastRow() - 1 : 0, out = {};
  if (n < 1) return out;
  sh.getRange(2, 1, n, 15).getValues().forEach(function (r) {
    var prefix = String(r[14] || ''), created = r[12] instanceof Date ? r[12].getTime() : 0;
    if (prefix && created && String(r[9]) !== 'отключена') out[prefix] = created;
  });
  return out;
}

/** Отчёт /stat: популярность, кандидаты на удаление, связь с удержанием. Возвращает список сообщений. */
function usReportText_(days) {
  days = Math.max(1, Math.min(90, Number(days) || 30));
  var now = Date.now(), day = 86400000, start = Number(PropertiesService.getScriptProperties().getProperty('US_START')) || 0;
  var all = usRows_(Math.min(now - days * day, now - 90 * day)), rows = all.filter(function (r) { return r.t >= now - days * day; });
  if (!rows.length) return ['📈 <b>Функции за ' + days + ' дн.</b>\nСобытий пока нет: статистика копится с момента этого обновления (события записываются раз в час).'];
  var st = {}, fams = {}, users = {};
  US_FEATURES.forEach(function (f) { st[f] = { n: 0, u: {}, fam: {} }; });
  rows.forEach(function (r) {
    var s = st[r.f] || (st[r.f] = { n: 0, u: {}, fam: {} });
    s.n++; s.u[r.uid] = 1; s.fam[r.fam] = 1; fams[r.fam] = 1; users[r.uid] = 1;
  });
  var nf = Object.keys(fams).length, cnt = function (o) { return Object.keys(o).length; };
  var keys = Object.keys(st).sort(function (a, b) { return cnt(st[b].fam) - cnt(st[a].fam) || st[b].n - st[a].n; });
  var since = start && start > now - days * day ? ' <i>(данные с ' + Utilities.formatDate(new Date(start), CONFIG.TZ, 'dd.MM') + ')</i>' : '';
  var lines = ['📈 <b>Функции за ' + days + ' дн.</b>' + since, 'Активных семей: <b>' + nf + '</b>, людей: <b>' + cnt(users) + '</b>, обращений: <b>' + rows.length + '</b>', '',
    '<b>1. Популярность</b> (семьи · люди · раз)'];
  keys.forEach(function (f) { var s = st[f]; if (s.n) lines.push('• ' + esc_(f) + ': <b>' + cnt(s.fam) + '</b> (' + fnPct_(cnt(s.fam), nf) + ') · ' + cnt(s.u) + ' · ' + s.n); });
  var rare = keys.filter(function (f) { return cnt(st[f].fam) * 100 < nf * 5; });
  lines.push('', '<b>2. Кандидаты на удаление</b> (меньше 5% семей)');
  if (!rare.length) lines.push('нет');
  rare.forEach(function (f) { lines.push('• ' + esc_(f) + ': ' + (st[f].n ? cnt(st[f].fam) + ' сем., ' + st[f].n + ' раз' : 'не пользовались')); });
  if (nf < 20) lines.push('', '<i>Семей пока мало: проценты могут быть случайными.</i>');
  return [lines.join('\n'), ['<b>3. Удержание</b>'].concat(usRetentionLines_(all, start, now)).join('\n')];     // два сообщения: вместе могут не влезть в 4096 символов
}

/**
 * Когорта: семьи, созданные после начала статистики и не позже 35 дней назад (видна их первая неделя и 5-я неделя).
 * Для каждой функции: среди тех, кто пользовался ею в первые 7 дней, и тех, кто нет, — доля активных на 29–35-й день.
 */
function usRetentionLines_(rows, start, now) {
  var day = 86400000, created = usFamCreated_(), cohort = {};
  Object.keys(created).forEach(function (p) { var c = created[p]; if (start && c >= start && c <= now - 35 * day) cohort[p] = { c: c, w1: {}, kept: false }; });
  rows.forEach(function (r) {
    var x = cohort[r.fam]; if (!x) return;
    var d = (r.t - x.c) / day;
    if (d >= 0 && d < 7) x.w1[r.f] = 1;
    if (d >= 28 && d < 35) x.kept = true;
  });
  var ids = Object.keys(cohort), n = ids.length;
  if (n < 10) {
    var ready = start ? Utilities.formatDate(new Date(start + 35 * day), CONFIG.TZ, 'dd.MM') : '—';
    return ['Пока мало данных: нужно хотя бы 10 новых семей, проживших 5 недель после начала статистики (сейчас ' + n + '). Первые цифры — не раньше ' + ready + '.'];
  }
  var keptAll = ids.filter(function (p) { return cohort[p].kept; }).length;
  var out = ['Новых семей: ' + n + ', активны на 5-й неделе: <b>' + fnPct_(keptAll, n) + '</b>', 'Функция в 1-ю неделю → активны на 5-й: пользовались / не пользовались'];
  var res = [];
  US_FEATURES.forEach(function (f) {
    var a = { n: 0, k: 0 }, b = { n: 0, k: 0 };
    ids.forEach(function (p) { var g = cohort[p].w1[f] ? a : b; g.n++; if (cohort[p].kept) g.k++; });
    if (a.n >= 3 && b.n >= 3) res.push({ f: f, a: a, b: b, diff: a.k / a.n - b.k / b.n });
  });
  res.sort(function (x, y) { return y.diff - x.diff; });
  res.forEach(function (x) { out.push('• ' + esc_(x.f) + ': ' + fnPct_(x.a.k, x.a.n) + ' (' + x.a.n + ') / ' + fnPct_(x.b.k, x.b.n) + ' (' + x.b.n + ')'); });
  out.push('<i>Это связь, а не причина: активные семьи и так пробуют больше функций.</i>');
  return out;
}

/**
 * Отчёт /ottok: где семьи перестают пользоваться ботом.
 * Бот узкий (учёт трат) — им пользуются каждый день, поэтому семья «ушла», если молчит больше 3 дней. Смотрим: сколько прожила, сколько сделала обращений и какой функцией пользовалась последней.
 */
function usChurnText_(days) {
  days = Math.max(7, Math.min(90, Number(days) || 30));
  var now = Date.now(), day = 86400000, start = Number(PropertiesService.getScriptProperties().getProperty('US_START')) || 0;
  var rows = usRows_(now - days * day);
  if (!rows.length) return ['📉 <b>Отток</b>\nСобытий пока нет.'];
  rows.sort(function (a, b) { return a.t - b.t; });
  var created = usFamCreated_(), fam = {};
  rows.forEach(function (r) {
    var x = fam[r.fam] || (fam[r.fam] = { first: r.t, last: r.t, n: 0, lastF: '', d: {} });
    x.last = r.t; x.lastF = r.f; x.n++; x.d[Math.floor(r.t / day)] = 1;
  });
  var ids = Object.keys(fam), n = ids.length, cnt = function (o) { return Object.keys(o).length; };
  ids.forEach(function (p) { var x = fam[p]; if (created[p] && created[p] < x.first && created[p] >= start) x.first = created[p]; });
  var age = function (x) { return (now - x.last) / day; };
  var act = ids.filter(function (p) { return age(fam[p]) <= 1; }).length,
      cool = ids.filter(function (p) { var a = age(fam[p]); return a > 1 && a <= 3; }).length,
      slow = ids.filter(function (p) { var a = age(fam[p]); return a > 3 && a <= 7; }).length,
      gone = ids.filter(function (p) { return age(fam[p]) > 7; }).length;
  var lost = ids.filter(function (p) { return age(fam[p]) > 3; }).map(function (p) { return fam[p]; });
  var out = ['📉 <b>Отток за ' + days + ' дн.</b>' + (start && start > now - days * day ? ' <i>(данные с ' + Utilities.formatDate(new Date(start), CONFIG.TZ, 'dd.MM') + ')</i>' : ''), '',
    'Семей с обращениями: <b>' + n + '</b>',
    '🟢 писали за последние сутки: ' + act + ' (' + fnPct_(act, n) + ')',
    '🟡 молчат 2–3 дня: ' + cool,
    '🟠 молчат 4–7 дней: ' + slow,
    '🔴 больше 7 дней (ушли): ' + gone + ' (' + fnPct_(gone, n) + ')', ''];
  if (!lost.length) return [out.concat('Ушедших (молчат больше 3 дней) пока нет.').join('\n')];
  var life = [['в первый же день', 0, 1], ['1–2 дня', 1, 2], ['2–4 дня', 2, 4], ['4–7 дней', 4, 7], ['больше недели', 7, 9999]];
  out.push('<b>Сколько прожили до ухода</b> (из ' + lost.length + ' молчащих >3 дн.)');
  life.forEach(function (b) {
    var c = lost.filter(function (x) { var s = (x.last - x.first) / day; return s >= b[1] && s < b[2]; }).length;
    out.push('• ' + b[0] + ': ' + c + ' (' + fnPct_(c, lost.length) + ')');
  });
  out.push('', '<b>Сколько обращений успели сделать</b>');
  [['1–2', 1, 2], ['3–5', 3, 5], ['6–15', 6, 15], ['больше 15', 16, 1e9]].forEach(function (b) {
    var c = lost.filter(function (x) { return x.n >= b[1] && x.n <= b[2]; }).length;
    out.push('• ' + b[0] + ': ' + c + ' (' + fnPct_(c, lost.length) + ')');
  });
  var lf = {};
  lost.forEach(function (x) { lf[x.lastF] = (lf[x.lastF] || 0) + 1; });
  out.push('', '<b>Последняя функция перед уходом</b>');
  Object.keys(lf).sort(function (a, b) { return lf[b] - lf[a]; }).slice(0, 8).forEach(function (f) { out.push('• ' + esc_(f) + ': ' + lf[f] + ' (' + fnPct_(lf[f], lost.length) + ')'); });
  var one = lost.filter(function (x) { return cnt(x.d) === 1; }).length;
  out.push('', 'Пришли только в один день и больше не вернулись: <b>' + one + '</b> (' + fnPct_(one, lost.length) + ')',
    '<i>Ушедшая = молчит больше 3 дней. Если семья создана до начала сбора статистики, её срок жизни считается с первого события в листе.</i>');
  return [out.join('\n')];
}

var US_KEEP_DAYS = 120;

/** Убрать из листа строки старше US_KEEP_DAYS (строки идут по времени, старые — сверху). Возвращает, сколько убрано. */
function usTrimSheet_(name, headers) {
  var sh = tAdminSheet_(name, headers), last = sh.getLastRow();
  if (last < 2) return 0;
  var cut = Date.now() - US_KEEP_DAYS * 86400000, vals = sh.getRange(2, 1, last - 1, 1).getValues(), k = 0;
  while (k < vals.length) { var t = vals[k][0] instanceof Date ? vals[k][0].getTime() : Number(vals[k][0]); if (!(t < cut)) break; k++; }
  if (k) sh.deleteRows(2, k);
  return k;
}
function usTrim_() { return usTrimSheet_(US_SHEET, US_HEADERS); }
