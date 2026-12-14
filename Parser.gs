/**
 * Нуль Забот — Parser.gs
 * Чистые функции разбора текста. Никаких обращений к Google API —
 * один и тот же код работает и в боте, и в импорте архива.
 */

var FILE_VERSION_PARSER = '2026-11-03.2';   // должна совпадать с VERSION в Main.gs — иначе /status покажет «файлы разных версий»


var XK_MONTHS = {
  'января': 0, 'февраля': 1, 'марта': 2, 'апреля': 3, 'мая': 4, 'июня': 5,
  'июля': 6, 'августа': 7, 'сентября': 8, 'октября': 9, 'ноября': 10, 'декабря': 11
};

var XK_MIN = 1000;
var XK_MAX = 9999000000000;                                       // 9999 млрд
var XK_SHORT_LIMIT = 1000;

// --- словари -------------------------------------------------------------

// Стоп-слова из ТЗ + найденные в архиве. Совпадение по началу слова.
var XK_STOP_STEMS = ['было', 'стало', 'стлало', 'осталос', 'остались', 'остался', 'осталась', 'хисоб', 'hisob', 'raqami', 'рақами', 'раками',
  'счетч', 'счета для', 'лицев', 'видеочат', 'группа крови', 'in process', 'in progress',
  'штук', 'литр', 'с денег', 'с рабочих денег', 'столько на карте',
  'на карте узум', 'на карте у', 'не показывает'];
// Единицы измерения — только сразу после числа («2 кг», «20шт»), иначе «шт» ловит «штраф», «кг» — «одежда кг».
var XK_UNIT_RE = /\d\s*(шт|тш|см|гр|кг|мл|л|w|вт)(?![а-яa-z])/i;
// Планы, цены, вопросы — не факт траты.
var XK_PLAN_STEMS = ['kerak', 'керак', 'бояд', 'boyad', 'лозим', 'lozim', 'olmoqchi', 'олмокчи', 'надо', 'нужно', 'можно', 'хочу', 'если', 'может', 'стоит', 'стоил', 'стоят',
  'строит', 'по цене', 'посмотреть', 'около', 'будет', 'должна', 'должен', 'заказ клиента', 'коплю',
  'получилось', 'накопил', 'с депозита не', 'kerak'];
// Будущее время — только целым словом («скину» ≠ «скинула»).
var XK_PLAN_WORDS = ['возьму', 'закину', 'скину', 'поставлю', 'пополню', 'куплю', 'заплачу',
  'olaman', 'оламан', 'olamiz', 'оламиз', 'olib kelaman', 'мехарам', 'mexaram', 'мехарем', 'харидан'];
var XK_STOP_PREFIXES = ['🛑', '🍎', '🍏', '⭕'];

var XK_OUT_VERBS = ['сняла', 'сняли', 'снял', 'сниму', 'снимаю', 'взяли', 'взяла', 'взял', 'потратили',
  'потратила', 'потратил', 'ушло', 'ушли', 'заплатила', 'заплатили', 'заплатил', 'оплатила',
  'оплатили', 'оплатил', 'отдал', 'отдала', 'отдали', 'купила', 'купили', 'купил'];
var XK_IN_DEPOSIT = ['аванс', 'бонус', 'оклад', 'получк', 'ойлик', 'oylik', 'маош', 'maosh',
  'zp', 'zarplat', 'avans', 'bonus', 'premiya', 'salary', 'скинула', 'скинули', 'скинул', 'закинула', 'закинули', 'закинул', 'попали', 'попало',
  'зп', 'зарплат', 'добавила', 'добавил', 'процент', '%', 'преми', 'накоплен', 'поставила', 'положила'];
// В «текущих» «скинула за свет» — это оплата, поэтому доход только по явным словам.
// Слова зарплаты/прихода (в т.ч. узбекские): строка с ними — приход в депозит.
var XK_SALARY = ['зп', 'зарплат', 'аванс', 'преми', 'бонус', 'оклад', 'получк', 'ойлик', 'oylik', 'маош', 'maosh',
  'zp', 'zarplat', 'avans', 'bonus', 'premiya', 'salary'];
var XK_IN_CURRENT = ['зп', 'зарплат', 'аванс', 'бонус', 'оклад', 'получк', 'ойлик', 'oylik', 'маош', 'maosh',
  'zp', 'zarplat', 'avans', 'bonus', 'premiya', 'salary', 'попали', 'попало', 'преми', 'получила', 'получили',
  'вернули', 'вернул', 'возврат', 'возвращ', 'доход', 'daromad', 'income'];
var XK_TRANSFER = ['вам на карту', 'на карту вам', 'вам на узум', 'на узум', 'на узум карту', 'на карту узум',
  'узум карта', 'мужу', 'вам', 'обналичка', 'наличка', 'мне на карту', 'на пластик', 'тбс', 'на тбс'];
var XK_CURRENCY = ['тыс', 'тысяч', 'тысяс', 'тысяча', 'сум', 'млн', 'миллион'];
var XK_SUMMARY_LABELS = ['депозит', 'мои деньги', 'общий', 'итого', 'всего', 'депозита', 'это', 'где то',
  'получилось', 'без описания'];

// Слова, которые выкидываются из категории (п. 3.4 ТЗ + глаголы).
var XK_CLEAN_WORDS = ['сняла', 'сняли', 'снял', 'сниму', 'скинула', 'скинули', 'скинул', 'закинула',
  'закинули', 'закинул', 'взяли', 'взяла', 'взял', 'потратили', 'потратила', 'ушло', 'попали', 'попало',
  'добавила', 'тысячи', 'тысяча', 'тысяч', 'тысяс', 'тыс', 'сум', 'ровно', 'млн', 'сново', 'снова', 'еще', 'ещё',
  'я', 'на депозит', 'с депозита', 'стало', 'осталось', 'sum', 'som', "so'm", 'so‘m', 'soʻm', 'сўм', 'к', 'k', 'т'];

// --- единицы сумм на всех языках (предобработка живых сообщений) -----------
// Ключи — в «простом виде» (xkUnitKey): нижний регистр, ё→е, ҳ→х, ў/ӯ→у, қ→к, ғ→г, апостроф → ', двойные буквы → одна.
var XK_UNITS_K = ['т', 'тыс', 'тысяча', 'тысячи', 'тысяч', 'тысячь', 'тысяче', 'тысеч', 'тысч', 'тсяч', 'тсячи', 'тисяч', 'тисячи',
  'тысач', 'тысачи', 'тыща', 'тыщи', 'тыщ', 'тыш', 'тышь', 'тыщь', 'тис', 'тр', 'т.р', 'тыс.р', 'к', 'k', 'th', 'thousand',
  'косарь', 'косаря', 'косарей', 'касарь', 'касаря', 'ming', 'минг', 'mingta', 'мингта',
  'хазор', 'hazor', 'xazor', 'хазар', 'hazar', 'xazar', 'хозор', 'xozor', 'казор'];
var XK_UNITS_M = ['млн', 'миллион', 'миллиона', 'миллионов', 'мильон', 'мильона', 'милион', 'милиона', 'милён', 'милёна', 'миллиён', 'милиён',
  'милюн', 'million', 'millon', 'milion', 'millionn', 'mln', 'mio', 'лям', 'ляма', 'лямов', 'мульт', 'мульта', 'мультов'];
var XK_UNITS_1 = ['сум', 'сумм', 'сумов', "so'm", 'som', 'sum', 'soum', 'сўм', 'сум.'];
var XK_HALF = ['ярим', 'yarim', 'ним', 'nim'];                       // «1 ярим млн» = 1 500 000
var XK_UNIT_EXTRA = {};                                                   // пополняется из листа «Единицы» в NZ_ADMIN

function xkSetExtraUnits(map) { XK_UNIT_EXTRA = map || {}; }

// === Живой разбор: числа словами, составные суммы, количество × цена, валюта ==============
// Включается только в живом режиме (opts.relaxed); архивный разбор не затрагивается.

var XK_NW_UNITS = {
  'один': 1, 'одна': 1, 'одну': 1, 'два': 2, 'две': 2, 'три': 3, 'четыре': 4, 'пять': 5, 'шесть': 6, 'семь': 7, 'восемь': 8, 'девять': 9,
  'десять': 10, 'одиннадцать': 11, 'двенадцать': 12, 'тринадцать': 13, 'четырнадцать': 14, 'пятнадцать': 15, 'шестнадцать': 16,
  'семнадцать': 17, 'восемнадцать': 18, 'девятнадцать': 19, 'двадцать': 20, 'тридцать': 30, 'сорок': 40, 'пятьдесят': 50,
  'шестьдесят': 60, 'семьдесят': 70, 'восемьдесят': 80, 'девяносто': 90, 'сто': 100, 'двести': 200, 'триста': 300,
  'четыреста': 400, 'пятьсот': 500, 'шестьсот': 600, 'семьсот': 700, 'восемьсот': 800, 'девятьсот': 900,
  'bir': 1, 'ikki': 2, 'uch': 3, 'tort': 4, 'besh': 5, 'olti': 6, 'yetti': 7, 'sakkiz': 8, 'toqqiz': 9, 'on': 10, 'yigirma': 20,
  'ottiz': 30, 'qirq': 40, 'ellik': 50, 'oltmish': 60, 'yetmish': 70, 'sakson': 80, 'toqson': 90, 'yuz': 100,
  'бир': 1, 'икки': 2, 'уч': 3, 'турт': 4, 'беш': 5, 'олти': 6, 'етти': 7, 'саккиз': 8, 'туккиз': 9, 'ун': 10, 'йигирма': 20,
  'уттиз': 30, 'кирк': 40, 'эллик': 50, 'олтмиш': 60, 'етмиш': 70, 'саксон': 80, 'туксон': 90, 'юз': 100
};
var XK_NW_HALF = { 'полторы': 1.5, 'полтора': 1.5, 'пол': 0.5, 'половина': 0.5, 'yarim': 0.5, 'ярим': 0.5 };
var XK_NW_SCALE = { 'тысяча': 1e3, 'тысячи': 1e3, 'тысяч': 1e3, 'тысячу': 1e3, 'тыс': 1e3, 'ming': 1e3, 'минг': 1e3, 'хазор': 1e3, 'hazor': 1e3,
  'миллион': 1e6, 'миллиона': 1e6, 'миллионов': 1e6, 'млн': 1e6, 'million': 1e6, 'mln': 1e6,
  'миллиард': 1e9, 'миллиарда': 1e9, 'миллиардов': 1e9, 'млрд': 1e9, 'milliard': 1e9, 'mlrd': 1e9 };

(function () {
  var add = function (tbl, list) { for (var k in list) tbl[k] = list[k]; };
  add(XK_NW_UNITS, {
    // таджикский (кириллица; после нормализации ҳ→х, ҷ→ч, ӣ→и, ӯ→у)
    'як': 1, 'ду': 2, 'се': 3, 'чор': 4, 'панч': 5, 'шаш': 6, 'хафт': 7, 'хашт': 8, 'нух': 9, 'дах': 10, 'ездах': 11, 'дувоздах': 12,
    'сенздах': 13, 'чордах': 14, 'понздах': 15, 'шоздах': 16, 'хабдах': 17, 'хаждах': 18, 'нуздах': 19, 'бист': 20, 'си': 30, 'чил': 40,
    'панчох': 50, 'шаст': 60, 'хафтод': 70, 'хаштод': 80, 'навад': 90, 'сад': 100, 'дусад': 200, 'сесад': 300, 'чорсад': 400,
    'панчсад': 500, 'шашсад': 600, 'хафтсад': 700, 'хаштсад': 800, 'нухсад': 900,
    // таджикский (латиница)
    'yak': 1, 'du': 2, 'se': 3, 'chor': 4, 'panj': 5, 'shash': 6, 'haft': 7, 'hasht': 8, 'nuh': 9, 'dah': 10, 'yozdah': 11, 'duvozdah': 12,
    'sezdah': 13, 'chordah': 14, 'ponzdah': 15, 'shozdah': 16, 'habdah': 17, 'hazhdah': 18, 'nuzdah': 19, 'bist': 20, 'si': 30, 'chil': 40,
    'panjoh': 50, 'shast': 60, 'haftod': 70, 'hashtod': 80, 'navad': 90, 'sad': 100, 'dusad': 200, 'sesad': 300, 'chorsad': 400,
    'panjsad': 500, 'shashsad': 600, 'haftsad': 700, 'hashtsad': 800, 'nuhsad': 900,
    // русские формы и частые ошибки
    'пятдесят': 50, 'шестдесят': 60, 'семдесят': 70, 'восемдесят': 80, 'девяност': 90, 'пятидесяти': 50, 'шестидесяти': 60, 'семидесяти': 70,
    'восьмидесяти': 80, 'шестсот': 600, 'шесот': 600, 'шестьот': 600, 'семсот': 700, 'восемсот': 800, 'девятсот': 900, 'двухсот': 200,
    'трехсот': 300, 'четырехсот': 400, 'пятисот': 500, 'шестисот': 600, 'семисот': 700, 'восьмисот': 800, 'девятисот': 900,
    'двацать': 20, 'тридцат': 30, 'одинадцать': 11,
    // узбекские сокращения и ошибки
    'iki': 2, 'bes': 5, 'yeti': 7, 'sakiz': 8, 'tuqqiz': 9, 'toqiz': 9, 'elik': 50, 'qirk': 40, 'ellk': 50
  });
  add(XK_NW_HALF, { 'ним': 0.5, 'nim': 0.5 });
  add(XK_NW_SCALE, { 'хазору': 1e3, 'hazoru': 1e3, 'тысячь': 1e3, 'тисяч': 1e3, 'тисячи': 1e3, 'мильон': 1e6, 'мильона': 1e6, 'миллиону': 1e6 });
})();

var XK_NW_FUZZY = {};
/** Слово → {t: 'u' число | 'h' половина | 's' разряд, v}. Слова от 5 букв читаются с одной ошибкой, если вариант один. */
function xkNwLookup(k) {
  var hit = function (key) {
    if (XK_NW_UNITS[key] !== undefined) return { t: 'u', v: XK_NW_UNITS[key] };
    if (XK_NW_HALF[key] !== undefined) return { t: 'h', v: XK_NW_HALF[key] };
    if (XK_NW_SCALE[key] !== undefined) return { t: 's', v: XK_NW_SCALE[key] };
    return null;
  };
  var r = hit(k);
  if (r) return r;
  if (k.length >= 3 && /у$/.test(k)) { r = hit(k.slice(0, -1)); if (r) return r; }       // таджикская связка: «ҳазору панҷсад», «саду бист»
  if (k.length < 5 || /\d/.test(k)) return null;
  if (Object.prototype.hasOwnProperty.call(XK_NW_FUZZY, k)) return XK_NW_FUZZY[k];
  var found = null, ambiguous = false;
  [['u', XK_NW_UNITS], ['h', XK_NW_HALF], ['s', XK_NW_SCALE]].forEach(function (pair) {
    for (var c in pair[1]) {
      if (c.length < 5 || !xkEdit1(k, c)) continue;
      if (found && (found.t !== pair[0] || found.v !== pair[1][c])) ambiguous = true;
      else if (!found) found = { t: pair[0], v: pair[1][c] };
    }
  });
  var res = (found && !ambiguous) ? found : null;
  XK_NW_FUZZY[k] = res;
  return res;
}

