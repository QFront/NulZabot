/**
 * Нуль Забот — Control.gs
 * Контроль качества данных: дубли (три уровня), «не понял запись», еженедельная сверка с банком,
 * модель денег («один котёл» / «общего счёта нет»).
 */

var FILE_VERSION_CONTROL = '2026-11-03.2';   // должна совпадать с VERSION в Main.gs — иначе /status покажет «файлы разных версий»


// ================================================================ общие помощники

function ctlDay_(d) { return Utilities.formatDate(d, CONFIG.TZ, 'yyyyMMdd'); }
function ctlDM_(d) { return Utilities.formatDate(d, CONFIG.TZ, 'dd.MM'); }
function ctlCat_(r) { return xkNormKey(r.category || ''); }

/** Две записи одного автора с одной суммой в пределах 30 минут (у обеих в дате есть время) — вероятный повтор, даже если сумма меньше DUP_BIG. */
function ctlQuickRepeat_(a, b) {
  if (!(a.date instanceof Date) || !(b.date instanceof Date)) return false;
  var hasTime = function (d) { return d.getHours() || d.getMinutes() || d.getSeconds(); };
  if (!hasTime(a.date) || !hasTime(b.date)) return false;                        // дата без времени — по минутам не судим
  return Math.abs(a.date - b.date) <= 30 * 60000 && Math.max(a.amount, b.amount) >= (CONFIG.DUP_MID || 200000);
}

/** «Краски в салон» и «За краски только» с одной суммой подряд: разное описание, но одна группа и быстрый повтор. */
function ctlSameGroupQuick_(a, b) {
  return !!a.gid && String(a.gid) === String(b.gid) && String(a.gid) !== String(typeof XD_UNLABELED !== 'undefined' ? XD_UNLABELED : '') && ctlQuickRepeat_(a, b);
}
function ctlArchName_() { return CONFIG.USERS[String(CONFIG.ARCHITECT_ID)] || 'архитектор'; }
function ctlFamilyUser_(from) { return from && CONFIG.USERS[String(from.id)]; }
function ctlIsArchitect_(from) { return from && String(from.id) === String(CONFIG.ARCHITECT_ID); }

function ctlFindRow_(stored, msgId, key) {
  for (var i = 0; i < stored.length; i++) if (String(stored[i].msgId) === String(msgId) && stored[i].key === key) return stored[i];
  return null;
}

/** Изменить ячейки строки: flagPrefix/flagValue — часть «Проверить»; note — добавить в «Примечание»; inTotal. */
function ctlUpdateRow_(r, upd) {
  var sh = txSheet_();
  if (upd.flagPrefix !== undefined) sh.getRange(r.row, COL.flag + 1).setValue(xdSetFlag_(r.flag, upd.flagPrefix, upd.flagValue || ''));
  if (upd.note) sh.getRange(r.row, COL.note + 1).setValue([r.note, upd.note].filter(String).join('; '));
  if (upd.inTotal !== undefined) sh.getRange(r.row, COL.inTotal + 1).setValue(upd.inTotal);
}

function ctlRowLink_(row) {
  return 'https://docs.google.com/spreadsheets/d/' + sheetId_() + '/edit#gid=' + txSheet_().getSheetId() + '&range=A' + row;
}

// ================================================================ модель денег

function ctlOnePot_() { return CONFIG.MONEY_MODEL !== 'no_shared'; }

/** В режиме «общего счёта нет» переводы членам семьи — не трата, а перекладывание внутри семьи. */
function ctlInternalTransfer_(r) { return !ctlOnePot_() && r.gid === 'G21'; }

// ================================================================ дубли: уровни 1–2 (сразу после записи)

/**
 * Уровень 1: в одном сообщении одинаковые строки далеко друг от друга → вопрос автору.
 * Уровень 2: тот же день, другое сообщение: разные авторы → вопрос обоим; тот же автор — только от DUP_BIG.
 * Рядом стоящие одинаковые строки вопроса не вызывают (в карточке будут «×2»).
 */
