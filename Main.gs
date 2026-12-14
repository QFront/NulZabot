/**
 * Нуль Забот — Main.gs
 * Вебхук Telegram, запись в таблицу, редактирования, отчёт в 21:00, импорт архива.
 * Весь разбор текста — в Parser.gs.
 */

var VERSION = '2026-11-03.2';
var BRAND = { ru: 'Нуль Забот', lat: 'Nul Zabot' };   // название продукта для пользователей   // меняется при каждом обновлении кода — по нему видно, что развёрнута свежая версия

// ======================= НАСТРОЙКИ =======================
// Токен, адрес, администратор и папка у каждого окружения (тест / бой) свои — они хранятся НЕ здесь, а в
// «Настройки проекта» → «Свойства скрипта» (ключи ENV_…). Поэтому код одинаковый для обоих ботов:
// обновление = скопировать все файлы целиком. Значения ниже — только запасные.
var CONFIG = {
  ENV_NAME: '',                              // test / prod — из свойства ENV_NAME
  BOT_TOKEN: '',                             // из свойства ENV_BOT_TOKEN
  WEBAPP_URL: '',                            // из свойства ENV_WEBAPP_URL (https://script.google.com/macros/s/.../exec)
  DRIVE_FOLDER: 'NulZabot',                  // из свойства ENV_DRIVE_FOLDER: «NulZabot» — боевой, «NulZabot test» — тестовый
  FAMILY_CHAT_ID: '',                        // только тестовый проект с одной семьёй (свойство ENV_FAMILY_CHAT_ID)
  REPORT_CHAT_ID: '',                        // куда слать отчёт 21:00; пусто = в семейную группу
  USERS: {},                                 // только тестовый проект с одной семьёй (свойство ENV_USERS)
  ARCHIVE_AUTHORS: {},                       // имя в экспорте Telegram → имя (для импорта архива)
  ARCHIVE_FILE_NAME: 'messages.html',        // файл экспорта на Google Диске
  REACT_ON_SAVE: true,                       // ставить ✍ на сообщение, из которого что-то записано
  DAY_DIGEST: true,                          // одна сводка-сообщение на каждую дату, бот её редактирует
  DIGEST_REPOST_AFTER: 3,
  BACKDATE_CARD_DAYS: 7,                     // траты старше N дней — без карточек по дням, одно сообщение «записано задним числом»                    // карточка дня выше N сообщений от низа чата — переносится вниз при изменении
  ARCHITECT_ID: '',                          // только тестовый проект с одной семьёй (свойство ENV_ARCHITECT_ID)
  TABLE_LANG: 'ru',                          // язык названий групп в таблице: ru / uz / en
  QUESTIONS_PER_DAY: 5,                      // не больше N вопросов в группе за день, остальное — архитектору
  QUESTION_MAX_AGE_DAYS: 3,                  // о тратах старше N дней спрашиваем только архитектора
  QUESTION_EXPIRE_HOURS: 2,                  // вопрос в группе без ответа дольше N часов уходит архитектору
  ADMIN_ID: '',                   // администратор всего бота: одобряет общий словарь, видит все семьи
  ADMIN_CONTACT: '@your_telegram_contact',                   // кому писать с вопросами (свойство ENV_ADMIN_CONTACT)
  NEWBIE_QUIET_DAYS: 3,                      // новая семья: первые N дней вопросов о незнакомых словах нет совсем
  NEWBIE_SLOW_DAYS: 14,                      // …до этого дня — не больше NEWBIE_QUESTIONS_PER_DAY вопросов в день
  NEWBIE_QUESTIONS_PER_DAY: 1,
  INVITE_MIN: 5,                             // приглашение «разложить траты без группы» — когда их накопилось столько
  INVITE_SNOOZE_DAYS: 7,                     // «Не сейчас» — следующее приглашение не раньше чем через N дней
  INVITE_MAX: 3,                             // всего не больше N приглашений
  CROWD_MIN_FAMILIES: 2,                     // слово становится кандидатом в общий словарь, если его так разметили N семей…
  CROWD_AGREEMENT: 0.8,                      // …и доля согласных не ниже этой
  LOOKER_TEMPLATE_ID: '',                    // ID отчёта-шаблона Looker Studio (из адреса отчёта) — для кнопки «Мой дашборд»
  MONEY_MODEL: 'one_pot',                    // one_pot — всё с одного общего счёта; no_shared — общего счёта нет (только доходы и расходы)
  RECON_WEEKDAY: 0,                          // день еженедельной сверки с банком: 0 — воскресенье
  RECON_TOLERANCE_ABS: 50000,                // расхождение до этой суммы…
  RECON_TOLERANCE_PCT: 1,                    // …или до этого % остатка принимается без расспросов
  DUP_BIG: 500000,                           // повтор от одного автора в один день спрашиваем только от этой суммы
  DUP_MID: 200000,                           // повтор от одного автора в течение 30 минут спрашиваем от этой суммы
  BALANCE_ONE_POT: true,                     // все траты сразу с депозита: остаток = сверка + приход − все траты и переводы
  TRANSFER_AS_EXPENSE: true,                 // переводы на карту (мужу/себе) считать в «Траты» отчётов и карточек
  BUILD_ANALYTICS: false,                    // строить лист «Аналитика» в таблице новой семьи (семьи её не видят; на создание уходят секунды)
  PIN_TODAY_DIGEST: true,                    // закреплять сводку сегодняшнего дня (нужны права админа «Закрепление»)
  CLEAN_COMMANDS: true,                      // удалять команды (/status, /today…) после ответа (нужны права «Удаление»)
  TZ: 'Asia/Tashkent'
};

/** Настройки окружения из «Свойств скрипта» поверх CONFIG. Выполняется при каждом запуске. */
var ENV_KEYS = { ENV_NAME: 'ENV_NAME', ENV_BOT_TOKEN: 'BOT_TOKEN', ENV_WEBAPP_URL: 'WEBAPP_URL', ENV_DRIVE_FOLDER: 'DRIVE_FOLDER',
  ENV_ADMIN_TG: 'ADMIN_ID', ENV_ADMIN_CONTACT: 'ADMIN_CONTACT', ENV_LOOKER_TEMPLATE_ID: 'LOOKER_TEMPLATE_ID',
  ENV_FAMILY_CHAT_ID: 'FAMILY_CHAT_ID', ENV_ARCHITECT_ID: 'ARCHITECT_ID', ENV_USERS: 'USERS' };
/** Настройки, которые можно менять из панели управления (вкладка «Настройки»). Переопределения — свойство CFG_OVERRIDES (JSON). */
var CFG_EDITABLE = {
  QUESTIONS_PER_DAY: { g: 'Вопросы о словах', t: 'Вопросов в группе за день (остальное — архитектору)', type: 'int', min: 0, max: 50 },
  QUESTION_MAX_AGE_DAYS: { g: 'Вопросы о словах', t: 'О тратах старше N дней спрашивать только архитектора', type: 'int', min: 0, max: 60 },
  QUESTION_EXPIRE_HOURS: { g: 'Вопросы о словах', t: 'Вопрос без ответа дольше N часов уходит архитектору', type: 'int', min: 1, max: 72 },
  NEWBIE_QUIET_DAYS: { g: 'Новые семьи', t: 'Первые N дней вопросов о словах нет совсем', type: 'int', min: 0, max: 60 },
  NEWBIE_SLOW_DAYS: { g: 'Новые семьи', t: 'До этого дня — ограничение вопросов', type: 'int', min: 0, max: 120 },
  NEWBIE_QUESTIONS_PER_DAY: { g: 'Новые семьи', t: 'Вопросов в день в этот период', type: 'int', min: 0, max: 20 },
  INVITE_MIN: { g: 'Приглашение разложить траты', t: 'Трат без группы, чтобы пригласить', type: 'int', min: 1, max: 100 },
  INVITE_SNOOZE_DAYS: { g: 'Приглашение разложить траты', t: '«Не сейчас» — пауза, дней', type: 'int', min: 1, max: 90 },
  INVITE_MAX: { g: 'Приглашение разложить траты', t: 'Всего приглашений не больше', type: 'int', min: 0, max: 20 },
  CROWD_MIN_FAMILIES: { g: 'Сила толпы', t: 'Семей с одинаковой разметкой для кандидата в общий словарь', type: 'int', min: 1, max: 50 },
  CROWD_AGREEMENT: { g: 'Сила толпы', t: 'Доля согласных (0–1)', type: 'num', min: 0.5, max: 1 },
  RECON_TOLERANCE_ABS: { g: 'Сверка и повторы', t: 'Расхождение со сверкой без расспросов, сум', type: 'int', min: 0, max: 10000000 },
  RECON_TOLERANCE_PCT: { g: 'Сверка и повторы', t: '…или до этого % остатка', type: 'num', min: 0, max: 20 },
  DUP_BIG: { g: 'Сверка и повторы', t: 'Повтор за день спрашивать от суммы', type: 'int', min: 0, max: 100000000 },
  DUP_MID: { g: 'Сверка и повторы', t: 'Повтор за 30 минут спрашивать от суммы', type: 'int', min: 0, max: 100000000 },
  BACKDATE_CARD_DAYS: { g: 'Сообщения в чате', t: 'Траты старше N дней — без карточек по дням', type: 'int', min: 1, max: 365 },
  DIGEST_REPOST_AFTER: { g: 'Сообщения в чате', t: 'Карточку дня переносить вниз, если выше N сообщений', type: 'int', min: 1, max: 50 },
  REACT_ON_SAVE: { g: 'Сообщения в чате', t: 'Ставить ✍ на записанное сообщение', type: 'bool' },
  PIN_TODAY_DIGEST: { g: 'Сообщения в чате', t: 'Закреплять сводку сегодняшнего дня', type: 'bool' },
  CLEAN_COMMANDS: { g: 'Сообщения в чате', t: 'Удалять команды после ответа', type: 'bool' },
  BUILD_ANALYTICS: { g: 'Новые семьи', t: 'Строить лист «Аналитика» в таблице новой семьи', type: 'bool' }
};
var CONFIG_DEFAULTS = null;   // значения CONFIG из кода (до переопределений)

function envApply_() {
  var all = PropertiesService.getScriptProperties().getProperties();
  Object.keys(ENV_KEYS).forEach(function (k) {
    if (all[k] === undefined || all[k] === '') return;
    CONFIG[ENV_KEYS[k]] = k === 'ENV_USERS' ? JSON.parse(all[k]) : all[k];
  });
  if (!CONFIG_DEFAULTS) {
    CONFIG_DEFAULTS = {};
    Object.keys(CFG_EDITABLE).forEach(function (k) { CONFIG_DEFAULTS[k] = CONFIG[k]; });
  }
  cfgApplyOverrides_(all.CFG_OVERRIDES);
}

/** Накладывает переопределения из панели (JSON) на CONFIG; только разрешённые ключи. */
function cfgApplyOverrides_(json) {
  var ov = {};
  try { ov = json ? JSON.parse(json) : {}; } catch (e) { ov = {}; }
  Object.keys(CFG_EDITABLE).forEach(function (k) {
    CONFIG[k] = Object.prototype.hasOwnProperty.call(ov, k) ? ov[k] : CONFIG_DEFAULTS[k];
  });
  return ov;
}
try { envApply_(); } catch (e) { console.error('env: ' + e); }

/**
 * Один раз в ТЕСТОВОМ проекте: переносит токен, адрес, группу и участников, вписанные раньше в CONFIG,
 * в «Свойства скрипта». Перед запуском впишите их в CONFIG временно (или задайте свойства вручную).
 */
function envFromConfig_() {
  var sp = PropertiesService.getScriptProperties();
  Object.keys(ENV_KEYS).forEach(function (k) {
    var v = CONFIG[ENV_KEYS[k]];
    if (v === undefined || v === '' || (typeof v === 'object' && !Object.keys(v).length)) return;
    if (!sp.getProperty(k)) sp.setProperty(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  });
  console.log('Свойства окружения: ' + Object.keys(sp.getProperties()).filter(function (k) { return /^ENV_/.test(k); }).join(', '));
}

/** Запуск вручную (редактор / меню): только владелец проекта. */
function envFromConfig() { if (!ownerOnly_('envFromConfig')) return; return envFromConfig_(); }
// =========================================================

var SHEET_TX = 'Транзакции';
var SHEET_AN = 'Аналитика';
var SHEET_LOG = 'Журнал изменений';
var HEADERS = ['Дата', 'Тип', 'Сумма', 'Категория / Описание', 'Инициатор', 'Контур учета',
  'Номер записи', 'Оригинал строки', 'Ключ', 'Проверить', 'Исходное значение', 'Примечание',
  'Группа', 'Для кого', 'Где', 'Откуда разметка', 'Правило', 'Входит в итог', 'ID группы', 'Объект',
  'Валюта', 'Сумма в валюте', 'Курс', 'Источник курса'];
var COL = { date: 0, type: 1, amount: 2, category: 3, author: 4, contour: 5, msgId: 6, original: 7, key: 8, flag: 9, origin: 10, note: 11,
  group: 12, who: 13, where: 14, src: 15, rule: 16, inTotal: 17, gid: 18, object: 19, cur: 20, curAmt: 21, rate: 22, rateSrc: 23 };
var LOG_HEADERS = ['Когда', 'Событие', 'Номер записи', 'Кто', 'Дата операции', 'Тип', 'Сумма', 'Категория / Описание',
  'Было', 'Строка сообщения', 'Ключ'];

// ---------------------------------------------------------------- меню

function onOpen() {
  SpreadsheetApp.getUi().createMenu(BRAND.ru)
    .addItem('1. Первичная настройка', 'setup')
    .addItem('2. Импорт архива (messages.html с Диска)', 'importArchive')
    .addItem('3. Подключить вебхук', 'setWebhook')
    .addSeparator()
    .addItem('🩺 Диагностика', 'diagnose')
    .addItem('Проверить удалённые сообщения', 'checkDeleted')
    .addItem('Убрать дубли (повторно отправленные списки)', 'cleanupDuplicates')
    .addItem('Разобрать подсветку и смешанные переводы', 'migrateFlags')
    .addSeparator()
    .addItem('🏷 Применить словарь (переразметить историю)', 'applyDictionary')
    .addItem('Обновить «Данные для отчётов»', 'rebuildReportData')
    .addItem('Сводка архитектора сейчас', 'architectDigest')
    .addItem('Сверка с банком сейчас (в личку)', 'reconcileNow')
    .addItem('Отчёт за сегодня → Telegram', 'dailyReport')
    .addToUi();
}

// ---------------------------------------------------------------- настройка

function setup_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  PropertiesService.getScriptProperties().setProperty('SHEET_ID', ss.getId());
  ss.setSpreadsheetTimeZone(CONFIG.TZ);

  var sh = ss.getSheetByName(SHEET_TX) || ss.insertSheet(SHEET_TX, 0);
  sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold').setBackground('#e8eaed');
  sh.setFrozenRows(1);
  sh.getRange('A:A').setNumberFormat('dd.mm.yyyy hh:mm:ss');
  sh.getRange('C:C').setNumberFormat('#,##0');
  sh.getRange('G:G').setNumberFormat('0');
  sh.setColumnWidth(1, 150); sh.setColumnWidth(4, 260); sh.setColumnWidth(8, 360); sh.setColumnWidth(10, 220); sh.setColumnWidth(11, 260);
  sh.setColumnWidth(12, 200);
  logSheet_();
  try { migrateFlags_(); } catch (e) { console.error('migrate: ' + e); }
  setupDictionary_();
  var st = applyDictionary_();
  try { rebuildReportData_(); } catch (e) { console.error('report data: ' + e); }
  console.log('Разметка истории: ' + JSON.stringify(st));
  sh.hideColumns(9);
  var rule = SpreadsheetApp.newConditionalFormatRule()
    .whenFormulaSatisfied('=$J2<>""').setBackground('#fff4c2')
    .setRanges([sh.getRange('A2:J')]).build();
  sh.setConditionalFormatRules([rule]);

  buildAnalytics_(ss);

  installTriggers_();
  toast_('Готово. Дальше: импорт архива и вебхук.');
}

/** Запуск вручную (редактор / меню): только владелец проекта. */
function setup() { if (!ownerOnly_('setup')) return; return setup_(); }

/**
 * Ежедневно ~22:00 запускается scheduleReport (ночные задачи); разовый триггер итогов дня на DAILY_HOUR ставит dailyArm_.
 * (Имена без «_» — функции с подчёркиванием Apps Script считает приватными, триггер их не вызовет.)
 */
function installTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['scheduleReport_', 'scheduleReport', 'dailyReport', 'tickHourly', 'onEditInstalled'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('scheduleReport').timeBased().everyDays(1).atHour(22).inTimezone(CONFIG.TZ).create();
  ScriptApp.newTrigger('tickHourly').timeBased().everyHours(1).create();
  var legacyId = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (legacyId) ScriptApp.newTrigger('onEditInstalled').forSpreadsheet(SpreadsheetApp.openById(legacyId)).onEdit().create();
  scheduleDailyTrigger_();
  console.log('Триггеры отчёта установлены');
}

/** Запуск вручную (редактор / меню): только владелец проекта. */
function installTriggers() { if (!ownerOnly_('installTriggers')) return; return installTriggers_(); }

function buildAnalytics_(ss) {
  var an = ss.getSheetByName(SHEET_AN) || ss.insertSheet(SHEET_AN);
  an.clear();
  var src = "'" + SHEET_TX + "'!A2:F";
  an.getRange('A1').setValue('Расходы по месяцам (по контурам)').setFontWeight('bold');
  an.getRange('A2').setFormula('=QUERY(' + src + ',"select year(A), month(A)+1, sum(C) where A is not null and B = \'Расход\' ' +
    'group by year(A), month(A)+1 pivot F order by year(A) desc, month(A)+1 desc label year(A) \'Год\', month(A)+1 \'Месяц\'",0)');
  an.getRange('F1').setValue('Поступления и переводы по месяцам').setFontWeight('bold');
  an.getRange('F2').setFormula('=QUERY(' + src + ',"select year(A), month(A)+1, sum(C) where A is not null and (B = \'Доход\' or B = \'Перевод на карту\') ' +
    'group by year(A), month(A)+1 pivot B order by year(A) desc, month(A)+1 desc label year(A) \'Год\', month(A)+1 \'Месяц\'",0)');
  an.getRange('K1').setValue('Топ категорий расходов за 30 дней').setFontWeight('bold');
  an.getRange('K2').setFormula('=QUERY(' + src + ',"select D, sum(C), count(C) where B = \'Расход\' and A >= date \'"&TEXT(TODAY()-30,"yyyy-mm-dd")&"\' ' +
    'group by D order by sum(C) desc limit 20 label D \'Категория\', sum(C) \'Сумма\', count(C) \'Раз\'",0)');
  an.getRange('O1').setValue('Кто сколько потратил (месяц)').setFontWeight('bold');
  an.getRange('O2').setFormula('=QUERY(' + src + ',"select E, sum(C) where B = \'Расход\' and A >= date \'"&TEXT(EOMONTH(TODAY(),-1)+1,"yyyy-mm-dd")&"\' ' +
    'group by E label E \'Инициатор\', sum(C) \'Сумма\'",0)');
  an.getRange('S1').setValue('Сверки остатка депозита').setFontWeight('bold');
  an.getRange('S2').setFormula('=QUERY(\'' + SHEET_TX + '\'!A2:J,"select A, C, J where B = \'Сверка\' order by A desc label A \'Дата\', C \'Остаток\', J \'Расхождение\'",0)');
  an.getRange('T:T').setNumberFormat('#,##0');
  an.getRange('B:D').setNumberFormat('#,##0'); an.getRange('H:J').setNumberFormat('#,##0');
  an.getRange('L:L').setNumberFormat('#,##0'); an.getRange('P:P').setNumberFormat('#,##0');
}

// ---------------------------------------------------------------- вебхук

function setWebhook_() {
  var sp = PropertiesService.getScriptProperties(), secret = sp.getProperty('WEBHOOK_SECRET');
  if (!secret) { secret = randHex_(40); sp.setProperty('WEBHOOK_SECRET', secret); }      // секрет выпускается один раз
  var r = tg_('setWebhook', { url: CONFIG.WEBAPP_URL + '?s=' + secret, allowed_updates: ['message', 'edited_message', 'callback_query', 'my_chat_member', 'widget_query'],
    drop_pending_updates: false });
  toast_(JSON.stringify(r));
  setBotCommands_();
  return r;
}

/** Запуск вручную (редактор / меню): только владелец проекта. */
function setWebhook() { if (!ownerOnly_('setWebhook')) return; return setWebhook_(); }

function doGet(e) {
  // панель управления — только по одноразовой ссылке из бота; обычный адрес по-прежнему отвечает версией (по нему работает diagnose)
  if (e && e.parameter && e.parameter.page === 'admin' && typeof admPage_ === 'function') return admPage_(e);
  return ContentService.createTextOutput(BRAND.lat + ' работает, версия ' + VERSION);
}

/**
 * Замер скорости: последние 40 обращений к боту (кэш на 6 ч). Смотреть: perfLog → «Выполнить» → журнал.
 * «от отправки» — сколько прошло от отправки сообщения человеком до начала работы бота (доставка Telegram + запуск
 * Apps Script); у нажатий кнопок Telegram времени не сообщает. «после ответа» — работа, которую человек уже не ждёт,
 * но следующее его сообщение Telegram доставит только после неё.
 */
var PERF_T0_ = 0, PERF_M_ = [];
/** Метка шага для замера: «шаг мс от начала обработки». Ничего не делает вне doPost. */
function perfMark_(label) { if (PERF_T0_) PERF_M_.push(label + ' ' + (Date.now() - PERF_T0_)); }

function perfNote_(u, kind, parts) {
  try {
    if (typeof T_LOAD0_ !== 'undefined' && PERF_T0_) parts = 'загрузка скрипта ' + (PERF_T0_ - T_LOAD0_) + ' мс, ' + parts;
    if (PERF_M_.length) parts += ' · шаги: ' + PERF_M_.join(', ');
    var m = u && (u.message || u.edited_message), lag = m && m.date ? Date.now() - m.date * 1000 : null;
    var c = CacheService.getScriptCache(), log = [];
    try { log = JSON.parse(c.get('PERF_LOG') || '[]'); } catch (e) {}
    log.unshift(Utilities.formatDate(new Date(), CONFIG.TZ, 'HH:mm:ss') + ' ' + kind + (lag !== null ? ' · от отправки ' + lag + ' мс' : '') + ' · ' + parts);
    c.put('PERF_LOG', JSON.stringify(log.slice(0, 40)), 21600);
  } catch (e) {}
}

/** Запуск вручную (редактор): последние 40 обращений к боту с замерами времени. */
function perfLog() {
  if (!ownerOnly_('perfLog')) return;
  var log = [];
  try { log = JSON.parse(CacheService.getScriptCache().get('PERF_LOG') || '[]'); } catch (e) {}
  var out = 'Последние обращения (новые сверху):\n' + (log.length ? log.join('\n') : 'нет за 6 ч');
  console.log(out);
  return out;
}

// Кнопки, которые только показывают текст («Что я умею» и её карточки, подсказки): блокировка им не нужна.
var STATIC_CB_RE = /^(o\|(more|q|back|try|howto|i\|(spend|income|dates|fix|lang|set|debt))|s\|q|s\|lang\|[a-z]{2})$/;      // s| — кнопки знакомства новичка: пишут только его собственные настройки

function doPost__(e) {
  var tIn = Date.now();
  PERF_T0_ = tIn; PERF_M_ = [];
  try {
    // Telegram шлёт апдейты только на адрес с секретом (его ставит setWebhook): подделанное «сообщение от руководителя» отбрасываем
    var secret = PropertiesService.getScriptProperties().getProperty('WEBHOOK_SECRET');
    if (secret && !(e && e.parameter && e.parameter.s === secret)) { console.error('doPost: неверный секрет вебхука — апдейт отброшен'); return ok_(); }
    var update = JSON.parse(e.postData.contents);
    var cache = CacheService.getScriptCache();
    var uk = 'upd_' + update.update_id;
    if (cache.get(uk)) return ok_();                    // повторная доставка того же апдейта
    try { if (typeof monthEndArm_ === 'function') monthEndArm_(); } catch (eM) { console.error('итог месяца: ' + eM); }   // последний день месяца — взвести итог (раз в 10 мин)
    try { if (tDupStart_(update)) { cache.put(uk, '1', 21600); console.log('upd повторный /start проигнорирован [#' + update.update_id + ' m' + update.message.message_id + ']'); return ok_(); } } catch (e1) { console.error('dup start: ' + e1); }        // повторный /start подряд — без второго приветствия
    if (update.widget_query) {                          // виджет-дашборд сообщил «я работаю» — ответ сразу, без общей очереди
      try { console.log('upd ' + dashWidgetQuery_(update.widget_query)); } catch (e4) { console.error('widget query: ' + e4); }
      cache.put(uk, '1', 21600); return ok_();
    }
    var cqd0 = update.callback_query ? String(update.callback_query.data || '') : '';
    var t0 = Date.now(), kind = update.callback_query ? 'cb ' + cqd0.slice(0, 14) : (update.message ? 'msg' : (update.edited_message ? 'edit' : 'other'));
    var who = ' [v' + VERSION + ' #' + update.update_id + (update.message ? ' m' + update.message.message_id + ' «' + String(update.message.text || '').slice(0, 14) + '»' : '') + ']';       // по журналу видно, сколько обращений дошло и какая версия кода работает
    if (STATIC_CB_RE.test(cqd0)) {                      // кнопки-«страницы» только показывают текст и ничего не пишут — общая очередь не нужна
      var rs = tRoute_(update);
      if (rs === null) rs = handleCallback_(update.callback_query);
      usEvent_(update, rs);
      cache.put(uk, '1', 21600);
      console.log('upd ' + kind + ' без очереди, всего ' + (Date.now() - t0) + ' мс' + who);
      var tA = Date.now();
      try { tRunPost_(); } catch (e6) { console.error('post work: ' + e6); }      // выбор языка: таблица новичка из запаса — сразу после ответа
      perfNote_(update, kind, 'начало ' + (t0 - tIn) + ' мс, ответ без очереди ' + (tA - t0) + ' мс, после ответа ' + (Date.now() - tA) + ' мс');
      return ok_();
    }
    try { if (tWaitPrecreate_(update)) { cache.put(uk, '1', 21600); perfNote_(update, kind + ' отложено (таблица готовится)', (Date.now() - tIn) + ' мс'); return ok_(); } } catch (e0) { console.error('wait precreate: ' + e0); }       // таблица новичка ещё готовится — трату принимаем (✍) и запишем, когда она будет готова
    try { if (typeof voicePre_ === 'function' && voicePre_(update) === 'busy') { console.log('upd голос: повтор, уже расшифровывается' + who); return ok_(); } } catch (e7) { console.error('voice pre: ' + e7); }   // расшифровка голоса — до очереди: медленный Gemini не держит остальных
    try { if (typeof receiptPre_ === 'function' && receiptPre_(update) === 'busy') { console.log('upd чек: повтор, уже читается' + who); return ok_(); } } catch (e9) { console.error('receipt pre: ' + e9); }   // чтение чека — до очереди, как голос
    var probeChat = '', lock = LockService.getScriptLock();
    lock.waitLock(30000);                               // муж и жена пишут одновременно — в очередь
    var tLock = Date.now() - t0;
    try {
      if (!cache.get(uk)) {
        var cqd = update.callback_query ? String(update.callback_query.data || '') : '';
        var routed = tRoute_(update);               // семья: найти или создать, войти в её контекст
        if (routed === null && typeof XK_CTX !== 'undefined' && XK_CTX && tPaused_(XK_CTX)) routed = tPausedReply_(update);   // семья на паузе: ничего не записываем
        perfMark_('семья');
        var result = routed !== null ? routed
          : update.callback_query ? (/^lm\|/.test(cqd) ? dashLimitCallback_(update.callback_query) : /^vp\|/.test(cqd) ? voiceCallback_(update.callback_query) : /^rp\|/.test(cqd) ? receiptCallback_(update.callback_query) : /^[dr]\|/.test(cqd) ? ctlCallback_(update.callback_query) : handleCallback_(update.callback_query))
          : (handleUpdate_(update) || '');
        if (!update.callback_query) logEvent_(update, result);
        usEvent_(update, result);                     // статистика функций (Usage.gs) — в кэш, в лист раз в час
        if (/^r\|/.test(cqd)) { try { dashTouch_(familyChatId_()); } catch (e5) { console.error('dash: ' + e5); } }   // сверка кнопками изменила остаток
        if (update.message && typeof bcCaptureWindow_ === 'function') { try { bcCaptureWindow_(update.message, result); } catch (e4) { console.error('bc window: ' + e4); } }        // ответ на рассылку в любой форме (текст, голос, фото…) — руководителю
        cache.put(uk, '1', 21600);
        // сначала человек получает ответ, потом — фоновая проверка: удалённые сообщения убираем из базы и карточки, не дожидаясь ночи
        probeChat = update.message ? String(update.message.chat.id) : '';
      }
    } finally {
      lock.releaseLock();
      console.log('upd ' + kind + ' очередь ' + tLock + ' мс, всего ' + (Date.now() - t0) + ' мс' + who);
    }
    if (probeChat) {                                    // проверка удалённых сообщений читает лист и ходит в Telegram: делаем после отпускания общей очереди и только если никто не ждёт; не успели — почасовая задача проверит
      var pl = LockService.getScriptLock();
      try { if (pl.tryLock(300)) { try { probeDeleted_(probeChat); } finally { pl.releaseLock(); } } } catch (e2) { console.error('probe deleted: ' + e2); }
    }
    var tB = Date.now();
    try { tRunPost_(); } catch (e3) { console.error('post work: ' + e3); }       // создание таблицы новичка — уже после ответа и вне общей очереди
    perfNote_(update, kind, 'начало ' + (t0 - tIn) + ' мс, очередь ' + tLock + ' мс, ответ ' + (tB - t0 - tLock) + ' мс, после ответа ' + (Date.now() - tB) + ' мс');
  } catch (err) {
    console.error('doPost: ' + (err && err.stack || err));
    try { hlErr_('doPost', err); } catch (e9) {}
    try { if (update && update.message && update.message.voice) CacheService.getScriptCache().remove('VBUSY_' + update.update_id); if (update && update.message) CacheService.getScriptCache().remove('RBUSY_' + update.update_id); } catch (e8) {}   // голосовое не дождалось очереди — повтор от Telegram обработает его заново
    P_().setProperty('LAST_ERROR',
      Utilities.formatDate(new Date(), CONFIG.TZ, 'dd.MM HH:mm') + ' ' + String(err && err.message || err).slice(0, 300));
  }
  return ok_();
}

function ok_() { return HtmlService.createHtmlOutput('ok'); }

/** Руководитель проекта (ENV_ADMIN_TG)? Не зависит от модулей рассылки. */
function isLead_(from) { return !!from && String(from.id) === String(CONFIG.ADMIN_ID); }

/** Событие воронки: если файла Funnel.gs в проекте нет или в нём сбой — бот работает как обычно. */
function fn_(step, uid, extra) { try { if (typeof fnEvent_ === 'function') fnEvent_(step, uid, extra); } catch (e) {} }

/** Ручной запуск из редактора или меню таблицы — только владелец проекта. Вызов со страницы (google.script.run) блокируется. */
function ownerOnly_(name) {
  if (PropertiesService.getScriptProperties().getProperty('OPS_OPEN') === '1') return true;     // аварийный выключатель защиты (свойство OPS_OPEN = 1)
  var me = '', owner = '';
  try { me = Session.getActiveUser().getEmail(); owner = Session.getEffectiveUser().getEmail(); } catch (e) {}
  if (me && owner && me === owner) return true;
  console.error('Заблокирован запуск «' + name + '»: запускать можно только из редактора под владельцем проекта');
  return false;
}

/** Задача по расписанию не чаще, чем раз в ms: внешний вызов по имени не сможет слать лишнее. */
function tOncePer_(key, ms) {
  var sp = PropertiesService.getScriptProperties(), k = 'RUN_' + key, last = Number(sp.getProperty(k) || 0);
  if (Date.now() - last < ms) return false;
  sp.setProperty(k, String(Date.now()));
  return true;
}

function randHex_(n) { return (Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, n); }

/** Адрес вебхука с секретом (если секрет уже выпущен). */
function webhookUrl_() {
  var s = PropertiesService.getScriptProperties().getProperty('WEBHOOK_SECRET');
  return CONFIG.WEBAPP_URL + (s ? '?s=' + s : '');
}

