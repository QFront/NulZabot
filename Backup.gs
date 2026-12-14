/**
 * Снимки таблиц семей и откат (этап 4 админки).
 * Снимок — копия таблицы семьи в «<папка бота>/NZ_Backup/Семьи». Копия не наследует доступы: семья её не видит.
 * Раз в сутки, после BK_HOUR:00 (из tickHourly), снимаются семьи, у которых таблица менялась после прошлого снимка;
 * кто не успел за BK_BUDGET_MS — первым в следующую ночь. На семью хранится BK_KEEP последних снимков, снимок «перед откатом» — тоже в счёт.
 * Откат: сначала снимок текущего состояния, затем листы BK_SHEETS из снимка переписываются в живую таблицу
 * (значения и формулы). Ссылка на таблицу, доступы семьи и прочие листы не меняются.
 * Журнал снимков — лист «Снимки» в NZ_ADMIN.
 */

var BK_HEADERS = ['Время', 'Чат', 'Семья', 'ID файла', 'Записей', 'Тип', 'Кто', 'Комментарий'];
var BK_KEEP = 10;
var BK_HOUR = 3;
var BK_BUDGET_MS = 180000;
var BK_SHEETS = [SHEET_TX, SHEET_LOG, 'Словарь'];

function bkSheet_() { return tAdminSheet_('Снимки', BK_HEADERS); }

function bkFolder_() {
  var sp = PropertiesService.getScriptProperties(), id = sp.getProperty('BK_FOLDER');
  if (id) { try { var f0 = DriveApp.getFolderById(id); if (!f0.isTrashed()) return f0; } catch (e) {} }
  var get = function (parent, name) { var it = parent.getFoldersByName(name); return it.hasNext() ? it.next() : parent.createFolder(name); };
  var f = get(get(DriveApp.getFolderById(tFolders_().root), 'NZ_Backup'), 'Семьи');
  sp.setProperty('BK_FOLDER', f.getId());
  return f;
}

/** Время последнего снимка по семьям: отдельное свойство BKL_<чат> (одно общее упёрлось бы в 9 КБ). */
function bkLast_() {
  var all = PropertiesService.getScriptProperties().getProperties(), out = {};
  Object.keys(all).forEach(function (k) { if (k.indexOf('BKL_') === 0) out[k.slice(4)] = Number(all[k]) || 0; });
  return out;
}
function bkSetLast_(chat, ms) { PropertiesService.getScriptProperties().setProperty('BKL_' + chat, String(ms)); }

/** Запись в журнал снимков (и для общей копии NZ_ADMIN — чат «—»). */
function bkLog_(at, chat, label, fileId, rows, kind, who, note) {
  try { bkSheet_().appendRow([at, String(chat), String(label || ''), String(fileId), rows, kind, who || 'система', String(note || '').slice(0, 300)]); } catch (e) { console.error('снимки, журнал: ' + e); }
}

/** Снимок таблицы семьи. kind: 'авто' | 'вручную' | 'перед откатом'. Возвращает { id, url, rows }. noPrune — не убирать старые сейчас. */
function bkSnap_(fam, kind, who, note, noPrune) {
  if (!fam || !fam.sheetId) throw new Error('у семьи нет таблицы');
  var now = new Date(), stamp = Utilities.formatDate(now, CONFIG.TZ, 'yyyy-MM-dd_HHmm');
  var copy = DriveApp.getFileById(fam.sheetId).makeCopy('NZ_' + fam.chatId + '_' + stamp, bkFolder_());
  var rows = tTxCount_(fam.sheetId);
  bkLog_(now, fam.chatId, fam.label, copy.getId(), rows, kind, who, note);
  bkSetLast_(fam.chatId, now.getTime());
  if (!noPrune) try { bkPrune_(fam.chatId); } catch (e) { console.error('снимки, уборка: ' + e); }
  return { id: copy.getId(), url: copy.getUrl(), rows: rows };
}

/** Оставить у семьи BK_KEEP последних снимков: старые файлы в корзину, строки журнала помечаются. */
function bkPrune_(chat) {
  var sh = bkSheet_(), n = sh.getLastRow() - 1;
  if (n <= BK_KEEP) return;
  var rows = sh.getRange(2, 1, n, BK_HEADERS.length).getValues(), mine = [];
  rows.forEach(function (r, i) { if (String(r[1]) === String(chat) && String(r[7]).indexOf('удалён') !== 0) mine.push(i); });
  mine.slice(0, Math.max(0, mine.length - BK_KEEP)).forEach(function (i) {
    try { DriveApp.getFileById(String(rows[i][3])).setTrashed(true); } catch (e) {}
    sh.getRange(i + 2, 8).setValue('удалён (старый)' + (rows[i][7] ? '; ' + rows[i][7] : ''));
  });
}