function ctlCheckDuplicates_(chatId, msg, rows) {
  if (!rows || !rows.length) return;
  var stored = readStored_(txSheet_()), asked = 0;
  // уровень 1
  var groups = {};
  rows.forEach(function (r, i) {
    if (r.type === 'Сверка' || r.inTotal === 'нет') return;
    (groups[r.amount + '|' + ctlCat_(r)] = groups[r.amount + '|' + ctlCat_(r)] || []).push(i);
  });
  Object.keys(groups).forEach(function (k) {
    var idx = groups[k];
    if (idx.length < 2 || asked >= 2 || idx[idx.length - 1] - idx[0] < 3) return;
    var a = rows[idx[0]], b = rows[idx[idx.length - 1]];
    ctlAskDuplicate_(chatId, msg.message_id, a, b, 'в одном сообщении',
      L('dup_q_msg', { cat: esc_(a.category), amt: xkFmt(a.amount) }));
    asked++;
  });
  // уровень 2
  rows.forEach(function (r) {
    if (asked >= 2 || r.type === 'Сверка' || r.inTotal === 'нет' || !(r.date instanceof Date)) return;
    var day = ctlDay_(r.date);
    var other = stored.filter(function (o) {
      return String(o.msgId) !== String(r.msgId) && o.type === r.type && o.amount === r.amount && o.date instanceof Date &&
        ctlDay_(o.date) === day && (ctlCat_(o) === ctlCat_(r) || ctlSameGroupQuick_(o, r)) && o.inTotal !== 'нет' && !/не повтор/.test(String(o.note || ''));
    })[0];
    if (!other) return;
    var diffAuthor = other.author && r.author && other.author !== r.author;
    if (!diffAuthor && r.amount < CONFIG.DUP_BIG && !ctlQuickRepeat_(other, r)) return;       // тот же автор: от DUP_BIG или повтор в течение 30 минут
    var newer = ctlFindRow_(stored, r.msgId, r.key) || r;
    var text = diffAuthor
      ? L('dup_q_both', { cat: esc_(r.category), amt: xkFmt(r.amount), a: esc_(other.author), b: esc_(r.author), date: ctlDM_(r.date) })
      : L('dup_q_same', { cat: esc_(r.category), amt: xkFmt(r.amount) });
    ctlAskDuplicate_(chatId, msg.message_id, other, newer, 'в один день', text);
    asked++;
  });
}

function ctlAskDuplicate_(chatId, replyTo, a, b, where, text) {
  var props = P_();
  var id = Date.now().toString(36);
  props.setProperty('DUPQ_' + id, JSON.stringify({ a: { msgId: String(a.msgId), key: a.key }, b: { msgId: String(b.msgId), key: b.key } }));
  var flag = where === 'в одном сообщении' ? 'повтор в сообщении?' : 'возможный повтор: №' + a.msgId + ' от ' + ctlDM_(a.date);
  var stored = readStored_(txSheet_()), rb = ctlFindRow_(stored, b.msgId, b.key);
  if (rb) ctlUpdateRow_(rb, { flagPrefix: where === 'в одном сообщении' ? 'повтор в сообщении?' : 'возможный повтор', flagValue: flag });
  var s = send_(chatId, '🔁 ' + text, replyTo, { inline_keyboard: [[
    { text: L('dup_one'), callback_data: 'd|' + id + '|one' },
    { text: L('dup_two'), callback_data: 'd|' + id + '|two' }]] });
  if (s && s.ok && s.result) props.setProperty('DUPM_' + id, String(s.result.message_id));
}

// ================================================================ дубли: уровень 3 (ночью, только пометки для сверки)