/** Последние 10 входящих событий — чтобы диагностика показала, что бот реально слышит. */
function logEvent_(u, result) {
  var m = u.message || u.edited_message;
  if (!m) return;
  var cache = CacheService.getScriptCache(), key = 'EVT_' + ((XK_CTX && XK_CTX.prefix) || 'main'), log = [];
  try { log = JSON.parse(cache.get(key) || '[]'); } catch (e) {}
  log.unshift([Utilities.formatDate(new Date(), CONFIG.TZ, 'dd.MM HH:mm:ss'), String(m.chat.id), m.chat.title || 'личка',
    (u.edited_message ? '✏️ ' : '') + String(m.text || m.caption || '[без текста]').replace(/\s+/g, ' ').slice(0, 40), result]);
  cache.put(key, JSON.stringify(log.slice(0, 10)), 21600);                         // журнал «что бот слышал» — в кэше: быстрее и без записи свойств на каждое сообщение
}

function handleUpdate_(u) {
  var isEdit = !!u.edited_message;
  var msg = u.message || u.edited_message;
  if (!msg || !msg.chat) return;
  var chatId = String(msg.chat.id);
  var text = msg.text || msg.caption || '';
  if (!isEdit && msg.from && msg.chat.type === 'private' && isLead_(msg.from) && typeof bcLeadCommand_ === 'function') { try { var lc = bcLeadCommand_(msg, text); if (lc) return lc; } catch (e) { console.error('lead command: ' + e); send_(chatId, '⚠️ Рассылка: ошибка — ' + esc_(String(e && e.message || e))); return 'рассылка: ошибка'; } }
  if (!isEdit && msg.from && msg.chat.type === 'private' && isLead_(msg.from) && typeof fmLeadCommand_ === 'function') { try { var fl = fmLeadCommand_(msg, text); if (fl) return fl; } catch (e) { console.error('family command: ' + e); send_(chatId, '⚠️ Семьи: ошибка — ' + esc_(String(e && e.message || e))); return 'семьи: ошибка'; } }      // /podarok, /izmeneniya       // текст рассылки после «/rassylka …»
  if (!isEdit && msg.from && msg.chat.type === 'private' && isLead_(msg.from) && typeof wbLeadCommand_ === 'function') { try { var wl = wbLeadCommand_(msg, text); if (wl) return wl; } catch (e) { console.error('premium cmd: ' + e); send_(chatId, '⚠️ Премиум в подарок: ошибка — ' + esc_(String(e && e.message || e))); return 'премиум: ошибка'; } }      // /премиум (Winback.gs)
  if (!isEdit && msg.chat.type === 'private' && typeof lsnCommand_ === 'function') { try { var lsc = lsnCommand_(msg, text); if (lsc) return lsc; } catch (e) { console.error('lesson cmd: ' + e); } }      // /urok — урок ещё раз
  if (!isEdit && text && text.charAt(0) !== '/' && msg.from && typeof bcTakeFeedback_ === 'function') { try { var fbk = bcTakeFeedback_(msg, text); if (fbk) return fbk; } catch (e) { console.error('bc feedback: ' + e); } }       // ответ на рассылку после «✍ Ответить»

  if (/^\/id(@\w+)?\s*$/.test(text)) {
    send_(chatId, 'chat_id: <code>' + chatId + '</code>\nваш user_id: <code>' + (msg.from && msg.from.id) + '</code>');
    return 'команда /id';
  }
  var family = familyChatId_();
  if (msg.migrate_to_chat_id && chatId === family) {            // группа стала супергруппой
    P_().setProperty('FAMILY_CHAT_ID', String(msg.migrate_to_chat_id));
    return 'группа мигрировала';
  }
  if (/^\/(bind|привязать)(@\w+)?\s*$/i.test(text)) return bindCommand_(msg);
  if (/^\/(язык|yazyk|til|language)(@\w+)?\s*$/i.test(text)) { langMenu_(msg); cleanCommand_(msg); return 'команда /язык'; }
  var personal = XK_CTX && XK_CTX.type === 'P' && msg.chat.type === 'private';
  if (personal && /^\/start(@\w+)?\s*$/.test(text)) { tReturnGate_(chatId); tDropStart_(chatId, msg); return 'личный учёт: /start'; }
  if (msg.chat.type === 'private' && !personal) return privateChat_(msg, text);
  if (/^\/(nastroyki|настройки|sozlash|settings)(@\w+)?\s*$/i.test(text)) { var sr = tSettingsCommand_(msg); cleanCommand_(msg); return sr; }
  if (/^\/(help|помощь|pomosh|yordam|start|команды|commands|support|поддержка|podderzhka)(@\w+)?(\s|$)/i.test(text)) {
    var tk = ticketCommand_(msg, text); if (tk !== 'ticket') cleanCommand_(msg);          // вопрос в поддержку оставляем в чате — на него ответят ответом
    return tk === 'ticket' ? 'обращение в поддержку' : 'команда /help';
  }
  if (/^\/(status|статус|holat)(@\w+)?\s*$/i.test(text)) { send_(chatId, statusText_(chatId, msg.from)); cleanCommand_(msg); return 'команда /status'; }

  if (!family) return 'пропущено: группа не привязана (/bind)';
  if (chatId !== family) return 'пропущено: чужой чат';
  noteLastMsgId_(msg.message_id);
  if (!isEdit && msg.voice && typeof voiceIntake_ === 'function') {          // голосовая трата: расшифровка → дальше как обычный текст (Voice.gs)
    var vi = voiceIntake_(msg);
    if (vi.done) return vi.done;
    msg.text = vi.text; text = vi.text;
  }
  if (typeof receiptIntake_ === 'function' && receiptIsMsg_(msg)) {          // фото чека: Gemini читает позиции → дальше как обычный текст (Receipt.gs)
    if (isEdit) return 'чек: правка пропущена';
    var ri = receiptIntake_(msg);
    if (ri.done) return ri.done;
    msg.text = ri.text; text = ri.text;
  }

  if (/^\/(тихо|tiho|jim|quiet)(@\w+)?\s*$/i.test(text)) { quietToday_(msg); cleanCommand_(msg); return 'команда /тихо'; }
  if (TG_WIDGETS_ON && /^\/(widget|vidjet|виджет)(@\w+)?\s*$/i.test(text)) return dashCommand_(msg);   // виджеты выключены — см. DashboardWidget.gs
  if (/^\/(limit|limity|limits|лимит|лимиты)(@\w+)?\s*$/i.test(text)) { var lr = dashLimitsCommand_(msg); cleanCommand_(msg); return lr; }
  if (/^\/(разметка|razmetka|belgilash|label)(@\w+)?\s*$/i.test(text)) { if (xdReady_()) xdReopenDeferred_(true); xdRenderWizard_('группа'); cleanCommand_(msg); return 'команда /разметка'; }
  if (/^\/(today|сегодня|segodnya|bugun)(@\w+)?/i.test(text)) { send_(chatId, buildDailyReport_(new Date())); cleanCommand_(msg); return 'команда /today'; }
  if (/^\/(расходы|траты|день|day|rashody|xarajat)(@\w+)?(\s|$)/i.test(text)) { dayCommand_(msg, text); cleanCommand_(msg); return 'команда /расходы'; }
  if (/^\/(долги|должники|dolgi|qarzlar|qarz|debts)(@\w+)?\s*$/i.test(text)) { send_(chatId, debtListText_()); cleanCommand_(msg); return 'команда /долги'; }
  if (/^\/(month|месяц|mesyac|oy)(@\w+)?(\s|$)/i.test(text)) { send_(chatId, buildMonthReport_(new Date())); cleanCommand_(msg); return 'команда /month'; }
  if (/^\/(сверка|balance|остаток|ostatok|qoldiq|sverka|solishtir|reconcile)(@\w+)?/i.test(text)) { reconcileCommand_(msg, text); try { dashTouch_(chatId); } catch (e) { console.error('dash: ' + e); } cleanCommand_(msg); return 'команда /сверка'; }
  if (/^\/(дубли|dupes|cleanup|dubli|takror)(@\w+)?\s*$/i.test(text)) {
    var n = cleanupDuplicates_();
    send_(chatId, n ? L('dedupe_done', { m: n.messages, r: n.rows }) : L('dedupe_none'));
    cleanCommand_(msg); return 'команда /дубли';
  }
  // Ответом на любое сообщение: /записать — обработать его заново (пропущенное, старое, записанное прежней версией)
  if (/^\/(записать|add|пересчитать|zapisat|yozish)(@\w+)?\s*$/i.test(text)) {
    var target = msg.reply_to_message;
    if (!target || !(target.text || target.caption)) { send_(chatId, L('zapisat_notarget'), msg.message_id); return 'отказ /записать'; }
    var rr = processMessage_(target, false, true);
    if (rr.saved > 0) try { tg_('setMessageReaction', { chat_id: chatId, message_id: target.message_id, reaction: [{ type: 'emoji', emoji: '✍' }] }); } catch (e) {}
    else send_(chatId, L('zapisat_nosum'), msg.message_id);
    if (rr.dates.length) { try { updateDigests_(chatId, rr.dates, lastMsgId_()); } catch (e) { console.error('digest: ' + e); } }
    if (rr.saved > 0) { try { backdateSummary_(chatId, rr.rows, target.message_id); } catch (e) { console.error('backdate: ' + e); } }
    cleanCommand_(msg);                                                      // саму команду убираем, чтобы не мусорить
    return 'команда /записать: ' + rr.saved;
  }
  if (text.charAt(0) === '/') {
    if (isLead_(msg.from) && msg.chat.type === 'private') send_(chatId, 'Не знаю команду «' + esc_(text.split(/\s+/)[0].slice(0, 30)) + '». Рассылка: /rassylka · воронка: /voronka · функции: /stat · отток: /ottok');       // руководитель не должен гадать, почему бот молчит
    return 'пропущено: неизвестная команда';
  }

  try { var vf = isEdit || typeof voiceFixTake_ !== 'function' ? null : voiceFixTake_(msg, text); if (vf) { msg = vf; text = vf.text; isEdit = true; } } catch (e) { console.error('voice fix: ' + e); }      // ответ на «🎙 …» (или на «Как правильно?») — правка голосовой траты как правка сообщения
  try { var cx = isEdit ? null : cancelByReply_(msg, text); if (cx) return cx; } catch (e) { console.error('cancel: ' + e); }
  try { var lmt = isEdit ? null : dashLimitText_(msg, text); if (lmt) return lmt; } catch (e) { console.error('limit: ' + e); }
  try {
    var dh = debtHandleMessage_(msg, text, isEdit);                                  // долги: «долг Амир 500000 до 16.10», «Амир вернул 200000»
    if (dh) { if (dh.done) return dh.log; msg.text = dh.text; text = dh.text; }
  } catch (e) { console.error('debts: ' + e); }
  try { var asked = isEdit ? null : askTakeAnswer_(msg); if (asked) { msg = asked; text = String(msg.text); US_ASKED_ = true; } } catch (e) { console.error('ask answer: ' + e); }   // ответ на «На что?» → обычная запись «сумма + описание»
  var result = processMessage_(msg, isEdit);
  var saved = result.saved;
  perfMark_('запись');
  try {
    if (saved > 0) { ctlClearHints_(chatId, msg); ctlCheckDuplicates_(chatId, msg, result.rows); if (!isEdit) { ctlAfterIncome_(result.rows); tAskBalance_(chatId, result.rows); } }
    else if (!isEdit && !msg.voice && !msg._receipt && !result.duplicateOf && !result.removed && !result.asked) ctlNotUnderstood_(chatId, msg, text);      // голосовое: «не понял» скажет voiceAfter_
    if (!isEdit && msg.chat.type === 'private' && !msg._receipt) { try { if (saved > 0 && typeof lsnOnRecord_ === 'function') lsnOnRecord_(chatId, result.rows); else if (saved <= 0 && !result.asked && !result.duplicateOf && typeof lsnOnMiss_ === 'function') lsnOnMiss_(chatId, text); } catch (e) { console.error('lesson: ' + e); } }      // урок-виджет: «Готово!» или «Не понял»
  } catch (e) { console.error('control: ' + e); }
  perfMark_('проверки и урок');
  if (!isEdit && msg._receipt && typeof receiptAfter_ === 'function') { try { receiptAfter_(msg, result); } catch (e) { console.error('receipt after: ' + e); } }      // чек: карточка с группами и сверкой итога
  if (!isEdit && msg.voice && typeof voiceAfter_ === 'function') { try { voiceAfter_(msg, result); } catch (e) { console.error('voice after: ' + e); } }      // голосовое: «🎙 что услышал», счётчик бесплатных
  if (msg._vfix) { try { voiceFixDone_(msg, result); } catch (e) { console.error('voice fix done: ' + e); } }      // исправили расшифровку: обновить «🎙 …»
  if (result.duplicateOf) {
    try { tg_('setMessageReaction', { chat_id: chatId, message_id: msg.message_id, reaction: [{ type: 'emoji', emoji: '👀' }] }); } catch (e) {}
    var d = result.duplicateOf;
    send_(chatId, L('dup_found', { n: d.count, w: L('dup_w'), auth: d.authors.length ? L('dup_auth', { names: esc_(d.authors.join(', ')) }) : '' }), msg.message_id);
    if (result.dates.length) { try { updateDigests_(chatId, result.dates, lastMsgId_()); } catch (e) {} }
    return 'повтор — не записан';
  }
  if (result.lastBalance !== null) autoCheckBalance_(msg, result.lastBalance);
  if (saved > 0 && !isEdit && CONFIG.REACT_ON_SAVE) {
    try { tg_('setMessageReaction', { chat_id: chatId, message_id: msg.message_id, reaction: [{ type: 'emoji', emoji: '✍' }] }); } catch (e) {}
    perfMark_('✍');
  }
  // Сводка по датам: одно сообщение бота на дату, редактируется (не засоряет чат)
  if (result.dates.length) {
    try { updateDigests_(chatId, result.dates, lastMsgId_()); } catch (e) { console.error('digest: ' + e); }
  }
  perfMark_('карточка дня');
  if (!isEdit && saved > 0 && !msg._receipt) { try { backdateSummary_(chatId, result.rows, msg.message_id); } catch (e) { console.error('backdate: ' + e); } }
  if (!isEdit && saved > 0 && !P_().getProperty('FIRST_SAVE')) {
    P_().setProperty('FIRST_SAVE', '1');
    try { var ns = Number(P_().getProperty('NEWBIE_START') || 0); fn_('first_record', msg.from && msg.from.id, { chat: chatId, type: XK_CTX && XK_CTX.type, note: ns ? Math.round((Date.now() - ns) / 60000) : '' }); } catch (e) {}
    send_(chatId, L('first_save'), msg.message_id);
    try { tAskAdminLater_(chatId); } catch (e) { console.error('ask admin: ' + e); }      // просьба о правах — после первой записи
    try { if (typeof rfOnFirstSave_ === 'function') rfOnFirstSave_(XK_CTX); } catch (e) { console.error('приглашение: ' + e); }      // награда за приглашение друга
    perfMark_('сообщение «первая запись»');
  }
  return saved > 0 ? 'записано строк: ' + saved : (result.removed ? 'удалено строк: ' + result.removed : 'нет сумм — не запись');
}

// ---------------------------------------------------------------- сводка дня (одно сообщение на дату)

var XK_WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

