/**
 * Итог месяца: в последний день месяца каждой семье, у которой в этом месяце были траты, котик присылает итоги
 * по группам (buildMonthReport_, вариант А). Днём — ИИ-разметка всей истории (aiBackfillKick_), чтобы «Прочего» было меньше.
 *
 * Взвод — monthEndArm_ (из doPost и tickHourly, не чаще раза в 10 минут): ставит разметку и разовый триггер monthEndStep на ME_HOUR.
 * monthEndStep шлёт кусками по 4,5 минуты, курсор — свойство ME_RUN, готово — ME_DONE = yyyyMM. После ME_STOP_HOUR не шлёт.
 */
var ME_HOUR = 21, ME_STOP_HOUR = 23, ME_WAIT_AI_MIN = 30;     // разметка не успела — ждём её до 21:30, дальше шлём как есть
var ME_FIRST_MONTH = '202611';                                // первый итог: «мы с тобой уже месяц»
var ME_MONTHS = {
  ru: ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'],
  ru_g: ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'],
  uz: ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
};

/** «ноябрь» (gen — «ноября») на языке семьи. */
function meMonthName_(d, gen) {
  var lang = fLang_(), i = Number(Utilities.formatDate(d, CONFIG.TZ, 'M')) - 1;
  var list = (gen && ME_MONTHS[lang + '_g']) || ME_MONTHS[lang] || ME_MONTHS.ru;
  return list[i];
}

function meFmt_(d, f) { return Utilities.formatDate(d, CONFIG.TZ, f); }
function meIsLastDay_(d) { return meFmt_(new Date(d.getTime() + 86400000), 'MM') !== meFmt_(d, 'MM'); }
function meMinOfDay_(d) { return Number(meFmt_(d, 'H')) * 60 + Number(meFmt_(d, 'm')); }

function meClearTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'monthEndStep') ScriptApp.deleteTrigger(t); });
}
function meSchedule_(ms) { meClearTriggers_(); ScriptApp.newTrigger('monthEndStep').timeBased().after(Math.max(ms, 60000)).create(); }

/** Взвести итог месяца: раз в 10 минут проверка, в последний день месяца — разметка сейчас и рассылка в ME_HOUR. */
function monthEndArm_() {
  if (!tMulti_()) return;
  try { meOnce_('ME_LIST', ME_LIST_TAG, 'meUnlabeledReport'); meOnce_('ME_MAN', ME_MANUAL_TAG, 'meManualApply'); meOnce_('ME_AIRE', ME_AI_RESTART_TAG, 'meAiRestart'); } catch (e) { console.error('итог месяца, ручная разметка: ' + e); }
  var cache = CacheService.getScriptCache();
  if (cache.get('ME_ARM')) return;
  cache.put('ME_ARM', '1', 600);
  try { if (typeof dailyArm_ === 'function') dailyArm_(); } catch (e) { console.error('итоги дня: ' + e); }
  try { if (typeof holidayArm_ === 'function') holidayArm_(); } catch (e) { console.error('праздники: ' + e); }      // Holidays.gs
  var now = new Date();
  if (!meIsLastDay_(now) || meMinOfDay_(now) >= ME_STOP_HOUR * 60) return;
  var sp = PropertiesService.getScriptProperties(), ym = meFmt_(now, 'yyyyMM');
  if (sp.getProperty('ME_ARMED') === ym || sp.getProperty('ME_DONE') === ym) return;
  sp.setProperty('ME_ARMED', ym);
  var ai = false;
  try { ai = aiLabelOn_() && aiBackfillKick_('ME' + ym); } catch (e) { console.error('итог месяца, разметка: ' + e); }
  meSchedule_((ME_HOUR * 60 - meMinOfDay_(now)) * 60000 - Number(meFmt_(now, 's')) * 1000);
  try { send_(String(CONFIG.ADMIN_ID), '🗓 Итог месяца ' + meFmt_(now, 'MM.yyyy') + ': ' + (ai ? 'ИИ-разметка запущена, ' : '') + 'рассылка семьям в ' + ME_HOUR + ':00.'); } catch (e) {}
}

/** Текст итога для текущей семьи; '' — в этом месяце трат не было. */
function monthEndText_(day) {
  var key = meFmt_(day, 'yyyyMM');
  var has = readStored_(txSheet_()).some(function (r) {
    return r.type === 'Расход' && r.amount > 0 && r.date instanceof Date && meFmt_(r.date, 'yyyyMM') === key;
  });
  if (!has) return '';
  return L(key === ME_FIRST_MONTH ? 'month_end_first' : 'month_end_hi', { month: meMonthName_(day, true) }) + '\n\n' + buildMonthReport_(day);
}