/** Соседние дни и «та же группа и сумма, другое описание» — пометка «возможный повтор», без вопроса. */
function ctlNightlyDupFlags_() {
  var sh = txSheet_(), n = sh.getLastRow() - 1;
  if (n < 1) return 0;
  var v = sh.getRange(2, 1, n, HEADERS.length).getValues(), since = Date.now() - 45 * 86400000;
  var rows = [];
  v.forEach(function (r, i) {
    if (!r[COL.key] || r[COL.type] === 'Сверка' || !(r[COL.date] instanceof Date) || r[COL.date].getTime() < since) return;
    if (r[COL.inTotal] === 'нет' || /не повтор/.test(String(r[COL.note] || ''))) return;
    rows.push({ i: i, date: r[COL.date], day: Math.floor(r[COL.date].getTime() / 86400000), amount: Number(r[COL.amount]) || 0,
      cat: xkNormKey(r[COL.category] || ''), gid: String(r[COL.gid] || ''), author: r[COL.author], msgId: r[COL.msgId], type: r[COL.type] });
  });
  var flags = {};
  for (var x = 0; x < rows.length; x++) for (var y = x + 1; y < rows.length; y++) {
    var a = rows[x], b = rows[y];
    if (a.amount !== b.amount || a.type !== b.type || String(a.msgId) === String(b.msgId)) continue;
    var dd = Math.abs(a.day - b.day), diffAuthor = a.author && b.author && a.author !== b.author;
    var hit = (diffAuthor && dd <= 1 && a.cat === b.cat) ||
      (diffAuthor && dd === 0 && a.gid && a.gid === b.gid && a.cat !== b.cat) ||
      (!diffAuthor && dd === 0 && a.cat === b.cat && a.amount >= CONFIG.DUP_BIG);
    if (!hit) continue;
    var later = a.date > b.date ? a : b, earlier = later === a ? b : a;
    flags[later.i] = 'возможный повтор: №' + earlier.msgId + ' от ' + ctlDM_(earlier.date);
  }
  var col = sh.getRange(2, COL.flag + 1, n, 1), fv = col.getValues(), cnt = 0;
  fv.forEach(function (f, i) {
    var next = xdSetFlag_(f[0], 'возможный повтор', flags[i] || '');
    if (next !== f[0]) f[0] = next;
    if (flags[i]) cnt++;
  });
  col.setValues(fv);
  return cnt;
}

// ================================================================ «не понял запись»

/** Строка похожа на трату (знакомое слово), но суммы нет → подсказка. Не трогаем болтовню, планы и вопросы. */
function ctlUnclearLine_(text) {
  if (!xdReady_()) return null;
  var lines = String(text || '').split(/\r?\n/);
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].trim();
    if (!line || line.split(/\s+/).length > 5 || /\?\s*$/.test(line) || line.charAt(0) === '/') continue;
    var a = xkAnalyzeLine(line);
    if (a.kind !== 'line' || a.amount !== null || a.plan || a.stopped || a.range) continue;
    var c = xdClassify(line, 'трата', '', xdComp_());
    if (c.gid !== XD_UNLABELED && c.gid !== XD_MIXED) return { line: line, word: (c.rules[0] && c.rules[0].word) || line.split(/\s+/)[0] };
  }
  return null;
}

function ctlNotUnderstood_(chatId, msg, text) {
  var u = ctlUnclearLine_(text);
  if (!u) { if (/\d/.test(text)) tLogUnknown_(text, 'есть число, но ничего не записано'); return false; }
  tLogUnknown_(text, 'знакомое слово без суммы');
  var s = send_(chatId, L('no_sum', { text: esc_(u.line.slice(0, 60)), word: esc_(u.word) }), msg.message_id);
  if (s && s.ok && s.result) {
    var props = P_();
    props.setProperty('HINT_' + msg.message_id, String(s.result.message_id));
    if (msg.from) props.setProperty('HINTU_' + msg.from.id, String(s.result.message_id));
  }
  return true;
}

/** Запись удалась (правкой или новым сообщением) — подсказку убираем. */
function ctlClearHints_(chatId, msg) {
  var props = P_();
  ['HINT_' + msg.message_id, msg.from ? 'HINTU_' + msg.from.id : ''].forEach(function (k) {
    if (!k) return;
    var id = props.getProperty(k);
    if (id) { tg_('deleteMessage', { chat_id: chatId, message_id: Number(id) }); props.deleteProperty(k); }
  });
}

// ================================================================ еженедельная сверка с банком

/** Вызывается каждый вечер: в день сверки (по умолчанию воскресенье) или по флагу «после зарплаты / напомнить завтра». */
function ctlWeeklyReconcileCheck_() {
  if (!ctlOnePot_()) return;
  var props = P_(), today = ctlDay_(new Date());
  var due = props.getProperty('RECON_DUE');
  var isDay = new Date().getDay() === CONFIG.RECON_WEEKDAY;
  if (!isDay && !(due && due <= today)) return;
  var exp = xkExpectedBalance(readStored_(txSheet_()), { onePot: true });
  if (!due && exp && Date.now() - exp.checkpoint.date.getTime() < 6 * 86400000) return;   // на этой неделе уже сверялись
  props.deleteProperty('RECON_DUE');
  ctlReconPrompt_();
}