/** Обновляет (или создаёт) сообщение-сводку для каждой затронутой даты. */
function updateDigests_(chatId, dates, curMsgId, opts) {
  try { dashTouch_(chatId); } catch (e) { console.error('dash: ' + e); }      // виджет и лимиты: траты уже записаны
  perfMark_('виджет');
  if (!CONFIG.DAY_DIGEST) return;
  var uniq = {}, cutoff = Utilities.formatDate(new Date(Date.now() - CONFIG.BACKDATE_CARD_DAYS * 86400000), CONFIG.TZ, 'yyyyMMdd');
  dates.forEach(function (d) {
    if (!(d instanceof Date)) return;
    var k = Utilities.formatDate(d, CONFIG.TZ, 'yyyyMMdd');
    if (k < cutoff && !(opts && opts.all)) return;          // давние даты — без карточек (см. backdateSummary_)
    uniq[k] = d;
  });
  var keys = Object.keys(uniq).sort();
  if (!keys.length) return;
  var props = P_();
  var rows = readStored_(txSheet_());
  var todayKey = Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyyMMdd');
  keys.forEach(function (k) {
    var dayRows = rows.filter(function (r) {
      return r.type !== 'Сверка' && r.date instanceof Date && Utilities.formatDate(r.date, CONFIG.TZ, 'yyyyMMdd') === k;
    });
    var text = digestText_(uniq[k], dayRows);
    var prop = 'DIGEST_' + k, id = props.getProperty(prop);
    // сводка сегодняшнего дня уехала далеко вверх — переносим вниз
    var pinned = props.getProperty('PINNED_DIGEST');
    // карточка ушла вверх — переносим вниз, чтобы изменение было видно (закреплённую не трогаем)
    if (id && curMsgId && id !== pinned && curMsgId - Number(id) > CONFIG.DIGEST_REPOST_AFTER && dayRows.length) {
      var del = tg_('deleteMessage', { chat_id: chatId, message_id: Number(id) });
      if (!del.ok) {   // старше 48 часов Telegram удалять не даёт — оставляем на старом месте ссылку вниз
        tg_('editMessageText', { chat_id: chatId, message_id: Number(id), parse_mode: 'HTML',
          text: L('day_moved_down', { date: Utilities.formatDate(uniq[k], CONFIG.TZ, 'dd.MM') }) });
      }
      id = null; props.deleteProperty(prop);
    }
    if (id) {
      var r = tg_('editMessageText', { chat_id: chatId, message_id: Number(id), text: text, parse_mode: 'HTML', disable_web_page_preview: true });
      if (r.ok || /not modified/i.test(r.description || '')) return;
      props.deleteProperty(prop);                       // сводку удалили руками — создадим новую
    }
    if (!dayRows.length) return;
    var sent = send_(chatId, text);
    if (sent && sent.ok && sent.result) {
      var newId = String(sent.result.message_id);
      props.setProperty(prop, newId);
      noteLastMsgId_(sent.result.message_id);
      if (CONFIG.PIN_TODAY_DIGEST && k === todayKey && !dashOwnsPin_()) {
        var pin = tg_('pinChatMessage', { chat_id: chatId, message_id: Number(newId), disable_notification: true });
        if (pin.ok) {
          var prevPin = props.getProperty('PINNED_DIGEST');
          if (prevPin && prevPin !== newId) tg_('unpinChatMessage', { chat_id: chatId, message_id: Number(prevPin) });
          props.setProperty('PINNED_DIGEST', newId);
        }
      }
    }
  });
}

/**
 * /расходы 16.10.25 — карточка дня (та же, что обновляется сама: переезжает вниз).
 * /расходы 13.10-16.10 — разовая сводка за период по дням.
 */
function dayCommand_(msg, text) {
  var chatId = String(msg.chat.id);
  var arg = text.replace(/^\/\S+\s*/, '');
  var range = xkParseDateArg(arg, new Date());
  if (!range) {
    send_(chatId, L('day_cmd_nodate', { arg: esc_(arg) }));
    return;
  }
  var rows = readStored_(txSheet_()).filter(function (r) { return r.type !== 'Сверка' && r.date instanceof Date; });
  var key = function (d) { return Utilities.formatDate(d, CONFIG.TZ, 'yyyyMMdd'); };
  var fromK = key(range.from), toK = key(range.to);
  var inRange = rows.filter(function (r) { var k = key(r.date); return k >= fromK && k <= toK; });
  var label = Utilities.formatDate(range.from, CONFIG.TZ, 'dd.MM.yyyy') + (fromK !== toK ? ' — ' + Utilities.formatDate(range.to, CONFIG.TZ, 'dd.MM.yyyy') : '');
  if (!inRange.length) { send_(chatId, L('day_cmd_none', { label: label })); return; }
  if (fromK === toK) {
    // одна дата — показываем её карточку внизу чата (создаём или переносим)
    var props = P_(), prop = 'DIGEST_' + fromK, id = props.getProperty(prop);
    if (id && id !== props.getProperty('PINNED_DIGEST')) {
      var del = tg_('deleteMessage', { chat_id: chatId, message_id: Number(id) });
      if (!del.ok) tg_('editMessageText', { chat_id: chatId, message_id: Number(id), parse_mode: 'HTML',
        text: L('day_moved_ref', { date: Utilities.formatDate(range.from, CONFIG.TZ, 'dd.MM') }) });
      props.deleteProperty(prop);
    }
    updateDigests_(chatId, [range.from], null, { all: true });
    return;
  }
  // период — разовая сводка по дням
  var byDay = {}, cats = {}, spend = 0, income = 0;
  inRange.forEach(function (r) {
    var k = key(r.date);
    byDay[k] = byDay[k] || { d: r.date, s: 0, n: 0 };
    if (r.inTotal === 'нет') { byDay[k].n++; return; }
    var cg = r.gid === XD_UNLABELED ? xdShowName_(r.gid, fLang_()) : (r.group || r.category);      // «Не размечено» людям — «Прочее»
    if (r.type === 'Расход') { byDay[k].s += r.amount; spend += r.amount; cats[cg] = (cats[cg] || 0) + r.amount; }
    else if (r.type === 'Доход') income += r.amount;
    byDay[k].n++;
  });
  var lines = [L('day_cmd_head', { label: label }), ''];
  Object.keys(byDay).sort().forEach(function (k) {
    var b = byDay[k];
    lines.push('• ' + Utilities.formatDate(b.d, CONFIG.TZ, 'dd.MM') + ', ' + wd_(b.d) + ' — ' + xkFmt(b.s) + ' <i>' + L('day_cmd_n', { n: b.n }) + '</i>');
  });
  var top = Object.keys(cats).sort(function (a, b) { return cats[b] - cats[a]; }).slice(0, 5);
  if (top.length) { lines.push('', L('day_cmd_top')); top.forEach(function (c) { lines.push('  ' + esc_(c) + ' — ' + xkFmt(cats[c])); }); }
  lines.push('', L('day_spend', { sum: money_(spend) }) + (income ? ' · ' + L('day_income', { sum: money_(income) }) : ''));
  lines.push('<i>' + L('day_cmd_card', { date: Utilities.formatDate(range.to, CONFIG.TZ, 'dd.MM') }) + '</i>');
  send_(chatId, lines.join('\n'));
}

/** Одно сообщение на запись, если в ней есть траты старше N дней: итог по датам вместо карточек. */
function backdateSummary_(chatId, rows, replyTo) {
  var cutoff = Utilities.formatDate(new Date(Date.now() - CONFIG.BACKDATE_CARD_DAYS * 86400000), CONFIG.TZ, 'yyyyMMdd');
  var old = (rows || []).filter(function (r) { return r.date instanceof Date && Utilities.formatDate(r.date, CONFIG.TZ, 'yyyyMMdd') < cutoff; });
  if (!old.length) return;
  var byDay = {}, total = 0, income = 0;
  old.forEach(function (r) {
    var k = Utilities.formatDate(r.date, CONFIG.TZ, 'yyyyMMdd');
    byDay[k] = byDay[k] || { d: r.date, n: 0, s: 0 };
    byDay[k].n++;
    if (r.type === 'Доход') income += r.amount; else if (r.inTotal !== 'нет') { byDay[k].s += r.amount; total += r.amount; }
  });
  var keys = Object.keys(byDay).sort(), sameYear = keys.every(function (k) { return k.slice(0, 4) === keys[0].slice(0, 4); });
  var lines = [L('backdate_head', { n: old.length, w: recWord_(old.length) }), ''];
  keys.slice(0, 15).forEach(function (k) {
    var b = byDay[k];
    lines.push('• ' + Utilities.formatDate(b.d, CONFIG.TZ, sameYear ? 'dd.MM' : 'dd.MM.yy') + ', ' + wd_(b.d) + ' — ' + b.n + ' · ' + xkFmt(b.s));
  });
  if (keys.length > 15) lines.push(L('backdate_days', { n: keys.length - 15 }));
  lines.push('', L('backdate_spend', { sum: money_(total) }) + (income ? L('backdate_income', { sum: money_(income) }) : ''));
  lines.push('<i>' + L('backdate_card', { date: Utilities.formatDate(byDay[keys[0]].d, CONFIG.TZ, 'dd.MM') }) + '</i>');
  var r = send_(chatId, lines.join('\n'), replyTo);
  if (r && r.ok && r.result) noteLastMsgId_(r.result.message_id);
}

function plural_(n, one, few, many) {
  var a = n % 10, b = n % 100;
  return a === 1 && b !== 11 ? one : (a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many);
}

function noteLastMsgId_(id) {
  var props = P_();
  if (Number(id) > Number(props.getProperty('LAST_MSG_ID') || 0)) props.setProperty('LAST_MSG_ID', String(id));
}
function lastMsgId_() { return Number(P_().getProperty('LAST_MSG_ID') || 0) || null; }

/** «Было: 120 000 · Маникюр · Расход · 16.10» → пометка для карточки. */
function changeMark_(r) {
  if (!r.origin) return '';
  var m = String(r.origin).match(/Было[^:]*:\s*([\d\s]+)/);
  var was = m ? Number(m[1].replace(/\s/g, '')) : NaN;
  return ' ✏️' + (!isNaN(was) && was !== r.amount ? ' <i>' + L('was', { sum: xkFmt(was) }) + '</i>' : '');
}

function digestText_(day, rows) {
  rows = rows.slice().sort(function (a, b) { return a.date - b.date; });
  var spend = 0, income = 0, transfer = 0, lines = [], same = {}, order = [];
  rows.forEach(function (r) {
    var mark = r.type === 'Доход' ? '➕ ' : (r.type === 'Перевод на карту' ? '🔁 ' : '• ');
    var skip = r.inTotal === 'нет' || ctlInternalTransfer_(r);
    if (!skip) { if (r.type === 'Расход') spend += r.amount; else if (r.type === 'Доход') income += r.amount; else transfer += r.amount; }
    var who = r.author ? ' <i>' + esc_(String(r.author).charAt(0)) + '</i>' : '';
    // одинаковые траты за день склеиваются: «Такси — 20 000 ×2» — повтор сразу виден
    var k = r.type + '|' + xkNormKey(r.category) + '|' + r.amount + '|' + (skip ? 1 : 0) + '|' + (r.origin ? r.key : '');
    if (same[k]) { same[k].n++; return; }
    same[k] = { n: 1, text: mark + esc_(r.category) + ' — ' + xkFmt(r.amount), tail: who + changeMark_(r) + (r.inTotal === 'нет' ? L('day_not_in_total') : '') };
    order.push(k);
  });
  order.forEach(function (k) { var x = same[k]; lines.push(x.text + (x.n > 1 ? ' <b>×' + x.n + '</b>' : '') + x.tail); });
  var head = L('day_head', { date: Utilities.formatDate(day, CONFIG.TZ, 'dd.MM'), wd: wd_(day) });
  var body = lines.length > 40 ? lines.slice(0, 40).concat([L('day_more', { n: lines.length - 40 })]) : lines;
  var edited = rows.filter(function (r) { return r.origin; }).length;
  var tot = [L('day_spend', { sum: money_(spend + (CONFIG.TRANSFER_AS_EXPENSE ? transfer : 0)) }) +
    (CONFIG.TRANSFER_AS_EXPENSE && transfer ? L('day_spend_tr', { sum: xkFmt(transfer) }) : '')];
  if (income) tot.push(L('day_income', { sum: money_(income) }));
  if (transfer && !CONFIG.TRANSFER_AS_EXPENSE) tot.push(L('day_transfer', { sum: money_(transfer) }));
  return [head, ''].concat(rows.length ? body : [L('day_empty')]).concat(['', tot.join(' · '),
    '<i>' + L('day_updated', { time: Utilities.formatDate(new Date(), CONFIG.TZ, 'HH:mm') }) + (edited ? L('day_edited', { n: edited }) : '') + '</i>']).join('\n');
}

/** Язык человека: uz / en / ru (по настройке его Telegram). */
function langOf_(msg) {
  var chosen = msg && msg.from && P_().getProperty('LANG_' + msg.from.id);
  if (chosen) return chosen;
  if (typeof XK_CTX !== 'undefined' && XK_CTX && XK_CTX.lang) return XK_CTX.lang;     // язык семьи, если человек свой не выбирал
  var l = String((msg && msg.from && msg.from.language_code) || '').toLowerCase();
  return l.indexOf('uz') === 0 ? 'uz' : (l.indexOf('en') === 0 ? 'en' : 'ru');
}

var XK_HELP = {
  ru: [
    '📘 <b>Как пользоваться ботом «Нуль Забот»</b>',
    '',
    '<b>Записать трату</b> — просто напишите в группу:',
    '<code>120 маникюр</code> · <code>хлеб 10</code> · <code>-40 такси</code>',
    'Несколько сразу: <code>хлеб 10 такси 20 сыр 30</code> или каждую с новой строки.',
    'Короткие числа — тысячи: 40 = 40 000. Полные: <code>1.200.000 ремонт</code>, <code>2.5 млн</code>.',
    '',
    '<b>Приход в депозит</b>: <code>+500 зп</code> · <code>5.000.000 зарплата</code> · <code>300 аванс</code>',
    '<b>Перевод</b>: <code>-200 вам на карту</code>',
    '<b>Прошлая дата</b>: <code>16.10</code> первой строкой, или <code>вчера</code>, <code>позавчера</code>, <code>в четверг</code>',
    '',
    '<b>Исправить</b> — отредактируйте сообщение, я перезапишу. <b>Удалить</b> — измените текст на «отмена».',
    '<b>Планы и цены не пишутся</b>: «надо купить…», «узум <i>стоит</i> 1.400.000».',
    '',
    '<b>Команды</b> (кнопка «/» рядом с полем ввода)',
    '/segodnya — траты за сегодня',
    '/rashody 16.10 — карточка за дату; <code>/rashody вчера</code>, период <code>/rashody 13.10-16.10</code>',
    '/mesyac — итоги месяца',
    '/ostatok — остаток депозита; <code>/ostatok 15400000</code> — сверка с банком',
    '/zapisat — ответом на сообщение: записать его заново',
    '/dubli — убрать повторно отправленные списки',
    '/status — проверить, что бот работает',
    '/nastroyki — настройки семьи (тот, кто добавил бота, и админы группы)',
    '/razmetka — показать вопросы по разметке',
    '/tiho — сегодня без вопросов',
    '/yazyk — выбрать язык',
    '/support — вопрос в поддержку: <code>/support текст вопроса</code>',
    '',
    '<b>Разметка.</b> Если бот не знает слово, он спросит кнопками, к какой группе отнести трату. Один раз ответили — бот запомнит.',
    '',
    '<i>Можно и по-русски: /расходы /сегодня /месяц /сверка /записать /дубли /тихо /язык /разметка /помощь</i>'
  ],
  uz: [
    '📘 <b>Nul Zabot — qanday foydalanish</b>',
    '',
    '<b>Xarajatni yozish</b> — guruhga oddiy yozing:',
    '<code>120 manikyur</code> · <code>non 10</code> · <code>-40 taksi</code>',
    'Bir nechtasi birga: <code>non 10 taksi 20 pishloq 30</code> yoki har birini yangi qatordan.',
    'Qisqa sonlar — ming: 40 = 40 000. To‘liq summa: <code>1.200.000 ta’mir</code>, <code>2.5 mln</code>.',
    '',
    '<b>Depozitga kirim</b>: <code>+500 oylik</code> · <code>5.000.000 maosh</code> · <code>300 avans</code>',
    '<b>Oldingi sana</b>: birinchi qatorda <code>16.10</code>, yoki <code>kecha</code>',
    '',
    '<b>Tuzatish</b> — xabaringizni tahrirlang, men qayta yozaman. <b>O‘chirish</b> — matnni «bekor» ga o‘zgartiring.',
    '',
    '<b>Buyruqlar</b> (yozish maydoni yonidagi «/» tugmasi)',
    '/bugun — bugungi xarajatlar',
    '/xarajat 16.10 — sana bo‘yicha karta; <code>/xarajat kecha</code>, davr <code>/xarajat 13.10-16.10</code>',
    '/oy — oy yakuni',
    '/qoldiq — depozit qoldig‘i; <code>/qoldiq 15400000</code> — bank bilan solishtirish',
    '/yozish — xabarga javoban: uni qayta yozish',
    '/takror — qayta yuborilgan ro‘yxatlarni o‘chirish',
    '/holat — bot ishlayotganini tekshirish',
    '/belgilash — belgilash savollari',
    '/jim — bugun savolsiz',
    '/til — tilni tanlash',
    '/support — qoʻllab-quvvatlashga savol: <code>/support savol matni</code>'
  ],
  en: [
    '📘 <b>How to use Nul Zabot</b>',
    '',
    '<b>Add an expense</b> — just write in the group:',
    '<code>120 manicure</code> · <code>bread 10</code> · <code>-40 taxi</code>',
    'Several at once: <code>bread 10 taxi 20 cheese 30</code> or one per line.',
    'Short numbers are thousands: 40 = 40 000. Full: <code>1.200.000 repair</code>, <code>2.5 mln</code>.',
    '',
    '<b>Income to deposit</b>: <code>+500 salary</code> · <code>300 bonus</code>',
    '<b>Past date</b>: <code>16.10</code> on the first line, or <code>yesterday</code>',
    '',
    '<b>Fix</b> — edit your message, I will rewrite it. <b>Delete</b> — change the text to «cancel».',
    '',
    '<b>Commands</b> (the «/» button next to the input field)',
    '/today — today\'s expenses',
    '/day 16.10 — card for a date; <code>/day yesterday</code>, period <code>/day 13.10-16.10</code>',
    '/month — month summary',
    '/balance — deposit balance; <code>/balance 15400000</code> — reconcile with the bank',
    '/add — reply to a message: record it again',
    '/dupes — remove re-sent lists',
    '/status — check the bot works',
    '/label — labeling questions',
    '/quiet — no questions today',
    '/language — choose language',
    '/support — ask support: <code>/support your question</code>'
  ]
};

