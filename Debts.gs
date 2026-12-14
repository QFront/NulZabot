// ============================================================================
// Debts.gs — должники и долги: «долг Амир 500000 до 16.10», «Амир вернул 200000», «/долги»
// ============================================================================
// Долги живут в листе «Долги» таблицы семьи. С 15.11.2026 (DEBT_CASHFLOW) деньги по долгу видны и в учёте:
//   дали в долг — трата «долг Имя», вернули нам — приход «возврат долга Имя»;
//   взяли в долг — приход «долг Имя», вернули мы — трата «погашение долга Имя».
// Это обычные строки того же сообщения (идут в общий разбор), поэтому «отмена» и правка работают как у трат.
// Возврат даёт приход/трату только по долгам, записанным с этой схемой (Комментарий = DEBT_CASH_NOTE), — иначе деньги посчитались бы дважды.
// Прощённый или списанный долг деньги не двигает — строки нет.
// Кто: 'нам' — должник должен нам; 'мы' — мы должны.
// Запись создаёт долг только при явных словах («долг», «должен», «в долг», «qarz», «owes»); «Амир вернул 200000» работает,
// только если у Амира есть открытый долг, иначе это обычная запись прихода.

var DEBT_HEADERS = ['№', 'Создан', 'Кто', 'Имя', 'Сумма', 'Остаток', 'Срок', 'Статус', 'Комментарий', 'Автор', 'Сообщение', 'Закрыт', 'Напомнено', 'Валюта', 'Сумма в валюте', 'Остаток в валюте'];
var DEBT_STOP_ = ['долг', 'долги', 'долга', 'долгу', 'должен', 'должна', 'должны', 'должник', 'должники', 'задолжник', 'задолжал', 'задолжала', 'задолжали', 'задолженность',
  'в', 'на', 'до', 'от', 'у', 'с', 'к', 'по', 'за', 'мне', 'мы', 'я', 'нам', 'вам', 'он', 'она', 'они', 'дал', 'дала', 'дали', 'одолжил', 'одолжила', 'одолжили',
  'занял', 'заняла', 'заняли', 'взял', 'взяла', 'взяли', 'вернул', 'вернула', 'вернули', 'отдал', 'отдала', 'отдали', 'погасил', 'погасила', 'погасили',
  'принес', 'принесла', 'принесли', 'оплатил', 'оплатила', 'оплатили', 'закрыл', 'закрыла', 'закрыли', 'внес', 'внесла', 'внесли', 'скинул', 'скинула', 'скинули',
  'перевел', 'перевела', 'перевели', 'списать', 'списал', 'списала', 'простила', 'простил', 'закрыт', 'погашен', 'полностью', 'весь', 'всю', 'часть', 'частично',
  'сум', 'сумов', 'сумма', 'сумму', 'тысяч', 'тыс', 'млн', 'руб', 'счет', 'возврат', 'возврата', 'деньги', 'денег', 'ничего', 'не', 'срок', 'вернет', 'отдаст',
  'вернуть', 'и', 'а', 'также', 'еще', 'уже', 'сегодня', 'завтра', 'послезавтра', 'конца', 'месяца', 'недели', 'года', 'через', 'неделю', 'месяц', 'дней', 'дня', 'день',
  'qarz', 'qarzdor', 'qarzi', 'qarzni', 'berdim', 'oldim', 'qaytardi', 'qaytarish', 'tolad', 'toladi', 'som', 'sum', 'gacha', 'yopildi', 'owes', 'owe', 'lent', 'paid', 'back',
  'borrowed', 'from', 'to', 'the', 'i', 'and', 'repaid', 'returned', 'debt', 'debts', 'by', 'in', 'days', 'week', 'month',
  'qarzim', 'qarzman', 'write', 'off', 'forgave', 'forgive', 'cancel', 'closed', 'cleared'];