/** После крупного поступления зарплаты — сверка следующим вечером. */
function ctlAfterIncome_(rows) {
  if (!ctlOnePot_()) return;
  if ((rows || []).some(function (r) { return r.type === 'Доход' && (r.gid === 'I01' || r.gid === 'I03') && r.amount >= 1000000; })) {
    var t = new Date(Date.now() + 86400000);
    P_().setProperty('RECON_DUE', ctlDay_(t));
  }
}

/** Сверка — в том чате, где ведётся учёт: семейная — в группе, личная — в личке. */
function ctlReconPrompt_() {
  var chat = familyChatId_(), exp = xkExpectedBalance(readStored_(txSheet_()), { onePot: true });
  if (!chat) return;
  if (!exp) { send_(chat, L('rc_first_prompt')); return; }
  send_(chat, L('rc_prompt', { sum: money_(exp.expected), date: ctlDM_(exp.checkpoint.date), inc: xkFmt(exp.income), spent: xkFmt(exp.spent), ops: exp.ops }), null, { inline_keyboard: [[
    { text: L('rc_btn_ok'), callback_data: 'r|ok' }, { text: L('rc_btn_enter'), callback_data: 'r|enter' }],
    [{ text: L('rc_btn_later'), callback_data: 'r|later' }]] });
}

function ctlRecordCheckpoint_(amount, author, original, flag) {
  var row = { date: new Date(), type: 'Сверка', amount: amount, category: 'Остаток депозита', author: author, contour: 'Депозит',
    msgId: 'R' + Date.now().toString(36), original: original, key: 'S|' + Date.now(), flag: flag || '' };
  var sh = txSheet_();
  sh.getRange(sh.getLastRow() + 1, 1, 1, HEADERS.length).setValues([rowToValues_(row)]);
}

/** Сравнить фактический остаток из банка с записями. Мелкое расхождение — принимаем, крупное — разбор причин. */
function ctlReconcileWith_(actual) {
  var stored = readStored_(txSheet_()), exp = xkExpectedBalance(stored, { onePot: true }), chat = familyChatId_();
  if (!exp) { ctlRecordCheckpoint_(actual, ctlArchName_(), 'первая сверка', ''); send_(chat, L('rc_first_saved', { sum: money_(actual) })); return; }
  var diff = actual - exp.expected, tol = Math.max(CONFIG.RECON_TOLERANCE_ABS, Math.abs(exp.expected) * CONFIG.RECON_TOLERANCE_PCT / 100);
  hlRecon_(exp.expected, actual, diff, tol);
  if (Math.abs(diff) <= tol) {
    ctlRecordCheckpoint_(actual, ctlArchName_(), 'сверка с банком', diff ? 'расхождение ' + (diff > 0 ? '+' : '−') + xkFmt(Math.abs(diff)) + ' (принято как мелкое)' : '');
    send_(chat, L('rc_matched', { note: diff ? L('rc_matched_note', { diff: xkFmt(Math.abs(diff)) }) : '', sum: money_(actual) }));
    return;
  }
  P_().setProperty('RECON_PENDING', String(actual));
  var h = ctlReconHints_(stored, exp, diff);
  send_(chat, h.text, null, { inline_keyboard: h.kb });
}