/**
 * /help, /pomosh… — справка. /support — как написать в поддержку. «/support текст» или «/help текст» — обращение:
 * попадает в лист «Тикеты» (NZ_ADMIN), отвечают из панели. @return 'ticket' — обращение создано, иначе 'help'.
 */
function ticketCommand_(msg, text) {
  var m = text.match(/^\/(help|помощь|pomosh|yordam|команды|commands|start|support|поддержка|podderzhka)(?:@\w+)?(?:\s+([\s\S]+))?$/i);
  var chatId = String(msg.chat.id), cmd = m ? m[1].toLowerCase() : 'help', body = m && m[2] ? m[2].trim() : '';
  var isSupport = /^(support|поддержка|podderzhka)$/.test(cmd);
  if (cmd === 'start' || !body || !tMulti_()) {
    if (isSupport && !body) send_(chatId, L('ticket_howto'), msg.message_id); else send_(chatId, helpText_(langOf_(msg)));
    return 'help';
  }
  var r = tTicketCreate_(msg, body);
  send_(chatId, L({ ok: 'ticket_sent', short: 'ticket_short', fast: 'ticket_fast', many: 'ticket_many' }[r] || 'ticket_sent'), msg.message_id);
  return r === 'ok' ? 'ticket' : 'help';
}

function helpText_(lang) { return (XK_HELP[lang] || XK_HELP.ru).join('\n') + '\n\n' + L('help_contact', { contact: CONFIG.ADMIN_CONTACT }, lang); }

/**
 * Меню «/» в Telegram на трёх языках. Имена команд Telegram разрешает только латиницей,
 * поэтому для русского — транслит, для узбекского — узбекские слова латиницей.
 * Меню показывается по языку приложения Telegram у человека; по умолчанию — русское.
 */
var XK_MENU = {
  // участник группы — самое нужное
  group: {
    ru: [['segodnya', 'Траты за сегодня'], ['rashody', 'Траты за дату: /rashody 16.10 · вчера'], ['mesyac', 'Итоги месяца'], ['dolgi', 'Долги и должники'], ['pomosh', 'Как пользоваться']],
    uz: [['bugun', 'Bugungi xarajatlar'], ['xarajat', 'Sana boʻyicha: /xarajat 16.10'], ['oy', 'Oy yakuni'], ['qarzlar', 'Qarzlar va qarzdorlar'], ['yordam', 'Qanday foydalanish']],
    en: [['today', 'Today\'s expenses'], ['day', 'Expenses for a date: /day 16.10'], ['month', 'Month summary'], ['debts', 'Debts and debtors'], ['help', 'How to use']]
  },
  // администраторы группы — плюс остаток, группировка трат, настройки и проверка
  admins: {
    ru: [['segodnya', 'Траты за сегодня'], ['rashody', 'Траты за дату: /rashody 16.10 · вчера'], ['mesyac', 'Итоги месяца'],
      ['ostatok', 'Остаток на счёте'], ['dolgi', 'Долги и должники'], ['razmetka', 'Разложить траты по группам'], ['limit', 'Лимиты на месяц'], ['nastroyki', 'Настройки семьи'], ['status', 'Проверить, что бот работает'], ['pomosh', 'Как пользоваться']],
    uz: [['bugun', 'Bugungi xarajatlar'], ['xarajat', 'Sana boʻyicha: /xarajat 16.10'], ['oy', 'Oy yakuni'],
      ['qoldiq', 'Hisobdagi qoldiq'], ['qarzlar', 'Qarzlar va qarzdorlar'], ['belgilash', 'Xarajatlarni guruhlarga ajratish'], ['limit', 'Oylik limitlar'], ['sozlash', 'Oila sozlamalari'], ['holat', 'Bot ishlayotganini tekshirish'], ['yordam', 'Qanday foydalanish']],
    en: [['today', 'Today\'s expenses'], ['day', 'Expenses for a date: /day 16.10'], ['month', 'Month summary'],
      ['balance', 'Account balance'], ['debts', 'Debts and debtors'], ['label', 'Sort expenses into groups'], ['limit', 'Monthly limits'], ['settings', 'Family settings'], ['status', 'Check the bot'], ['help', 'How to use']]
  },
  // личка: личный учёт (/widget скрыт, пока виджеты выключены — TG_WIDGETS_ON)
  private: {
    ru: [['segodnya', 'Траты за сегодня'], ['rashody', 'Траты за дату'], ['mesyac', 'Итоги месяца'], ['limit', 'Лимиты на месяц'], ['dolgi', 'Долги и должники'], ['razmetka', 'Разложить траты по группам'], ['nastroyki', 'Настройки'], ['pomosh', 'Как пользоваться']],
    uz: [['bugun', 'Bugungi xarajatlar'], ['xarajat', 'Sana boʻyicha'], ['oy', 'Oy yakuni'], ['limit', 'Oylik limitlar'], ['qarzlar', 'Qarzlar va qarzdorlar'], ['belgilash', 'Xarajatlarni guruhlarga ajratish'], ['sozlash', 'Sozlamalar'], ['yordam', 'Qanday foydalanish']],
    en: [['today', 'Today\'s expenses'], ['day', 'Expenses for a date'], ['month', 'Month summary'], ['limit', 'Monthly limits'], ['debts', 'Debts and debtors'], ['label', 'Sort expenses into groups'], ['settings', 'Settings'], ['help', 'How to use']]
  }
};

/** Разное меню «/» для участников, администраторов групп и лички; на трёх языках. Остальные команды работают, но в меню не показываются. */
function setBotCommands_() {
  var out = [], plan = [[{ type: 'all_group_chats' }, 'group'], [{ type: 'all_chat_administrators' }, 'admins'],
    [{ type: 'all_private_chats' }, 'private'], [{ type: 'default' }, 'private']];
  plan.forEach(function (pl) {
    out.push(tg_('setMyCommands', { commands: menu_(pl[1], 'ru'), scope: pl[0] }).ok);
    ['ru', 'uz', 'en'].forEach(function (lang) {
      out.push(tg_('setMyCommands', { commands: menu_(pl[1], lang), scope: pl[0], language_code: lang }).ok);
    });
  });
  console.log('Меню команд (по ролям, ru/uz/en): ' + (out.every(Boolean) ? 'установлено' : 'ошибка ' + JSON.stringify(out)));
}

/** Запуск вручную (редактор / меню): только владелец проекта. */
function setBotCommands() { if (!ownerOnly_('setBotCommands')) return; return setBotCommands_(); }

function menu_(role, lang) { return XK_MENU[role][lang].map(function (c) { return { command: c[0], description: c[1] }; }); }

/**
 * Убирает уже записанные повторы: сообщения, чьи траты целиком повторяют более раннее сообщение
 * (та же дата, сумма, описание). Строки переносятся в «Журнал изменений» как «Дубль удалён».
 */
function cleanupDuplicates() {
  if (!ownerOnly_('cleanupDuplicates')) return;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return cleanupDuplicates_(); } finally { lock.releaseLock(); }
}

/** То же без блокировки — для вызова из обработчика сообщений (он уже под блокировкой). */
function cleanupDuplicates_() {
  {
    var sh = txSheet_(), stored = readStored_(sh);
    var cp = stored.filter(function (r) { return r.key === 'S|archive'; })[0];
    var dups = xkFindStoredDuplicates(stored, cp && cp.date instanceof Date ? cp.date : null);
    if (!dups.length) { console.log('Повторов не найдено'); return 0; }
    var now = new Date(), log = [], rowsToDelete = [], dates = [];
    dups.forEach(function (d) {
      d.rows.forEach(function (r) {
        log.push(logRow_(now, 'Дубль удалён', r, '', xkDescribeRow(r)));
        rowsToDelete.push(r.row); dates.push(r.date);
      });
    });
    writeLog_(log);
    deleteRows_(sh, rowsToDelete);
    var family = familyChatId_();
    if (family) { try { updateDigests_(family, dates, null); } catch (e) {} }
    var res = { messages: dups.length, rows: rowsToDelete.length };
    console.log('Убрано повторов: ' + JSON.stringify(res));
    return res;
  }
}

/** Удаляет сообщение-команду (если бот — админ с правом удаления; иначе молча ничего). */
function cleanCommand_(msg) {
  if (!CONFIG.CLEAN_COMMANDS || !msg || msg.chat.type === 'private') return;
  try { tg_('deleteMessage', { chat_id: msg.chat.id, message_id: msg.message_id }); } catch (e) {}
}

function langMenu_(msg) {
  send_(String(msg.chat.id), '🌐 Выберите язык / Tilni tanlang / Choose language', null, {
    inline_keyboard: [[{ text: 'Русский', callback_data: 'l|ru' }, { text: 'Oʻzbekcha', callback_data: 'l|uz' }, { text: 'English', callback_data: 'l|en' }]] });
}

/** /тихо — сегодня без вопросов: открытые вопросы откладываются до вечера. */
function quietToday_(msg) {
  var today = Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyyMMdd');
  P_().setProperty('QUIET_' + today, '1');
  try {
    if (xdReady_()) xdQuestions_().forEach(function (q) { if (q.status === 'открыт' && q.to === 'группа') xdSetQ_(q, { status: 'отложен' }); });
    xdRenderWizard_('группа');
  } catch (e) {}
  send_(String(msg.chat.id), L('quiet_ok'));
}

/** Личка с ботом: архитектор получает сводку и отвечает на вопросы; остальным — подсказка. */
function privateChat_(msg, text) {
  var isArch = msg.from && String(msg.from.id) === String(CONFIG.ARCHITECT_ID);
  if (/^\/(start)(@\w+)?/i.test(text)) {
    if (isArch && XK_CTX) P_().setProperty('STEP2', '1');
    var hasOwn = tMulti_() && msg.from && tFamilyByChat_(String(msg.from.id));
    send_(String(msg.chat.id), (isArch ? L('private_arch') : L('private_other')) + (hasOwn ? L('private_personal') : ''), null,
      hasOwn || !tMulti_() ? null : { inline_keyboard: [[{ text: L('btn_here'), callback_data: 's|p' }]] });
    return 'личка /start';
  }
  if (/^\/(help|помощь|pomosh|yordam|команды|commands|support|поддержка|podderzhka)(@\w+)?(\s|$)/i.test(text)) { return ticketCommand_(msg, text) === 'ticket' ? 'личка: обращение в поддержку' : 'личка /help'; }
  if (isArch && /^\/(сверка|sverka|solishtir|reconcile)(@\w+)?\s*$/i.test(text)) { send_(String(msg.chat.id), L('rc_in_group')); return 'личка /sverka'; }
  if (isArch && /^\/(разметка|razmetka|belgilash|label)(@\w+)?\s*$/i.test(text)) { send_(String(msg.chat.id), L('razmetka_group')); return 'личка /razmetka'; }
  if (isArch && /^\/(сводка|svodka|hisobot|digest)(@\w+)?\s*$/i.test(text)) { architectDigest_(); return 'личка /svodka'; }
  if (/^\/(nastroyki|настройки|sozlash|settings)(@\w+)?\s*$/i.test(text)) {
    if (XK_CTX && XK_CTX.type === 'G') send_(String(msg.chat.id), L('settings_group'));
    return 'личка /nastroyki';
  }
  var em = text.match(/^\/(email|pochta|почта)(?:@\w+)?\s+(\S+@\S+\.\S+)/i);
  if (em && String(msg.from.id) === String(CONFIG.ADMIN_ID)) {                    // доступ к таблице по почте — только руководителю проекта
    try { DriveApp.getFileById(sheetId_()).addEditor(em[2]); if (XK_CTX) tUpdateFamily_(XK_CTX, { email: em[2] });
      send_(String(msg.chat.id), '✅ Открыл доступ к таблице вашей семьи для ' + esc_(em[2]) + ':\n' + famSS_().getUrl()); }
    catch (e) { send_(String(msg.chat.id), '⚠️ Не получилось открыть доступ: ' + esc_(String(e.message || e))); }
    return 'личка /email';
  }
  if (/^\/(dashboard|dashbord|дашборд)(@\w+)?\s*$/i.test(text)) { dashboardLink_(String(msg.chat.id)); return 'личка /dashboard'; }
  return 'личка: пропущено';
}

function xdReady_() { try { return !!famSS_().getSheetByName('Словарь'); } catch (e) { return false; } }

/** /bind в группе — сделать её семейной. Только для людей из CONFIG.USERS. */
function bindCommand_(msg) {
  var chatId = String(msg.chat.id);
  if (tMulti_()) { send_(chatId, L('bind_multi')); return '/bind: мультисемейный режим'; }
  if (!msg.from || !CONFIG.USERS[String(msg.from.id)]) {
    send_(chatId, 'Подключить группу может только администратор.');
    return 'отказ /bind';
  }
  if (msg.chat.type === 'private') { send_(chatId, 'Команду /bind нужно писать в семейной группе, не в личке.'); return 'отказ /bind'; }
  PropertiesService.getScriptProperties().setProperty('FAMILY_CHAT_ID', chatId);
  send_(chatId, '✅ Группа привязана. Теперь я записываю суммы из этого чата.\nПроверка: /status');
  return 'группа привязана';
}

function statusText_(chatId, from) {
  var family = familyChatId_(), owner = !!(from && String(from.id) === String(CONFIG.ADMIN_ID));
  var lines = [L('status_head', { v: VERSION })];
  if (owner) {                                       // техническое — только владельцу платформы
    var mism = fileVersionMismatch_();
    if (mism) lines.push('❌ Файлы разных версий: ' + esc_(mism) + ' — замените все файлы проекта и сделайте новое развёртывание');
    lines.push(tMulti_() ? '✅ Режим: много семей' + (CONFIG.ENV_NAME ? ' (' + esc_(CONFIG.ENV_NAME) + ')' : '')
      : '⚠️ Режим: одна семья — для боевого бота запустите setupProduction');
  }
  lines.push(family ? (family === chatId ? L('status_group_ok') : L('status_group_other', { id: family })) : L('status_group_none'));
  try {
    var rows = readStored_(txSheet_());
    var today = Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyyMMdd');
    var nToday = rows.filter(function (r) { return r.date instanceof Date && Utilities.formatDate(r.date, CONFIG.TZ, 'yyyyMMdd') === today; }).length;
    lines.push(L('status_rows', { n: rows.length, m: nToday }));
  } catch (e) { lines.push(L('status_nodata', { err: esc_(e.message) })); }
  if (owner) {
    var trig = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
    if (trig.indexOf('scheduleReport') < 0) {
      try { installTriggers_(); trig = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); }); } catch (e) {}
    }
    lines.push(trig.indexOf('scheduleReport') >= 0 ? '✅ Ночной отчёт включён (21:00)' : '❌ Ночной отчёт не настроен — запустите installTriggers в редакторе');
  }
  try {
    var me = tg_('getMe', {});
    var cm = me.ok ? tg_('getChatMember', { chat_id: chatId, user_id: me.result.id }) : null;
    var r = cm && cm.ok ? cm.result : {};
    if (r.status === 'administrator') {
      lines.push(L(r.can_delete_messages ? 'status_del_ok' : 'status_del_no'));
      lines.push(L(r.can_pin_messages ? 'status_pin_ok' : 'status_pin_no'));
    } else lines.push(L('status_noadmin'));
  } catch (e) {}
  if (owner) {
    try {
      if (xdReady_()) {
        var qs = xdQuestions_().filter(function (q) { return q.status === 'открыт' || q.status === 'отложен'; });
        lines.push('🏷 Словарь подключён; открытых вопросов: ' + qs.length);
      } else lines.push('⚠️ Словарь не подключён — запустите setup');
    } catch (e) {}
    var err = P_().getProperty('LAST_ERROR');
    if (err) lines.push('⚠️ Последняя ошибка: ' + esc_(err));
  }
  return lines.join('\n');
}

