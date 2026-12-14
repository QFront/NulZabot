// ============================================================================
// RemoveLinks.gs — убрать «Открыть таблицу» из старых сообщений бота
// ============================================================================
// ГЛАВНАЯ ФУНКЦИЯ: removeLastReportLink — исправить ПОСЛЕДНЮЮ сводку («Итоги дня») у каждой семьи. Запускать до ближайшего
// вечернего отчёта (после него «последней» станет уже новая сводка без ссылки).
// Номер сообщения бот не хранил, поэтому по записям таблицы вычисляется узкий диапазон номеров вокруг времени отправки
// сводки; каждое сообщение из него на секунду пересылается руководителю (Telegram не даёт прочитать сообщение иначе),
// копия сразу удаляется, а найденная сводка со ссылкой редактируется: итоги собираются заново без ссылки.
// removeTableLinks — полная чистка всего недавнего чата (долго, нужна только если ссылки остались и в более старых сообщениях).
// Запуск: в редакторе выбрать removeTableLinks и нажать «Выполнить» (один раз).
// Как работает: Telegram не отдаёт историю чата, а номера старых итогов дня бот не сохранял. Поэтому по каждой семье
// перебираются номера свежих сообщений (от первой карточки дня до последнего сообщения + запас): каждое пересылается
// руководителю, по копии видно, написал ли его бот и есть ли ссылка на таблицу; копия сразу удаляется. Сообщение бота со
// ссылкой редактируется: итоги дня или месяца собираются заново без ссылки.
// Скрипт сам продолжает работу по частям (разовый триггер раз в минуту) и в конце присылает итог руководителю.
// Безопасно запускать повторно: уже исправленные сообщения ссылки не содержат и пропускаются.

// Куда пересылать сообщения для проверки. Пусто — в твою личку с ботом (будут мелькать на секунду).
// Чтобы у тебя ничего не мелькало: создай закрытый канал, добавь бота администратором и впиши сюда номер канала, например '-1001234567890'.
var RTL_SINK_CHAT = '';

var RTL_BOT_PAUSE_MS = 800;       // пауза после найденного сообщения (Telegram не любит больше одного сообщения в секунду в один чат)
var RTL_MISS_PAUSE_MS = 120;      // пауза после несуществующего номера
var RTL_SLICE_MS = 4.5 * 60000;   // сколько работать за один запуск (лимит Apps Script — 6 минут)

function removeLastReportLink() {
  if (!ownerOnly_('removeLastReportLink')) return;
  PropertiesService.getScriptProperties().setProperty('RTL_STATE', JSON.stringify({ mode: 'last', fi: 0, id: 0, lo: 0, hi: 0, scanned: 0, edited: 0, errors: 0, fams: 0 }));
  return rtlRun_();
}

function removeTableLinks() {
  if (!ownerOnly_('removeTableLinks')) return;
  PropertiesService.getScriptProperties().deleteProperty('RTL_STATE');
  return rtlRun_();
}

/** Продолжение по триггеру. Без сохранённого состояния ничего не делает. */
function removeTableLinksStep() {
  if (!PropertiesService.getScriptProperties().getProperty('RTL_STATE')) { rtlClearTriggers_(); return; }
  return rtlRun_();
}

function rtlClearTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'removeTableLinksStep') ScriptApp.deleteTrigger(t); });
}