/** Подсказки, где искать расхождение — только по записям после прошлой сверки. Ссылок на таблицу нет: семья её не видит. */
function ctlReconHints_(stored, exp, diff) {
  var cp = exp.checkpoint, after = stored.filter(function (r) { return r.type !== 'Сверка' && r.date instanceof Date && r.date > cp.date && r.inTotal !== 'нет'; });
  var lessInBank = diff < 0, kb = [], blocks = {};
  var days = {}; after.forEach(function (r) { days[ctlDay_(r.date)] = true; });
  var empty = [];
  for (var t = new Date(cp.date.getTime() + 86400000); t < new Date(); t = new Date(t.getTime() + 86400000)) {
    if (!days[ctlDay_(t)] && empty.length < 5) empty.push(ctlDM_(t) + ', ' + wd_(t));
  }
  blocks.empty = empty.length ? L('rc_b_empty') + '\n' + empty.map(function (d) { return '• ' + d; }).join('\n') : '';
  var dbl = after.filter(function (r) { return /двойной счёт|повтор/.test(String(r.flag || '')); }).slice(0, 4);
  blocks.dbl = dbl.length ? L('rc_b_dbl') + '\n' + dbl.map(function (r) {
    kb.push([{ text: L('rc_skip', { name: String(r.category).slice(0, 18), sum: xkFmt(r.amount) }), callback_data: 'r|x|' + r.row }]);
    return '• ' + ctlDM_(r.date) + ' — ' + esc_(r.category) + ' ' + xkFmt(r.amount) + ' <i>(' + L('rc_dbl_flag') + ')</i>';
  }).join('\n') : '';
  var sus = after.filter(function (r) {
    return (r.type === 'Доход' && (r.gid === 'I01' || r.gid === 'I03') && r.amount < 1000000) || (r.gid === 'G12' && r.amount < 100000);
  }).slice(0, 3);
  blocks.sus = sus.length ? L('rc_b_sus') + '\n' + sus.map(function (r) {
    return '• ' + ctlDM_(r.date) + ' — ' + L('rc_sus_line', { orig: esc_(String(r.original).slice(0, 30)), sum: xkFmt(r.amount) });
  }).join('\n') : '';
  var top = after.filter(function (r) { return r.type !== 'Доход'; }).sort(function (a, b) { return b.amount - a.amount; }).slice(0, 3);
  blocks.top = top.length ? L('rc_b_top') + '\n' + top.map(function (r) { return '• ' + ctlDM_(r.date) + ' — ' + esc_(r.category) + ' ' + xkFmt(r.amount); }).join('\n') : '';
  var order = lessInBank ? ['empty', 'sus', 'dbl', 'top'] : ['dbl', 'sus', 'empty', 'top'];
  var text = [L('rc_hint_head', { sum: money_(Math.abs(diff)), word: L(lessInBank ? 'rc_less' : 'rc_more') }),
    L('rc_hint_sub', { cause: L(lessInBank ? 'rc_cause_less' : 'rc_cause_more'), date: ctlDM_(cp.date) })]
    .concat(order.map(function (k) { return blocks[k]; }).filter(String)).join('\n\n');
  var pending = P_().getProperty('RECON_PENDING');
  kb.push([{ text: L('rc_accept'), callback_data: 'r|accept|' + pending }]);
  return { text: text, kb: kb };
}