/** Записывает/перезаписывает строки одного сообщения. Возвращает число записанных строк. */
function processMessage_(msg, isEdit, force) {
  var sh = txSheet_();
  perfMark_('таблица открыта');
  var stored = readStored_(sh);
  perfMark_('прочитана');
  var input = {
    id: String(msg.message_id),
    date: new Date(msg.date * 1000),
    author: authorName_(msg.from),
    text: msg.text || msg.caption || ''
  };
  try { xkSetExtraUnits(tExtraUnits_()); } catch (e) {}
  var multi = false;
  try { multi = curAllowed_(); if (multi) xkSetRateProvider(fxRate_); } catch (e) { console.error('curAllowed: ' + e); }
  var res = xkApplyMessage(stored, input, { isEdit: isEdit, force: !!force, multicur: multi, editDate: msg.edit_date ? new Date(msg.edit_date * 1000) : null });
  var askedN = 0;
  try { askedN = askFilterBare_(msg, isEdit, res); } catch (e) { console.error('ask: ' + e); }      // сумма без описания: спрашиваем «На что?», не записываем

  // разметка по словарю (если словарь подключён)
  var dictOn = xdReady_();
  if (dictOn) res.add.forEach(function (r) { try { xdLabelRow_(r); } catch (e) { console.error('label: ' + e); } });
  perfMark_('разбор и словарь');

  // 0) журнал: что было → что стало
  var now = new Date(), who = authorName_(msg.from), log = [];
  var oldRows = res.deleteIdx.map(function (i) { return stored[i]; });
  var diff = xkDiffRows(oldRows, res.add);
  diff.pairs.forEach(function (p) {
    var o = p[0], n = p[1];
    n.origin = o.origin || '';
    if (o.src === 'ручная правка') { n.group = o.group; n.gid = o.gid; n.who = o.who; n.where = o.where; n.src = o.src; n.rule = o.rule; }
    if (o.inTotal) n.inTotal = o.inTotal;
    if (xkRowChanged(o, n)) {
      if (!n.origin) n.origin = 'Было: ' + xkDescribeRow(o);
      log.push(logRow_(now, 'Изменена', n, who, xkDescribeRow(o)));
    }
  });
  diff.removed.forEach(function (o) { log.push(logRow_(now, 'Удалена при правке сообщения', o, who, xkDescribeRow(o))); });
  diff.added.forEach(function (n) { log.push(logRow_(now, oldRows.length ? 'Добавлена при правке' : 'Новая', n, who, '')); });

  // 1) уточнения в чужих строках (до удаления — номера строк ещё верны)
  res.update.forEach(function (u) {
    var cur = stored[u.idx], row = cur.row;
    log.push(logRow_(now, 'Уточнена из перепоста', { date: cur.date, type: u.type, amount: cur.amount, category: u.category,
      msgId: cur.msgId, original: u.original, key: cur.key }, who, xkDescribeRow(cur)));
    if (!cur.origin) sh.getRange(row, COL.origin + 1).setValue('Было: ' + xkDescribeRow(cur));
    sh.getRange(row, COL.type + 1).setValue(u.type);
    sh.getRange(row, COL.category + 1).setValue(u.category);
    sh.getRange(row, COL.original + 1).setValue(u.original);
  });
  writeLog_(log);
  // 2) удалить старые строки этого сообщения (снизу вверх, блоками)
  deleteRows_(sh, res.deleteIdx.map(function (i) { return stored[i].row; }));
  // 3) дописать актуальные
  if (res.add.length) {
    var values = res.add.map(rowToValues_);
    sh.getRange(sh.getLastRow() + 1, 1, values.length, HEADERS.length).setValues(values);
  }
  perfMark_('журнал и строки');
  var affected = res.add.map(function (r) { return r.date; })
    .concat(oldRows.map(function (r) { return r.date; }))
    .concat(res.update.map(function (u) { return stored[u.idx].date; }));
  if (dictOn && res.add.length) {
    try {
      xdCountHits_(res.add);
      if (xdCreateQuestions_(res.add, msg) > 0 || xdQuestions_().some(function (q) { return q.status === 'открыт' && q.to === 'группа'; })) xdRenderWizard_('группа');
    } catch (e) { console.error('questions: ' + e); }
    try { if (typeof aiQueue_ === 'function') aiQueue_(res.add, msg); } catch (e) { console.error('ai queue: ' + e); }   // незнакомые слова → Gemini после ответа, вне очереди (AiLabel.gs)
    perfMark_('счётчики и вопросы');
  }
  if (res.duplicateOf) log.push([now, 'Повтор — не записан', Number(msg.message_id) || msg.message_id, who, '', '', '', '',
    'копия сообщения ' + res.duplicateOf.msgIds.join(', '), input.text.replace(/\s+/g, ' ').slice(0, 120), '']);
  writeLog_(log.length && res.duplicateOf ? log.slice(-1) : []);
  return { saved: res.add.length, removed: res.deleteIdx.length, lastBalance: res.lastBalance, reshaped: !!res.reshaped,
    rows: res.add, dates: affected, duplicateOf: res.duplicateOf, asked: askedN };
}

// ---------------------------------------------------------------- сверка остатка

/** После каждого сообщения с «Стало …» сравниваем её цифру с расчётом таблицы. */
function autoCheckBalance_(msg, stated) {
  var exp = xkExpectedBalance(readStored_(txSheet_()), { onePot: CONFIG.BALANCE_ONE_POT });
  if (!exp) return;
  var diff = stated - exp.expected;
  if (Math.abs(diff) < 10000) return;
  send_(String(msg.chat.id), L('recon_mismatch', { stated: money_(stated), exp: money_(exp.expected), sign: diff > 0 ? '+' : '−',
    diff: money_(Math.abs(diff)), side: L(diff > 0 ? 'side_more' : 'side_less'), raw: stated }), msg.message_id);
}

/** /сверка 15730000 — записать фактический остаток как новую точку; /сверка без числа — показать расчёт. */
function reconcileCommand_(msg, text) {
  var chatId = String(msg.chat.id);
  var digits = text.replace(/^\/\S+/, '').replace(/[^\d]/g, '');
  var sh = txSheet_();
  var exp = xkExpectedBalance(readStored_(sh), { onePot: CONFIG.BALANCE_ONE_POT });
  if (!ctlOnePot_()) {
    // общего счёта нет — вместо остатка поток за месяц
    var mk = Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyyMM'), inc = 0, out = 0;
    readStored_(sh).forEach(function (r) {
      if (!(r.date instanceof Date) || Utilities.formatDate(r.date, CONFIG.TZ, 'yyyyMM') !== mk || r.inTotal === 'нет' || r.type === 'Сверка' || ctlInternalTransfer_(r)) return;
      if (r.type === 'Доход') inc += r.amount; else out += r.amount;
    });
    send_(chatId, L('recon_flow', { income: money_(inc), spent: money_(out), word: L(inc - out >= 0 ? 'flow_left' : 'flow_over'), diff: money_(Math.abs(inc - out)) }));
    return;
  }
  if (!digits) {
    if (msg.from && String(msg.from.id) === String(CONFIG.ARCHITECT_ID)) { ctlReconPrompt_(); return; }   // казначей — окно сверки прямо здесь
    send_(chatId, exp
      ? L('recon_balance', { sum: money_(exp.expected), date: Utilities.formatDate(exp.checkpoint.date, CONFIG.TZ, 'dd.MM.yyyy'), check: money_(exp.checkpoint.amount),
          income: money_(exp.income), spent: money_(exp.spent), ops: exp.ops, note: L(CONFIG.BALANCE_ONE_POT ? 'recon_note_all' : 'recon_note_log') })
      : L('recon_none'));
    return;
  }
  var actual = parseInt(digits, 10);
  if (msg.from && String(msg.from.id) === String(CONFIG.ARCHITECT_ID) && ctlOnePot_()) {
    ctlReconcileWith_(actual);
    return;
  }
  var flag = '', shown = '';      // в таблицу — по-русски, человеку — на его языке
  if (exp) {
    var diff = actual - exp.expected;
    flag = diff === 0 ? 'сошлось' : ('расхождение ' + (diff > 0 ? '+' : '−') + xkFmt(Math.abs(diff)) + ' (по таблице было ' + xkFmt(exp.expected) + ')');
    shown = diff === 0 ? L('recon_ok') : L('recon_diff', { sign: diff > 0 ? '+' : '−', sum: xkFmt(Math.abs(diff)), exp: xkFmt(exp.expected) });
  } else { flag = 'первая точка сверки'; shown = L('recon_first'); }
  var row = { date: new Date(msg.date * 1000), type: 'Сверка', amount: actual, category: 'Остаток депозита',
    author: authorName_(msg.from), contour: 'Депозит', msgId: msg.message_id, original: text.trim(),
    key: 'S|' + msg.message_id, flag: flag === 'сошлось' ? '' : flag };
  sh.getRange(sh.getLastRow() + 1, 1, 1, HEADERS.length).setValues([rowToValues_(row)]);
  send_(chatId, L('recon_saved', { sum: money_(actual), flag: shown }));
}

// ---------------------------------------------------------------- отчёты

function scheduleReport__() {
  if (tOncePer_('NIGHTLY', 18 * 3600000)) {            // ночная работа — раз в сутки
    tForEachFamily_(scheduleReportOne_, 'scheduleReport');
    try { tCrowdLearn_(); } catch (e) { console.error('crowd: ' + e); }
  }
  scheduleDailyTrigger_();
}

/** Итоги дня в DAILY_HOUR: один разовый триггер на сегодня. */
var DAILY_HOUR = 21;
function scheduleDailyTrigger_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'dailyReport') ScriptApp.deleteTrigger(t);
  });
  var now = new Date();
  var at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), DAILY_HOUR, 0, 0);
  if (at > now) ScriptApp.newTrigger('dailyReport').timeBased().at(at).create();
}

/** Триггер итогов дня на сегодня (scheduleReport в 22:00 уже поздно): из tickHourly и doPost, не чаще раза в 10 минут. */
function dailyArm_() {
  var now = new Date();
  if (now.getHours() >= DAILY_HOUR) return;
  if (ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'dailyReport'; })) return;
  ScriptApp.newTrigger('dailyReport').timeBased().at(new Date(now.getFullYear(), now.getMonth(), now.getDate(), DAILY_HOUR, 0, 0)).create();
}

/** Вечерние задачи одной семьи: переразметка, сводка архитектору, дубли, сверка, уборка старых карточек. */
function scheduleReportOne_() {
  if (!tCheckGroupAlive_()) return;                  // группа удалена / бота исключили — семья отключена, сводок нет
  try { architectDigest_(); } catch (e) { console.error('architectDigest: ' + e); }
  try { xdOfferLabeling_(); } catch (e) { console.error('invite: ' + e); }
  try { ctlNightlyDupFlags_(); } catch (e) { console.error('dup flags: ' + e); }
  try { ctlWeeklyReconcileCheck_(); } catch (e) { console.error('reconcile: ' + e); }
  try { tStepsReminder_(); } catch (e) { console.error('steps: ' + e); }
  try { debtReminders_(); } catch (e) { console.error('debts: ' + e); }
  try { if (typeof aiMonthLabel_ === 'function') aiMonthLabel_(); } catch (e) { console.error('ai month: ' + e); }      // траты месяца без группы — Gemini (AiLabel.gs), до сводок месяца
  try { if (tOncePer_('BACKUP', 20 * 3600000)) nightlyBackup_(); } catch (e) { console.error('backup: ' + e); }      // копия общая для всех семей: один раз за ночь, а не по разу на семью
  var props = P_(), all = props.getProperties();
  var limit = Utilities.formatDate(new Date(Date.now() - 30 * 86400000), CONFIG.TZ, 'yyyyMMdd');
  Object.keys(all).forEach(function (k) { if (/^DIGEST_\d{8}$/.test(k) && k.slice(7) < limit) props.deleteProperty(k); });
}

function dailyReport__() { if (!tOncePer_('DAILY', 20 * 3600000)) return; tForEachFamily_(dailyReportOne_, 'dailyReport'); }

function dailyReportOne_() {
  if (!tCheckGroupAlive_()) return;
  var chat = CONFIG.REPORT_CHAT_ID || familyChatId_();
  var props = P_();
  var stamp = Utilities.formatDate(new Date(), CONFIG.TZ, 'dd.MM.yyyy HH:mm');
  if (!chat) { props.setProperty('LAST_REPORT', stamp + ' — НЕ отправлен: группа не привязана'); console.log('Группа не привязана'); return; }
  var deleted = 0;
  try { deleted = checkDeleted_(); } catch (e) { console.error('checkDeleted: ' + e); }
  var rd = new Date(); if (rd.getHours() < 3) rd = new Date(rd.getTime() - 3 * 3600000);      // сработал уже после полуночи — отчёт за ушедший день, а не за пустой новый
  var text = buildDailyReport_(rd);
  if (deleted) text += '\n\n' + L('deleted_note', { n: deleted });
  var r = send_(chat, text);
  props.setProperty('LAST_REPORT', stamp + (r && r.ok ? ' — отправлен' : ' — ошибка Telegram: ' + (r && r.description)));
  console.log(JSON.stringify(r));
}

function buildDailyReport_(day) {
  var key = Utilities.formatDate(day, CONFIG.TZ, 'yyyyMMdd');
  var rows = readStored_(txSheet_()).filter(function (r) {
    return r.date instanceof Date && Utilities.formatDate(r.date, CONFIG.TZ, 'yyyyMMdd') === key;
  });
  return formatReport_(L('report_day', { date: Utilities.formatDate(day, CONFIG.TZ, 'dd.MM.yyyy') }), rows);
}

function buildMonthReport_(day) {
  var key = Utilities.formatDate(day, CONFIG.TZ, 'yyyyMM');
  var rows = readStored_(txSheet_()).filter(function (r) {
    return r.date instanceof Date && Utilities.formatDate(r.date, CONFIG.TZ, 'yyyyMM') === key;
  });
  var date = typeof meMonthName_ === 'function' ? meMonthName_(day) + ' ' + Utilities.formatDate(day, CONFIG.TZ, 'yyyy') : Utilities.formatDate(day, CONFIG.TZ, 'MM.yyyy');
  return formatReport_(L('report_month', { date: date }), rows, { groups: true });
}

/** Итог месяца по группам (вариант А): «1. Продукты — 2 640 000 · 31%». 100% — та же сумма, что «Общая сумма трат». */
function reportGroups_(rows) {
  var lang = fLang_(), other = XD_UNLABELED_SHOW[lang] || XD_UNLABELED_SHOW.ru, g = {}, total = 0;
  rows.forEach(function (r) {
    if (r.inTotal === 'нет' || ctlInternalTransfer_(r) || !(r.amount > 0)) return;
    var name;
    if (r.type === 'Расход') name = (r.gid ? xdShowName_(r.gid, lang) : '') || String(r.group || '') || other;
    else if (r.type !== 'Доход' && CONFIG.TRANSFER_AS_EXPENSE) name = L('report_transfers_g');
    else return;
    g[name] = (g[name] || 0) + r.amount; total += r.amount;
  });
  if (!(total > 0)) return '';
  var list = Object.keys(g).filter(function (k) { return k !== other; }).sort(function (a, b) { return g[b] - g[a]; })
    .map(function (k) { return { name: esc_(k), sum: g[k] }; });
  if (list.length > 12) {                                // длинный хвост — одной строкой
    var rest = list.splice(11);
    list.push({ name: L('report_rest', { n: rest.length }), sum: rest.reduce(function (s, x) { return s + x.sum; }, 0) });
  }
  if (g[other]) list.push({ name: esc_(other), sum: g[other] });      // «Прочее» — всегда последней
  var raw = list.map(function (x) { return x.sum * 100 / total; }), pct = raw.map(Math.floor);
  var left = 100 - pct.reduce(function (s, x) { return s + x; }, 0);   // наибольшие остатки: в сумме ровно 100%
  raw.map(function (x, i) { return i; }).sort(function (a, b) { return (raw[b] - pct[b]) - (raw[a] - pct[a]); })
    .slice(0, Math.max(left, 0)).forEach(function (i) { pct[i]++; });
  return L('report_groups') + '\n' + list.map(function (x, i) {
    return (i + 1) + '. ' + x.name + ' — ' + xkFmt(x.sum) + ' · ' + (pct[i] < 1 ? '&lt;1%' : pct[i] + '%');
  }).join('\n');
}

