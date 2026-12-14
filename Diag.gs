/** Временная проверка (удалить после настройки): сколько свойств скрипта и их имена. Значения не печатаются. */
function propsKeysDiag() {
  if (!ownerOnly_('propsKeysDiag')) return;
  var keys = PropertiesService.getScriptProperties().getKeys().sort();
  console.log('Свойств скрипта: ' + keys.length + '\nGEMINI_KEY: ' + (keys.indexOf('GEMINI_KEY') >= 0 ? 'есть' : 'НЕТ') +
    '\nENV_BOT_TOKEN: ' + (keys.indexOf('ENV_BOT_TOKEN') >= 0 ? 'есть' : 'НЕТ') +
    '\nAI_LABEL_OFF: ' + (keys.indexOf('AI_LABEL_OFF') >= 0 ? 'есть' : 'нет') + '\n' + keys.join('\n'));
}

/** Временная (удалить после настройки): вернуть несекретные свойства прода после потери свойств 20.11.2026.
 *  Токен бота (ENV_BOT_TOKEN) и GEMINI_KEY владелец вписывает сам в «Свойства скрипта». */
function envRestoreProd() {
  if (!ownerOnly_('envRestoreProd')) return;
  var sp = PropertiesService.getScriptProperties();
  var vals = {
    ENV_NAME: 'prod',
    ENV_WEBAPP_URL: 'https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec',
    ENV_DRIVE_FOLDER: 'NulZabot',
    AI_LABEL_OFF: '1'
  };
  Object.keys(vals).forEach(function (k) { if (!sp.getProperty(k)) sp.setProperty(k, vals[k]); });
  propsKeysDiag();
}

/** Временная (удалить после настройки): вернуть отметку FIRST_SAVE семьям, у которых в таблице есть записи.
 *  Без неё семья при следующей записи снова получит «первая запись», а /премиум и рассылки её не видят. */
function firstSaveRestore() {
  if (!ownerOnly_('firstSaveRestore')) return;
  var sp = PropertiesService.getScriptProperties(), props = sp.getProperties(), set = 0, had = 0, empty = 0, err = [];
  CacheService.getScriptCache().remove('A_FAMILIES');
  tFamilies_().forEach(function (f) {
    if (f.status === 'отключена' || !f.sheetId || !f.prefix) return;
    var key = f.prefix + 'FIRST_SAVE';
    if (props[key] !== undefined) { had++; return; }
    try {
      var d = wbFamilyDays_(f.sheetId);
      if (!d.days) { empty++; return; }
      sp.setProperty(key, '1'); set++;
    } catch (e) { err.push(f.label + ': ' + e); }
  });
  console.log('FIRST_SAVE: выставлено ' + set + ', уже было ' + had + ', без записей ' + empty + (err.length ? '\nОшибки:\n' + err.join('\n') : ''));
}

/** Временная: сбросить сохранённый подсчёт /премиум (WB_SEGMENTS), чтобы следующий /премиум посчитал заново. */
function wbResetDiag() {
  if (!ownerOnly_('wbResetDiag')) return;
  PropertiesService.getScriptProperties().deleteProperty('WB_SEGMENTS');
  console.log('WB_SEGMENTS удалён — /премиум посчитает заново');
}

/** Временная: семьи без FIRST_SAVE — сколько строк в «Транзакциях» и журнале, статус. Ничего не меняет. */
function firstSaveMissingDiag() {
  if (!ownerOnly_('firstSaveMissingDiag')) return;
  var props = PropertiesService.getScriptProperties().getProperties(), out = [], skipped = [];
  CacheService.getScriptCache().remove('A_FAMILIES');
  tFamilies_().forEach(function (f) {
    if (!f.prefix || !f.sheetId) { skipped.push(f.label + ' (нет префикса/таблицы)'); return; }
    if (f.status === 'отключена') { skipped.push(f.label + ' (отключена)'); return; }
    if (props[f.prefix + 'FIRST_SAVE'] !== undefined) return;
    try {
      var ss = SpreadsheetApp.openById(f.sheetId), tx = ss.getSheetByName(SHEET_TX), lg = ss.getSheetByName(SHEET_LOG);
      out.push(f.label + ' · ' + f.status + ' · транзакций ' + (tx ? Math.max(0, tx.getLastRow() - 1) : 'нет листа') + ' · журнал ' + (lg ? Math.max(0, lg.getLastRow() - 1) : 'нет листа'));
    } catch (e) { out.push(f.label + ' · ОШИБКА ' + e); }
  });
  console.log('Без FIRST_SAVE: ' + out.length + '\n' + out.join('\n') + (skipped.length ? '\n\nПропущены: ' + skipped.join(', ') : ''));
}