/** Кнопки дублей и сверки. */
function ctlCallback_(cq) {
  var data = String(cq.data || ''), p = data.split('|'), from = cq.from || {};
  var answer = function (t) { tg_('answerCallbackQuery', { callback_query_id: cq.id, text: t || '' }); };
  var chatId = cq.message ? String(cq.message.chat.id) : '', mid = cq.message ? cq.message.message_id : null;
  if (!ctlFamilyUser_(from)) { answer(L('dup_not_family')); return 'callback: чужой'; }
  var props = P_();
  if (p[0] === 'd') {
    var q = props.getProperty('DUPQ_' + p[1]);
    if (!q) { answer(L('dup_resolved')); if (mid) tg_('deleteMessage', { chat_id: chatId, message_id: mid }); return 'дубль: устарел'; }
    q = JSON.parse(q);
    var stored = readStored_(txSheet_()), a = ctlFindRow_(stored, q.a.msgId, q.a.key), b = ctlFindRow_(stored, q.b.msgId, q.b.key), now = new Date();
    if (p[2] === 'one' && b) {
      ctlUpdateRow_(b, { inTotal: 'нет', flagPrefix: 'возможный повтор', flagValue: '', note: 'повтор (убран)' });
      if (/повтор в сообщении/.test(String(b.flag))) ctlUpdateRow_(ctlFindRow_(readStored_(txSheet_()), q.b.msgId, q.b.key), { flagPrefix: 'повтор в сообщении?', flagValue: '' });
      writeLog_([logRow_(now, 'Повтор убран', b, ctlFamilyUser_(from), xkDescribeRow(b))]);
      try { updateDigests_(familyChatId_(), [b.date], null); } catch (e) {}
      answer(L('dup_removed'));
    } else {
      [a, b].forEach(function (r) { if (r) ctlUpdateRow_(r, { note: 'не повтор', flagPrefix: 'возможный повтор', flagValue: '' }); });
      if (b) ctlUpdateRow_(ctlFindRow_(readStored_(txSheet_()), q.b.msgId, q.b.key), { flagPrefix: 'повтор в сообщении?', flagValue: '' });
      answer(L('dup_kept'));
    }
    props.deleteProperty('DUPQ_' + p[1]); props.deleteProperty('DUPM_' + p[1]);
    if (mid) tg_('deleteMessage', { chat_id: chatId, message_id: mid });
    return 'дубль: ' + p[2];
  }
  if (p[0] === 'r') {
    if (!ctlIsArchitect_(from)) { answer(L('rc_not_arch')); return 'сверка: не казначей'; }
    var edit = function (t, kb) { tg_('editMessageText', { chat_id: chatId, message_id: mid, text: t, parse_mode: 'HTML', reply_markup: kb ? { inline_keyboard: kb } : undefined }); };
    if (p[1] === 'ok') {
      var exp = xkExpectedBalance(readStored_(txSheet_()), { onePot: true });
      if (exp) ctlRecordCheckpoint_(exp.expected, ctlArchName_(), 'сверка: совпадает', '');
      answer('✅'); edit(L('rc_ok_saved', { sum: money_(exp ? exp.expected : 0) })); return 'сверка: совпадает';
    }
    if (p[1] === 'enter') { answer(); edit(L('rc_enter_hint')); return 'сверка: жду команду'; }
    if (p[1] === 'later') { props.setProperty('RECON_DUE', ctlDay_(new Date(Date.now() + 86400000))); answer(L('rc_later_toast')); edit(L('rc_later_text')); return 'сверка: завтра'; }
    if (p[1] === 'accept') {
      var actual = Number(p[2]), exp2 = xkExpectedBalance(readStored_(txSheet_()), { onePot: true }), d = exp2 ? actual - exp2.expected : 0;
      ctlRecordCheckpoint_(actual, ctlArchName_(), 'сверка с банком: принята банковская цифра', d ? 'расхождение ' + (d > 0 ? '+' : '−') + xkFmt(Math.abs(d)) + ' (по таблице было ' + xkFmt(exp2.expected) + ')' : '');
      writeLog_([[new Date(), 'Расхождение при сверке', '', ctlArchName_(), new Date(), 'Сверка', actual, 'Остаток депозита', 'по таблице было ' + (exp2 ? xkFmt(exp2.expected) : '—'), '', '']]);
      props.deleteProperty('RECON_PENDING');
      answer('✅'); edit(L('rc_accept_done', { sum: money_(actual) })); return 'сверка: принята';
    }
    if (p[1] === 'x') {
      var rowN = Number(p[2]), r = readStored_(txSheet_()).filter(function (x) { return x.row === rowN; })[0];
      if (r) { ctlUpdateRow_(r, { inTotal: 'нет', note: 'исключено при сверке' }); writeLog_([logRow_(new Date(), 'Исключено при сверке', r, ctlArchName_(), xkDescribeRow(r))]); }
      var pend = Number(props.getProperty('RECON_PENDING') || 0), st2 = readStored_(txSheet_()), e3 = xkExpectedBalance(st2, { onePot: true });
      var d3 = pend - e3.expected, tol = Math.max(CONFIG.RECON_TOLERANCE_ABS, Math.abs(e3.expected) * CONFIG.RECON_TOLERANCE_PCT / 100);
      if (Math.abs(d3) <= tol) {
        ctlRecordCheckpoint_(pend, ctlArchName_(), 'сверка с банком после исправлений', d3 ? 'расхождение ' + xkFmt(Math.abs(d3)) + ' (мелкое)' : '');
        props.deleteProperty('RECON_PENDING');
        answer('✅'); edit(L('rc_fixed', { sum: money_(pend) })); return 'сверка: сошлось после исправления';
      }
      var h = ctlReconHints_(st2, e3, d3); answer(L('rc_excl_toast')); edit(h.text, h.kb); return 'сверка: исключено';
    }
  }
  answer(); return 'callback';
}

