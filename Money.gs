// ============================================================================
// Money.gs — общая картина платформы: сколько записано расходов и доходов, на что тратят
// ============================================================================
// Раз в сутки бот проходит по таблицам семей и сохраняет в NZ_ADMIN (лист «Агрегаты») ИТОГИ за 30 дней:
// сумма расходов, доходов, расходов за 7 дней, число записей и суммы по категориям. Тексты сообщений,
// авторы и описания не копируются. Показывает итоги вкладка «Аналитика» (AdminAPI.gs, admAnalytics_).
// Один проход укладывается в бюджет времени; недосчитанные семьи добираются следующим часовым тиком.

var MN_SHEET = 'Агрегаты';
var MN_HEADERS = ['Семья', 'Скан (мс)', 'Расход 30д', 'Доход 30д', 'Расход 7д', 'Записей 30д', 'Категории 30д (JSON)'];
var MN_BUDGET_MS = 200000;      // на один тик (триггер живёт до 6 минут)
var MN_FRESH_MS = 20 * 3600000; // свежее этого — не пересчитываем, если таблицу не меняли
var MN_ROWS_MAX = 3000;         // читаем хвост «Транзакций»: за 30 дней записей не больше

/** Сохранённые итоги: chatId → {scan, sp30, in30, sp7, n30, cats}. */
function mnLoad_() {
  var sh = tAdminSheet_(MN_SHEET, MN_HEADERS), n = sh.getLastRow() - 1, out = {};
  if (n < 1) return out;
  sh.getRange(2, 1, n, MN_HEADERS.length).getValues().forEach(function (r) {
    var cats = {}; try { cats = JSON.parse(r[6] || '{}'); } catch (e) {}
    if (r[0] !== '') out[String(r[0])] = { scan: Number(r[1]) || 0, sp30: Number(r[2]) || 0, in30: Number(r[3]) || 0, sp7: Number(r[4]) || 0, n30: Number(r[5]) || 0, cats: cats };
  });
  return out;
}

function mnSave_(map) {
  var sh = tAdminSheet_(MN_SHEET, MN_HEADERS), keys = Object.keys(map), old = sh.getLastRow() - 1;
  if (old > 0) sh.getRange(2, 1, old, MN_HEADERS.length).clearContent();
  if (!keys.length) return;
  sh.getRange(2, 1, keys.length, MN_HEADERS.length).setValues(keys.map(function (k) {
    var x = map[k]; return [k, x.scan, x.sp30, x.in30, x.sp7, x.n30, JSON.stringify(x.cats)];
  }));
}

/** Итоги одной таблицы за последние 30 дней. Переводы между счетами и записи «не входит в итог» не считаются. */
function mnScanSheet_(sheetId) {
  var DAY = 86400000, now = Date.now(), res = { scan: now, sp30: 0, in30: 0, sp7: 0, n30: 0, cats: {} };
  var tx = SpreadsheetApp.openById(sheetId).getSheetByName(SHEET_TX), last = tx ? tx.getLastRow() : 0;
  if (last < 2) return res;
  var from = Math.max(2, last - MN_ROWS_MAX + 1);
  tx.getRange(from, 1, last - from + 1, COL.inTotal + 1).getValues().forEach(function (v) {
    var d = v[COL.date]; if (!(d instanceof Date)) return;
    var age = now - d.getTime(); if (age > 30 * DAY || age < -DAY) return;
    var a = Number(v[COL.amount]); if (!(a > 0) || String(v[COL.inTotal]) === 'нет') return;
    var type = String(v[COL.type]);
    if (type === 'Расход') {
      var unl = typeof XD_UNLABELED !== 'undefined' && v[COL.gid] === XD_UNLABELED;
      var cg = unl ? 'Прочее' : String(v[COL.group] || v[COL.category] || 'Прочее').trim().slice(0, 40) || 'Прочее';
      res.sp30 += a; if (age <= 7 * DAY) res.sp7 += a; res.n30++; res.cats[cg] = (res.cats[cg] || 0) + a;
    } else if (type === 'Доход') { res.in30 += a; res.n30++; }
  });
  var top = Object.keys(res.cats).sort(function (x, y) { return res.cats[y] - res.cats[x]; }).slice(0, 15), c2 = {};
  top.forEach(function (k) { c2[k] = Math.round(res.cats[k]); });
  res.cats = c2; res.sp30 = Math.round(res.sp30); res.in30 = Math.round(res.in30); res.sp7 = Math.round(res.sp7);
  return res;
}

/** Часовой тик: пересчитать семьи с устаревшими итогами (сначала самые старые). */
function mnTick_() {
  if (!tMulti_()) return;
  var map = mnLoad_(), started = Date.now(), done = 0, fails = 0, changed = false;
  var fams = tFamilies_().filter(function (f) { return f.status !== 'отключена' && f.sheetId; })
    .sort(function (a, b) { return ((map[a.chatId] || {}).scan || 0) - ((map[b.chatId] || {}).scan || 0); });
  for (var i = 0; i < fams.length && Date.now() - started < MN_BUDGET_MS; i++) {
    var f = fams[i], old = map[f.chatId];
    try {
      if (old && Date.now() - old.scan < MN_FRESH_MS) break;          // дальше только свежие
      map[f.chatId] = mnScanSheet_(f.sheetId); done++; changed = true;
    } catch (e) { fails++; console.error('итоги ' + f.chatId + ': ' + e); }
  }
  var live = {}; fams.forEach(function (f) { live[f.chatId] = 1; });
  Object.keys(map).forEach(function (k) { if (!live[k]) { delete map[k]; changed = true; } });      // отключённые и удалённые семьи
  if (changed) mnSave_(map);
  if (done || fails) PropertiesService.getScriptProperties().setProperty('MN_RUN', JSON.stringify({ at: Date.now(), done: done, fails: fails }));
}

/** Вручную из редактора: пересчитать итоги сейчас (первый запуск — заполнить историю). */
function moneyScanNow() {
  if (!ownerOnly_('moneyScanNow')) return;
  mnTick_();
  console.log('Итоги: ' + (PropertiesService.getScriptProperties().getProperty('MN_RUN') || 'нечего считать'));
}

/** Сводка для админки: суммы по платформе, топ-5 категорий, охват. */
function mnMacro_(totalFams) {
  var map = mnLoad_(), ids = Object.keys(map), m = { sp30: 0, in30: 0, sp7: 0, n30: 0, withData: 0, covered: ids.length, total: totalFams, oldest: 0 }, cats = {};
  ids.forEach(function (k) {
    var x = map[k]; m.sp30 += x.sp30; m.in30 += x.in30; m.sp7 += x.sp7; m.n30 += x.n30; if (x.n30) m.withData++;
    if (!m.oldest || x.scan < m.oldest) m.oldest = x.scan;
    Object.keys(x.cats).forEach(function (c) { cats[c] = (cats[c] || 0) + x.cats[c]; });
  });
  var tot = 0; Object.keys(cats).forEach(function (c) { tot += cats[c]; });
  m.top = Object.keys(cats).sort(function (a, b) { return cats[b] - cats[a]; }).slice(0, 5).map(function (c) { return { c: c, sum: cats[c], pct: tot ? Math.round(cats[c] * 100 / tot) : 0 }; });
  m.avg = m.withData ? Math.round(m.sp30 / m.withData) : 0;
  m.oldest = m.oldest ? Utilities.formatDate(new Date(m.oldest), CONFIG.TZ, 'dd.MM HH:mm') : '';
  return m;
}