/** Ночной проход (из tickHourly): семьи с изменениями после прошлого снимка, самые давние — первыми. */
function bkTick_() {
  var h = new Date().getHours();
  if (!tMulti_() || h < BK_HOUR || h >= 8) return;               // ночью; пропущенный час добирается следующим тиком до 8:00
  if (!tOncePer_('BK_DAY', 20 * 3600000)) return;                // один проход в сутки
  var last = bkLast_(), started = Date.now(), done = 0, fails = 0;
  var fams = tFamilies_().filter(function (f) { return f.status !== 'отключена' && f.sheetId; })
    .sort(function (a, b) { return (last[a.chatId] || 0) - (last[b.chatId] || 0); });
  for (var i = 0; i < fams.length && Date.now() - started < BK_BUDGET_MS; i++) {
    var f = fams[i];
    try {
      var upd = DriveApp.getFileById(f.sheetId).getLastUpdated().getTime();
      if (upd <= (last[f.chatId] || 0)) continue;
      bkSnap_(f, 'авто', 'система', ''); done++;
    } catch (e) { fails++; console.error('снимок ' + f.chatId + ': ' + e); }
  }
  PropertiesService.getScriptProperties().setProperty('BK_RUN', JSON.stringify({ at: Date.now(), done: done, fails: fails }));
}

/** Переписать лист dst содержимым src (значения + формулы), лишние строки очистить. */
function bkCopySheet_(src, dst) {
  var r = src.getLastRow(), c = src.getLastColumn();
  var dr = dst.getLastRow(), dc = dst.getLastColumn();
  if (dr > 0 && dc > 0) dst.getRange(1, 1, dr, dc).clearContent();
  if (r < 1 || c < 1) return 0;
  var vals = src.getRange(1, 1, r, c).getValues(), fx = src.getRange(1, 1, r, c).getFormulas();
  for (var i = 0; i < r; i++) for (var j = 0; j < c; j++) if (fx[i][j]) vals[i][j] = fx[i][j];
  if (dst.getMaxColumns() < c) dst.insertColumnsAfter(dst.getMaxColumns(), c - dst.getMaxColumns());
  if (dst.getMaxRows() < r) dst.insertRowsAfter(dst.getMaxRows(), r - dst.getMaxRows());
  dst.getRange(1, 1, r, c).setValues(vals);
  return Math.max(0, r - 1);
}

/** Сбросить кэши, которые держат данные семьи (данные перечитаются из таблицы). */
function bkDropCaches_(fam) {
  var c = CacheService.getScriptCache();
  try { c.removeAll(['A_FAMILIES', 'VOICE_ALLOW_' + fam.chatId, 'DASH_ALLOW_' + fam.chatId]); } catch (e) {}
}

// ---------------------------------------------------------------- панель

function bkRows_() {
  var sh = bkSheet_(), n = sh.getLastRow() - 1;
  return n > 0 ? sh.getRange(2, 1, n, BK_HEADERS.length).getValues() : [];
}

function bkItem_(r) {
  var id = String(r[3]), gone = String(r[7]).indexOf('удалён') === 0;
  return { id: id, at: r[0] instanceof Date ? Utilities.formatDate(r[0], CONFIG.TZ, 'dd.MM.yyyy HH:mm') : String(r[0]), chat: String(r[1]), family: String(r[2]),
    rows: Number(r[4]) || 0, kind: String(r[5]), who: String(r[6]), note: String(r[7]), gone: gone, url: gone ? '' : 'https://docs.google.com/spreadsheets/d/' + id };
}

/** Найти семью по ID чата или части названия: { fam } при одном совпадении, иначе { many: [...] }. */
function bkFind_(q) {
  q = String(q || '').trim();
  if (!q) return {};
  var all = tFamilies_().filter(function (f) { return f.status !== 'отключена'; });
  var exact = all.filter(function (f) { return f.chatId === q; });
  if (exact.length) return { fam: exact[0] };
  var ql = q.toLowerCase(), hit = all.filter(function (f) { return String(f.label || '').toLowerCase().indexOf(ql) >= 0; });
  if (hit.length === 1) return { fam: hit[0] };
  return { many: hit.slice(0, 20).map(function (f) { return { chat: f.chatId, label: f.label }; }) };
}