/** Шаг рассылки итога месяца (разовый триггер). */
function monthEndStep__() {
  meClearTriggers_();
  var sp = PropertiesService.getScriptProperties(), now = new Date(), ym = meFmt_(now, 'yyyyMM'), min = meMinOfDay_(now);
  var st = null; try { st = JSON.parse(sp.getProperty('ME_RUN') || 'null'); } catch (e) {}
  if (!st || st.m !== ym) {
    if (sp.getProperty('ME_DONE') === ym || !meIsLastDay_(now)) { sp.deleteProperty('ME_RUN'); return; }
    st = { m: ym, i: 0, sent: 0, skip: 0, err: 0 };
  }
  if (min < ME_HOUR * 60) { meSchedule_((ME_HOUR * 60 - min) * 60000); return; }
  if (min >= ME_STOP_HOUR * 60) return meFinish_(sp, st, 'остановлено в ' + ME_STOP_HOUR + ':00 (ночная пауза)');
  if ((sp.getProperty('AI_BF') || sp.getProperty('ME_MAN_RUN')) && min < ME_HOUR * 60 + ME_WAIT_AI_MIN) { meSchedule_(3 * 60000); return; }   // разметка ещё идёт
  var fams = tFamilies_().filter(function (f) { return f.status !== 'отключена'; }), t0 = Date.now();
  for (; st.i < fams.length; st.i++) {
    if (Date.now() - t0 > 4.5 * 60000) { sp.setProperty('ME_RUN', JSON.stringify(st)); meSchedule_(60000); XK_CTX = null; return; }
    var fam = fams[st.i];
    try {
      tEnter_(fam);
      var text = monthEndText_(now);
      if (!text) st.skip++;
      else {
        var r = send_(fam.chatId, text);
        if (r && r.ok) st.sent++; else { st.err++; console.error('итог месяца ' + fam.label + ': ' + (r && r.description)); }
      }
    } catch (e) { st.err++; console.error('итог месяца ' + fam.label + ': ' + e); }
    sp.setProperty('ME_RUN', JSON.stringify({ m: st.m, i: st.i + 1, sent: st.sent, skip: st.skip, err: st.err }));   // сбой — не шлём повторно
  }
  XK_CTX = null;
  meFinish_(sp, st, 'готово');
}

function meFinish_(sp, st, how) {
  sp.setProperty('ME_DONE', st.m); sp.deleteProperty('ME_RUN'); meClearTriggers_();
  var msg = '🗓 Итог месяца ' + st.m.slice(4) + '.' + st.m.slice(0, 4) + ': ' + how + '\nотправлено: ' + st.sent + ', без трат: ' + st.skip + ', ошибок: ' + st.err;
  console.log(msg);
  try { send_(String(CONFIG.ADMIN_ID), msg); } catch (e) {}
}

// ---------------------------------------------------------------- ручная разметка руководителем перед итогом

/** Метка меняется — список неразмеченных слов уходит руководителю ещё раз. */
var ME_LIST_TAG = '202611-1';
/** Ответы руководителя: слово → группа (имя по-русски или G-код). Метка меняется — словарь применяется ко всем семьям. */
var ME_MANUAL_TAG = '';
var ME_MANUAL = {};

/** Разовое действие: свойство prop не равно tag — ставим tag и запускаем fn триггером через минуту. */
function meOnce_(prop, tag, fn) {
  if (!tag) return;
  var sp = PropertiesService.getScriptProperties();
  if (sp.getProperty(prop) === tag) return;
  sp.setProperty(prop, tag);
  ScriptApp.newTrigger(fn).timeBased().after(60000).create();
}

function meDropTriggers_(fn) {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === fn) ScriptApp.deleteTrigger(t); });
}