var DEBT_CASHFLOW = true;               // false — долги снова вне трат и приходов (как до 15.11.2026)
var DEBT_CASH_NOTE = 'в учёте';         // метка долга, выдача которого уже попала в траты/приход
var DEBT_CASH_ = [];                    // строки трат/прихода, которые долги этого сообщения добавляют в общий разбор
var DEBT_CASH_T = {
  lent: { ru: 'долг {name} {sum}', uz: 'qarz {name} {sum}', en: 'lent {name} {sum}' },
  borrowed: { ru: '+{sum} долг {name}', uz: '+{sum} qarz {name}', en: '+{sum} loan {name}' },
  back_in: { ru: '+{sum} возврат долга {name}', uz: '+{sum} qarz qaytdi {name}', en: '+{sum} loan repaid {name}' },
  back_out: { ru: 'погашение долга {name} {sum}', uz: 'qarz toʻlovi {name} {sum}', en: 'loan repayment {name} {sum}' }   // без «возврат»: разбор считает его приходом
};
/** Строка траты/прихода по долгу. Сумма — полным числом (≥ 1000), чтобы разбор не умножил её на тысячу. */
function debtCashLine_(kind, name, sum) {
  if (!DEBT_CASHFLOW || !(sum > 0)) return;
  var row = DEBT_CASH_T[kind], s = row[fLang_()] || row.ru;
  DEBT_CASH_.push(s.split('{name}').join(String(name).replace(/[\d@]/g, '')).split('{sum}').join(String(Math.round(sum))));
}

// ---------------------------------------------------------------- разбор (чистые функции, без таблицы)