function admBackupsList_(c, p) {
  var rows = bkRows_(), found = bkFind_(p && p.q), fam = found.fam;
  var items = rows.filter(function (r) { return !fam || String(r[1]) === fam.chatId; }).slice(-(fam ? 50 : 100)).reverse().map(bkItem_);
  var last = bkLast_(), run = {}; try { run = JSON.parse(PropertiesService.getScriptProperties().getProperty('BK_RUN') || '{}'); } catch (e) {}
  var active = tFamilies_().filter(function (f) { return f.status !== 'отключена'; });
  var week = Date.now() - 7 * 86400000;
  var platform = rows.filter(function (r) { return String(r[5]) === 'платформа'; }).slice(-1).map(bkItem_)[0] || null;
  return {
    stats: { total: rows.filter(function (r) { return String(r[7]).indexOf('удалён') !== 0; }).length, families: active.length,
      covered: active.filter(function (f) { return (last[f.chatId] || 0) > week; }).length,
      never: active.filter(function (f) { return !last[f.chatId]; }).length,
      run: run.at ? { at: Utilities.formatDate(new Date(run.at), CONFIG.TZ, 'dd.MM HH:mm'), done: run.done, fails: run.fails } : null },
    platform: platform, keep: BK_KEEP, hours: 'раз в сутки, около ' + BK_HOUR + ':00', sheets: BK_SHEETS,
    family: fam ? { chat: fam.chatId, label: fam.label, rows: tTxCount_(fam.sheetId), last: last[fam.chatId] ? Utilities.formatDate(new Date(last[fam.chatId]), CONFIG.TZ, 'dd.MM.yyyy HH:mm') : '' } : null,
    many: found.many || null, items: items, canRollback: admCan_(c, 'backups.rollback')
  };
}

function admBackupsSnap_(c, p) {
  var fam = tFamilies_().filter(function (f) { return f.chatId === String(p.chat || '') && f.status !== 'отключена'; })[0];
  if (!fam) admFail_('Семья не найдена');
  var note = String(p.note || '').trim().slice(0, 200);
  var r = admLocked_(function () { return bkSnap_(fam, 'вручную', c.name, note); });
  admAudit_(c, 'backup.snap', fam.chatId, (fam.label || '') + '; записей ' + r.rows + (note ? '; ' + note : ''));
  return r;
}

function admBackupsRestore_(c, p) {
  var fam = tFamilies_().filter(function (f) { return f.chatId === String(p.chat || '') && f.status !== 'отключена'; })[0];
  if (!fam) admFail_('Семья не найдена');
  var reason = String(p.reason || '').trim();
  if (reason.length < 3) admFail_('Укажите причину отката');
  var id = String(p.id || ''), row = bkRows_().filter(function (r) { return String(r[3]) === id && String(r[1]) === fam.chatId; })[0];
  if (!row) admFail_('Снимок не найден у этой семьи');
  if (String(row[7]).indexOf('удалён') === 0) admFail_('Снимок уже удалён');
  var ck = 'BK_OP_' + String(p.opKey || ''), cache = CacheService.getScriptCache();
  if (p.opKey && cache.get(ck)) return JSON.parse(cache.get(ck));
  var res = admLocked_(function () {
    var src;
    try { src = SpreadsheetApp.openById(id); } catch (e) { admFail_('Файл снимка недоступен'); }
    var before = bkSnap_(fam, 'перед откатом', c.name, 'откат к снимку ' + bkItem_(row).at + ': ' + reason, true);   // уборку — после отката, чтобы не выбросить исходный снимок
    var live = SpreadsheetApp.openById(fam.sheetId), done = [];
    BK_SHEETS.forEach(function (name) {
      var s = src.getSheetByName(name), d = live.getSheetByName(name);
      if (!s || !d) return;
      done.push(name + ' (' + bkCopySheet_(s, d) + ')');
    });
    SpreadsheetApp.flush();
    bkDropCaches_(fam);
    try { bkPrune_(fam.chatId); } catch (e) { console.error('снимки, уборка: ' + e); }
    return { restored: done, before: before.id, rows: tTxCount_(fam.sheetId) };
  });
  if (p.opKey) cache.put(ck, JSON.stringify(res), 21600);
  admAudit_(c, 'backup.restore', fam.chatId, (fam.label || '') + '; к снимку ' + bkItem_(row).at + '; ' + res.restored.join(', ') + '; причина: ' + reason);
  return res;
}