/** Руководителю: неразмеченные слова месяца по всем семьям (сколько строк, в скольких семьях, пример) и список групп. */
function meUnlabeledReport() {
  meDropTriggers_('meUnlabeledReport');
  var ym = meFmt_(new Date(), 'yyyyMM'), by = {}, rows = 0, t0 = Date.now(), cut = false;
  var fams = tFamilies_().filter(function (f) { return f.status !== 'отключена'; });
  for (var i = 0; i < fams.length; i++) {
    if (Date.now() - t0 > 4.5 * 60000) { cut = true; break; }
    try {
      tEnter_(fams[i]);
      var col = aiCollect_(ym);
      rows += col.rows;
      col.words.forEach(function (w) {
        var k = w.word + (w.kind === 'приход' ? ' (приход)' : '');
        if (!by[k]) by[k] = { k: k, n: 0, f: 0, text: w.text };
        by[k].n += w.n; by[k].f++;
      });
    } catch (e) { console.error('неразмеченные ' + fams[i].label + ': ' + e); }
  }
  XK_CTX = null;
  var list = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.n - a.n; });
  var head = '🏷 Неразмеченные слова за ' + ym.slice(4) + '.' + ym.slice(0, 4) + (cut ? ' (не все семьи — не хватило времени)' : '') +
    '\nстрок без группы: ' + rows + ', слов: ' + list.length + '\nслово ×строк [семей] — пример\n';
  var lines = list.slice(0, 150).map(function (w, i) {
    return (i + 1) + '. ' + esc_(w.k) + ' ×' + w.n + (w.f > 1 ? ' [' + w.f + ']' : '') + ' — ' + esc_(String(w.text).slice(0, 40));
  });
  var groups = xdGroups_().list.filter(function (g) { return g.kind === 'трата' || g.kind === 'приход'; })
    .map(function (g) { return g.gid + ' ' + esc_(g.names.ru) + (g.kind === 'приход' ? ' (приход)' : ''); });
  var msgs = [], cur = head;
  lines.concat(['', '📂 Группы:'], groups, ['', 'Ответь в Claude: «слово — группа». Рассылка итогов в ' + ME_HOUR + ':00.']).forEach(function (l) {
    if (cur.length + l.length + 1 > 3800) { msgs.push(cur); cur = ''; }
    cur += (cur ? '\n' : '') + l;
  });
  msgs.push(cur);
  msgs.forEach(function (m) { try { send_(String(CONFIG.ADMIN_ID), m); } catch (e) { console.error(e); } });
}

/** Ответы руководителя (ME_MANUAL) → правила словаря каждой семьи + переразметка её строк (как уверенный ответ ИИ). */
function meManualApply() {
  meDropTriggers_('meManualApply');
  var sp = PropertiesService.getScriptProperties(), G = xdGroups_(), map = {}, bad = [];
  Object.keys(ME_MANUAL).forEach(function (w) {
    var v = String(ME_MANUAL[w]).trim(), g = G.byId[v] || G.byName[xdKey_(v)];
    if (g) map[xdNorm(w).trim()] = g.gid; else bad.push(w + ' → ' + v);
  });
  sp.setProperty('ME_MAN_RUN', '1');
  var st = { fams: 0, applied: 0, moved: 0, err: 0 }, fams = tFamilies_().filter(function (f) { return f.status !== 'отключена'; });
  AI_QUIET_ = true;
  try {
    fams.forEach(function (fam) {
      try {
        tEnter_(fam);
        var dec = aiCollect_('').words.filter(function (it) { return map[it.word]; }).map(function (it) {
          return { word: it.word, kind: it.kind, gid: map[it.word], conf: 1, who: '', base: '', out: 'applied', n: it.n };
        });
        if (!dec.length) return;
        var w = aiApplyFamily_(dec);
        st.fams++; st.applied += w.applied; st.moved += w.rows;
      } catch (e) { st.err++; console.error('ручная разметка ' + fam.label + ': ' + e); }
    });
  } finally { AI_QUIET_ = false; XK_CTX = null; sp.deleteProperty('ME_MAN_RUN'); }
  Object.keys(map).forEach(function (w) { try { aiCachePut_(w, 'трата', { gid: map[w], conf: 1, who: '', base: '' }, 'руководитель'); } catch (e) {} });
  var msg = '✍️ Ручная разметка: семей ' + st.fams + ', правил ' + st.applied + ', строк переразмечено ' + st.moved + ', ошибок ' + st.err +
    (bad.length ? '\nне нашёл группу: ' + esc_(bad.join('; ')) : '');
  console.log(msg);
  try { send_(String(CONFIG.ADMIN_ID), msg); } catch (e) {}
}

/** Метка меняется — ИИ-разметка всей истории перезапускается с первой семьи (кэш ответов сохраняется). */
var ME_AI_RESTART_TAG = '202611-2.5flash';
function meAiRestart() {
  meDropTriggers_('meAiRestart');
  PropertiesService.getScriptProperties().deleteProperty('AI_BF');
  aiBackfillTrigger_(false);
  var ok = aiBackfillKick_('RE' + ME_AI_RESTART_TAG);
  try { send_(String(CONFIG.ADMIN_ID), '🏷 ИИ-разметка перезапущена, модель ' + AI_LABEL_MODEL + (ok ? '' : ' — не запустилась')); } catch (e) {}
}