function xkNwKey(w) {
  return String(w).toLowerCase().replace(/ё/g, 'е').replace(/[ʻʼ’'`]/g, '').replace(/ў/g, 'у').replace(/қ/g, 'к').replace(/ғ/g, 'г').replace(/ҳ/g, 'х').replace(/ҷ/g, 'ч').replace(/ӣ/g, 'и').replace(/ӯ/g, 'у').replace(/[.,;:!?]+$/, '');
}

/** «пятьдесят тысяч», «две тысячи пятьсот», «полторы тысячи», «yigirma ming», «беш минг» → число цифрами. */
function xkWordsToNumbers(line) {
  var parts = String(line).split(/(\s+)/), out = [], i = 0;
  while (i < parts.length) {
    var j = i, total = 0, cur = 0, hasWord = false, hasScale = false, lastTok = i, nTok = 0;
    while (j < parts.length) {
      if (/^\s*$/.test(parts[j])) { j++; continue; }
      var w = xkNwLookup(xkNwKey(parts[j]));
      if (!w) break;
      if (w.t === 'u' || w.t === 'h') { cur += w.v; hasWord = true; }
      else { total += (cur || 1) * w.v; cur = 0; hasScale = true; }
      lastTok = j; nTok++; j++;
    }
    if (hasWord && (hasScale || (total + cur >= 20 && !(nTok === 1 && total + cur === 100)))) { out.push(String(Math.round(total + cur))); i = lastTok + 1; if (/[.,;:!?]$/.test(parts[lastTok])) out.push(parts[lastTok].slice(-1)); }
    else { out.push(parts[i]); i++; }
  }
  return out.join('');
}

function xkNum(t) {
  t = String(t);
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) return parseInt(t.replace(/\./g, ''), 10);
  return parseFloat(t.replace(',', '.'));
}

/** «3 по 20 хлеб», «2 кг по 15 мясо», «2*15», «2x15» → одна сумма. Цена до 1000 — в тысячах, как везде. */
function xkQtyPrice(line) {
  var re = /(^|[^\d.,])(\d{1,3}(?:[.,]\d+)?)\s*(?:кг|килограмм[а-я]*|kg|гр|литр[а-я]*|л|шт\.?|штук[а-я]*|штуки|dona|дона|ta)?\s*(?:по|[xх×*])\s*(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d+)?)(?:\s*(тыс[а-я]*|т|к|k|ming|минг|хазор))?(?![0-9a-zа-яё])/gi;
  return line.replace(re, function (m, pre, q, pr, unit) {
    var qty = xkNum(q), price = xkNum(pr);
    if (!(qty > 0) || !(price > 0)) return m;
    if (unit) price *= 1000; else if (price < 1000) price *= 1000;
    return pre + ' ' + Math.round(qty * price) + ' ';
  });
}

/** «2 млн 500 тысяч», «1 млн 200», «2 хазор 500», «25 тыс 500» → одна сумма. */
function xkCompound(line) {
  var re = /(\d+(?:[.,]\d+)?)\s*([^\s\d.,;:!?]+)\s+(\d{1,3})(?![\d]|[кkт](?![а-яёa-z]))(?:\s+([^\s\d.,;:!?]+))?/g;
  return line.replace(re, function (m, a, u1, b, u2) {
    var mult = xkUnitMult(u1);
    if (mult < 1000) return m;
    var add = 0, usedU2 = false;
    if (mult >= 1e6) {
      if (u2 && xkUnitMult(u2) === 1000) { add = parseInt(b, 10) * 1000; usedU2 = true; }
      else if (b.length === 3) add = parseInt(b, 10) * 1000;
    } else if (b.length === 3 && !(u2 && xkUnitMult(u2) >= 1000)) add = parseInt(b, 10);
    if (!add) return m;
    return ' ' + Math.round(xkNum(a) * mult + add) + ' ' + (usedU2 || !u2 ? '' : u2);
  });
}