function rtlRun_() {
  var sp = PropertiesService.getScriptProperties(), deadline = Date.now() + RTL_SLICE_MS;
  var st = JSON.parse(sp.getProperty('RTL_STATE') || 'null') || { fi: 0, id: 0, lo: 0, scanned: 0, edited: 0, errors: 0, fams: 0 };
  var multi = tMulti_(), fams = multi ? tFamilies_().filter(function (f) { return f.status !== 'отключена'; }) : [null];
  var admin = String(CONFIG.ADMIN_ID), botId = tBotId_(), sink = String(RTL_SINK_CHAT || admin);       // sink — куда пересылаем; итог всегда приходит админу
  while (st.fi < fams.length) {
    if (Date.now() >= deadline) break;
    try { if (fams[st.fi]) tEnter_(fams[st.fi]); } catch (e) { console.error('RTL семья ' + st.fi + ': ' + e); st.fi++; st.id = 0; continue; }
    var finished = false;
    try { finished = rtlScanFamily_(st, sink, botId, deadline); } catch (e) { console.error('RTL ' + st.fi + ': ' + e); st.errors++; finished = true; }
    if (finished) { st.fi++; st.id = 0; st.fams++; } else break;
  }
  XK_CTX = null;
  rtlClearTriggers_();
  if (st.fi >= fams.length) {
    sp.deleteProperty('RTL_STATE');
    var msg = '🧹 Чистка ссылок на таблицу завершена' + (st.mode === 'last' ? ' (последняя сводка)' : '') + '. Семей: ' + st.fams + ', проверено сообщений: ' + st.scanned + ', исправлено: ' + st.edited + (st.errors ? ', ошибок: ' + st.errors : '') + '.';
    console.log(msg);
    send_(admin, msg);
    return msg;
  }
  sp.setProperty('RTL_STATE', JSON.stringify(st));
  ScriptApp.newTrigger('removeTableLinksStep').timeBased().after(60 * 1000).create();
  console.log('RTL: семья ' + (st.fi + 1) + ' из ' + fams.length + ', номер ' + st.id + ' (исправлено ' + st.edited + '); продолжу автоматически через минуту');
  return 'продолжение';
}

/** @return {boolean} true — семья закончена; false — время вышло, состояние st сохранит продолжение */
function rtlScanFamily_(st, admin, botId, deadline) {
  if (st.mode === 'last') return rtlScanLast_(st, admin, botId, deadline);
  var chat = familyChatId_();
  if (!chat) return true;
  var props = P_(), last = Number(props.getProperty('LAST_MSG_ID') || 0);
  if (!last) return true;
  if (!st.id) {                                                    // первый заход на семью: границы перебора
    var all = props.getProperties(), ids = [];
    Object.keys(all).forEach(function (k) { if (/^DIGEST_\d{8}$/.test(k) && /^\d+$/.test(String(all[k]))) ids.push(Number(all[k])); });
    st.lo = ids.length ? Math.max(1, Math.min.apply(null, ids) - 3) : Math.max(1, last - 400);
    st.id = last + 80;
  }
  while (st.id >= st.lo) {
    if (Date.now() >= deadline) return false;
    var r = rtlProbe_(chat, st.id, admin, botId);
    st.scanned++;
    if (r === 'edited') st.edited++; else if (r === 'error') st.errors++;
    st.id--;
    Utilities.sleep(r === 'miss' ? RTL_MISS_PAUSE_MS : RTL_BOT_PAUSE_MS);
  }
  return true;
}

/** Диапазон номеров, где могла оказаться последняя сводка: между последней записью до её отправки и первой после. */
function rtlLastReportWindow_() {
  var stamp = String(P_().getProperty('LAST_REPORT') || ''), m = stamp.match(/(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2})/);
  if (!m || /НЕ отправлен|ошибка/.test(stamp)) return null;
  var T = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4]), Number(m[5]));
  var rows = readStored_(txSheet_()).filter(function (r) { return /^\d+$/.test(String(r.msgId)) && r.date instanceof Date; });
  var dayOf = function (d) { return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };
  var idsOf = function (list) { return list.map(function (r) { return Number(r.msgId); }); };
  var before = rows.filter(function (r) { return dayOf(r.date) === dayOf(T) && r.date <= T; });
  if (!before.length) before = rows.filter(function (r) { return r.date <= T; });
  if (!before.length) return null;
  var A = Math.max.apply(null, idsOf(before));
  var later = rows.filter(function (r) { return r.date > T && r.date - T < 3 * 86400000; });
  var B = later.length ? Math.min.apply(null, idsOf(later)) : 0;
  var lo = A + 1, hi = lo + 60;
  if (B && B - 1 >= lo + 2 && B - 1 < hi) hi = B - 1;               // следующая запись ограничивает диапазон
  return { lo: lo, hi: hi };
}