function formatReport_(title, rows, opts) {
  var s = { spendCur: 0, spendDep: 0, transfer: 0, income: 0 }, cats = {};
  rows.forEach(function (r) {
    if (r.inTotal === 'нет') return;                    // расшифровка — уже посчитана снятием
    if (ctlInternalTransfer_(r)) return;                // общего счёта нет: перевод внутри семьи — не трата
    if (r.type === 'Расход') {
      if (r.contour === 'Депозит') s.spendDep += r.amount; else s.spendCur += r.amount;
      cats[r.category] = (cats[r.category] || 0) + r.amount;
    } else if (r.type === 'Доход') s.income += r.amount;
    else s.transfer += r.amount;
  });
  var top = Object.keys(cats).sort(function (a, b) { return cats[b] - cats[a]; }).slice(0, 5)
    .map(function (c) { return '  • ' + esc_(c) + ' — ' + money_(cats[c]); }).join('\n');
  if (opts && opts.groups) top = reportGroups_(rows);
  var exp = xkExpectedBalance(readStored_(txSheet_()), { onePot: CONFIG.BALANCE_ONE_POT });
  return [
    '<b>' + title + '</b>',
    '',
    L('report_total', { sum: money_(s.spendCur + s.spendDep + (CONFIG.TRANSFER_AS_EXPENSE ? s.transfer : 0)) }),
    L('report_lists', { sum: money_(s.spendCur) }),
    L('report_deposit', { sum: money_(s.spendDep) }),
    L(CONFIG.TRANSFER_AS_EXPENSE ? 'report_transfer' : 'report_transfer_x', { sum: money_(s.transfer) }),
    L('report_income', { sum: money_(s.income) }),
    ctlOnePot_() ? (exp ? L('report_balance', { sum: money_(exp.expected) }) : '')
      : L('report_diff', { sign: s.income - s.spendCur - s.spendDep - (CONFIG.TRANSFER_AS_EXPENSE ? s.transfer : 0) >= 0 ? '+' : '−',
          sum: money_(Math.abs(s.income - s.spendCur - s.spendDep - (CONFIG.TRANSFER_AS_EXPENSE ? s.transfer : 0))) }),
    top ? '\n' + (opts && opts.groups ? '' : L('report_top') + '\n') + top : '\n' + L('report_none')
  ].join('\n');                                      // ссылки на таблицу семьям не показываем: работа только в Telegram
}

// ---------------------------------------------------------------- диагностика

/** Запускать из редактора: выберите diagnose → «Выполнить». Отчёт — в журнале выполнения. */
function diagnose_() {
  var out = [], bad = 0;
  function ok(m) { out.push('✅ ' + m); }
  function fail(m, fix) { bad++; out.push('❌ ' + m + (fix ? '\n     → ' + fix : '')); }
  function warn(m) { out.push('⚠️ ' + m); }
  var props = P_();

  var mism = fileVersionMismatch_();
  if (mism) fail('Файлы разных версий: ' + mism, 'Замените все файлы проекта из одной поставки и сделайте новое развёртывание');
  else ok('Все файлы проекта одной версии ' + VERSION);
  try { HtmlService.createTemplateFromFile('AdminApp'); ok('Страница панели AdminApp.html на месте'); }
  catch (e) { fail('В проекте нет файла AdminApp.html (панель управления не откроется)', 'Файл → Создать → HTML, назвать AdminApp и вставить код'); }

  // 1. Токен и бот
  var me = tg_('getMe', {});
  ok('Окружение: ' + (CONFIG.ENV_NAME || 'не задано (свойство ENV_NAME)') + ' · папка «' + CONFIG.DRIVE_FOLDER + '»');
  if (!me.ok) fail('Токен не работает: ' + me.description, 'Проверьте свойство ENV_BOT_TOKEN в «Настройки проекта» → «Свойства скрипта»');
  else {
    ok('Бот @' + me.result.username + ' отвечает');
    if (me.result.can_read_all_group_messages) ok('Режим приватности выключен — бот видит все сообщения группы');
    else fail('Режим приватности ВКЛЮЧЁН — бот видит в группе только команды',
      '@BotFather → /setprivacy → бот → Disable, затем удалите бота из группы и добавьте снова');
  }

  // 2. Развёрнутая версия
  if (!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/.test(CONFIG.WEBAPP_URL)) fail('WEBAPP_URL не заполнен или неверный', 'Вставьте URL веб-приложения, заканчивается на /exec');
  else {
    try {
      var page = UrlFetchApp.fetch(CONFIG.WEBAPP_URL, { muteHttpExceptions: true, followRedirects: true }).getContentText();
      var m = page.match(/версия\s+([\w.\-]+)/);
      if (!m) fail('Веб-приложение не отвечает как бот «Нуль Забот» (нужен доступ «Все», запуск «От моего имени»)', 'Развертывание → Новое развертывание с этими настройками');
      else if (m[1] !== VERSION) fail('Развёрнута СТАРАЯ версия кода (' + m[1] + '), в редакторе ' + VERSION,
        'Развертывание → Управление развертываниями → ✏️ → Версия: Новая версия → Развернуть');
      else ok('Развёрнута актуальная версия ' + VERSION);
    } catch (e) { fail('Не удалось открыть WEBAPP_URL: ' + e.message); }
  }

  // 3. Вебхук
  var wh = tg_('getWebhookInfo', {});
  if (wh.ok) {
    var w = wh.result;
    if (!w.url) fail('Вебхук не установлен', 'Запустите setWebhook');
    else if (w.url !== webhookUrl_()) fail('Вебхук смотрит на другой адрес или без секрета', 'Запустите setWebhook');
    else ok('Вебхук установлен на текущий WEBAPP_URL' + (PropertiesService.getScriptProperties().getProperty('WEBHOOK_SECRET') ? ' (с секретом)' : ''));
    if (!PropertiesService.getScriptProperties().getProperty('WEBHOOK_SECRET')) warn('Вебхук без секрета: любой, кто знает адрес, может подделать сообщение от Telegram — запустите setWebhook');
    if (w.pending_update_count > 0) warn('В очереди Telegram ждут обработки: ' + w.pending_update_count);
    if (w.last_error_date) {
      var age = Math.round((Date.now() / 1000 - w.last_error_date) / 60);
      warn('Последняя ошибка доставки (' + age + ' мин назад): ' + w.last_error_message +
        (/302/.test(w.last_error_message) ? ' — для Apps Script это бывает, сообщения всё равно обрабатываются' : ''));
    }
  }

  // 4. Группа
  var family = familyChatId_();
  if (!family) fail('Семейная группа не привязана', 'Напишите в группе /bind');
  else {
    var chat = tg_('getChat', { chat_id: family });
    if (!chat.ok) fail('Бот не видит группу ' + family + ': ' + chat.description, 'Добавьте бота в группу и напишите там /bind');
    else ok('Группа «' + chat.result.title + '» привязана (' + family + ')');
  }

  // 5. Таблица
  try {
    var rows = readStored_(txSheet_());
    ok('Таблица доступна, строк: ' + rows.length);
    var last = rows.filter(function (r) { return r.date instanceof Date; }).sort(function (a, b) { return b.date - a.date; })[0];
    if (last) out.push('   последняя запись: ' + Utilities.formatDate(last.date, CONFIG.TZ, 'dd.MM.yyyy HH:mm') + ' — ' + last.category + ' ' + xkFmt(last.amount));
  } catch (e) { fail('Таблица недоступна: ' + e.message, 'Запустите setup'); }

  // 6. Ночной отчёт
  var trig = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  if (trig.indexOf('scheduleReport') >= 0) ok('Ежедневный триггер отчёта есть');
  else fail('Триггера ночного отчёта нет', 'Запустите installTriggers');
  if (trig.indexOf('scheduleReport_') >= 0) fail('Остался старый сломанный триггер scheduleReport_', 'Запустите installTriggers');
  out.push('   разовый триггер на 21:00 сегодня: ' + (trig.indexOf('dailyReport') >= 0 ? 'стоит' : 'нет (поставится в течение часа)'));
  out.push('   последний отчёт: ' + (props.getProperty('LAST_REPORT') || 'ещё не отправлялся'));

  // 7. Что бот слышал
  var ev = [];
  try { ev = JSON.parse(CacheService.getScriptCache().get('EVT_' + ((XK_CTX && XK_CTX.prefix) || 'main')) || props.getProperty('EVENTS') || '[]'); } catch (e) {}
  if (!ev.length) warn('Бот ещё не получил ни одного сообщения (после этой версии кода)');
  else {
    out.push('📨 Последние входящие:');
    ev.forEach(function (e) { out.push('   ' + e[0] + ' | ' + e[2] + ' (' + e[1] + ') | «' + e[3] + '» → ' + e[4]); });
  }
  var err = props.getProperty('LAST_ERROR');
  if (err) warn('Последняя ошибка скрипта: ' + err);

  out.unshift(bad ? '=== Найдено проблем: ' + bad + ' ===' : '=== Всё работает ===');
  console.log(out.join('\n'));
  return out.join('\n');
}

/** Запуск вручную (редактор / меню): только владелец проекта. */
function diagnose() { if (!ownerOnly_('diagnose')) return; return diagnose_(); }

/** Какие файлы проекта не совпадают по версии с Main.gs (пусто — всё одной версии). */
function fileVersionMismatch_() {
  var files = { 'Parser.gs': typeof FILE_VERSION_PARSER !== 'undefined' ? FILE_VERSION_PARSER : '',
    'Dict.gs': typeof FILE_VERSION_DICT !== 'undefined' ? FILE_VERSION_DICT : '',
    'Control.gs': typeof FILE_VERSION_CONTROL !== 'undefined' ? FILE_VERSION_CONTROL : '',
    'Tenant.gs': typeof FILE_VERSION_TENANT !== 'undefined' ? FILE_VERSION_TENANT : '',
    'AdminAPI.gs': typeof FILE_VERSION_ADMIN !== 'undefined' ? FILE_VERSION_ADMIN : '' };
  return Object.keys(files).filter(function (f) { return files[f] !== VERSION; })
    .map(function (f) { return f + ' (' + (files[f] || 'старая') + ')'; }).join(', ');
}

/** Кнопка «Мой дашборд»: копия шаблона Looker Studio, подключённая к таблице этой семьи. */
function dashboardLink_(chatId) {
  if (!CONFIG.LOOKER_TEMPLATE_ID) { send_(chatId, L('dash_none')); return; }
  var ss = famSS_(), ws = ss.getSheetByName('Данные для отчётов');
  var url = 'https://lookerstudio.google.com/reporting/create?c.reportId=' + encodeURIComponent(CONFIG.LOOKER_TEMPLATE_ID) +
    '&ds.ds0.connector=googleSheets&ds.ds0.spreadsheetId=' + ss.getId() + '&ds.ds0.worksheetId=' + (ws ? ws.getSheetId() : 0) +
    '&r.reportName=' + encodeURIComponent(BRAND.ru + ' — дашборд');
  send_(chatId, L('dash_text'), null, { inline_keyboard: [[{ text: L('dash_btn'), url: url }]] });
}

/** Меню: прислать архитектору сверку с банком прямо сейчас. */
function reconcileNow() { if (!ownerOnly_('reconcileNow')) return; ctlReconPrompt_(); }
/**
 * Ночная резервная копия NZ_ADMIN. Раз в сутки из scheduleReportOne_; «готово» в личку — только в день сверки (RECON_WEEKDAY), ошибка — всегда.
 * Создаёт копию в папке «NZ_Backup» рядом с папкой бота; хранит последние 7 копий.
 * Тебе в личку — ссылка (или тревога при ошибке).
 */
function nightlyBackup_() {
  if (!tAdminId_()) return;
  try {
    var adminFile = DriveApp.getFileById(tAdminId_());
    var rootFolder = DriveApp.getFolderById(tFolders_().root);
    var bName = 'NZ_Backup';
    var backupFolderIter = rootFolder.getFoldersByName(bName);
    var backupFolder = backupFolderIter.hasNext() ? backupFolderIter.next() : rootFolder.createFolder(bName);
    var stamp = Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy-MM-dd');
    var copy = adminFile.makeCopy('NZ_ADMIN_backup_' + stamp, backupFolder);
    var files = backupFolder.getFiles(), old = [];
    while (files.hasNext()) { var f = files.next(); if (f.getId() !== copy.getId()) old.push(f); }
    old.sort(function (a, b) { return a.getDateCreated() - b.getDateCreated(); });
    while (old.length > 6) { old.shift().setTrashed(true); }
    var n = tFamilies_().filter(function (f) { return f.status !== 'отключена'; }).length;
    try { if (typeof bkLog_ === 'function') bkLog_(new Date(), '—', 'NZ_ADMIN (все семьи)', copy.getId(), n, 'платформа', 'система', ''); } catch (e) {}
    if (new Date().getDay() === CONFIG.RECON_WEEKDAY) send_(String(CONFIG.ADMIN_ID), L('backup_ok', { n: n, link: copy.getUrl() }));
    console.log('Backup: ' + copy.getUrl());
  } catch (e) {
    send_(String(CONFIG.ADMIN_ID), L('backup_fail', { err: String(e.message || e).slice(0, 200) }));
    console.error('Backup failed: ' + e);
  }
}

/** Запуск вручную (редактор / меню): только владелец проекта. */
function nightlyBackup() { if (!ownerOnly_('nightlyBackup')) return; return nightlyBackup_(); }

/** Шлёт отчёт за сегодня прямо сейчас — проверка, что сводка доходит. */
function testReport() { if (!ownerOnly_('testReport')) return; tForEachFamily_(dailyReportOne_, 'testReport'); }

// ---------------------------------------------------------------- импорт архива

function importArchive_() {
  var it = DriveApp.getFilesByName(CONFIG.ARCHIVE_FILE_NAME);
  if (!it.hasNext()) throw new Error('На Google Диске нет файла ' + CONFIG.ARCHIVE_FILE_NAME);
  var html = it.next().getBlob().getDataAsString('UTF-8');
  var msgs = xkParseExportHtml(html, CONFIG.ARCHIVE_AUTHORS);
  var info = {};
  var rows = xkParseArchive(msgs, info);
  if (info.lastBalance) {
    // стартовая точка сверки — последний остаток, который Сабина написала в архиве
    rows.push({ date: info.lastBalanceDate, type: 'Сверка', amount: info.lastBalance, category: 'Остаток депозита',
      author: 'Архив', contour: 'Депозит', msgId: info.lastBalanceMsgId, original: 'Последний остаток из архива',
      key: 'S|archive', flag: '' });
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = txSheet_();
    var archiveIds = {};
    msgs.forEach(function (m) { archiveIds[String(m.id)] = true; });
    // повторный импорт безопасен: строки из архива заменяются, живые записи бота остаются
    var keep = readStored_(sh).filter(function (r) { return !archiveIds[String(r.msgId)]; }).map(function (r) { return r.values; });
    var all = keep.concat(rows.map(rowToValues_));
    all.sort(function (a, b) { return a[0] - b[0]; });
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, HEADERS.length).clearContent();
    if (all.length) sh.getRange(2, 1, all.length, HEADERS.length).setValues(all);
  } finally {
    lock.releaseLock();
  }
  try { if (xdReady_()) applyDictionary_(); } catch (e) { console.error('label import: ' + e); }
  toast_('Импортировано строк: ' + rows.length + ' (сообщений в архиве: ' + msgs.length + ')');
}

/** Запуск вручную (редактор / меню): только владелец проекта. */
function importArchive() { if (!ownerOnly_('importArchive')) return; return importArchive_(); }

// ---------------------------------------------------------------- журнал изменений

function logSheet_() {
  var ss = famSS_();
  var lg = ss.getSheetByName(SHEET_LOG);
  if (!lg) {
    lg = ss.insertSheet(SHEET_LOG);
    lg.getRange(1, 1, 1, LOG_HEADERS.length).setValues([LOG_HEADERS]).setFontWeight('bold').setBackground('#e8eaed');
    lg.setFrozenRows(1);
    lg.getRange('A:A').setNumberFormat('dd.mm.yyyy hh:mm:ss');
    lg.getRange('E:E').setNumberFormat('dd.mm.yyyy');
    lg.getRange('G:G').setNumberFormat('#,##0');
    lg.setColumnWidth(2, 210); lg.setColumnWidth(8, 220); lg.setColumnWidth(9, 280); lg.setColumnWidth(10, 320);
    lg.hideColumns(11);
    var tx = ss.getSheetByName(SHEET_TX);
    if (tx && !tx.getRange(1, COL.origin + 1).getValue())
      tx.getRange(1, COL.origin + 1).setValue(HEADERS[COL.origin]).setFontWeight('bold').setBackground('#e8eaed');
  }
  return lg;
}