/** «около 50», «примерно 50» → «50». */
function xkApprox(line) {
  return line.replace(/(^|[\s(])(?:около|примерно|приблизительно|ориентировочно|где-то|taxminan|taxminiy|≈|~)\s*(?=\d)/gi, '$1');
}

/** «10+20 хлеб», «50к+30к такси» → одна сумма (одно сложение на строку; «+500 зп» и формулы не трогаем). */
function xkSumPlus(line) {
  if ((line.match(/\d\s*(?:к|k|тыс[а-я]*\.?|т)?\s*\+\s*\d/gi) || []).length !== 1) return line;
  var re = /(^|[^\d+.,])(\d+(?:[.,]\d+)?)\s*(к|k|тыс[а-я]*\.?|т)?\s*\+\s*(\d+(?:[.,]\d+)?)\s*(к|k|тыс[а-я]*\.?|т)?(?![\d])/i;
  var op = function (n, u) { var v = xkNum(n); if (u || v < 1000) v *= 1000; return v; };
  return line.replace(re, function (m, pre, a, ua, b, ub) { return pre + ' ' + Math.round(op(a, ua) + op(b, ub)) + ' '; });
}

/** «купил 3 яблока за 50» → «купил яблока 50»: «за» называет общую цену, число перед словом — количество. */
function xkTotalFor(line) {
  var re = /^(\s*(?:(?:купил[аи]?|взял[аи]?|взяли|заказал[аи]?|оплатил[аи]?|заплатил[аи]?|потратил[аи]?)\s+)?)(\d{1,3})\s*(?:кг|килограмм[а-я]*|г|гр|литр[а-я]*|л|шт\.?|штук[а-я]*|dona|ta)?\s+([а-яёa-z][а-яёa-z\-]*)\s+за\s+(?=\d)/i;
  return line.replace(re, function (m, pre, q, word) { return pre + word + ' '; });
}

/** «заплатил за такси 30 и за лапшу 40», «лапша 40 и 50»: если в каждом куске ровно одна сумма — каждый кусок отдельной строкой. */
function xkListLines(line) {
  var low = line.toLowerCase();
  if (/[❌✅()]/.test(line) || /(^|[^а-я])(скинул|закинул|добавил|поставил|положил|отправил|перевел|перевёл)/.test(low)) return line;
  // строка из одних сумм с единицами: «500т 300т» — каждая сумма отдельной строкой (бот спросит «На что?» по каждой)
  var numRe = /\d[\d.,]*\s*(?:млн|mln|тыс[а-я]*\.?|к|k|т)?/gi, nm = line.match(numRe) || [];
  if (nm.length >= 2 && line.replace(numRe, '').trim() === '' && nm.every(function (x) { return /[a-zа-я]$/i.test(x.trim()) || /\d{4,}/.test(x.replace(/[.,\s]/g, '')); })) {
    return nm.map(function (x) { return x.trim(); }).join('\n');
  }
  var parts = line.split(/\s*[;,]\s+|\s+и\s+|\s+а\s+также\s+|\s+va\s+/i);
  if (parts.length < 2) return line;
  var ok = parts.every(function (p) { return xkItemTokens(p).length === 1; });
  return ok ? parts.map(function (p) { return p.trim(); }).join('\n') : line;
}

function xkLiveNumbers(text) {
  return String(text || '').split(/\r?\n/).map(function (line) {
    if (line.indexOf('=') >= 0) return line;                     // формулы не трогаем
    line = line.replace(/(\d+(?:[.,]\d+)?)\s*\$/g, function (m, n) { return '$' + n; });      // «10$ кофе» → «$10 кофе»
    line = line.replace(/(^|[^\d.,+])(\d{9,13})(?![\d])/g, function (m, pre, d) { return /0{3}$/.test(d) ? pre + d.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : pre + 'номер'; });      // 100000000 → 100.000.000; круглое число — сумма, а «901234567» (телефон) и «1234567890» — нет
    line = xkApprox(line);
    line = xkWordsToNumbers(line);
    line = xkSumPlus(line);
    line = xkTotalFor(line);
    return xkListLines(xkCompound(xkQtyPrice(line)));
  }).join('\n');
}

var XK_CUR_RE = /[$€₽₸]|(^|[^a-zа-яё])(usd|eur|rub|kzt|долл[а-я]*|евро|тенге|руб(?:л[а-я]*)?)(?![a-zа-яё])/i;      // «рубашка» — не валюта
XK_CLEAN_WORDS.push.apply(XK_CLEAN_WORDS, ['usd', 'eur', 'долларов', 'доллара', 'доллар', 'долл', 'евро', 'руб', 'рублей', 'рубля']);

function xkUnitKey(w) {
  return xkLower(w).replace(/[.,;:!]+$/, '').replace(/(.)\1+/g, '$1');
}

/** Множитель единицы или 0. Короткие слова — только точно, длинные (от 5 букв) — с одной опечаткой. */
function xkUnitMult(word) {
  var k = xkUnitKey(word);
  if (!k) return 0;
  if (XK_UNIT_EXTRA[k]) return XK_UNIT_EXTRA[k];
  var tables = [[XK_UNITS_M, 1e6], [XK_UNITS_K, 1e3], [XK_UNITS_1, 1]];
  for (var i = 0; i < tables.length; i++) {
    var list = tables[i][0];
    for (var j = 0; j < list.length; j++) if (xkUnitKey(list[j]) === k) return tables[i][1];
  }
  if (k.length >= 5) for (var a = 0; a < tables.length; a++) {
    var lst = tables[a][0];
    for (var b = 0; b < lst.length; b++) { var c = xkUnitKey(lst[b]); if (c.length >= 5 && xkEdit1(k, c)) return tables[a][1]; }
  }
  return 0;
}

/** Расстояние не больше одной правки (вставка, удаление, замена или перестановка соседних букв). */
function xkEdit1(a, b) {
  if (a === b) return true;
  var la = a.length, lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  var i = 0;
  while (i < la && i < lb && a[i] === b[i]) i++;
  if (la === lb) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/** Латинские буквы, похожие на русские, внутри русских слов («тaкси», «4 mлн») → русские. */
var XK_LOOKALIKE = { a: 'а', c: 'с', e: 'е', o: 'о', p: 'р', x: 'х', y: 'у', k: 'к', m: 'м', t: 'т', h: 'н', b: 'в',
  A: 'А', B: 'В', C: 'С', E: 'Е', H: 'Н', K: 'К', M: 'М', O: 'О', P: 'Р', T: 'Т', X: 'Х', Y: 'У' };
function xkFixScripts(line) {
  return line.replace(/[A-Za-zА-Яа-яЁё]+/g, function (w) {
    if (!/[А-Яа-яЁё]/.test(w) || !/[A-Za-z]/.test(w)) return w;
    return w.replace(/[A-Za-z]/g, function (c) { return XK_LOOKALIKE[c] || c; });
  });
}

function xkGroup(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }

/**
 * Предобработка строки: суммы с явной единицей → обычная запись, которую понимает разбор.
 * «4 ляма 200 т» → «4.200.000», «4хазор» → «4.000», «4million 500ming» → «4.500.000», «1 ярим млн» → «1.500.000»,
 * «9000 сум» → «9.000» (без умножения). Кусочки «число + единица» подряд с убывающими единицами складываются;
 * голое число после миллиона — тысячи. Явная единица всегда главнее догадки «меньше 10 000 — тысячи».
 */
function xkPreprocessLine(line) {
  line = xkFixScripts(line);
  var re = /(\d+(?:[.,]\d+)*)|([^\s\d]+)/g, toks = [], m;
  while ((m = re.exec(line)) !== null) {
    toks.push({ s: m.index, e: m.index + m[0].length, num: m[1] || null, w: m[2] || null,
      glued: toks.length && toks[toks.length - 1].e === m.index });
  }
  var numVal = function (t) {
    if (/^\d{1,3}(\.\d{3})+$/.test(t)) return parseInt(t.replace(/\./g, ''), 10);
    if (/^\d+([.,]\d+)?$/.test(t)) return parseFloat(t.replace(',', '.'));
    return NaN;
  };
  var isWordUnit = function (tok, isLast) {
    if (!tok || !tok.w) return 0;
    var mult = xkUnitMult(tok.w), key = xkUnitKey(tok.w);
    if (!mult) return 0;
    // одиночная буква (т, к, k) — единица только слитно с числом или в конце строки: «4т», «такси 4к»; не «4 такси»
    if (key.length === 1 && !tok.glued && !isLast && !/[.,]$/.test(tok.w)) return 0;
    return mult;
  };
  var chunks = [];
  for (var i = 0; i < toks.length; i++) {
    var t = toks[i];
    if (t.num) {
      var v = numVal(t.num); if (isNaN(v)) continue;
      var w1 = toks[i + 1], w2 = toks[i + 2];
      if (w1 && w1.w && XK_HALF.indexOf(xkUnitKey(w1.w)) >= 0 && isWordUnit(w2, i + 2 === toks.length - 1) >= 1000) {
        chunks.push({ s: t.s, e: w2.e, v: (v + 0.5) * isWordUnit(w2, i + 2 === toks.length - 1), mult: isWordUnit(w2, i + 2 === toks.length - 1), unit: true }); i += 2; continue;
      }
      var mu = isWordUnit(w1, i + 1 === toks.length - 1);
      var grouped = /^\d{1,3}(\.\d{3})+$/.test(t.num);
      if (mu && grouped && mu === 1e3) {
        // «25.000 тысяч»: сумма уже записана полностью, «тысяч» — лишнее слово, не умножаем
        chunks.push({ s: t.s, e: w1.e, v: v, mult: mu, unit: true }); i += 1; continue;
      }
      if (mu && grouped && mu === 1e6 && /^\d{1,3}\.\d{3}$/.test(t.num)) v = parseFloat(t.num);   // «1.500 млн» = 1,5 млн
      if (mu) { chunks.push({ s: t.s, e: w1.e, v: v * mu, mult: mu, unit: true }); i += 1; continue; }
      // «5-ти», «2х», «3-й» — не сумма для склейки
      var stuck = /^[-–]?[а-яa-z]/i.test(line.slice(t.e, t.e + 2)) && !(w1 && w1.glued && xkUnitMult(w1.w));
      chunks.push({ s: t.s, e: t.e, v: v, mult: 0, unit: false, raw: t.num, stuck: stuck });
    } else if (t.w) {
      // «полтора ляма», «пол миллиона», «ярим миллион», «ним миллион» — без числа
      var hk = xkUnitKey(t.w), nx = toks[i + 1], nm = isWordUnit(nx, i + 1 === toks.length - 1);
      if (nm >= 1000 && /^(полтора|полторы|poltora)$/.test(hk)) { chunks.push({ s: t.s, e: nx.e, v: 1.5 * nm, mult: nm, unit: true }); i += 1; }
      else if (nm >= 1000 && /^(пол|ярим|yarim|ним|nim)$/.test(hk)) { chunks.push({ s: t.s, e: nx.e, v: 0.5 * nm, mult: nm, unit: true }); i += 1; }
    }
  }
  if (!chunks.some(function (c) { return c.unit; })) return line;
  // склейка подряд идущих кусочков: единицы убывают, или голое число после миллиона (= тысячи)
  var groups = [], cur = null;
  chunks.forEach(function (c) {
    var between = cur ? line.slice(cur.e, c.s) : null;
    var adjacent = cur && /^\s*$/.test(between);
    // голое число после миллиона — тысячи («4 ляма 200»), после тысяч — сумы («4 тыс 500»)
    var bare = !c.unit && !c.stuck && c.v < 1000 && (cur && (cur.lastMult === 1e6 || cur.lastMult === 1e3));
    var ok = adjacent && cur.unit && ((c.unit && c.mult < cur.lastMult) || bare);
    if (ok) { cur.e = c.e; cur.v += c.unit ? c.v : (cur.lastMult === 1e6 ? c.v * 1000 : c.v); cur.lastMult = c.unit ? c.mult : (cur.lastMult === 1e6 ? 1e3 : 1); }
    else { cur = { s: c.s, e: c.e, v: c.v, unit: c.unit, lastMult: c.mult }; groups.push(cur); }
  });
  var out = '', pos = 0;
  groups.forEach(function (g) {
    if (!g.unit) return;
    var rep = g.v >= 1000 ? xkGroup(g.v) : '0.' + String(Math.round(g.v));   // меньше 1 000 сум — не трата (не запишется)
    out += line.slice(pos, g.s) + rep; pos = g.e;
  });
  return out + line.slice(pos);
}

function xkPreprocess(text) {
  return String(text || '').split(/\r?\n/).map(xkPreprocessLine).join('\n');
}

// --- утилиты -------------------------------------------------------------

function xkLower(s) {
  return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[ʻʼ‘’`´]/g, "'")
    .replace(/ӯ/g, 'у').replace(/ў/g, 'у').replace(/ҳ/g, 'х').replace(/қ/g, 'к').replace(/ғ/g, 'г').replace(/ӣ/g, 'и').replace(/ҷ/g, 'ч');
}

function xkHasWord(low, w) {
  var re = new RegExp('(^|[^а-яa-z0-9])' + xkEsc(w) + '(?![а-яa-z])', 'i');
  return re.test(low);
}
function xkHasStem(low, stem) {
  if (/^[а-яa-z]/.test(stem)) {
    var re = new RegExp('(^|[^а-яa-z])' + xkEsc(stem), 'i');
    return re.test(low);
  }
  return low.indexOf(stem) >= 0;
}
function xkAnyStem(low, list) {
  for (var i = 0; i < list.length; i++) if (xkHasStem(low, list[i])) return list[i];
  return null;
}
function xkEsc(s) { return s.replace(/[.*+?^${}()|[\]\\%]/g, '\\$&'); }

function xkStripDecor(s) {
  return String(s || '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{1F1E6}-\u{1F1FF}]/gu, ' ')
    .replace(/[\u200d\ufe0f\u20e3]/g, '')
    .replace(/[•*·▪◾●]/g, ' ');
}

/** Убирает даты (11.03, 16.05.2025) и время, чтобы они не стали суммой. Возвращает {text, dm}. */
function xkExtractDates(s) {
  var dm = null;
  var t = s.replace(/(^|[^\d.,])(\d{1,2})\.(\d{2})(?:\.(\d{2,4}))?(?![\d]|\.\d)/g, function (m, pre, d, mo, y) {
    var di = +d, mi = +mo;
    if (di >= 1 && di <= 31 && mi >= 1 && mi <= 12) {
      if (!dm) dm = { d: di, m: mi - 1, y: y ? (+y < 100 ? 2000 + (+y) : +y) : null };
      return pre + ' ';
    }
    return m;
  });
  t = t.replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, ' ');
  t = t.replace(/(^|[^\d])(\d{1,2})\s+(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)/gi,
    function (m, pre, d, mon) {
      return pre + ' '; // «на 9 марта» — не дата операции, просто убираем
    });
  return { text: t, dm: dm };
}

/**
 * Все числовые токены строки по порядку.
 * Поддержка: 400 | 23.500 | 1.500.000 | 2 500 000 | 300 .000 | 15.5 | 2,5 | 1.5 млн
 */
// Число рядом со словами про время, возраст, количество людей, пароль, код — это не сумма (болтовня в семейной группе).
var XK_NONMONEY_AFTER = /^\s*(?:лет|год[а]?|раз[а]?|минут[а-я]*|мин(?![а-яa-z])|час[а-я]*|секунд[а-я]*|сек(?![а-яa-z])|человек[а-я]*|чел(?![а-яa-z])|люд[а-я]+|числа|число|звезд[а-я]*|этаж[а-я]*|дн[а-я]+|недел[а-я]*|месяц[а-я]*|суток|сутки)(?![а-яё])/i;
var XK_NONMONEY_BEFORE = /(?:^|[\s(])(?:в|к|до|через|после|около|номер|пароль|парол[ьяю]|код|пин|pin|id|индекс)\.?\s*№?\s*$|№\s*$/i;
var XK_NONMONEY_CODE = /(?:^|[\s(])(?:номер|пароль|парол[ьяю]|код|пин|pin|id|индекс)\.?\s*№?\s*$|№\s*$/i;
// «тел/телефон» — номер телефона, только если число похоже на номер: «+998…», от 9 цифр, или 7–8 цифр с дефисами/парами («123-45-67», «90 123 45 67»).
// «телефон 500», «рассрочка за телефон 500», «телефон 1500000» — это деньги.
var XK_PHONE_BEFORE = /(?:^|[\s(])(?:тел|телефон[а-я]*|tel|telefon|phone)\.?\s*[:№]?\s*(\+?[\d\s()-]*)$/i;
function xkPhoneContext(before, after, raw) {
  var m = String(before).match(XK_PHONE_BEFORE);
  if (!m || /[.,]/.test(raw)) return false;                           // «1.500.000» — сумма
  var run = m[1] + raw + (String(after).match(/^[\d\s()-]*/) || [''])[0], digits = run.replace(/\D/g, '');
  if (/\+/.test(run) || digits.length >= 9) return true;
  return digits.length >= 7 && /\d-\d|(^|\D)\d{2}[\s-]+\d{2}(\D|$)/.test(run.trim());
}
function xkNonMoneyContext(before, after, raw, value, grouped, mln) {
  if (xkPhoneContext(before, after, raw)) return true;                // тел 90 123 45 67, телефон +998…
  if (grouped || mln) return false;                                   // «400.000», «3 млн» — всегда деньги
  if (XK_NONMONEY_CODE.test(before)) return true;                     // пароль 1234, код 5678
  if (value >= 1000) return false;
  if (XK_NONMONEY_AFTER.test(after) || XK_NONMONEY_BEFORE.test(before)) return true;   // 5 лет, через 10 минут, в 5
  return false;
}

function xkNumberTokens(s) {
  var t = s.replace(/(\d)\s+\.(\d{3})/g, '$1.$2');
  var re = /(\d{1,3}(?:[. ]\d{3})+(?![\d])|\d+(?:[.,]\d(?!\d))?)(\s*(?:млрд|миллиард[а-я]*|mlrd|млн|миллион[а-я]*|mln))?/gi;
  var out = [], m;
  while ((m = re.exec(t)) !== null) {
    var raw = m[1], isMln = !!m[2], grouped = /[. ]\d{3}$/.test(raw) && /^\d{1,3}([. ]\d{3})+$/.test(raw);
    var next = t.charAt(m.index + m[0].length);
    var val, plainLong = false;
    if (grouped) {
      val = parseInt(raw.replace(/[. ]/g, ''), 10);
    } else {
      val = parseFloat(raw.replace(',', '.'));
      if (/^\d{6,}$/.test(raw)) plainLong = true; // лицевые счета, номера договоров
    }
    out.push({ raw: raw, value: val, mln: isMln, mult: /^\s*(?:млрд|миллиард|mlrd)/i.test(m[2] || '') ? 1e9 : 1e6, grouped: grouped, plainLong: plainLong,
      index: m.index, end: m.index + m[0].length, dollar: next === '$',
      nonMoney: xkNonMoneyContext(t.slice(0, m.index), t.slice(m.index + m[0].length), raw, val, grouped, isMln) });
  }
  return { tokens: out, text: t };
}

/** Приводит токен к сумме в сумах по правилам п. 3.2. null — невалидно. */
function xkNormalizeAmount(tok) {
  if (!tok || tok.plainLong || tok.dollar) return null;
  var v = tok.value;
  if (tok.mln) v = v * (tok.mult || 1000000);
  else if (!tok.grouped && v > 0 && v < XK_SHORT_LIMIT) v = v * 1000; // «3.000» — уже явные тысячи
  v = Math.round(v);
  if (v < XK_MIN || v > XK_MAX) return null;
  return v;
}

function xkFirstAmount(s) {
  var r = xkNumberTokens(s);
  for (var i = 0; i < r.tokens.length; i++) {
    if (r.tokens[i].nonMoney) continue;
    var v = xkNormalizeAmount(r.tokens[i]);
    if (v !== null) return { amount: v, token: r.tokens[i], tokens: r.tokens, text: r.text };
  }
  return { amount: null, token: null, tokens: r.tokens, text: r.text };
}

function xkBalanceOf(line) {
  var low = xkLower(xkStripDecor(line)).trim();
  var km = low.match(/(стало|стлало|осталось|осталос|было)/);
  if (!km) return null;
  var r = xkNumberTokens(xkExtractDates(low).text);
  var pos = r.text.indexOf(km[1]);
  var after = null, before = null;
  for (var i = 0; i < r.tokens.length; i++) {
    var t = r.tokens[i], v = t.mln ? t.value * (t.mult || 1e6) : t.value;
    if (!(t.grouped && v >= 100000 && v <= 500000000)) continue;
    if (t.index > pos && after === null) after = Math.round(v);
    if (t.index < pos) before = Math.round(v);
  }
  return after !== null ? after : before;
}
function xkBalanceKind(line) {
  var low = xkLower(line);
  return /было/.test(low) && !/(стало|стлало|осталось)/.test(low) ? 'was' : 'now';
}

// --- операции депозита в живых сообщениях (low — после xkLower) ---
var XK_DEP_WORD_RE = /(депозит|вклад|omonat|омонат|depozit)/;
/** 'in' — пополнение депозита, 'out' — снятие/расход с депозита, null — депозит не затронут. */
function xkDepositMove(low) {
  if (!XK_DEP_WORD_RE.test(low)) return null;
  if (/(^|[^а-яa-z])(с|со|из)\s+(депозит|вклад)/.test(low) || /(снял|вывел|взял)[а-я]*\s[^]*(депозит|вклад)/.test(low)) return 'out';
  if (/(^|[^а-яa-z])(на|в)\s+(депозит|вклад)/.test(low) || /(пополн|открыл|положил|внес|закинул|скинул|перевел|добавил)/.test(low)) return 'in';
  return null;
}
/** Категория операции депозита: назначение («ремонт»), а если его нет — «Пополнение/Снятие». */
function xkDepositCategory(cat, dir) {
  var s = xkLower(cat)
    .replace(/(пополнил[а-я]*|пополнение|открыл[а-я]*|положил[а-я]*|внес[а-я]*|закинул[а-я]*|скинул[а-я]*|перевел[а-я]*|добавил[а-я]*|снял[а-я]*|вывел[а-я]*|взял[а-я]*|купил[а-я]*|оплатил[а-я]*|потратил[а-я]*)/g, ' ')
    .replace(/(^|[^а-яa-z])(с|со|из|на|в)\s+(депозит|вклад)[а-я]*/g, ' ')
    .replace(/(депозит|вклад)[а-я]*/g, ' ')
    .replace(/(^|\s)(на|для|за)(\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.length < 2) return dir === 'in' ? 'Пополнение депозита' : 'Снятие с депозита';
  return s.charAt(0).toUpperCase() + s.slice(1);
}
/** Строка — только остаток депозита: «Депозит 15400000», «остаток на депозите 15 400 000». */
function xkDepositBalanceLine(raw, amount) {
  if (amount === null || amount < 100000) return false;
  var low = xkLower(xkStripDecor(raw)).trim();
  var m = low.match(/^(?:остаток|баланс|итого)?\s*(?:на\s+)?(?:депозит|вклад)[а-я]*\s*(?:сейчас|сегодня)?\s*[:=—–-]?\s*(\d.*)$/);
  if (!m) return false;
  return /^[\d\s.,]*$/.test(m[1].replace(/(млн|миллион[а-я]*|тыс[а-я]*|сум[а-я]*|so'?m|[кk])/g, ''));
}

function xkIsBareBigNumber(line) {
  var s = xkStripDecor(line).replace(/[()]/g, '').trim();
  if (!/^\d{1,3}([. ]\d{3}){2,}$/.test(s)) return null;
  return parseInt(s.replace(/[. ]/g, ''), 10);
}

/** Строка-заголовок с датой: «📍19 марта», «16 число», «Расходы 06.10». */
function xkDateHeader(line, msgDate) {
  var low = xkLower(xkStripDecor(line)).trim();
  var m = low.match(/^(\d{1,2})\s+(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)\s*$/);
  if (m) return xkResolveDate(+m[1], XK_MONTHS[m[2]], null, msgDate);
  m = low.match(/^(\d{1,2})\s+число\s*$/);
  if (m) return xkResolveDate(+m[1], msgDate.getMonth(), null, msgDate);
  m = low.match(/^(?:(?:расходы|траты|затраты|покупки)\s+(?:за\s+)?)?(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?\s*(?:(?:расходы|траты|затраты|покупки)\s*)?[:.]?\s*$/);
  if (m) return xkResolveDate(+m[1], +m[2] - 1, m[3] ? (+m[3] < 100 ? 2000 + (+m[3]) : +m[3]) : null, msgDate);
  m = low.match(/^(?:расходы|траты|затраты|покупки)\s+(?:за\s+)?(\d{1,2})\s+(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)\s*$/);
  if (m) return xkResolveDate(+m[1], XK_MONTHS[m[2]], null, msgDate);
  return null;
}

/** День+месяц → дата рядом с датой сообщения (±60 дней), время берём из сообщения. */
/**
 * День + месяц (+ год) → дата. Без года — ближайшая прошедшая такая дата: «16.05» в октябре — май этого года,
 * «25.12» в октябре — декабрь прошлого. Вперёд допускается не больше 7 дней (запись «на завтра»).
 */
function xkResolveDate(d, m, y, msgDate) {
  if (!(d >= 1 && d <= 31 && m >= 0 && m <= 11)) return null;
  var year = y || msgDate.getFullYear();
  var c = new Date(year, m, d, msgDate.getHours(), msgDate.getMinutes(), msgDate.getSeconds());
  if (!y && c.getTime() > msgDate.getTime() + 7 * 86400000) c = new Date(year - 1, m, d, msgDate.getHours(), msgDate.getMinutes(), msgDate.getSeconds());
  return c.getDate() === d && c.getMonth() === m ? c : null;
}

function xkCleanCategory(text, token) {
  var s = String(text || '');
  if (token) {
    var end = token.end, um = s.slice(end).match(/^\s*([^\s\d,.;:!?]+)/);
    if (um && xkUnitMult(um[1]) >= 1000) end += um[0].length;      // «4 хазор вода», «30 тысяч такси»: слово-единица тысячи не входит в категорию
    s = s.slice(0, token.index) + ' ' + s.slice(end);
  }
  s = xkStripDecor(s);
  s = s.replace(/[❌✅📍💎❤️🧚‍♀🦋😒💋😤🤩🤯🔠😬♻️🔆]/gu, ' ');
  s = s.replace(/\d+\s*-\s*(ти|х|го|й|ая|ое|ый|ем)(?![а-я])/gi, ' ');
  s = s.replace(/[()\[\]{}«»"“”]/g, ' ').replace(/[+\-–—=:;$]/g, ' ');
  s = s.replace(/\d+([.,]\d+)*/g, ' ');
  var low = xkLower(s);
  for (var i = 0; i < XK_CLEAN_WORDS.length; i++) {
    low = low.replace(new RegExp('(^|[^а-яa-z])' + xkEsc(XK_CLEAN_WORDS[i]) + '(?![а-яa-z])', 'gi'), '$1 ');
  }
  low = low.replace(/[%]/g, ' % ').replace(/\s*,\s*/g, ', ').replace(/\s+/g, ' ').replace(/^[\s,.]+|[\s,.]+$/g, '');
  for (var n = 0; n < 3; n++) {                                   // «потратил на такси», «купили хлеб за», «из них чаевые»
    var vm = low.match(/^(?:потратил[аи]?|заплатил[аи]?|оплатил[аи]?|купил[аи]?|отдал[аи]?|расход(?![а-я])|сумма|sarfladim|sarfladik|toladim|toladik|oldim|oldik|berdim|berdik|xarajat|summa|из них)\s+/);
    if (!vm) break;                                               // предлоги чистим только после такого глагола: «на заправку» и «в аптеку» остаются как есть
    low = low.slice(vm[0].length).replace(/^(?:за|на|для|в|uchun)\s+/, '').replace(/\s+(?:за|на|для|uchun)$/, '');
  }
  low = low.replace(/\s+(?:за|на|для|uchun)$/, '');                 // «такси за» — висящий предлог лишний
  if (!low) return '';
  return low.charAt(0).toUpperCase() + low.slice(1);
}

function xkNormKey(s) {
  return xkLower(xkStripDecor(s)).replace(/[^а-яa-z0-9]/g, '');
}

// --- разбор строки -------------------------------------------------------

/**
 * Предварительный анализ одной строки (без контекста сообщения).
 */
/**
 * «зп Сабине 500», «выдал аванс мастерам», «Sabinaga oylik 500» — выплата сотруднику, это расход, а не приход.
 * Признак: рядом со словом «зп/зарплата/аванс/премия/оклад» стоит имя в дательном падеже (Сабине, Малике, мастерам, администратору)
 * или глагол выдачи (выдал, выплатил, перечислил). «зп мужа» (родительный) и «зп на карту» остаются приходом.
 */
var XK_PAY_VERBS = /(^|[^а-яё])(выдал[аи]?|выдан[оы]?|выплатил[аи]?|выплачен[оы]?|выплата|перечислил[аи]?|выдаю|bердим)(?![а-яё])/;
var XK_PAY_PREPS = ['на', 'в', 'во', 'за', 'из', 'от', 'по', 'с', 'со', 'к', 'до', 'при', 'про', 'для', 'без'];
var XK_PAY_NOT_NAME = ['карту', 'карте', 'карточку', 'руки', 'руку', 'работу', 'работе', 'месяц', 'неделю', 'числу', 'счёт', 'счет', 'счету', 'кассу', 'кассе', 'банк', 'банку', 'долг', 'долгу', 'прибавку', 'сегодня', 'вчера', 'утром', 'вечером', 'после', 'вместе', 'тоже', 'уже', 'ещё', 'еще', 'опять', 'снова', 'потом', 'позже', 'ранее',
  'вашу', 'ваше', 'вашей', 'вашем', 'нашу', 'наше', 'нашей', 'мою', 'моё', 'мое', 'моей', 'твою', 'твоё', 'твое', 'твоей', 'свою', 'своё', 'свое', 'своей', 'эту', 'это', 'этой', 'этом', 'такую', 'одну', 'другую', 'всю', 'всем', 'всех', 'нам', 'вам', 'нему', 'неё', 'нее', 'ним', 'ними', 'тебе', 'себе', 'мне'];
// Однозначные слова прихода для бизнеса (салон, магазин): «выручка», «касса», «приход», «поступление», «предоплата», «клиент оплатил».
var XK_BIZ_IN = /(^|[^а-яё])(выручк[а-я]*|поступлен[а-я]*|предоплат[а-я]*|приход(?![а-яё])|клиент[а-я]*\s+(?:оплатил[а-я]*|заплатил[а-я]*|перевел[а-я]*|перевёл[а-я]*|скинул[а-я]*|вернул[а-я]*)|оплата\s+(?:от\s+)?клиент[а-я]*)/;
var XK_BIZ_IN_START = /^\s*(?:касс[ауе]?|наличка в касс[ау])(?![а-яё])/;

function xkSalaryPayee(low) {
  if (XK_PAY_VERBS.test(low)) return true;
  var toks = String(low).split(/[^a-zа-яёʻ’']+/).filter(String), prev = '';
  for (var i = 0; i < toks.length; i++) {
    var t = toks[i];
    var isSal = xkAnyStem(t, XK_SALARY) || xkAnyStem(t, XK_IN_CURRENT);
    if (!isSal && XK_PAY_PREPS.indexOf(prev) < 0 && XK_PAY_NOT_NAME.indexOf(t) < 0 &&
        ((/^[а-яё]{3,}(?:е|у|ю|ам|ям|ой|ей)$/.test(t) && t.length >= 4) || /^[a-zʻ’']{3,}(?:ga|ka|qa)$/.test(t) || /^[а-яё]{3,}(?:га|ка|қа)$/.test(t))) return true;
    prev = t;
  }
  return false;
}

function xkAnalyzeLine(rawLine) {
  var a = { raw: rawLine, kind: 'skip', reason: '', amount: null, category: '', dm: null,
    outMark: false, inMark: false, strong: false, weak: false, pattern: false, range: false, plan: false };
  var line = String(rawLine || '').trim();
  if (!line) { a.reason = 'empty'; return a; }

  var lowFull = xkLower(line);
  a.xMark = line.indexOf('❌') >= 0;
  a.vMark = line.indexOf('✅') >= 0;

  // 3.1 стоп-фильтры
  for (var i = 0; i < XK_STOP_PREFIXES.length; i++) if (line.indexOf(XK_STOP_PREFIXES[i]) === 0) { a.reason = 'task-marker'; return a; }
  if (line.indexOf('=') >= 0) { a.reason = 'formula'; a.formula = true; return a; }
  var plusPairs = (line.match(/\d\s*\+\s*\d/g) || []).length;
  if (plusPairs >= 2) { a.reason = 'formula'; a.formula = true; return a; }
  if (/\+?998[\s\-()]*\d{2}[\s\-()]*\d{3}/.test(line)) { a.reason = 'phone'; return a; }
  if (/\b\d{4}\s?\d{4}\s?\d{4}\s?\d{4}\b/.test(line) || /(^|\D)(8600|9860|5614)\s?\d{4}/.test(line)) { a.reason = 'card'; return a; }

  line = line.replace(/https?:\/\/\S+|www\.\S+|@\w+/gi, ' ');
  line = line.replace(/(^|[^\d:])\d{1,2}:\d{2}(?::\d{2})?(?![\d:])/g, '$1 ');          // время «17:00» — не сумма               // ссылки и @ники — не суммы
  var dated = xkExtractDates(line);
  a.dm = dated.dm;
  var body = xkStripDecor(dated.text).replace(/^\s*\d{1,2}[).]\s*(?=[^\d\s.,])/, ' ').trim(); // «1) …», «2.Принести»
  var low = xkLower(body);

  if (/\d\s*[-–]\s*\d/.test(body)) { a.range = true; a.reason = 'range'; }
  var stop = xkAnyStem(low, XK_STOP_STEMS);
  if (stop) { a.reason = 'stop:' + stop; a.stopped = true; }
  if (!a.stopped && XK_UNIT_RE.test(low)) { a.reason = 'stop:unit'; a.stopped = true; }
  if (!a.stopped && /^\s*(из них|из которых)/.test(low)) { a.reason = 'stop:breakdown'; a.stopped = true; }
  if (xkAnyStem(low, XK_PLAN_STEMS) || XK_PLAN_WORDS.some(function (w) { return xkHasWord(low, w); }) || /\?\s*$/.test(body)) a.plan = true;

  // маркеры направления
  var lead = body.replace(/^[\s❌✅]+/, '');
  a.leadMinus = /^[-–—]\s*\d/.test(lead);
  a.leadPlus = /^\+\s*\d/.test(lead);
  a.outVerb = xkAnyStem(low, XK_OUT_VERBS);
  a.inDep = xkAnyStem(low, XK_IN_DEPOSIT);
  a.inCur = xkAnyStem(low, XK_IN_CURRENT) || XK_BIZ_IN.test(low) || XK_BIZ_IN_START.test(low);
  a.bizIn = XK_BIZ_IN.test(low);                                     // «клиент оплатил» — приход, хотя «оплатил» обычно расход
  a.payee = a.inCur && (xkAnyStem(low, XK_SALARY) || /(^|[^а-яё])(вернул|возврат|возвращ)/.test(low)) && xkSalaryPayee(low);      // «зп Сабине», «вернули клиенту», «вернул долг Малике» — деньги ушли                          // «зп Сабине» — выплата сотруднику (расход)
  a.transfer = !!xkAnyTransfer(low);
  a.strong = a.xMark || a.vMark || a.leadMinus || a.leadPlus || !!a.outVerb || !!a.inDep;
  a.weak = XK_CURRENCY.some(function (c) { return xkHasStem(low, c); });

  var amt = xkFirstAmount(body.replace(/^[-–—+]\s*(?=\d)/, ''));
  a.amount = amt.amount;
  a.restByBalance = xkHasStem(low, 'остальн') && amt.token && !amt.token.grouped && !amt.token.mln;
  if (amt.amount !== null) {
    var t = amt.token, txt = amt.text.trim();
    var before = txt.slice(0, t.index).replace(/[^0-9a-zа-яё]/gi, '');
    var after = txt.slice(t.end).replace(/[^0-9a-zа-яё]/gi, '');
    var digitsElsewhere = /\d/.test(txt.slice(0, t.index) + txt.slice(t.end));
    a.pattern = !digitsElsewhere && (!before || !after) && !!(before || after);
    a.category = xkCleanCategory(amt.text.replace(/^[-–—+]\s*(?=\d)/, ''), t);
  } else {
    a.category = xkCleanCategory(body, null);
  }
  if (a.category && /^[!?.,;:…\s\-–—]+$/.test(a.category)) a.category = '';   // «40!» — без описания
  a.hasDigits = /\d/.test(body);
  a.kind = 'line';
  return a;
}

function xkAnyTransfer(low) {
  for (var i = 0; i < XK_TRANSFER.length; i++) {
    var w = XK_TRANSFER[i];
    if (w.indexOf(' ') >= 0 ? low.indexOf(w) >= 0 : xkHasWord(low, w)) return w;
  }
  return null;
}

// --- нормализация «живых» сообщений: любые форматы → «одна строка = одна трата» ----

var XK_WEEKDAYS = { 'воскресенье': 0, 'понедельник': 1, 'вторник': 2, 'среда': 3, 'среду': 3, 'четверг': 4,
  'пятница': 5, 'пятницу': 5, 'суббота': 6, 'субботу': 6 };
var XK_FILLERS = ['и', 'а', 'еще', 'ещё', 'плюс', 'также', 'потом', 'и еще', 'и ещё', 'сум', 'sum', 'som', "so'm", 'сўм', 'на'];
var XK_MONTH_RE = 'января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря';

function xkPad2(n) { return (n < 10 ? '0' : '') + n; }
function xkDM(d, ref) {
  var t = xkPad2(d.getDate()) + '.' + xkPad2(d.getMonth() + 1);
  return ref && d.getFullYear() !== ref.getFullYear() ? t + '.' + d.getFullYear() : t;   // год — если он не текущий
}
function xkDaysBack(base, n) { var d = new Date(base.getTime()); d.setDate(d.getDate() - n); return d; }

// «сегодня / вчера / позавчера» на русском, узбекском (латиница, кириллица), таджикском и английском (после xkLower)
var XK_DAY0 = ['сегодня', 'bugun', 'бугун', 'today', 'имруз', 'imruz'];
var XK_DAY1 = ['вчера', 'kecha', 'кеча', 'yesterday', 'дируз', 'diruz'];
var XK_DAY2 = ['позавчера', 'парируз', 'pariruz', "o'tgan kuni", 'otgan kuni', 'utgan kuni', 'утган куни'];

/** Даты внутри строки: 16.10, 16/10, 16.10.26, «16 октября», вчера, позавчера, сегодня, «3 дня назад», «в четверг». */
function xkFindDateMarkers(line, msgDate) {
  var low = xkLower(line), out = [], m;
  var re = new RegExp('(^|[^а-яa-z0-9.,/])(' +
    "позавчера|вчера|сегодня|kecha|кеча|bugun|бугун|yesterday|today|дируз|diruz|имруз|imruz|парируз|pariruz|o'tgan kuni|otgan kuni|utgan kuni|утган куни" +
    '|(\\d{1,2})\\s*(?:дня|дней|день)\\s+назад' +
    '|(?:во?\\s+)?(понедельник|вторник|среду|среда|четверг|пятницу|пятница|субботу|суббота|воскресенье)' +
    '|(\\d{1,2})(?:\\.(\\d{2})|\\/(\\d{1,2}))(?:[./](\\d{2,4}))?' +
    '|(\\d{1,2})\\s+(' + XK_MONTH_RE + ')' +
    ')(?![а-яa-z0-9]|[.,]\\d)', 'gi');
  while ((m = re.exec(low)) !== null) {
    var start = m.index + m[1].length, end = start + m[2].length, d = null;
    var w = m[2];
    if (XK_DAY0.indexOf(w) >= 0) d = msgDate;
    else if (XK_DAY1.indexOf(w) >= 0) d = xkDaysBack(msgDate, 1);
    else if (XK_DAY2.indexOf(w) >= 0) d = xkDaysBack(msgDate, 2);
    else if (m[3]) d = xkDaysBack(msgDate, +m[3]);
    else if (m[4]) { var back = (msgDate.getDay() - XK_WEEKDAYS[m[4]] + 7) % 7; d = xkDaysBack(msgDate, back); }
    else if (m[5]) d = xkResolveDate(+m[5], +(m[6] || m[7]) - 1, m[8] ? (+m[8] < 100 ? 2000 + (+m[8]) : +m[8]) : null, msgDate);
    else if (m[9]) {
      var prev = low.slice(0, start).trim().split(/\s+/).pop();
      if (['на', 'к', 'до', 'с', 'со'].indexOf(prev) < 0) d = xkResolveDate(+m[9], XK_MONTHS[m[10]], null, msgDate);
    }
    if (d) out.push({ start: start, end: end, date: d });
  }
  return out;
}

/** Числа строки для нарезки: 10 · 10к · 10 тыс · 10.000 · 10 000 · 1,500,000 · 150000 · 2.5 млн · 15.5 */
function xkItemTokens(seg) {
  var re = /(\d{1,3}(?:[ .]\d{3})+(?!\d)|\d{1,3}(?:,\d{3}){2,}(?!\d)|\d+(?:[.,]\d(?!\d))?)(\s*(?:млрд|миллиард[а-я]*|mlrd|млн|миллион[а-я]*|mln)(?![а-яa-z])|\s?(?:тысяч[а-я]*|тыс[а-я]*\.?|к|k|т)(?![а-яa-z]))?/gi;
  var out = [], m;
  while ((m = re.exec(seg)) !== null) {
    var raw = m[1], suf = (m[2] || '').trim().toLowerCase(), num;
    // время «18:00», возраст, «в 5», «через 10 минут», пароль и код — не суммы: нарезка их не считает
    var raw0 = m[1], before0 = seg.slice(0, m.index), after0 = seg.slice(m.index + m[0].length);
    var grouped0 = /^\d{1,3}([ .]\d{3})+$/.test(raw0) || /^\d{1,3}(,\d{3}){2,}$/.test(raw0);
    var val0 = grouped0 ? parseInt(raw0.replace(/[ .,]/g, ''), 10) : parseFloat(raw0.replace(',', '.'));
    if (parseFloat(raw0.replace(',', '.')) === 0) continue;                       // «0» не сумма
    if (/^:\d{2}/.test(after0) || /\d:$/.test(before0) || xkNonMoneyContext(before0, after0, raw0, val0, grouped0, /^(млн|миллион|mln)/.test(suf))) continue;
    if (/^\d{1,3}(,\d{3}){2,}$/.test(raw)) raw = raw.replace(/,/g, '.');
    if (/^\d{6,8}$/.test(raw) && parseInt(raw, 10) <= XK_MAX) raw = raw.replace(/\B(?=(\d{3})+(?!\d))/g, '.'); // 150000 → 150.000
    if (/^(млрд|миллиард|mlrd)/.test(suf)) num = raw + ' млрд';
    else if (/^(млн|миллион|mln)/.test(suf)) num = raw + ' млн';
    else num = raw;                                                         // к/k/т/тыс — тысячи и так по правилу <10 000
    out.push({ type: 'N', start: m.index, end: m.index + m[0].length, text: num });
  }
  return out;
}

function xkIsJunkLabel(t) {
  var w = xkLower(t).replace(/[^а-яa-z' ]/g, ' ').replace(/\s+/g, ' ').trim();
  return !w || XK_FILLERS.indexOf(w) >= 0;
}

function xkTrimLabel(t) {
  var w = String(t).replace(/[;,:=+—–\-•·▪*]+/g, ' ').replace(/\s+/g, ' ').trim();
  var parts = w.split(' ');
  while (parts.length && XK_FILLERS.indexOf(xkLower(parts[0])) >= 0) parts.shift();
  while (parts.length && XK_FILLERS.indexOf(xkLower(parts[parts.length - 1])) >= 0) parts.pop();
  return parts.join(' ');
}

/** Одиночная сумма: «150000» → «150.000», «1,500,000» → «1.500.000». */
function xkNormalizeNumbers(seg) {
  return seg.replace(/(^|[^\d.,])(\d{1,3}(?:,\d{3}){2,}|\d{6,8})(?![\d.,]\d)/g, function (m, pre, num) {
    if (/,/.test(num)) return pre + num.replace(/,/g, '.');
    return parseInt(num, 10) <= XK_MAX ? pre + num.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : m;
  });
}

/** Отрезок строки → список трат «сумма метка». Пары подбираются так, чтобы сирот было меньше. */
/** Кусок списка с ровно одной суммой → «сумма метка» (метки нет — просто сумма: бот спросит «На что?»). null — кусок не годится. */
function xkOneChunk(p) {
  var n = xkItemTokens(p)[0];
  var v = /^\d{1,3}(\.\d{3})+$/.test(n.text) ? parseInt(n.text.replace(/\./g, ''), 10) : parseFloat(String(n.text).replace(',', '.'));
  if (xkNonMoneyContext(p.slice(0, n.start), p.slice(n.end), n.text, v, /\.\d{3}/.test(n.text), / млн/.test(n.text))) return null;     // «в 5», «через 10 минут» — не трата
  var w = p.slice(0, n.start) + ' ' + p.slice(n.end);
  w = xkIsJunkLabel(w) ? '' : xkTrimLabel(w);
  return w ? n.text + ' ' + w : n.text;
}

function xkSplitItems(seg) {
  var nums = xkItemTokens(seg);
  if (nums.length <= 1) return null;
  // список через запятую или «;»: в каждом куске ровно одна сумма — каждый кусок своя трата, порядок слов не важен
  // («30 такси, 40 лапша, диван 50, 400000 бетон, 500т»). Иначе — прежняя нарезка.
  var parts = String(seg).split(/\s*[;,]\s+/);
  if (parts.length >= 2 && parts.every(function (pt) { return xkItemTokens(pt).length === 1; })) {
    var byComma = parts.map(xkOneChunk);
    if (byComma.every(function (x) { return x !== null; })) return byComma;
  }
  var toks = [], pos = 0;
  nums.forEach(function (n) {
    var w = seg.slice(pos, n.start);
    if (!xkIsJunkLabel(w)) toks.push({ type: 'W', text: xkTrimLabel(w) });
    toks.push(n); pos = n.end;
  });
  var tail = seg.slice(pos);
  if (!xkIsJunkLabel(tail)) toks.push({ type: 'W', text: xkTrimLabel(tail) });
  // «40 лапша диван 50 400000 бетон»: между двумя суммами несколько слов, а следующая сумма осталась без подписи справа —
  // последнее слово становится её подписью («диван 50»), остальное остаётся подписью предыдущей («40 лапша»)
  for (var q = 1; q < toks.length - 1; q++) {
    if (toks[q].type === 'W' && toks[q - 1].type === 'N' && toks[q + 1].type === 'N' && (q + 2 >= toks.length || toks[q + 2].type === 'N')) {
      var ws = String(toks[q].text).trim().split(/\s+/);
      if (ws.length >= 2) {
        toks.splice(q, 1, { type: 'W', text: ws.slice(0, -1).join(' ') }, { type: 'W', text: ws[ws.length - 1] });
        q++;
      }
    }
  }
  // f(i) — максимум пар с позиции i; при равенстве — пара с текущим токеном (держим ритм слева)
  var memo = {};
  function f(i) {
    if (i >= toks.length - 1) return 0;
    if (memo[i] !== undefined) return memo[i];
    var skip = f(i + 1), take = toks[i].type !== toks[i + 1].type ? 1 + f(i + 2) : -1;
    return (memo[i] = Math.max(skip, take));
  }
  // осторожность: если какой-то сумме не нашлось описания («38 на 4», номер карты) или в строке
  // есть «штучные» числа 1–2 («+ 2 костюма») — строку не режем, это скорее фраза, чем список
  if (nums.some(function (n) { return /^[12]$/.test(n.text); })) return null;
  var items = [], i = 0, orphans = 0;
  while (i < toks.length) {
    var canPair = i + 1 < toks.length && toks[i].type !== toks[i + 1].type;
    if (canPair && 1 + f(i + 2) >= f(i + 1)) {
      var n = toks[i].type === 'N' ? toks[i] : toks[i + 1], w = toks[i].type === 'W' ? toks[i] : toks[i + 1];
      items.push(n.text + ' ' + w.text); i += 2;
    } else {
      if (toks[i].type === 'N') { orphans++; items.push(toks[i].text); }       // сумма без подписи не теряется: бот спросит «На что?»
      i++;
    }
  }
  // сироты разрешены только в явном списке (минимум две полные пары) и не больше двух — иначе это скорее фраза, чем список
  if (orphans && (items.length - orphans < 1 || orphans > 3)) return null;
  return items;
}

/**
 * Живой режим: приводит сообщение к виду «одна строка — одна трата», даты — к заголовкам «ДД.ММ»
 * или к «(ДД.ММ)» у строки. Лог депозита, формулы, планы, скобки-расшифровки не режутся.
 * @return {lines: [{text, src?}], reshaped: bool}
 */
function xkNormalizeLive(text, msgDate) {
  var src = String(text || '').split(/\r?\n/), out = [], reshaped = false;
  var depositLike = /[❌✅]|(^|[^а-я])(стало|стлало|осталось|было)([^а-я]|$)/i.test(text);
  src.forEach(function (line) {
    var raw = line;
    var t = line.replace(/^\s*(?:[•·▪*]|\d{1,2}\)|\d{1,2}\.(?=\s))\s*/, '');     // «• », «1) », «1. »
    t = t.replace(/^\s*[—–]\s*(?=\d)/, '-').replace(/^\s*[—–-]\s+(?=[^\d\s])/, ''); // «— 30», «- хлеб 10»
    var low = xkLower(t);
    var marks = xkFindDateMarkers(t, msgDate);
    t = t.replace(/https?:\/\/\S+|www\.\S+|@\w+/gi, ' ');
    var frozen = depositLike || /[()]/.test(t) ||
      XK_STOP_PREFIXES.some(function (p) { return line.trim().indexOf(p) === 0; }) ||
      /\b\d{4}\s?\d{4}\s?\d{4}\s?\d{4}\b/.test(t) || /(^|\D)(8600|9860|5614)\s?\d{4}/.test(t) ||
      /(^|[^а-я])(скинул|закинул|скидывал|добавил|поставил|положил|отправил|перевел|перевёл)/i.test(low) || /\d\s*[=]|=\s*\d/.test(t) && /\d\s*\+\s*\d/.test(t) ||
      (t.match(/\d\s*\+\s*\d/g) || []).length >= 2 || /\d\s*[-–]\s*\d/.test(t) || XK_UNIT_RE.test(low) ||
      xkAnyStem(low, XK_PLAN_STEMS) || XK_PLAN_WORDS.some(function (w) { return xkHasWord(low, w); }) ||
      /\?\s*$/.test(t) || xkAnyStem(low, XK_STOP_STEMS) || xkAnyStem(low, XK_OUT_VERBS);
    if (frozen) {
      // не режем, но относительные даты превращаем в «(ДД.ММ)»
      if (marks.length && !depositLike) {
        var r = t, shift = 0;
        marks.forEach(function (mk) {
          var rep = '(' + xkDM(mk.date, msgDate) + ')';
          r = r.slice(0, mk.start + shift) + rep + r.slice(mk.end + shift); shift += rep.length - (mk.end - mk.start);
        });
        out.push({ text: r }); reshaped = true;
      } else out.push({ text: line });
      return;
    }
    // «хлеб=10» — не формула: равно как разделитель
    t = t.replace(/([а-яa-z])\s*=\s*(?=\d)/gi, '$1 ');
    // разрезаем строку по датам: дата перед тратами — заголовок; дата в конце — к тратам перед ней
    var segs = [], pos = 0, pendingHeader = null;
    marks = xkFindDateMarkers(t, msgDate);
    marks.forEach(function (mk) {
      segs.push({ text: t.slice(pos, mk.start), header: pendingHeader });
      pendingHeader = mk.date; pos = mk.end;
    });
    segs.push({ text: t.slice(pos), header: pendingHeader });
    // «121 вчера в аптеке»: после даты нет новой суммы — дата относится к фразе перед ней
    for (var k = segs.length - 1; k >= 1; k--) {
      if (!/\d/.test(segs[k].text) && /[а-яa-z]/i.test(segs[k].text) && /\d/.test(segs[k - 1].text)) {
        segs[k - 1].text += ' ' + segs[k].text;
        segs[k - 1].inlineDate = segs[k].header;
        segs[k].text = ''; segs[k].header = null;
      }
    }
    var lastSeg = segs[segs.length - 1];
    var trailingDate = null;
    var itemsBefore = segs.slice(0, -1).some(function (sg) { return /\d/.test(sg.text); });
    // дата в конце строки, после трат («хлеб 10 такси 20 вчера») — относится к ним; одна дата в строке — заголовок
    if (marks.length && itemsBefore && !/[а-яa-z0-9]/i.test(lastSeg.text)) { trailingDate = lastSeg.header; lastSeg.header = null; }
    var produced = [], splitHappened = false, leadPlus = /^\s*\+\s*\d/.test(t);
    segs.forEach(function (sg, k) {
      var body = sg.text.trim();
      // дата одна (или со словом «расходы») — заголовок для следующих строк;
      // дата рядом с тратами в той же строке — только для этих трат
      var ownDate = sg.header && /\d/.test(body) ? sg.header : null;
      if (sg.header && !ownDate) produced.push({ text: xkDM(sg.header, msgDate), header: true });
      if (!body) return;
      var items = xkSplitItems(body);
      var dd = sg.inlineDate || ownDate;
      var dsuf = dd ? ' (' + xkDM(dd, msgDate) + ')' : '';
      if (items) {
        splitHappened = true;
        items.forEach(function (it, j) { produced.push({ text: (leadPlus && k === 0 && j === 0 ? '+' : '') + it + dsuf }); });
      } else produced.push({ text: xkNormalizeNumbers(body) + dsuf });
    });
    if (trailingDate) {
      // дата в конце относится ко всем тратам строки без своей даты
      var lastHeaderIdx = -1;
      produced.forEach(function (p, idx) { if (p.header) lastHeaderIdx = idx; });
      produced.forEach(function (p, idx) { if (!p.header && idx > lastHeaderIdx) p.text += ' (' + xkDM(trailingDate, msgDate) + ')'; });
    }
    if (marks.length || splitHappened) reshaped = true;
    produced.forEach(function (p) { out.push({ text: p.text, src: splitHappened || marks.length ? raw.trim() : undefined }); });
  });
  return { lines: out, reshaped: reshaped };
}

// --- разбор сообщения ----------------------------------------------------

var XK_DEFAULT_CATS = ['Снятие с депозита', 'Пополнение депозита', 'Без описания', 'Изменение баланса без описания'];

/**
 * @param msg   {id, date: Date, author: string, text: string}
 * @param index {keyMsgs: {key: [msgId,...]}, msgKeys: {...}} — строки ДРУГИХ сообщений, уже лежащие в таблице
 * @return {rows, updates, debug, isDeposit, listContext}
 *   rows    — новые строки для записи
 *   updates — уточнения для уже записанных строк (перепост с более подробным описанием)
 */
/**
 * opts.relaxed = true — живой режим (правила семьи): любая строка с суммой в группе — расход,
 * «+» или слова зарплаты — приход в депозит. Импорт архива идёт в строгом режиме,
 * чтобы старые сравнения цен и планы не попали в траты.
 */
function xkParseMessage(msg, index, opts) {
  var relaxed = !!(opts && opts.relaxed);
  var text = String(msg.text || '');
  var norm = relaxed ? xkNormalizeLive(text, msg.date) : { lines: text.split(/\r?\n/).map(function (l) { return { text: l }; }), reshaped: false };
  // «снял с депозита 500000», «перевёл на депозит 1000000»: такие строки нормализация не трогает, а голые 6–8 цифр парсер считает номером
  if (relaxed) norm.lines.forEach(function (o) { if (xkDepositMove(xkLower(o.text))) o.text = xkNormalizeNumbers(o.text); });
  var info = norm.lines.map(function (o) { return { raw: o.text, src: o.src, a: xkAnalyzeLine(o.text) }; });

  // --- контекст сообщения
  var balances = 0, marks = 0, patternLines = 0, numericLines = 0, rangeLines = 0, contentLines = 0;
  info.forEach(function (it) {
    var raw = it.raw.trim();
    if (!raw) return;
    it.balance = xkBalanceOf(raw);
    it.header = xkDateHeader(raw, msg.date);
    if (it.balance !== null) { it.balKind = xkBalanceKind(raw); balances++; return; }
    if (it.header || it.a.formula) return;
    contentLines++;
    if (it.a.xMark || it.a.vMark) marks++;
    if (it.a.range && it.a.hasDigits) rangeLines++;
    if (it.a.amount !== null && !it.a.stopped) {
      numericLines++;
      if ((it.a.pattern || it.a.weak) && !it.a.range && !it.a.plan) patternLines++;
    }
  });
  var isDeposit = balances > 0 || marks > 0;
  if (isDeposit) info.forEach(function (it) {
    if (it.balance === null && !it.header) {
      var b = xkIsBareBigNumber(it.raw);
      if (b !== null) { it.balance = b; it.balKind = 'now'; }
    }
  });
  var planMessage = rangeLines >= 2 && rangeLines / Math.max(1, numericLines + rangeLines) >= 0.3;
  var listContext = !planMessage && patternLines >= 2 && patternLines / Math.max(1, contentLines) >= 0.3;

  // Блоки «текущих» строк, разделённые строками-формулами. Если более поздний блок состоит только
  // из сумм, уже встречавшихся выше («За машину 89 / За такси 50 …» после «89 машинка / 50 такси»),
  // это расшифровка «кто платит», а не новые траты.
  var blockOf = [], blockAmounts = [[]], b = 0;
  info.forEach(function (it, k) {
    if (it.a.formula) { b++; blockAmounts[b] = []; }
    blockOf[k] = b;
    if (it.a.kind === 'line' && it.a.amount !== null && !it.a.stopped && !it.a.range && it.balance == null) blockAmounts[b].push(it.a.amount);
  });
  var blockIsRepeat = [], pool = {};
  blockAmounts.forEach(function (arr, k) {
    var avail = {}; Object.keys(pool).forEach(function (x) { avail[x] = pool[x]; });
    var repeat = k > 0 && arr.length >= 2 && arr.every(function (v) { if (avail[v] > 0) { avail[v]--; return true; } return false; });
    blockIsRepeat[k] = repeat;
    if (!repeat) arr.forEach(function (v) { pool[v] = (pool[v] || 0) + 1; });
  });
  var curBlockIdx = 0;

  var entries = [], debug = [], depBalance = null;
  var curDate = msg.date, curDateExplicit = false;
  var prevBal = null, block = [];

  function sumSigned(list) {
    return list.reduce(function (s, e) { return s + (e.amount === null ? 0 : (e.dir === 'in' ? 1 : -1) * e.amount); }, 0);
  }
  function drop(e, why) { e.dropped = true; debug.push([e.original, why]); }

  function closeBlock(newBal, kind, rawBal) {
    var live = block.filter(function (e) { return !e.dropped; });
    var req = live.filter(function (e) { return !e.optional; });
    var opt = live.filter(function (e) { return e.optional; });
    var missing = req.filter(function (e) { return e.amount === null; });
    if (prevBal !== null && newBal !== null && kind !== 'was') {
      var delta = newBal - prevBal;
      var resReq = delta - sumSigned(req);
      if (missing.length === 1) {
        // одна строка без суммы — сумма = разница баланса; расшифровки рядом не считаем
        if (resReq !== 0 && Math.abs(resReq) <= XK_MAX) {
          var e = missing[0];
          e.amount = Math.abs(resReq); e.dir = resReq > 0 ? 'in' : 'out'; e.inferred = true;
        }
        opt.forEach(function (o) { drop(o, 'breakdown (balance)'); });
      } else if (missing.length === 0) {
        if (resReq === 0) opt.forEach(function (o) { drop(o, 'breakdown (balance)'); });
        else if (opt.length && delta - sumSigned(req.concat(opt)) === 0) { /* расшифровки и есть операции */ }
        else {
          if (opt.length) opt.forEach(function (o) { drop(o, 'breakdown (balance mismatch)'); });
          if (!req.length) {
            // баланс изменился, а строк нет: «4.300.000 было … Осталось 3.800.000»
            var imp = { amount: Math.abs(resReq), dir: resReq > 0 ? 'in' : 'out', transfer: false,
              category: 'Изменение баланса без описания', original: String(rawBal || '').trim(), date: curDate,
              explicitDate: curDateExplicit, contour: 'Депозит', prevBal: prevBal, inferred: true, flag: '' };
            entries.push(imp); live.push(imp);
          } else {
            if (Math.abs(resReq) >= 10000)
              req.forEach(function (x) { x.flag = x.flag || ('баланс не сходится на ' + xkFmt(Math.abs(resReq))); });
          }
        }
      }
    } else if (newBal !== null) {
      // начало лога: проверить нечем — расшифровки без маркеров не берём
      opt.forEach(function (o) { drop(o, 'breakdown (no balance)'); });
    } else {
      opt.forEach(function (o) { drop(o, 'breakdown (no closing balance)'); });
    }
    live.forEach(function (e) { e.nextBal = newBal; });
    block = [];
    if (newBal !== null) prevBal = newBal;
  }

  function pushEntry(a, raw, dep, optional) {
    var dir;
    if (a.xMark) dir = 'out';
    else if (a.vMark) dir = 'in';
    else if (dep) dir = a.outVerb ? 'out' : (a.inDep || a.leadPlus) ? 'in' : 'out';
    else if (relaxed) dir = (a.leadPlus || (a.inCur && (!a.outVerb || a.bizIn) && !a.leadMinus && !a.payee)) ? 'in' : 'out';
    else dir = (a.inCur && (!a.outVerb || a.bizIn) && !a.leadMinus && !a.payee) ? 'in' : 'out';
    var lineDate = curDate, lineExplicit = curDateExplicit;
    if (a.dm) {
      var r = xkResolveDate(a.dm.d, a.dm.m, a.dm.y, msg.date);
      if (r) {
        lineDate = r; lineExplicit = true;
        // дату «протягиваем» на следующие строки только если она не раньше даты сообщения
        // (сообщение дописывали позже); в перепостах старые даты не должны тянуться вниз
        if (xkDayKey(r) >= xkDayKey(msg.date)) { curDate = r; curDateExplicit = false; } // протянутая дата — не «явная»
      }
    }
    var e = { amount: a.amount, dir: dir, transfer: a.transfer, category: a.category, original: raw.trim(),
      date: lineDate, explicitDate: lineExplicit, contour: (dep || (relaxed && dir === 'in')) ? 'Депозит' : 'Текущие', prevBal: prevBal,
      needLabel: dep && !a.category, optional: !!optional, flag: '' };
    if (dep) block.push(e);
    entries.push(e);
    return e;
  }

  for (var i = 0; i < info.length; i++) {
    var it = info[i], a = it.a, raw = it.raw.trim();
    curBlockIdx = blockOf[i];
    if (!raw) continue;
    if (it.header) { curDate = it.header; curDateExplicit = true; debug.push([raw, 'date-header']); continue; }

    if (it.balance !== null && isDeposit) {
      // «❌300.000 (свет) стало 23.945.000» — операция и баланс в одной строке
      var split = raw.split(/\s(?=(?:стало|стлало|осталось)\s)/i);
      if (split.length > 1) {
        var sub = xkAnalyzeLine(split[0]);
        if (sub.amount !== null && sub.strong) pushEntry(sub, split[0], true, false);
      }
      closeBlock(it.balance, it.balKind, raw);
      debug.push([raw, 'balance ' + it.balance]);
      continue;
    }
    if (a.kind !== 'line') {
      debug.push([raw, a.reason]);
      // «Сняла 116 обувь +63 =179» в логе депозита — сумму восстановим по балансу
      if (isDeposit && a.formula && /^[\s❌✅]*(сняла|сняли|скинула|скинули|взяли|взяла)/i.test(xkStripDecor(raw))) {
        var fa = xkAnalyzeLine(raw.replace(/[=+].*$/, ''));
        fa.amount = null; pushEntry(fa, raw, true, false);
      }
      continue;
    }
    if (a.stopped) { debug.push([raw, a.reason]); continue; }
    if (a.range) { debug.push([raw, 'range']); continue; }

    if (isDeposit) {
      var last = block.length ? block[block.length - 1] : null;
      if (a.amount === null) {
        if (a.strong && !a.plan) { pushEntry(a, raw, true, false); debug.push([raw, 'deposit, amount by balance']); }
        else if (!a.hasDigits && last && last.needLabel && !a.plan) {
          last.category = a.category; last.needLabel = false; last.original += ' / ' + raw;
          debug.push([raw, 'label for previous']);
        } else debug.push([raw, 'no amount']);
        continue;
      }
      // «❌Исе на вещи» + «150.000(18.03)» на следующей строке
      if (!a.strong && !a.category && last && last.amount === null && !last.dropped) {
        last.amount = a.amount; last.original += ' / ' + raw;
        if (a.dm) { var rd = xkResolveDate(a.dm.d, a.dm.m, a.dm.y, msg.date); if (rd) { last.date = rd; last.explicitDate = true; curDate = rd; curDateExplicit = true; } }
        debug.push([raw, 'amount for previous']);
        continue;
      }
      if (a.plan && !a.strong) { debug.push([raw, 'plan']); continue; }
      if (/^(в общем|итого|всего|короче)/.test(xkLower(xkStripDecor(raw)).trim())) { debug.push([raw, 'summary']); continue; }
      if (a.restByBalance && a.strong) { a.amount = null; pushEntry(a, raw, true, false); debug.push([raw, 'rest -> by balance']); continue; }
      // строки без маркера внутри лога — возможно расшифровка; решит баланс
      pushEntry(a, raw, true, !a.strong);
      continue;
    }

    // --- Текущие
    if (a.amount === null) { debug.push([raw, 'no amount']); continue; }
    if (curBlockIdx > 0 && blockIsRepeat[curBlockIdx]) { debug.push([raw, 'breakdown of earlier block']); continue; }
    // «Депозит 15 400 000» / «остаток на депозите 15400000» — остаток словами: уходит в автосверку
    if (relaxed && !a.plan && xkDepositBalanceLine(raw, a.amount)) { depBalance = a.amount; debug.push([raw, 'deposit balance ' + a.amount]); continue; }
    var accept = relaxed ? !a.plan : ((a.strong && !a.plan) || (listContext && (a.pattern || a.weak) && !a.plan));
    if (!accept) { debug.push([raw, a.plan ? 'plan' : 'no context']); continue; }
    if (XK_SUMMARY_LABELS.indexOf(xkLower(a.category)) >= 0) { debug.push([raw, 'summary']); continue; }
    // «пополнил депозит», «положил на вклад», «снял с депозита на ремонт» — операции депозита (в живом режиме)
    var depMove = relaxed ? xkDepositMove(xkLower(raw)) : null;
    if (depMove) {
      var dm0 = pushEntry(a, raw, false, false);
      dm0.contour = 'Депозит'; dm0.dir = depMove; dm0.transfer = false;
      dm0.category = xkDepositCategory(a.category, depMove);
      debug.push([raw, 'deposit ' + depMove]);
      continue;
    }
    if (xkHasStem(xkLower(raw), 'с депозита') || xkHasStem(xkLower(raw), 'на депозит')) { debug.push([raw, 'deposit mention']); continue; }
    if (!a.category) {
      var prev = i > 0 ? info[i - 1] : null;
      if (prev && prev.raw.trim() && prev.a.kind === 'line' && !prev.a.hasDigits && !prev.header) a.category = prev.a.category;
    }
    if (!a.category && !a.strong && !relaxed) { debug.push([raw, 'no label']); continue; }
    var e0 = pushEntry(a, raw, false, false);
    if (it.src && it.src !== raw) e0.original = raw + '  ⟵ ' + (it.src.length > 70 ? it.src.slice(0, 70) + '…' : it.src);
  }
  closeBlock(null, 'now', '');

  // --- ключи
  var counts = {}, keysThisMsg = [];
  entries.forEach(function (e) {
    if (e.amount === null || e.dropped) return;
    var key;
    if (e.contour === 'Депозит') {
      var anchor = e.prevBal !== null ? 'P' + e.prevBal : (e.nextBal != null ? 'N' + e.nextBal : 'T' + xkNormKey(e.original));
      key = 'D|' + e.dir + '|' + e.amount + '|' + anchor;
    } else {
      key = 'T|' + e.amount + '|' + xkNormKey(e.original);
    }
    counts[key] = (counts[key] || 0) + 1;
    e.key = key + '|' + counts[key];
    keysThisMsg.push(e.key);
  });

  // текущие строки считаем дублем, только если сообщение — перепост (≥2 совпадения с одним старым)
  var repostOf = {};
  if (index) {
    var hits = {};
    keysThisMsg.forEach(function (k) {
      (index.keyMsgs[k] || []).forEach(function (mid) { if (String(mid) !== String(msg.id)) hits[mid] = (hits[mid] || 0) + 1; });
    });
    Object.keys(hits).forEach(function (mid) {
      if (!relaxed) { if (hits[mid] >= 2) repostOf[mid] = true; return; }
      // Живой режим: перепост — только «выросшая копия» свежего списка: всё старое сообщение целиком
      // внутри нового, в новом есть ещё строки, старое не старше 3 дней. Повтор одинаковых трат
      // («11 такси / 15 обед» каждый день) или повторная отправка того же списка — НЕ дубль.
      var oldKeys = Object.keys(index.msgKeys[mid] || {}).filter(function (k) { return k.charAt(0) === 'T' || k.indexOf('|T') > 0; });
      var od = index.msgDates[mid];
      var fresh = od instanceof Date && Math.abs(msg.date - od) <= 3 * 86400000;
      if (fresh && oldKeys.length >= 2 && hits[mid] >= oldKeys.length && keysThisMsg.length > oldKeys.length) repostOf[mid] = true;
    });
  }

  var rows = [], updates = [];
  entries.forEach(function (e) {
    if (e.amount === null || e.dropped || !e.key) return;
    var cat = e.category || (e.contour === 'Депозит' ? (e.dir === 'in' ? 'Пополнение депозита' : 'Снятие с депозита') : 'Без описания');
    // «на продукты, на праздник и вам на расходы» — это траты, а не чистый перевод
    var type = e.dir === 'in' ? 'Доход' : (e.transfer && !xkIsMixedPurpose(cat) ? 'Перевод на карту' : 'Расход');
    var flag = e.flag || '';                                   // проблемы — подсвечиваются
    var note = e.inferred ? 'сумма по разнице баланса' : '';   // пояснения — без подсветки
    if (e.contour === 'Текущие' && e.amount >= 2000000) flag = (flag ? flag + '; ' : '') + 'крупная сумма — проверь';
    var row = { date: e.date, explicitDate: !!e.explicitDate, type: type, amount: e.amount, category: cat,
      author: msg.author, contour: e.contour, msgId: msg.id, original: e.original, key: e.key, flag: flag, note: note };

    if (index && index.keyMsgs[e.key]) {
      var owners = index.keyMsgs[e.key].filter(function (mid) { return String(mid) !== String(msg.id); });
      var strictKey = e.key.charAt(0) === 'D' && e.key.split('|')[3].charAt(0) !== 'T';
      if (owners.length && (strictKey || owners.some(function (o) { return repostOf[o]; }))) {
        debug.push([e.original, 'duplicate of msg ' + owners[0]]);
        if (XK_DEFAULT_CATS.indexOf(cat) < 0) updates.push({ key: e.key, ownerMsgId: owners[0], category: cat, type: type, original: e.original });
        return;
      }
    }
    rows.push(row);
  });
  return { rows: rows, updates: updates, debug: debug, isDeposit: isDeposit, listContext: listContext,
    lastBalance: balances > 0 ? prevBal : depBalance, reshaped: norm.reshaped };
}

/** Несколько назначений в одной строке («продукты, такси и вам на карту»). */
function xkIsMixedPurpose(cat) {
  var parts = String(cat || '').split(/\s*[,;]\s*|\s+и\s+/).filter(function (p) { return /[а-яa-z]{2,}/i.test(p); });
  return parts.length >= 2;
}

function xkDayKey(d) { return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); }

function xkFmt(n) {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** Пустой индекс для дедупликации. */
function xkNewIndex() { return { keyMsgs: {}, msgKeys: {}, msgDates: {} }; }
function xkIndexAdd(index, msgId, key, date) {
  (index.keyMsgs[key] = index.keyMsgs[key] || []).push(msgId);
  (index.msgKeys[msgId] = index.msgKeys[msgId] || {})[key] = true;
  if (date instanceof Date && !index.msgDates[msgId]) index.msgDates[msgId] = date;
}

// --- разбор экспорта Telegram (messages.html) ----------------------------

function xkDecodeHtml(s) {
  return s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, function (m, c) { return String.fromCharCode(+c); })
    .replace(/&amp;/g, '&');
}

/** Дата из title: «25 января 2025, 12:52:53» или «25.01.2025 12:52:53 UTC+05:00». */
function xkParseExportDate(title) {
  var m = title.match(/(\d{1,2})\s+([а-я]+)\s+(\d{4}),\s*(\d{1,2}):(\d{2}):(\d{2})/i);
  if (m && XK_MONTHS[m[2].toLowerCase()] !== undefined)
    return new Date(+m[3], XK_MONTHS[m[2].toLowerCase()], +m[1], +m[4], +m[5], +m[6]);
  m = title.match(/(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2}):(\d{2}):(\d{2})/);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +m[6]);
  return null;
}

/**
 * @param html содержимое messages.html (можно склеить messages.html + messages2.html …)
 * @param authorMap {'Имя в экспорте': 'Мирфайз'}
 */
function xkParseExportHtml(html, authorMap) {
  var parts = html.split(/<div class="message default clearfix( joined)?" id="message/);
  var out = [], lastAuthor = '';
  for (var i = 1; i < parts.length; i++) {
    var p = parts[i];
    if (p === undefined || p === ' joined') continue;
    var idm = p.match(/^(-?\d+)"/);
    if (!idm) continue;
    var block = p.split(/<div class="message service/)[0];
    var dm = block.match(/class="pull_right date details" title="([^"]+)"/);
    var fm = block.match(/<div class="from_name">\s*([\s\S]*?)\s*<\/div>/);
    if (fm && !/<div class="forwarded/.test(block.slice(0, block.indexOf(fm[0])))) lastAuthor = xkDecodeHtml(fm[1]).replace(/\s+/g, ' ').trim();
    var tm = block.match(/<div class="text">([\s\S]*?)<\/div>/);
    var text = tm ? xkDecodeHtml(tm[1]).trim() : '';
    var date = dm ? xkParseExportDate(dm[1]) : null;
    if (!date) continue;
    out.push({ id: +idm[1], date: date, author: (authorMap && authorMap[lastAuthor]) || lastAuthor, text: text });
  }
  out.sort(function (a, b) { return a.date - b.date || a.id - b.id; });
  return out;
}

/** Полный прогон архива с дедупликацией и уточнением описаний из поздних перепостов. */
function xkParseArchive(messages, out) {
  var index = xkNewIndex(), rows = [], byKey = {};
  out = out || {};
  messages.forEach(function (m) {
    if (!m.text) return;
    var r = xkParseMessage(m, index);
    if (r.lastBalance !== null) { out.lastBalance = r.lastBalance; out.lastBalanceDate = m.date; out.lastBalanceMsgId = m.id; }
    r.rows.forEach(function (row) { rows.push(row); byKey[row.msgId + '#' + row.key] = row; xkIndexAdd(index, m.id, row.key); });
    r.updates.forEach(function (u) {
      var row = byKey[u.ownerMsgId + '#' + u.key];
      if (!row || row.original === u.original) return;
      if (XK_DEFAULT_CATS.indexOf(row.category) >= 0 || u.original.length > row.original.length) {
        row.category = u.category; row.type = u.type; row.original = u.original;
      }
    });
  });
  return rows;
}

// --- живой режим: одно сообщение против текущего содержимого таблицы ----------

/**
 * Чистая логика обработки входящего/отредактированного сообщения.
 * @param stored  массив уже записанных строк [{msgId, key, date, category, original, type}, ...]
 * @param msg     {id, date, author, text}
 * @param opts    {isEdit: bool, editDate: Date}
 * @return {deleteIdx: [i...], add: [row...], update: [{idx, type, category, original}]}
 */
function xkApplyMessage(stored, msg, opts) {
  opts = opts || {};
  var index = xkNewIndex(), old = [], oldDates = {}, byOwnerKey = {}, oldByCat = {};
  for (var i = 0; i < stored.length; i++) {
    var r = stored[i];
    if (String(r.msgId) === String(msg.id)) {
      old.push(i); oldDates[r.key] = r.date;
      (oldByCat[xkLower(r.category)] = oldByCat[xkLower(r.category)] || []).push(r.date);
      continue;
    }
    xkIndexAdd(index, String(r.msgId), r.key, r.date);
    byOwnerKey[String(r.msgId) + '#' + r.key] = i;
  }
  var res = { deleteIdx: old, add: [], update: [], lastBalance: null, duplicateOf: null };
  if (!msg.text) return res;
  var curQ = [], srcText = msg.text;
  if (opts.multicur && opts.relaxed !== false) { try { srcText = xkCurRewrite(msg.text, msg.date, curQ); } catch (e) { srcText = msg.text; curQ = []; } }
  var parsed = xkParseMessage({ id: String(msg.id), date: msg.date, author: msg.author, text: xkPreprocess(opts.relaxed !== false ? xkLiveNumbers(srcText) : srcText) }, index,
    { relaxed: opts.relaxed !== false });
  if (curQ.length) xkCurAttach(parsed.rows, curQ);
  res.lastBalance = parsed.lastBalance;
  res.reshaped = parsed.reshaped;
  // Повтор уже записанного списка (переслали / скопировали то же самое): все траты сообщения —
  // те же дата, сумма и описание, что уже есть в таблице от других сообщений. Не пишем второй раз.
  // /записать (opts.force) пишет всё равно.
  if (opts.relaxed !== false && !opts.force) {
    var dup = xkFindContentDuplicate(stored, String(msg.id), parsed.rows);
    if (dup) { res.duplicateOf = dup; parsed.rows = []; parsed.updates = []; }
  }
  parsed.rows.forEach(function (row) {
    row.msgId = msg.id;
    if (row.explicitDate) { /* дата написана в сообщении («16.10», «(15.10)») — она главнее всего */ }
    else if (oldDates[row.key]) row.date = oldDates[row.key];                  // строка была и раньше
    else if ((oldByCat[xkLower(row.category)] || []).length) row.date = oldByCat[xkLower(row.category)].shift(); // та же трата, поменяли сумму
    else if (opts.isEdit && opts.editDate) row.date = opts.editDate;            // дописана при редактировании
    res.add.push(row);
  });
  parsed.updates.forEach(function (u) {
    var idx = byOwnerKey[String(u.ownerMsgId) + '#' + u.key];
    if (idx === undefined) return;
    var cur = stored[idx];
    if (cur.original === u.original) return;
    if (XK_DEFAULT_CATS.indexOf(cur.category) >= 0 || u.original.length > String(cur.original).length)
      res.update.push({ idx: idx, type: u.type, category: u.category, original: u.original });
  });
  return res;
}

/** Подпись траты для сравнения копий: день · сумма · описание. */
function xkSig(r) { return xkDayStr(r.date) + '|' + Number(r.amount) + '|' + xkNormKey(r.category); }

/**
 * Если ВСЕ траты сообщения (минимум 2, только «Текущие») уже записаны из других сообщений
 * с той же датой, суммой и описанием — это копия. Возвращает {msgIds, authors, count} или null.
 */
function xkFindContentDuplicate(stored, msgId, rows) {
  var cur = rows.filter(function (r) { return r.contour === 'Текущие'; });
  if (cur.length < 2 || cur.length !== rows.length) return null;
  var pool = {}, owners = {};
  stored.forEach(function (r) {
    if (String(r.msgId) === String(msgId) || r.contour !== 'Текущие' || !(r.date instanceof Date)) return;
    var k = xkSig(r);
    pool[k] = (pool[k] || 0) + 1;
    (owners[k] = owners[k] || []).push(r);
  });
  var used = {}, ids = {}, authors = {};
  for (var i = 0; i < cur.length; i++) {
    var k = xkSig(cur[i]);
    used[k] = (used[k] || 0) + 1;
    if (!pool[k] || used[k] > pool[k]) return null;
    var o = owners[k][used[k] - 1];
    ids[o.msgId] = true; if (o.author) authors[o.author] = true;
  }
  return { msgIds: Object.keys(ids), authors: Object.keys(authors), count: cur.length };
}

/**
 * Для чистки уже записанного: сообщения, чьи «Текущие» траты целиком повторяют более ранние
 * сообщения (по дате, сумме, описанию). Самое раннее остаётся, копии — в список на удаление.
 * @return [{msgId, rows: [stored...]}]
 */
function xkFindStoredDuplicates(stored, since) {
  var byMsg = {}, order = [];
  stored.forEach(function (r) {
    if (r.contour !== 'Текущие' || !(r.date instanceof Date) || (since && r.date <= since)) return;
    if (!byMsg[r.msgId]) { byMsg[r.msgId] = []; order.push(r.msgId); }
    byMsg[r.msgId].push(r);
  });
  order.sort(function (a, b) {
    var na = Number(a), nb = Number(b);
    return (isNaN(na) || isNaN(nb)) ? String(a).localeCompare(String(b)) : na - nb;
  });
  var kept = [], out = [];
  order.forEach(function (id) {
    var rows = byMsg[id];
    if (rows.length >= 2 && xkFindContentDuplicate(kept, id, rows)) out.push({ msgId: id, rows: rows });
    else kept = kept.concat(rows);
  });
  return out;
}

/**
 * Ожидаемый остаток депозита: последняя точка сверки + все операции контура «Депозит» после неё.
 * @param stored [{type, amount, contour, date}]
 * @return {expected, checkpoint, ops} или null, если точки сверки ещё нет
 */
/**
 * Ожидаемый остаток депозита: последняя точка сверки + приход − траты и переводы после неё.
 * opts.onePot (по умолчанию true) — «все траты сразу с депозита»: считаются записи любого контура.
 * opts.onePot = false — старая модель «два кармана»: только записи контура «Депозит».
 * Строки «Входит в итог = нет» (расшифровка уже посчитанного) не считаются никогда.
 */
function xkExpectedBalance(stored, opts) {
  var onePot = !(opts && opts.onePot === false);
  var cp = null;
  stored.forEach(function (r) {
    if (r.type === 'Сверка' && r.date instanceof Date && (!cp || r.date >= cp.date)) cp = r;
  });
  if (!cp) return null;
  var sum = 0, ops = 0, spent = 0, income = 0;
  stored.forEach(function (r) {
    if (r.type === 'Сверка' || !(r.date instanceof Date) || r.date <= cp.date) return;
    if (!onePot && r.contour !== 'Депозит') return;
    if (r.inTotal === 'нет') return;
    var a = Number(r.amount) || 0;
    if (r.type === 'Доход') { sum += a; income += a; } else { sum -= a; spent += a; }
    ops++;
  });
  return { expected: Number(cp.amount) + sum, checkpoint: cp, ops: ops, income: income, spent: spent };
}

// --- журнал изменений: сопоставление старых и новых строк одного сообщения -------

function xkDayStr(d) {
  if (!(d instanceof Date)) return '';
  var p = function (n) { return (n < 10 ? '0' : '') + n; };
  return p(d.getDate()) + '.' + p(d.getMonth() + 1);
}

/** «120 000 · Маникюр · Расход · 16.10» — как строка выглядела. */
function xkDescribeRow(r) {
  return xkFmt(r.amount) + ' · ' + r.category + ' · ' + r.type + (r.date instanceof Date ? ' · ' + xkDayStr(r.date) : '');
}

function xkRowChanged(o, n) {
  return Number(o.amount) !== Number(n.amount) || String(o.category) !== String(n.category) ||
    String(o.type) !== String(n.type) || xkDayStr(o.date) !== xkDayStr(n.date);
}

/**
 * Пары «было → стало» для строк одного сообщения: сначала по одинаковому ключу,
 * остальные — по порядку строк в сообщении. Лишние старые — удалены, лишние новые — добавлены.
 */
function xkDiffRows(oldRows, newRows) {
  var usedO = {}, usedN = {}, pairs = [];
  newRows.forEach(function (n, j) {
    for (var i = 0; i < oldRows.length; i++) {
      if (!usedO[i] && oldRows[i].key === n.key) { usedO[i] = usedN[j] = true; pairs.push([oldRows[i], n]); return; }
    }
  });
  var restO = oldRows.filter(function (o, i) { return !usedO[i]; });
  var restN = newRows.filter(function (n, j) { return !usedN[j]; });
  var k = Math.min(restO.length, restN.length);
  for (var t = 0; t < k; t++) pairs.push([restO[t], restN[t]]);
  return { pairs: pairs, removed: restO.slice(k), added: restN.slice(k) };
}

// --- аргумент даты для команд (/расходы 16.10.25, вчера, 13.10-16.10) ----------------

/** Одна дата из текста команды. Без окна ±60 дней: можно смотреть любую прошлую дату. */
function xkParseOneDate(t, now) {
  var low = xkLower(String(t || '')).trim();
  if (!low || XK_DAY0.indexOf(low) >= 0) return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (XK_DAY1.indexOf(low) >= 0) return xkDaysBack(new Date(now.getFullYear(), now.getMonth(), now.getDate()), 1);
  if (XK_DAY2.indexOf(low) >= 0) return xkDaysBack(new Date(now.getFullYear(), now.getMonth(), now.getDate()), 2);
  var m = low.match(/^(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?$/);
  var d = null, mo = null, y = null;
  if (m) { d = +m[1]; mo = +m[2] - 1; y = m[3] ? (+m[3] < 100 ? 2000 + (+m[3]) : +m[3]) : null; }
  else {
    m = low.match(new RegExp('^(\\d{1,2})\\s+(' + XK_MONTH_RE + ')(?:\\s+(\\d{4}))?$'));
    if (m) { d = +m[1]; mo = XK_MONTHS[m[2]]; y = m[3] ? +m[3] : null; }
  }
  if (d === null || mo < 0 || mo > 11) return null;
  if (y === null) {                                   // без года — ближайшая прошедшая такая дата
    y = now.getFullYear();
    if (new Date(y, mo, d) > now) y--;
  }
  var r = new Date(y, mo, d);
  return r.getDate() === d && r.getMonth() === mo ? r : null;
}

/** «16.10.25» → {from, to} один день; «13.10-16.10», «13.10 по 16.10» → диапазон. null — не понято. */
function xkParseDateArg(arg, now) {
  var t = String(arg || '').trim();
  var parts = t.split(/\s*(?:[-–—]|\s+по\s+|\.\.)\s*(?=\d|вчера|сегодня|kecha|bugun)/i).filter(function (x) { return x; });
  if (parts.length === 2) {
    var a = xkParseOneDate(parts[0], now), b = xkParseOneDate(parts[1], now);
    if (!a || !b) return null;
    if (a > b) { var tmp = a; a = b; b = tmp; }
    return { from: a, to: b };
  }
  var one = xkParseOneDate(t, now);
  return one ? { from: one, to: one } : null;
}

if (typeof module !== 'undefined') {
  module.exports = { xkCurRewrite: xkCurRewrite, xkSetRateProvider: xkSetRateProvider, xkCurWord: xkCurWord, xkFxNum: xkFxNum, xkCurAttach: xkCurAttach, xkParseMessage: xkParseMessage, xkParseExportHtml: xkParseExportHtml,
    xkParseArchive: xkParseArchive, xkAnalyzeLine: xkAnalyzeLine, xkNewIndex: xkNewIndex,
    xkIndexAdd: xkIndexAdd, xkFirstAmount: xkFirstAmount, XK_DEFAULT_CATS: XK_DEFAULT_CATS, xkApplyMessage: xkApplyMessage, xkExpectedBalance: xkExpectedBalance, xkDiffRows: xkDiffRows, xkRowChanged: xkRowChanged, xkDescribeRow: xkDescribeRow, xkFindContentDuplicate: xkFindContentDuplicate, xkFindStoredDuplicates: xkFindStoredDuplicates, xkParseDateArg: xkParseDateArg, xkIsMixedPurpose: xkIsMixedPurpose };
}


// Обёртка: в живом режиме сначала приводим числа к цифрам; суммы в валюте помечаем (в сумах они записаны быть не могут).
var xkParseMessageBase_ = xkParseMessage;
xkParseMessage = function (msg, index, opts) {
  var m = msg;
  if (opts && opts.relaxed) {
    m = {}; for (var k in msg) if (Object.prototype.hasOwnProperty.call(msg, k)) m[k] = msg[k];
    m.text = xkLiveNumbers(msg.text);
  }
  var r = xkParseMessageBase_(m, index, opts);
  if (r && r.rows) r.rows.forEach(function (row) {
    if (XK_CUR_RE.test(String(row.original || ''))) row.flag = (row.flag ? row.flag + '; ' : '') + 'валюта — проверь сумму';
  });
  return r;
};

// === Мультивалютность (Премиум): USD / EUR / RUB / KZT ========================================
// Сумма в валюте пересчитывается в сумы ДО основного разбора, так что весь остальной код видит обычную строку в сумах.
// Курс: на дату сообщения (по нему же при правке сообщения получится тот же результат). Поставщик курсов — Rates.gs.
// Не удалось (нет курса, сумма слишком мала/велика, неясная запись) — строка не трогается, дальше работает старый вопрос «Это в долларах?».
var XK_FX_FN = null;
function xkSetRateProvider(fn) { XK_FX_FN = typeof fn === 'function' ? fn : null; }
var XK_FX_BOUNDS = { USD: [5000, 30000], EUR: [5000, 40000], RUB: [50, 400], KZT: [10, 80] };      // правдоподобный курс при явном «по 12700»
var XK_FX_MAXAMT = 1000000;                                                                     // больше — не валюта, а ошибка ввода
var XK_FX_SYM = { '$': 'USD', '€': 'EUR', '₽': 'RUB', '₸': 'KZT' };
var XK_FX_SIGN = { USD: '$', EUR: '€', RUB: '₽', KZT: '₸' };

/** Слово → код валюты или ''. Допускает опечатки («доллор», «долар», «dolar», «evro», «еуро»). Сум/so'm — не валюта. */
function xkCurWord(w) {
  w = String(w || '').toLowerCase().replace(/ё/g, 'е').replace(/[’ʻ`]/g, "'");
  if (/^у\.е\.?$/.test(w)) return 'USD';
  w = w.replace(/[.,;:!?)]+$/, '');
  if (!w) return '';
  if (/^(?:usd|us|уе|у\.е|ue|y\.e|dollars?|dollar[a-z]{0,4}|dolar[a-z]{0,4}|dollor[a-z]{0,4}|dollr[a-z]{0,3}|bucks?|dolla|баксов|бакса|баксы|бакс|д(?:о)?л{1,2}[аоe]р[а-я]{0,4}|долл?|зелени|зеленых)$/.test(w) && w !== 'us') return 'USD';
  if (/^(?:eur|euros?|evro[a-z]{0,2}|yevro[a-z]{0,2}|евро|еуро|евриков|еврик)$/.test(w)) return 'EUR';
  if (/^(?:rub|rubl[a-z]{0,3}|rubles?|руб|рубл[а-я]{0,3})$/.test(w)) return 'RUB';
  if (/^(?:kzt|tenge[a-z]{0,2}|тенге|тенга|теңге|тг)$/.test(w)) return 'KZT';
  return '';
}