/** Режим «последняя сводка»: идём вверх от последней записи до отправки сводки и останавливаемся на первой исправленной. */
function rtlScanLast_(st, admin, botId, deadline) {
  var chat = familyChatId_();
  if (!chat) return true;
  if (!st.id) {
    var win = rtlLastReportWindow_();
    if (!win) return true;
    st.lo = win.lo; st.hi = win.hi; st.id = win.lo;
  }
  while (st.id <= st.hi) {
    if (Date.now() >= deadline) return false;
    var r = rtlProbe_(chat, st.id, admin, botId);
    st.scanned++;
    if (r === 'edited') { st.edited++; return true; }                  // сводка найдена и исправлена
    if (r === 'error') st.errors++;
    st.id++;
    Utilities.sleep(r === 'miss' ? RTL_MISS_PAUSE_MS : RTL_BOT_PAUSE_MS);
  }
  return true;
}

function rtlTg_(method, p) {
  for (var i = 0; i < 4; i++) {
    var r = tg_(method, p);
    if (r && r.ok) return r;
    var wait = r && r.parameters && r.parameters.retry_after;
    if (r && (r.error_code === 429 || wait)) { Utilities.sleep((Number(wait) || 5) * 1000 + 500); continue; }
    return r;
  }
  return { ok: false, description: 'too many retries' };
}

/** @return {'miss'|'other'|'ok'|'edited'|'error'} */
function rtlProbe_(chat, id, admin, botId) {
  var f = rtlTg_('forwardMessage', { chat_id: admin, from_chat_id: chat, message_id: id, disable_notification: true });
  if (!f || !f.ok || !f.result) return 'miss';                      // номера нет, сообщение удалено или его нельзя переслать
  var m = f.result;
  try { rtlTg_('deleteMessage', { chat_id: admin, message_id: m.message_id }); } catch (e) {}
  var from = m.forward_from || (m.forward_origin && m.forward_origin.sender_user) || null;
  if (!from || String(from.id) !== String(botId)) return 'other';   // чужое сообщение не трогаем
  var text = String(m.text || ''), ents = m.entities || [];
  var hasLink = ents.some(function (e) { return e.type === 'text_link' && /docs\.google\.com\/spreadsheets/.test(e.url || ''); }) ||
    /Открыть таблицу|Jadvalni ochish|Open the sheet/.test(text);
  if (!hasLink) return 'ok';
  var title = text.split('\n')[0], body = null, d = title.match(/(\d{2})\.(\d{2})\.(\d{4})/), mo = !d && title.match(/(\d{2})\.(\d{4})/);
  try {
    if (d) body = buildDailyReport_(new Date(Number(d[3]), Number(d[2]) - 1, Number(d[1]), 12));
    else if (mo) body = buildMonthReport_(new Date(Number(mo[2]), Number(mo[1]) - 1, 15));
  } catch (e) { console.error('RTL отчёт: ' + e); }
  if (!body) body = rtlStrip_(text);                                // запасной вариант: убрать строку со ссылкой из прежнего текста
  var r = rtlTg_('editMessageText', { chat_id: chat, message_id: id, text: body, parse_mode: 'HTML', disable_web_page_preview: true });
  if (r && r.ok) return 'edited';
  return /not modified/i.test((r && r.description) || '') ? 'ok' : 'error';
}

/** Прежний текст без последней строки со ссылкой (без форматирования: специальные символы экранируются). */
function rtlStrip_(text) {
  var lines = String(text).split('\n').filter(function (l) { return !/Открыть таблицу|Jadvalni ochish|Open the sheet/.test(l); });
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return lines.join('\n').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