function debtNorm_(s) { return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[ʻʼ’`‘']/g, ''); }

/** Ключ имени без падежных окончаний: Амир / Амира / Амиру / Амиром → «амир»; Amirga / Amirdan → «amir». */
function debtNameKey_(name) {
  var k = debtNorm_(name).replace(/[^a-zа-я]/g, '');
  var uz = ['ning', 'dan', 'ga'], ru = ['ом', 'ем', 'ой', 'ей', 'ам', 'ям', 'ах', 'ях', 'а', 'я', 'у', 'ю', 'е', 'ы', 'и', 'о', 'a'];
  [uz, ru].forEach(function (ends) {                         // сначала узбекский падеж («Malikaga»), потом русское окончание («Малике»)
    for (var i = 0; i < ends.length; i++) { var e = ends[i]; if (k.length - e.length >= 3 && k.slice(-e.length) === e) { k = k.slice(0, -e.length); break; } }
  });
  return k;
}
function debtSameName_(a, b) {
  if (String(a).charAt(0) === '@' || String(b).charAt(0) === '@') return String(a).toLowerCase() === String(b).toLowerCase();   // юзернейм — только точное совпадение
  var x = debtNameKey_(a), y = debtNameKey_(b);
  return !!x && !!y && (x === y || (Math.min(x.length, y.length) >= 4 && (x.indexOf(y) === 0 || y.indexOf(x) === 0)));
}
function debtCap_(w) { return w ? w.charAt(0).toUpperCase() + w.slice(1) : w; }

/** Срок из текста: «до 16.10», «до 16 октября», «до пятницы», «до завтра», «через неделю», «на 2 недели», «16.10 gacha». */
function debtParseDue_(s, base) {
  var rest = s, due = null, m;
  var today = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  var mk = function (y, mo, d) { var dt = new Date(y, mo, d); return (dt.getMonth() === mo && dt.getDate() === d) ? dt : null; };
  var yearFor = function (mo, d) {                       // год не назван: ближайшая будущая дата; недавно прошедшая (до 60 дней) — этот год (просрочено)
    var dt = mk(today.getFullYear(), mo, d); if (!dt) return null;
    if (dt >= today || (today - dt) / 86400000 <= 60) return dt;
    return mk(today.getFullYear() + 1, mo, d);
  };
  var add = function (n) { return new Date(today.getFullYear(), today.getMonth(), today.getDate() + n); };
  var MONTHS = { 'января': 0, 'февраля': 1, 'марта': 2, 'апреля': 3, 'мая': 4, 'июня': 5, 'июля': 6, 'августа': 7, 'сентября': 8, 'октября': 9, 'ноября': 10, 'декабря': 11,
    'yanvar': 0, 'fevral': 1, 'mart': 2, 'aprel': 3, 'may': 4, 'iyun': 5, 'iyul': 6, 'avgust': 7, 'sentabr': 8, 'oktabr': 9, 'noyabr': 10, 'dekabr': 11 };
  var WD = { 'понедельника': 1, 'вторника': 2, 'среды': 3, 'четверга': 4, 'пятницы': 5, 'субботы': 6, 'воскресенья': 0, 'понедельник': 1, 'вторник': 2, 'среду': 3, 'четверг': 4, 'пятницу': 5, 'субботу': 6, 'воскресенье': 0 };
  var NUMW = { 'неделю': 7, 'две недели': 14, 'месяц': 30, 'полмесяца': 15, 'пару дней': 2, 'пару недель': 14 };
  var take = function (re) { m = rest.match(re); if (m) rest = rest.replace(re, ' '); return m; };
  // 1) дата числами: «до 16.10», «16.10.2026», «16/10 gacha»
  var re1 = /(?:^|[^\d.,])(?:(?:до|к|срок|по|вернет|отдаст|by)\s*)?(\d{1,2})[./](\d{1,2})(?:[./](\d{4}|\d{2}))?(?![\d]|\s*(?:млн|млрд|тыс|к(?![а-я])|k(?![a-z])))(?:\s*(?:gacha|гача))?/;
  m = rest.match(re1);
  if (m) {
    var d = parseInt(m[1], 10), mo = parseInt(m[2], 10) - 1, y = m[3] ? parseInt(m[3], 10) : 0;
    if (y && y < 100) y += 2000;
    var dt = (d >= 1 && d <= 31 && mo >= 0 && mo <= 11) ? (y ? mk(y, mo, d) : yearFor(mo, d)) : null;
    if (dt) { due = dt; rest = rest.replace(m[0], m[0].charAt(0).match(/[\d]/) ? ' ' : m[0].charAt(0) + ' '); return { due: due, rest: rest }; }
  }
  // 2) «до 16 октября», «16 oktabr gacha»
  var re2 = /(?:^|\s)(?:до\s+|к\s+)?(\d{1,2})\s*(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря|yanvar|fevral|mart|aprel|may|iyun|iyul|avgust|sentabr|oktabr|noyabr|dekabr)(?:\s+(\d{4}))?(?:\s*gacha)?/;
  if (take(re2)) {
    var mo2 = MONTHS[m[2]], d2 = parseInt(m[1], 10);
    due = m[3] ? mk(parseInt(m[3], 10), mo2, d2) : yearFor(mo2, d2);
    if (due) return { due: due, rest: rest };
  }
  // 3) день недели
  if (take(/(?:^|\s)(?:до|к)\s+(понедельника|вторника|среды|четверга|пятницы|субботы|воскресенья|понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье)(?![а-я])/)) {
    var wd = WD[m[1]], diff = (wd - today.getDay() + 7) % 7 || 7; due = add(diff); return { due: due, rest: rest };
  }
  // 4) завтра, послезавтра, сегодня
  if (take(/(?:^|\s)до\s+(послезавтра|завтра|сегодня|вечера)(?![а-я])/)) { due = add(m[1] === 'послезавтра' ? 2 : (m[1] === 'завтра' ? 1 : 0)); return { due: due, rest: rest }; }
  // 5) конец месяца, недели, года
  if (take(/(?:^|\s)до\s+конца\s+(месяца|недели|года)(?![а-я])/)) {
    if (m[1] === 'месяца') due = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    else if (m[1] === 'года') due = new Date(today.getFullYear(), 11, 31);
    else due = add((7 - today.getDay()) % 7);
    return { due: due, rest: rest };
  }
  // 6) через N дней/недель/месяцев, на неделю/месяц
  if (take(/(?:^|\s)(?:через|на)\s+(\d{1,3})\s*(дн[а-я]*|недел[а-я]*|месяц[а-я]*|day[a-z]*|week[a-z]*|month[a-z]*)(?![а-я])/)) {
    var n = parseInt(m[1], 10), u = m[2].charAt(0);
    due = add(u === 'н' || u === 'w' ? n * 7 : (u === 'м' || u === 'm' ? n * 30 : n)); return { due: due, rest: rest };
  }
  if (take(/(?:^|\s)(?:через|на)\s+(неделю|две недели|месяц|полмесяца|пару дней|пару недель)(?![а-я])/)) { due = add(NUMW[m[1]]); return { due: due, rest: rest }; }
  return { due: null, rest: rest };
}

/** Одна строка → {op: add|pay|close|list, dir: нам|мы, name, amount, due, dative, needsDebt} или null. */
function debtParse_(line, base, replyUser) {
  var raw = String(line || '').trim();
  if (!raw || raw.length > 240) return null;
  var hm = raw.match(/(^|[^\w])@([a-zA-Z][a-zA-Z0-9_]{3,31})(?![\w@])/), handle = hm ? hm[2].toLowerCase() : '';   // «@amir» — ключ должника вместо имени
  if (hm) raw = raw.replace(hm[0], hm[1] + 'x');                                      // токен вместо хэндла: «@amir должен» не должно стать «я должен»
  base = base || new Date();
  var low = debtNorm_(raw);
  if (/^\/?(долги|должники|dolgi|qarzlar|qarz|qarzdorlar|debts|debtors|кто должен|список долгов)[?!. ]*$/.test(low)) return { op: 'list' };
  var hasDebt = /(^|[^а-яa-z])(долг[а-я]*|должен|должна|должны|должник[а-я]*|задолж[а-я]*|одолжил[а-я]*|занял[а-я]*|qarz[a-z]*|owes?|lent|debts?|borrow[a-z]*)(?![а-яa-z])/.test(low);
  if (/(кредит|ипотек|рассрочк|займ|лизинг|банк|налог)/.test(low)) return null;                 // кредиты и налоги — не долги людей
  var payVerb = /(^|[^а-я])(вернул[а-я]*|отдал[а-я]*|погасил[а-я]*|принес[а-я]*|оплатил[а-я]*|закрыл[а-я]*|внес[а-я]*|скинул[а-я]*|перевел[а-я]*)(?![а-я])/.test(low) ||
    /(qaytardi|toladi|tolab|paid back|repaid|returned)/.test(low) || /(возврат\s+долга|в\s+счет\s+долга)/.test(low);
  var closeRe = /(списать|списал[аи]?|простил[аи]?|аннулир[а-я]*|ничего не должен|ничего не должна|не должен больше|(^|[^а-я])(закрыт[а-я]*|погашен[а-я]*)(?![а-я])|qarz yopildi|qarzi yopildi|write off|forgave|forgive|cancel debt|debt (closed|cleared|paid))/;
  var isClose = closeRe.test(low) && (hasDebt || /ничего не должен|ничего не должна/.test(low));
  var isPay = !isClose && payVerb && !/(в долг|qarz berdim|qarz oldim|lent)/.test(low);
  if (!hasDebt && !isPay && !isClose) return null;
  // убираем срок, потом сумму
  var dueR = debtParseDue_(low, base), s = dueR.rest;
  var amount = null, conv = xkNormalizeNumbers(xkLiveNumbers(s));
  if (!isClose) { var fa = xkFirstAmount(conv); amount = fa && fa.amount ? fa.amount : null; }
  // имя: оставшиеся слова без служебных
  var words = conv.replace(/\d[\d.,\s]*(?:\s*(?:тыс[а-я]*|к(?![а-я])|k(?![a-z])|млн|mln|млрд))?/g, ' ').split(/[^a-zа-я]+/).filter(function (w) { return w.length >= 2 && DEBT_STOP_.indexOf(w) < 0; });
  var nameParts = handle ? [] : words.slice(0, 2);
  if (!handle && !nameParts.length && replyUser) handle = replyUser;                // «дал 50к в долг» ответом на сообщение должника
  // узбекские окончания имён: «Amirga qarz berdim», «Amirdan qarz oldim»
  var name = nameParts.join(' ');
  if (!name && !handle) return null;
  // направление
  var out = /(^|[^а-я])(я|мы)\s+(должен|должна|должны|задолжал[аи]?)|^\s*(должен|должна|должны|задолжал[аи]?)\s+(?!мне|нам)|(взял[аи]?|занял[аи]?|одолжил[аи]?)\s+(в долг\s+)?(у|от)\s|(qarz oldim|qarzdorman)|(^|\s)qarzim(\s|$)|(^|\s)(i owe|borrowed from)\s/.test(low) || /[a-z]+dan\s+qarz\s+oldim|qarz\s+oldim\s+[a-z]+dan/.test(low);
  var payOut = false;
  if (isPay || isClose) {
    payOut = /(^|[^а-я])(я|мы)\s+(вернул[аи]?|отдал[аи]?|погасил[аи]?)/.test(low) || /(вернул[аи]?|отдал[аи]?|погасил[аи]?|вернули|отдали)\s+(долг\s+)?[а-я]+(у|ю|е|ам)(\s|$)/.test(low) && !/(^|\s)мне(\s|$)/.test(low);
  }
  var dative = !handle && /(у|ю|е|ам|ям)$/.test(nameParts[nameParts.length - 1]) || /(ga|ka|qa)$/.test(nameParts[nameParts.length - 1]);
  var res = { op: isClose ? 'close' : (isPay ? 'pay' : 'add'), dir: (out || payOut) ? 'мы' : 'нам', name: handle ? '@' + handle : nameParts.map(debtCap_).join(' '), amount: amount, due: dueR.due, dative: false, needsDebt: !hasDebt };
  if (res.op === 'add') {
    if (!amount) return null;
    var lentTo = /(дал[аи]?|одолжил[аи]?|одолжила|qarz berdim|lent)\s+(в долг\s+)?/.test(low) || /в долг\s+[а-я]/.test(low);
    var sameSide = /(^|\s)должен\s+(мне|нам)/.test(low);
    res.lent = lentTo;
    res.dative = !out && !lentTo && !sameSide && dative && /(^|\s)долг\s/.test(low) && !/(должен|должна|должны|задолжал|задолжник|owes)/.test(low);   // «долг Амиру 500» — неясно, кто кому
  }
  return res;
}

// ---------------------------------------------------------------- хранение (лист «Долги»)

var DEBT_COLS_OK_ = {};
function debtSheet_(noCreate) {
  var ss = xdSS_(), sh = ss.getSheetByName('Долги');
  if (!sh && noCreate) return null;                          // чтение не создаёт лист: он появляется с первым записанным долгом
  if (!sh) { sh = ss.insertSheet('Долги'); sh.getRange(1, 1, 1, DEBT_HEADERS.length).setValues([DEBT_HEADERS]); try { sh.setFrozenRows(1); } catch (e) {} }
  else if (!DEBT_COLS_OK_[ss.getId()]) {                      // старые листы: дописываем заголовки валюты (N–P)
    DEBT_COLS_OK_[ss.getId()] = 1;
    try {
      if (sh.getMaxColumns() < DEBT_HEADERS.length) sh.insertColumnsAfter(sh.getMaxColumns(), DEBT_HEADERS.length - sh.getMaxColumns());
      if (!sh.getRange(1, 14).getValue()) sh.getRange(1, 14, 1, 3).setValues([DEBT_HEADERS.slice(13)]);
    } catch (e) { console.error('debtSheet_ cols: ' + e); }
  }
  return sh;
}

function debtRows_() {
  var sh = debtSheet_(true), out = [];
  if (!sh) return out;
  var n = sh.getLastRow() - 1;
  if (n < 1) return out;
  sh.getRange(2, 1, n, DEBT_HEADERS.length).getValues().forEach(function (r, i) {
    if (!r[0] && !r[3]) return;
    var cur = String(r[13] || ''), curSum = Number(r[14]) || 0, curLeft = Number(r[15]) || 0, left = Number(r[5]) || 0, rate = 0;
    if (cur) {                                                // долг в валюте: остаток в сумах — по сегодняшнему курсу ЦБ
      var fr = null; try { fr = curLeft > 0 && typeof fxRate_ === 'function' ? fxRate_(cur, new Date()) : null; } catch (e) {}
      rate = fr && fr.rate ? fr.rate : (curLeft > 0 ? left / curLeft : 0);
      left = curLeft > 0 ? Math.round(curLeft * rate) : 0;
    }
    out.push({ row: i + 2, id: Number(r[0]) || 0, created: r[1], dir: String(r[2]), name: String(r[3]), sum: Number(r[4]) || 0, left: left,
      due: r[6] instanceof Date ? r[6] : null, status: String(r[7]), note: String(r[8] || ''), author: String(r[9] || ''), msg: String(r[10] || ''), closed: r[11], reminded: r[12] instanceof Date ? r[12] : null,
      cur: cur, curSum: curSum, curLeft: curLeft, rate: rate });
  });
  return out;
}

function debtSave_(sh, d) {
  sh.getRange(d.row, 1, 1, DEBT_HEADERS.length).setValues([[d.id, d.created, d.dir, d.name, d.sum, d.left, d.due || '', d.status, d.note || '', d.author || '', d.msg || '', d.closed || '', d.reminded || '', d.cur || '', d.cur ? d.curSum : '', d.cur ? d.curLeft : '']]);
}

function debtNow_() { return new Date(); }
function debtCurStr_(cur, n) { return xkFmt(Math.round(n * 100) / 100) + ' ' + cur; }
/** Сумма долга для ответа: для долга в валюте — «50 USD (≈ 600 000 сум)». */
function debtMoney_(d, uzs, curAmt) { return d && d.cur ? debtCurStr_(d.cur, curAmt) + ' (≈ ' + money_(uzs) + ')' : money_(uzs); }
function debtFmtDate_(d) { return (d.getDate() < 10 ? '0' : '') + d.getDate() + '.' + (d.getMonth() < 9 ? '0' : '') + (d.getMonth() + 1) + '.' + d.getFullYear(); }
function debtDay_(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
function debtDaysBetween_(a, b) { return Math.round((debtDay_(b) - debtDay_(a)) / 86400000); }
function debtEsc_(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
/** Юзернейм автора сообщения, на которое ответили (не бот и не сам пишущий). */
function debtReplyUser_(msg) {
  var r = msg && msg.reply_to_message, f = r && r.from;
  if (!f || f.is_bot || !f.username || (msg.from && msg.from.id === f.id)) return '';
  return String(f.username).toLowerCase();
}
function debtAuthor_(msg) { var f = msg && msg.from; return f ? [f.first_name, f.last_name].filter(String).join(' ') : ''; }

/** «Амиру» → «Амир», «Малике» → «Малика»: в записях имя хранится в именительном падеже (приблизительно). */
function debtNominative_(name) {
  return String(name).split(' ').map(function (w) {
    var l = w.toLowerCase();
    if (/[бвгджзклмнпрстфхцчшщ]е$/.test(l) && l.length >= 5) return w.slice(0, -1) + 'а';
    if (/[бвгджзклмнпрстфхцчшщ]у$/.test(l) && l.length >= 5) return w.slice(0, -1);
    if (/ю$/.test(l) && l.length >= 5) return w.slice(0, -1) + 'й';
    if (/(ga|ka|qa)$/.test(l) && l.length >= 6) return w.slice(0, -2);
    return w;
  }).join(' ');
}

function debtCanonName_(rows, p) {
  for (var i = 0; i < rows.length; i++) if (debtSameName_(rows[i].name, p.name)) return rows[i].name;       // имя как записано в первый раз
  return (p.dative || p.dir === 'мы' || p.lent) ? debtNominative_(p.name) : p.name;
}

function debtSums_(rows, dir) {
  var open = rows.filter(function (d) { return d.status === 'открыт' && d.dir === dir; });
  return { n: open.length, total: open.reduce(function (s, d) { return s + d.left; }, 0) };
}

// ---------------------------------------------------------------- действия

function debtAdd_(p, msg, key, isEdit) {
  var sh = debtSheet_(), rows = debtRows_(), found = null;
  rows.forEach(function (d) { if (d.msg === key) found = d; });
  var base = new Date((msg.date ? msg.date * 1000 : Date.now()));
  if (found) {                                              // правка того же сообщения — обновляем запись, платежи сохраняются
    var paid = found.cur ? 0 : found.sum - found.left, paidCur = found.cur && p.cur === found.cur ? found.curSum - found.curLeft : 0;
    found.name = debtCanonName_(rows.filter(function (d) { return d !== found; }), p); found.dir = p.dir; found.sum = p.amount; found.due = p.due;
    found.left = Math.max(0, p.amount - paid); found.status = found.left > 0 ? 'открыт' : 'закрыт';
    found.cur = p.cur || ''; found.curSum = p.cur ? p.curAmt : 0; found.curLeft = p.cur ? Math.max(0, p.curAmt - paidCur) : 0;
    if (p.cur) { found.rate = p.rate; found.left = Math.round(found.curLeft * p.rate); found.status = found.curLeft > 0 ? 'открыт' : 'закрыт'; }
    debtSave_(sh, found);
    if (found.note === DEBT_CASH_NOTE) debtCashLine_(found.dir === 'мы' ? 'borrowed' : 'lent', found.name, found.sum);   // правка: строка траты пересчитается с новой суммой
    return isEdit ? '' : debtReply_('new', p, found, rows);
  }
  var id = rows.reduce(function (m, d) { return Math.max(m, d.id); }, 0) + 1;
  var rec = { row: sh.getLastRow() + 1, id: id, created: base, dir: p.dir, name: debtCanonName_(rows, p), sum: p.amount, left: p.amount, due: p.due, status: 'открыт', note: DEBT_CASHFLOW ? DEBT_CASH_NOTE : '', author: debtAuthor_(msg), msg: key, closed: '', reminded: null,
    cur: p.cur || '', curSum: p.cur ? p.curAmt : 0, curLeft: p.cur ? p.curAmt : 0, rate: p.rate || 0 };
  debtSave_(sh, rec);
  rows.push(rec);
  debtCashLine_(rec.dir === 'мы' ? 'borrowed' : 'lent', rec.name, rec.sum);
  return debtReply_('new', p, rec, rows);
}

function debtOpenFor_(p) {
  var all = debtRows_().filter(function (d) { return d.status === 'открыт' && debtSameName_(d.name, p.name); });
  var same = all.filter(function (d) { return d.dir === p.dir; });
  return same.length ? same : all;
}

function debtPay_(p, msg) {
  var open = debtOpenFor_(p);
  if (!open.length) return p.needsDebt ? null : L('debt_nf', { name: debtEsc_(p.name) });
  var sh = debtSheet_(), now = debtNow_(), left = p.amount, paidTotal = 0, cash = 0, paidCur = 0;
  open.sort(function (a, b) { return a.id - b.id; }).forEach(function (d) {
    var take = p.amount === null ? d.left : Math.min(d.left, left === null ? 0 : left);
    if (p.amount !== null) left -= take;
    if (take <= 0) return;
    d.left -= take; paidTotal += take;
    if (d.cur) { var tc = d.rate > 0 ? take / d.rate : 0; if (d.left <= 0) tc = d.curLeft; paidCur += tc; d.curLeft = d.left <= 0 ? 0 : Math.round(Math.max(0, d.curLeft - tc) * 100) / 100; }
    if (d.note === DEBT_CASH_NOTE) cash += take;                             // выдача этого долга была в учёте — возврат тоже
    if (d.left <= 0) { d.left = 0; d.status = 'закрыт'; d.closed = now; }
    debtSave_(sh, d);
  });
  var after = debtOpenFor_(p), rest = after.reduce(function (s, d) { return s + d.left; }, 0), name = debtEsc_(open[0].name), out = open[0].dir === 'мы';
  var oneCur = open[0].cur && open.every(function (d) { return d.cur === open[0].cur; }) ? open[0].cur : '';
  var paidTxt = oneCur ? debtCurStr_(oneCur, paidCur) + ' (≈ ' + money_(paidTotal) + ')' : money_(paidTotal);
  var restTxt = oneCur ? debtCurStr_(oneCur, after.reduce(function (s, d) { return s + (d.cur === oneCur ? d.curLeft : 0); }, 0)) + ' (≈ ' + money_(rest) + ')' : money_(rest);
  if (!paidTotal) return L('debt_nf', { name: name });
  debtCashLine_(out ? 'back_out' : 'back_in', open[0].name, cash);
  if (rest <= 0) return L('debt_closed', { name: name });
  return L(out ? 'debt_pay_out' : 'debt_pay', { name: name, sum: paidTxt, left: restTxt });
}

function debtClose_(p, msg) {
  var open = debtOpenFor_(p);
  if (!open.length) return p.needsDebt ? null : L('debt_nf', { name: debtEsc_(p.name) });
  var sh = debtSheet_(), now = debtNow_();
  open.forEach(function (d) { d.left = 0; d.curLeft = 0; d.status = 'закрыт'; d.closed = now; debtSave_(sh, d); });
  return L('debt_closed', { name: debtEsc_(open[0].name) });
}

function debtReply_(kind, p, rec, rows) {
  var due = rec.due ? L('debt_due_part', { date: debtFmtDate_(rec.due) }) : '';
  var s = debtSums_(rows, rec.dir), name = debtEsc_(rec.name);
  var text = rec.dir === 'мы' ? L('debt_new_out', { name: name, sum: debtMoney_(rec, rec.sum, rec.curSum), due: due }) : L('debt_new', { name: name, sum: debtMoney_(rec, rec.sum, rec.curSum), due: due, n: s.n, total: money_(s.total) });
  if (p.dative && rec.dir === 'нам') text += '\n' + L('debt_dir_hint', { name: name });
  return text;
}

function debtListText_() {
  var rows = debtRows_(), now = debtNow_(), parts = [];
  var section = function (dir, titleKey) {
    var open = rows.filter(function (d) { return d.status === 'открыт' && d.dir === dir; });
    if (!open.length) return;
    var sums = debtSums_(rows, dir), lines = [L(titleKey, { n: sums.n, total: money_(sums.total) })];
    open.sort(function (a, b) { return (a.due ? a.due.getTime() : 9e15) - (b.due ? b.due.getTime() : 9e15); }).forEach(function (d) {
      var over = d.due && debtDaysBetween_(d.due, now) > 0 ? L('debt_over', { d: debtDaysBetween_(d.due, now) }) : '';
      lines.push(L('debt_list_row', { name: debtEsc_(d.name), left: debtMoney_(d, d.left, d.curLeft), due: d.due ? L('debt_due_part', { date: debtFmtDate_(d.due) }) : '', over: over }));
    });
    parts.push(lines.join('\n'));
  };
  section('нам', 'debt_list_title');
  section('мы', 'debt_list_out_title');
  return parts.length ? parts.join('\n\n') : L('debt_empty');
}

// ---------------------------------------------------------------- обработка сообщения

/**
 * Строки сообщения, которые про долги, обрабатываются здесь; остальные возвращаются в обычный разбор трат.
 * @return {null | {done: boolean, text: string, log: string}}
 */
function debtHandleMessage_(msg, text, isEdit) {
  if (!text || !msg || !msg.chat || typeof text !== 'string') return null;
  if (text.charAt(0) === '/' && !/^\/(долги|должники|dolgi|qarzlar|qarz|debts)(@\w+)?\s*$/i.test(text)) return null;
  var base = new Date((msg.date ? msg.date * 1000 : Date.now())), lines = text.split(/\r?\n/), rest = [], replies = [], handled = 0;
  DEBT_CASH_ = [];
  var multi = false;
  try { multi = curAllowed_(); if (multi) xkSetRateProvider(fxRate_); } catch (e) { console.error('debt curAllowed: ' + e); }
  lines.forEach(function (ln, idx) {
    var src = ln.replace(/^\//, ''), q = [];
    if (multi) { try { src = xkCurRewrite(src, base, q); } catch (e) { src = ln.replace(/^\//, ''); q = []; } }   // «долг Али 100$» → сумма в сумах + запись о валюте
    var p = debtParse_(src, base, debtReplyUser_(msg));
    if (p && q.length && p.amount && Math.round(q[0].uzs) === Math.round(p.amount)) { p.cur = q[0].cur; p.curAmt = q[0].amt; p.rate = q[0].rate; }
    if (!p) { rest.push(ln); return; }
    var r = null, key = String(msg.message_id) + ':' + idx;
    if (p.op === 'list') r = debtListText_();
    else if (p.op === 'add') r = debtAdd_(p, msg, key, isEdit);
    else if (p.op === 'pay') r = debtPay_(p, msg);
    else if (p.op === 'close') r = debtClose_(p, msg);
    if (r === null) { rest.push(ln); return; }
    handled++;
    if (r) replies.push(r);
  });
  if (!handled) return null;
  if (replies.length && !isEdit) send_(String(msg.chat.id), replies.join('\n\n'), msg.message_id);
  rest = rest.concat(DEBT_CASH_);                                          // деньги по долгам — обычными строками трат/прихода этого же сообщения
  DEBT_CASH_ = [];
  return { done: !rest.join('').trim(), text: rest.join('\n'), log: 'долги: ' + handled };
}

// ---------------------------------------------------------------- напоминания (ночная задача)

/** Срок наступил — напоминание в чат учёта: в день срока, на следующий день и затем раз в 7 дней. */
function debtReminders_() {
  var rows = debtRows_(), now = debtNow_(), today = debtDay_(now), sh = null, lines = [];
  rows.forEach(function (d) {
    if (d.status !== 'открыт' || !d.due) return;
    var diff = debtDaysBetween_(d.due, today);
    if (diff < 0) return;
    var gap = d.reminded ? debtDaysBetween_(d.reminded, today) : 99;
    if (gap < (diff <= 1 ? 1 : 7)) return;
    lines.push(L(diff === 0 ? 'debt_rem_due' : 'debt_rem_over', { name: debtEsc_(d.name), left: debtMoney_(d, d.left, d.curLeft), d: diff, date: debtFmtDate_(d.due), who: d.dir === 'мы' ? L('debt_rem_we') : '' }));
    d.reminded = now; sh = sh || debtSheet_(); debtSave_(sh, d);
  });
  if (!lines.length) return 0;
  var chatId = xdScopeChat_('группа');
  if (!chatId) return 0;
  send_(String(chatId), L('debt_rem_title') + '\n' + lines.join('\n'));
  return lines.length;
}

/** Отмена ответом «отмена» на сообщение с долгом: открытые долги этого сообщения закрываются. @return сколько долгов отменено */
function debtCancelByMsg_(msgId) {
  var sh = debtSheet_(true);
  if (!sh) return 0;
  var n = 0, now = debtNow_();
  debtRows_().forEach(function (d) {
    if (d.msg.split(':')[0] !== String(msgId) || d.status !== 'открыт') return;
    d.left = 0; d.status = 'отменён'; d.closed = now; debtSave_(sh, d); n++;
  });
  return n;
}