/** Число из текста: «1 200», «1.200» (тысячи), «5,5», «1,200.50», «1.200,50». */
function xkFxNum(s, scale) {
  var t = String(s || '').replace(/[   '’]/g, '');
  if (!/^\d/.test(t)) return NaN;
  var hasDot = t.indexOf('.') >= 0, hasCom = t.indexOf(',') >= 0, v;
  if (hasDot && hasCom) {
    var dec = t.lastIndexOf('.') > t.lastIndexOf(',') ? '.' : ',', th = dec === '.' ? ',' : '.';
    v = parseFloat(t.split(th).join('').replace(dec, '.'));
  } else if (hasDot || hasCom) {
    var sep = hasDot ? '.' : ',', parts = t.split(sep);
    if (parts.length > 2) v = parseFloat(parts.join(''));                                          // 1.234.567
    else if (parts[1].length === 3 && parts[0] !== '0' && parts[0].length <= 3) v = parseFloat(parts.join(''));   // 1.200 → 1200
    else v = parseFloat(parts[0] + '.' + parts[1]);
  } else v = parseFloat(t);
  if (scale) {
    var sc = String(scale).toLowerCase().replace(/\.$/, '');
    v *= /^(?:тыс|к|k|ming|минг)/.test(sc) ? 1e3 : 1e6;
  }
  return v;
}

var XK_FX_NUM_ = '(?:\\d{1,3}(?:[ \\u00a0\\u202f\'’]\\d{3})+(?:[.,]\\d{1,2})?|\\d{1,3}(?:[.,]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d+)?)';
var XK_FX_SC_ = '(?:\\s*(?<sc>тыс(?:яч[а-яё]*)?\\.?|млн\\.?|миллион[а-яё]*|mln|million|ming|минг|к|k|m)(?![A-Za-zА-Яа-яЁё]))?';
var XK_FX_BASE_ = '(?:сум[а-яё]*|so[\'’ʻ`]?m|uzs|сўм)';
var XK_FX_TAIL_ = '(?<tail>\\s+(?:по|po|@)\\s*(?:курсу?\\s*)?(?<rate>\\d[\\d ]{2,6}(?:[.,]\\d{1,2})?)|\\s*(?:=|≈|~|\\()\\s*(?<sum>' + XK_FX_NUM_ + ')(?:\\s*' + XK_FX_BASE_ + ')?\\s*\\)?)?';
var XK_FX_RX_A = new RegExp('(?<c>[$€₽₸])\\s*(?<n>' + XK_FX_NUM_ + ')' + XK_FX_SC_ + XK_FX_TAIL_, 'giu');
var XK_FX_RX_C = new RegExp('(?<![A-Za-zА-Яа-яЁё])(?<c>usd|eur|rub|kzt)\\s*(?<n>' + XK_FX_NUM_ + ')' + XK_FX_SC_ + XK_FX_TAIL_, 'giu');
var XK_FX_RX_B = new RegExp('(?<![\\d.,])(?<n>' + XK_FX_NUM_ + ')' + XK_FX_SC_ + '\\s*(?<c>[$€₽₸]|у\\.е\\.?|[A-Za-zА-Яа-яЁё\'’]{1,14})(?:\\s+(?<cents>\\d{1,2})\\s*(?:цент[а-яё]*|cent[a-z]*))?' + XK_FX_TAIL_, 'giu');
// «63 500 (5$)», «63500 сум ($5)» — основная сумма в сумах, валюта в скобках как справка
var XK_FX_RX_P = new RegExp('(?<![\\d.,])(?<base>' + XK_FX_NUM_ + ')(?:\\s*' + XK_FX_BASE_ + ')?\\s*\\(\\s*(?<s1>[$€₽₸])?\\s*(?<n>' + XK_FX_NUM_ + ')\\s*(?<c>[$€₽₸]|у\\.е\\.?|[A-Za-zА-Яа-яЁё\'’]{1,14})?\\s*\\)', 'giu');

function xkFxRef(ccy, date) { try { return XK_FX_FN ? XK_FX_FN(ccy, date) : null; } catch (e) { return null; } }

/** Собрать запись о пересчёте по найденной сумме; null — строку не трогаем. */
function xkFxBuild(ccy, amt, tailRate, tailSum, date) {
  if (!(amt > 0) || amt > XK_FX_MAXAMT) return null;
  var ref = xkFxRef(ccy, date), b = XK_FX_BOUNDS[ccy], rate = 0, src = '';
  var okRate = function (r) {
    if (!(r > 0)) return false;
    if (ref && ref.rate) return r >= ref.rate * 0.7 && r <= ref.rate * 1.3;
    return r >= b[0] && r <= b[1];
  };
  if (tailRate && okRate(tailRate)) { rate = tailRate; src = 'в тексте'; }
  else if (tailSum && okRate(tailSum / amt)) { rate = tailSum / amt; src = 'в тексте'; }
  else if (ref && ref.rate) { rate = ref.rate; src = 'ЦБ ' + ref.date.split('-').reverse().join('.') + (ref.stale ? ', курс устарел' : ''); }
  else return null;
  var uzs = src === 'в тексте' && tailSum && okRate(tailSum / amt) && !tailRate ? Math.round(tailSum) : Math.round(amt * rate);
  if (uzs < XK_MIN || uzs > XK_MAX) return null;
  return { uzs: uzs, cur: ccy, amt: Math.round(amt * 100) / 100, rate: Math.round(rate * 100) / 100, src: src };
}

/**
 * Пересчёт сумм в валюте в сумы. queue — сюда складываются записи о пересчёте (для xkCurAttach).
 * «50$» → «634600» (курс ЦБ на дату сообщения); «5$ по 12700» → 63500; «5$ (65000)» → 65000; «63500 (5$)» → 63500.
 */
function xkCurRewrite(text, msgDate, queue) {
  return String(text || '').split(/\r?\n/).map(function (line) {
    if (!/\d/.test(line) || !(/[$€₽₸]/.test(line) || /[A-Za-zА-Яа-яЁё]/.test(line))) return line;
    if (/\+?998[\s\-()]*\d{2}[\s\-()]*\d{3}/.test(line) || /\d{13,}/.test(line.replace(/[ -]/g, ''))) return line;      // телефон, карта
    var hasMark = /[$€₽₸]/.test(line) || line.split(/\s+/).some(function (w) { return xkCurWord(w); });
    if (!hasMark) return line;
    var l = line;
    for (var z = 0; z < 2; z++) l = l.replace(/(\d)[oOоО](?=[\d\s$€₽₸]|$)/g, function (m, d) { return d + '0'; });   // «5О$» → «50$»
    try { l = xkWordsToNumbers(l); } catch (e) {}
    l = l.replace(/(^|\s)([A-Za-zА-Яа-яЁё]+)(\s+)(?=[A-Za-zА-Яа-яЁё$€₽₸.]{1,14})/g, function (m, pre, w, sp, off, all) {   // «пять долларов» → «5 долларов»
      var nxt = (all.slice(off + m.length).match(/^[A-Za-zА-Яа-яЁё$€₽₸.]{1,14}/) || [''])[0];
      var nw = xkNwLookup(xkNwKey(w));
      return nw && nw.t === 'u' && xkCurWord(nxt) ? pre + String(nw.v) + sp : m;
    });
    var marks = [];
    var keep = function (e, tailText) { marks.push(e); queue.push(e); return '\u0001' + (marks.length - 1) + '\u0002' + (tailText || ''); };
    // 1) «63 500 (5$)»
    l = l.replace(XK_FX_RX_P, function (m) {
      var g = arguments[arguments.length - 1];
      var ccy = XK_FX_SYM[g.s1] || XK_FX_SYM[g.c] || xkCurWord(g.c);
      if (!ccy) return m;
      var base = xkFxNum(g.base), amt = xkFxNum(g.n);
      if (!(base >= XK_MIN) || !(amt > 0) || base / amt < XK_FX_BOUNDS[ccy][0] * 0.7 || base / amt > XK_FX_BOUNDS[ccy][1] * 1.3) return m;
      return keep({ uzs: Math.round(base), cur: ccy, amt: Math.round(amt * 100) / 100, rate: Math.round(base / amt * 100) / 100, src: 'в тексте' });
    });
    // 2) «$50», «usd 50»; 3) «50$», «50 долларов», «5 долларов 50 центов»
    var one = function (m) {
      var g = arguments[arguments.length - 1];
      var ccy = XK_FX_SYM[g.c] || xkCurWord(g.c);
      if (!ccy) return m;
      var amt = xkFxNum(g.n, g.sc);
      if (isNaN(amt)) return m;
      if (g.cents) amt += parseInt(g.cents, 10) / 100;
      var tr = g.rate ? xkFxNum(g.rate) : 0, ts = g.sum ? xkFxNum(g.sum) : 0;
      var e = xkFxBuild(ccy, amt, tr, ts, msgDate);
      if (!e) return m;
      var used = e.src === 'в тексте';
      return keep(e, used ? '' : (g.tail || ''));
    };
    l = l.replace(XK_FX_RX_A, one).replace(XK_FX_RX_B, one).replace(XK_FX_RX_C, one);
    return l.replace(/\u0001(\d+)\u0002/g, function (m, i) { return String(marks[Number(i)].uzs); });
  }).join('\n');
}

function xkCurNote(e) {
  var n = function (x) { return String(x).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, ' '); };
  return n(e.amt) + ' ' + e.cur + ' × ' + n(e.rate) + ' (' + e.src + ')';
}

/** Привязать записи о пересчёте к строкам разбора по сумме в сумах (по порядку появления). */
function xkCurAttach(rows, queue) {
  var left = queue.slice();
  (rows || []).forEach(function (row) {
    for (var k = 0; k < left.length; k++) {
      if (Math.round(left[k].uzs) !== Math.round(Number(row.amount))) continue;
      var e = left.splice(k, 1)[0];
      row.cur = e.cur; row.curAmount = e.amt; row.rate = e.rate; row.rateSrc = e.src;
      row.note = (row.note ? row.note + '; ' : '') + xkCurNote(e);
      return;
    }
  });
}