function logRow_(when, event, r, who, before) {
  return [when, event, Number(r.msgId) || r.msgId || '', who || r.author || '', r.date || '', r.type || '', r.amount || '',
    r.category || '', before || '', r.original || '', r.key || ''];
}

function writeLog_(rows) {
  if (!rows.length) return;
  var lg = logSheet_();
  lg.getRange(lg.getLastRow() + 1, 1, rows.length, LOG_HEADERS.length).setValues(rows);
}

/**
 * Telegram не сообщает ботам об удалении сообщений. Поэтому раз в сутки (перед ночной сводкой)
 * бот проверяет сообщения за последние 14 дней: ставит на них ✍; если Telegram отвечает
 * «сообщение не найдено» — его удалили. Строки переносятся в журнал как «Удалено в Telegram».
 */
/**
 * Telegram не сообщает боту об удалении сообщений, поэтому бот проверяет сам: ставит на сообщение реакцию ✍;
 * «сообщение не найдено» = его удалили, и строки переходят в «Журнал изменений». Ночью — все сообщения за 14 дней
 * (с блокировкой), днём — только свежие (см. checkDeletedCore_).
 */
function checkDeleted_() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return checkDeletedCore_(14, 0); } finally { lock.releaseLock(); }
}

/**
 * Проверка удалений БЕЗ блокировки: вызывать только когда блокировка уже занята вызывающим (обработка сообщения, почасовая задача).
 * @param {number} days за сколько последних дней смотреть сообщения; @param {number} limit сколько самых свежих проверить (0 — все)
 */
function checkDeletedCore_(days, limit) {
  var family = familyChatId_();
  if (!family) return 0;
  var sh = txSheet_(), stored = readStored_(sh);
  var cp = stored.filter(function (r) { return r.key === 'S|archive'; })[0];
  var since = cp && cp.date instanceof Date ? cp.date : new Date(0);
  var horizon = new Date(Date.now() - (days || 14) * 86400000);
  var byMsg = {}, newest = {};
  stored.forEach(function (r) {
    if (r.type === 'Сверка' || !/^\d+$/.test(r.msgId) || !(r.date instanceof Date)) return;
    if (r.date <= since || r.date < horizon) return;           // архив и старше горизонта не трогаем
    (byMsg[r.msgId] = byMsg[r.msgId] || []).push(r);
    if (!newest[r.msgId] || r.date > newest[r.msgId]) newest[r.msgId] = r.date;
  });
  var ids = Object.keys(byMsg).sort(function (x, y) { return newest[y] - newest[x]; });       // сначала самые свежие
  if (limit > 0) ids = ids.slice(0, limit);
  var gone = [], now = new Date();
  ids.forEach(function (id) {
    var r = tg_('setMessageReaction', { chat_id: family, message_id: Number(id), reaction: [{ type: 'emoji', emoji: '✍' }] });
    if (!r.ok && /not found|MESSAGE_ID_INVALID|message to react/i.test(r.description || '')) gone.push(id);
    Utilities.sleep(60);
  });
  if (!gone.length) { console.log('Удалённых сообщений не найдено (проверено: ' + ids.length + ')'); return 0; }
  var log = [], rowsToDelete = [];
  gone.forEach(function (id) {
    byMsg[id].forEach(function (r) {
      log.push(logRow_(now, 'Удалено в Telegram', r, '', xkDescribeRow(r)));
      rowsToDelete.push(r.row);
    });
  });
  writeLog_(log);
  deleteRows_(sh, rowsToDelete);
  var dd = []; gone.forEach(function (id) { byMsg[id].forEach(function (r) { dd.push(r.date); }); });
  try { updateDigests_(family, dd, null); } catch (e) { console.error('digest: ' + e); }
  P_().setProperty('LAST_DELETED', Utilities.formatDate(now, CONFIG.TZ, 'dd.MM.yyyy') + '|' + gone.length + '|' + log.length);
  console.log('Удалено в Telegram сообщений: ' + gone.length + ', строк перенесено в журнал: ' + log.length);
  return gone.length;
}

/** Перед обработкой нового сообщения: не чаще раза в 90 секунд проверяем 12 самых свежих записанных сообщений на удаление. */
function probeDeleted_(chatId) {
  if (tMulti_() && !XK_CTX) return 0;                                         // нет учёта (новичок, знакомство) — проверять нечего
  var cache = CacheService.getScriptCache(), k = 'DELPROBE_' + chatId;
  if (cache.get(k)) return 0;
  cache.put(k, '1', 90);
  return checkDeletedCore_(2, 5);
}

/**
 * Мгновенная отмена: ответом на своё сообщение написать «отмена» (или «удалить», «bekor», «cancel») —
 * его траты и долги убираются сразу, карточка дня обновляется. @return {string|null} строка для журнала или null (это не отмена)
 */
function isCancelWord_(text) {
  return /^(отмена|отменить|отмени|удалить|удали|не надо|oʻchir|o‘chir|ochir|bekor|bekor qil|cancel|delete|undo)[.!\s]*$/i.test(String(text).trim().replace(/[ʻ’']/g, 'ʻ'));
}

function cancelByReply_(msg, text) {
  var tgt = msg && msg.reply_to_message;
  if (!tgt || !tgt.message_id) return null;
  if (!isCancelWord_(text)) return null;
  var chatId = String(msg.chat.id), id = String(tgt.message_id);
  var sh = txSheet_(), stored = readStored_(sh);
  var mine = stored.filter(function (r) { return String(r.msgId) === id && r.type !== 'Сверка'; });
  var debts = 0;
  try { debts = debtCancelByMsg_(id); } catch (e) { console.error('cancel debts: ' + e); }
  if (!mine.length && !debts) return null;
  if (mine.length) {
    var now = new Date(), log = [], del = [], dd = [];
    mine.forEach(function (r) { log.push(logRow_(now, 'Отменено пользователем', r, '', xkDescribeRow(r))); del.push(r.row); dd.push(r.date); });
    writeLog_(log);
    deleteRows_(sh, del);
    try { updateDigests_(chatId, dd, null); } catch (e) { console.error('digest: ' + e); }
  }
  send_(chatId, L('cancel_done', { n: mine.length + debts }), tgt.message_id);
  cleanCommand_(msg);
  return 'отмена ответом: ' + (mine.length + debts);
}

/** Запуск вручную (редактор / меню): только владелец проекта. */
function checkDeleted() { if (!ownerOnly_('checkDeleted')) return; return checkDeleted_(); }

/** Устанавливаемый триггер правок (installTriggers): журнал ручных правок, ответы в «Вопросах», правки словаря и групп. */
function onEditInstalled(e) { handleEdit_(e); }

function handleEdit_(e) {
  try {
    if (!e || !e.range) return;
    var sh = e.range.getSheet();
    try { if (sh.getName() !== SHEET_TX || e.range.getColumn() - 1 === COL.group) xdHandleEdit_(e, sh); } catch (err) { console.error('xdHandleEdit: ' + err); }
    if (sh.getName() !== SHEET_TX || e.range.getRow() < 2) return;
    var col = e.range.getColumn() - 1;
    if (col > COL.flag && col !== COL.group && col !== COL.inTotal) return;
    var lg = sh.getParent().getSheetByName(SHEET_LOG);
    if (!lg) return;
    var multi = e.range.getNumRows() > 1 || e.range.getNumColumns() > 1;
    var v = sh.getRange(e.range.getRow(), 1, 1, HEADERS.length).getValues()[0];
    var who = (e.user && e.user.getEmail && e.user.getEmail()) || 'вручную';
    var before = multi ? 'несколько ячеек' : HEADERS[col] + ': ' + (e.oldValue === undefined ? '(пусто)' : e.oldValue);
    lg.appendRow([new Date(), multi ? 'Ручная правка (диапазон)' : 'Ручная правка в таблице', v[COL.msgId], who, v[COL.date],
      v[COL.type], v[COL.amount], v[COL.category], before, v[COL.original], v[COL.key]]);
    if (!multi && !v[COL.origin] && [COL.amount, COL.category, COL.type, COL.date].indexOf(col) >= 0 && e.oldValue !== undefined)
      sh.getRange(e.range.getRow(), COL.origin + 1).setValue('Было (вручную): ' + HEADERS[col] + ' ' + e.oldValue);
  } catch (err) { console.error('onEdit: ' + err); }
}

// ---------------------------------------------------------------- приведение старых строк к новым правилам

function migrateFlags() {
  if (!ownerOnly_('migrateFlags')) return;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return migrateFlags_(); } finally { lock.releaseLock(); }
}

/**
 * 1) «сумма по разнице баланса» — это пояснение, а не ошибка: переносим из «Проверить» (J) в «Примечание» (L).
 *    В J остаются только реальные проблемы («баланс не сходится…», «крупная сумма»), и только они жёлтые.
 * 2) «Перевод на карту» с несколькими назначениями («продукты, такси и вам») → «Расход». Пишем в журнал.
 * Повторный запуск безопасен.
 */
function migrateFlags_() {
  var sh = txSheet_();
  var hdr = sh.getRange(1, 1, 1, HEADERS.length).getValues()[0];
  if (hdr[COL.note] !== HEADERS[COL.note]) sh.getRange(1, COL.note + 1).setValue(HEADERS[COL.note]).setFontWeight('bold').setBackground('#e8eaed');
  if (hdr[COL.origin] !== HEADERS[COL.origin]) sh.getRange(1, COL.origin + 1).setValue(HEADERS[COL.origin]).setFontWeight('bold').setBackground('#e8eaed');
  var n = sh.getLastRow() - 1;
  if (n < 1) return { moved: 0, retyped: 0 };
  var rng = sh.getRange(2, 1, n, HEADERS.length), v = rng.getValues();
  var moved = 0, retyped = 0, log = [], now = new Date();
  v.forEach(function (r) {
    if (!r[COL.key]) return;
    var parts = String(r[COL.flag] || '').split(/\s*;\s*/).filter(String);
    var info = parts.filter(function (p) { return /по разнице баланса/.test(p); });
    if (info.length) {
      r[COL.flag] = parts.filter(function (p) { return info.indexOf(p) < 0; }).join('; ');
      r[COL.note] = [r[COL.note]].concat(info).filter(String).join('; ');
      moved++;
    }
    if (r[COL.type] === 'Перевод на карту' && xkIsMixedPurpose(r[COL.category])) {
      var before = { date: r[COL.date], type: r[COL.type], amount: r[COL.amount], category: r[COL.category] };
      if (!r[COL.origin]) r[COL.origin] = 'Было: ' + xkDescribeRow(before);
      r[COL.type] = 'Расход';
      log.push([now, 'Тип исправлен: смешанное назначение', r[COL.msgId], 'бот', r[COL.date], 'Расход', r[COL.amount],
        r[COL.category], xkDescribeRow(before), r[COL.original], r[COL.key]]);
      retyped++;
    }
  });
  rng.setValues(v);
  writeLog_(log);
  console.log('Пояснений перенесено в «Примечание»: ' + moved + '; переводов со смешанным назначением → «Расход»: ' + retyped);
  return { moved: moved, retyped: retyped };
}

// ---------------------------------------------------------------- таблица

function sheetId_() {
  if (XK_CTX && XK_CTX.sheetId) return XK_CTX.sheetId;
  if (CONFIG.ENV_NAME === 'prod') throw new Error('боевой бот работает только с таблицами семей (нет семьи в контексте)');
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw new Error('Сначала запусти setup() из меню таблицы');
  return id;
}

var FAM_SS_ = null, FAM_SS_ID_ = '';
/** Таблица семьи открывается один раз за запрос: открытие — самая медленная операция Apps Script. */
function famSS_() {
  var id = sheetId_();
  if (!FAM_SS_ || FAM_SS_ID_ !== id) { FAM_SS_ = SpreadsheetApp.openById(id); FAM_SS_ID_ = id; }
  return FAM_SS_;
}

var TX_COLS_OK_ = {};
/** Листы старых семей создавались с 20 колонками: добавляем U–X (валюта) один раз за запуск и не чаще раза в 6 часов. */
function txEnsureCols_(sh) {
  if (!sh) return sh;
  var id = sh.getParent().getId();
  if (TX_COLS_OK_[id]) return sh;
  TX_COLS_OK_[id] = 1;
  var cc = CacheService.getScriptCache(), ck = 'TXCOLS_' + id;
  try {
    if (cc.get(ck)) return sh;
    if (sh.getMaxColumns() < HEADERS.length) sh.insertColumnsAfter(sh.getMaxColumns(), HEADERS.length - sh.getMaxColumns());
    var hdr = sh.getRange(1, COL.cur + 1, 1, 4).getValues()[0];
    if (!hdr[0]) sh.getRange(1, COL.cur + 1, 1, 4).setValues([HEADERS.slice(COL.cur, COL.cur + 4)]).setFontWeight('bold').setBackground('#e8eaed');
    sh.getRange(1, COL.curAmt + 1, Math.max(sh.getMaxRows(), 2), 1).setNumberFormat('#,##0.##');
    cc.put(ck, '1', 21600);
  } catch (e) { console.error('txEnsureCols_: ' + e); }
  return sh;
}
function txSheet_() { return txEnsureCols_(famSS_().getSheetByName(SHEET_TX)); }

function readStored_(sh) {
  txEnsureCols_(sh);
  var n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, HEADERS.length).getValues().map(function (v, i) {
    return { row: i + 2, values: v, date: v[COL.date], type: v[COL.type], amount: Number(v[COL.amount]) || 0,
      category: v[COL.category], contour: v[COL.contour], msgId: String(v[COL.msgId]),
      original: v[COL.original], key: v[COL.key], author: v[COL.author], flag: v[COL.flag], origin: v[COL.origin], note: v[COL.note],
      group: v[COL.group], who: v[COL.who], where: v[COL.where], src: v[COL.src], rule: v[COL.rule], inTotal: v[COL.inTotal], gid: String(v[COL.gid] || ''),
      object: v[COL.object], cur: v[COL.cur] || '', curAmount: v[COL.curAmt] || '', rate: v[COL.rate] || '', rateSrc: v[COL.rateSrc] || '' };
  }).filter(function (r) { return r.key; });
}

function rowToValues_(r) {
  return [r.date, r.type, r.amount, r.category, r.author, r.contour, Number(r.msgId) || r.msgId, r.original, r.key, r.flag || '', r.origin || '', r.note || '',
    r.group || '', r.who || '', r.where || '', r.src || '', r.rule || '', r.inTotal || '', r.gid || '', r.object || '',
    r.cur || '', r.curAmount || '', r.rate || '', r.rateSrc || ''];
}

function deleteRows_(sh, rows) {
  rows = rows.slice().sort(function (a, b) { return b - a; });
  var i = 0;
  while (i < rows.length) {
    var end = rows[i], start = end;
    while (i + 1 < rows.length && rows[i + 1] === start - 1) { start--; i++; }
    sh.deleteRows(start, end - start + 1);
    i++;
  }
}

// ---------------------------------------------------------------- Telegram

function tg_(method, payload) {
  LD_.tg++;
  var resp = UrlFetchApp.fetch('https://api.telegram.org/bot' + CONFIG.BOT_TOKEN + '/' + method, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(payload), muteHttpExceptions: true
  });
  return JSON.parse(resp.getContentText());
}

function send_(chatId, html, replyTo, markup) {
  var p = { chat_id: chatId, text: html, parse_mode: 'HTML', disable_web_page_preview: true };
  if (markup) p.reply_markup = markup;
  if (replyTo) p.reply_parameters = { message_id: replyTo, allow_sending_without_reply: true };
  return tg_('sendMessage', p);
}

function familyChatId_() {
  if (XK_CTX) return XK_CTX.chatId;
  if (CONFIG.ENV_NAME === 'prod') return '';           // боевой: никакой «привязанной» группы, только реестр семей
  return PropertiesService.getScriptProperties().getProperty('FAMILY_CHAT_ID') || String(CONFIG.FAMILY_CHAT_ID || '');
}

function authorName_(from) {
  if (!from) return '';
  return CONFIG.USERS[String(from.id)] || [from.first_name, from.last_name].filter(Boolean).join(' ');
}

function money_(n) { return xkFmt(n) + ' ' + L('cur'); }
function esc_(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function toast_(m) { console.log(m); try { SpreadsheetApp.getActiveSpreadsheet().toast(m, BRAND.ru, 10); } catch (e) {} }