// ============================================================================
// Winback.gs — «Премиум в подарок»: кому выдать, выдать и разослать письмо от котика
// ============================================================================
// Руководитель пишет боту в личку /премиум (или /premium). Бот в фоне считает семьи и присылает итог с кнопками:
//   месяц   — последняя запись не старше WB_RECENT_DAYS дней: Премиум на WB_MONTH_DAYS дней;
//   неделя  — последняя запись старше, но записывали WB_MIN_DAYS+ разных дня: Премиум на WB_WEEK_DAYS дней;
//   остальные (один день и давно, или нет записей) — без подарка.
// «📋 Кто в списке» — поимённо; «🎁 Выдать и разослать» — включает Премиум и открывает предпросмотр рассылки
// (Broadcast.gs, сегмент gift): каждый получает текст котика на своём языке — про месяц или про 7 дней.
// Дни считаются по «Журналу изменений» семьи (события «Новая» / «Добавлена при правке», время Ташкента), а не по датам трат:
// задним числом можно записать траты за любой день. У кого Премиум уже есть на этот срок — пропускаются (и письма не получат).

var WB_RECENT_DAYS = 13;       // «недавно записывали»
var WB_MONTH_DAYS = 30;        // им — месяц
var WB_MIN_DAYS = 2;           // давно, но записывали столько разных дней и больше
var WB_WEEK_DAYS = 7;          // им — неделя
var WB_PROP = 'WB_SEGMENTS';   // {at, list: [{chat, label, type, seg: month|week|none, days, last, ago, status}]}
var WB_FRESH_MS = 30 * 60000;  // подсчёт свежий полчаса: потом /премиум считает заново
var WB_EVENTS = { 'Новая': 1, 'Добавлена при правке': 1 };

function wbLoad_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(WB_PROP) || 'null'); } catch (e) { return null; } }
function wbSave_(st) { PropertiesService.getScriptProperties().setProperty(WB_PROP, JSON.stringify(st)); }
function wbDay_(d) { return Utilities.formatDate(d, CONFIG.TZ, 'dd.MM'); }
function wbSegDays_(seg) { return seg === 'month' ? WB_MONTH_DAYS : WB_WEEK_DAYS; }

// ---------------------------------------------------------------- команда /премиум

function wbLeadCommand_(msg, text) {
  if (!/^\/(премиум|premium)(@\w+)?\s*$/i.test(String(text || '').trim())) return null;
  var chat = String(msg.chat.id);
  if (!tMulti_()) { send_(chat, 'Работает только в режиме многих семей.'); return 'премиум: не мульти'; }
  var saved = wbLoad_();
  if (saved && saved.list && Date.now() - new Date(saved.at).getTime() < WB_FRESH_MS) { wbSendReport_(chat, saved); return 'премиум: итог'; }
  PropertiesService.getScriptProperties().setProperty('WB_LEAD_CHAT', chat);
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'premiumGiftScanJob') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('premiumGiftScanJob').timeBased().after(1000).create();
  send_(chat, '🎁 Считаю, кому подарить Премиум… Пришлю итог через минуту-две.');
  return 'премиум: считаю';
}

/** Фоновый подсчёт (триггер после /премиум): считает и присылает итог руководителю. */
function premiumGiftScanJob() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'premiumGiftScanJob') ScriptApp.deleteTrigger(t); });
  var chat = PropertiesService.getScriptProperties().getProperty('WB_LEAD_CHAT') || String(CONFIG.ADMIN_ID);
  try {
    var saved = wbScan_();
    if (!saved) { send_(chat, '⚠️ Не успел посчитать за 5 минут. Напишите /премиум ещё раз.'); return; }
    wbSendReport_(chat, saved);
  } catch (e) { console.error('premium scan: ' + e); send_(chat, '⚠️ Премиум в подарок: ошибка подсчёта — ' + esc_(String(e && e.message || e))); }
}

function wbCount_(saved) {
  var c = { month: 0, week: 0, none: 0, given: 0, had: 0 };
  saved.list.forEach(function (it) { c[it.seg]++; if (it.status === 'выдан') c.given++; if (it.status === 'Премиум уже был') c.had++; });
  return c;
}

function wbSendReport_(chat, saved) {
  var c = wbCount_(saved), toGive = saved.list.filter(function (it) { return it.seg !== 'none' && it.status === 'найден'; }).length;
  var lines = ['🎁 <b>Премиум в подарок</b>', '',
    'Записывали за последние ' + WB_RECENT_DAYS + ' дней — <b>' + c.month + '</b> → Премиум на месяц',
    'Записывали ' + WB_MIN_DAYS + '+ дня, но давно — <b>' + c.week + '</b> → Премиум на ' + WB_WEEK_DAYS + ' дней',
    'Один день и давно — ' + c.none + ' → без подарка'];
  if (c.given || c.had) lines.push('', 'Уже выдано: ' + c.given + (c.had ? ', Премиум уже был: ' + c.had : ''));
  var kb = [[{ text: '📋 Кто в списке', callback_data: 'wb|l' }, { text: '👀 Тест мне', callback_data: 'wb|t' }]];
  if (toGive) kb.push([{ text: '🎁 Выдать и разослать', callback_data: 'wb|g' }]);
  else if (c.given) kb.push([{ text: '✉ Разослать', callback_data: 'wb|m' }]);
  send_(chat, lines.join('\n'), null, { inline_keyboard: kb });
}

function wbListText_(saved) {
  var groups = { month: [], week: [], none: [] }, mark = { 'выдан': ' ✅', 'Премиум уже был': ' (уже был)', 'ошибка': ' ⚠️' };
  saved.list.forEach(function (it) {
    groups[it.seg].push('• ' + esc_(it.label) + (it.type === 'G' ? ' (группа)' : '') + ' — дней ' + it.days + ', последняя ' + it.last + (mark[it.status] || ''));
  });
  var out = [];
  if (groups.month.length) out.push('<b>Месяц (' + groups.month.length + ')</b>\n' + groups.month.join('\n'));
  if (groups.week.length) out.push('<b>' + WB_WEEK_DAYS + ' дней (' + groups.week.length + ')</b>\n' + groups.week.join('\n'));
  if (groups.none.length) out.push('<b>Без подарка (' + groups.none.length + ')</b>\n' + groups.none.join('\n'));
  return out.length ? out.join('\n\n') : 'Список пуст.';
}

function wbCallback_(cq, p, answer) {
  var from = cq.from || {}, chat = cq.message ? String(cq.message.chat.id) : String(from.id), mid = cq.message ? cq.message.message_id : null;
  if (!isLead_(from)) { answer('Нет доступа'); return 'премиум: не руководитель'; }
  var saved = wbLoad_();
  if (!saved || !saved.list) { answer('Список устарел — напишите /премиум'); return 'премиум: нет списка'; }
  if (p[1] === 'l') {
    answer();
    var txt = wbListText_(saved);
    while (txt.length) { var cut = txt.length > 3800 ? txt.lastIndexOf('\n', 3800) : txt.length; send_(chat, txt.slice(0, cut)); txt = txt.slice(cut).replace(/^\n+/, ''); }
    return 'премиум: список';
  }
  if (p[1] === 't') {                                                        // письма котика без выдачи: месяц и 7 дней, ru и uz
    answer('Отправляю образцы');
    wbGiftSamples_().forEach(function (sm) {
      var m = bcBuild_({ id: 'TEST', kind: 'gift', text: '' }, { chat: sm.chat, label: 'Анна', type: 'P', lang: sm.lang });
      send_(chat, '<i>' + (sm.chat === '#month' ? 'Месяц' : WB_WEEK_DAYS + ' дней') + ', ' + sm.lang + ':</i>\n\n' + m.text, null, m.kb);
    });
    return 'премиум: тест';
  }
  if (p[1] === 'g' || p[1] === 'm') {
    if (p[1] === 'g') {
      if (Date.now() - new Date(saved.at).getTime() > 86400000) { answer('Список старше суток — напишите /премиум', true); return 'премиум: устарел'; }
      answer('Выдаю…');
      var st = wbGift_(saved);
      if (!st) { send_(chat, '⚠️ В листе «Тарифы» нет тарифа premium — выдать не могу.'); return 'премиум: нет тарифа'; }
      if (mid) tg_('editMessageReplyMarkup', { chat_id: chat, message_id: mid, reply_markup: { inline_keyboard: [] } });
      send_(chat, '✅ Премиум включён: на месяц — ' + st.month + ', на ' + WB_WEEK_DAYS + ' дней — ' + st.week + (st.had ? '. Уже был у ' + st.had : '') + (st.err ? '. Ошибок: ' + st.err : '') + '.');
    } else answer();
    bcPreview_(chat, { seg: { key: 'gift', n: 0, lang: '', kind: 'pg' }, kind: 'gift', text: '' });
    return 'премиум: ' + (p[1] === 'g' ? 'выдан' : 'рассылка');
  }
  answer(); return 'премиум: ?';
}

// ---------------------------------------------------------------- подсчёт и выдача

/** Разные дни с новыми записями и время последней записи — по журналу семьи; без журнала — по датам в «Транзакциях». */
function wbFamilyDays_(sheetId) {
  var ss = SpreadsheetApp.openById(sheetId), days = {}, last = 0;
  var lg = ss.getSheetByName(SHEET_LOG), n = lg ? lg.getLastRow() - 1 : 0;
  if (n > 0) lg.getRange(2, 1, n, 2).getValues().forEach(function (r) {
    if (!(r[0] instanceof Date) || !WB_EVENTS[String(r[1])]) return;
    days[Utilities.formatDate(r[0], CONFIG.TZ, 'yyyy-MM-dd')] = 1; last = Math.max(last, r[0].getTime());
  });
  if (!last) {
    var tx = ss.getSheetByName(SHEET_TX), m = tx ? tx.getLastRow() - 1 : 0;
    if (m > 0) tx.getRange(2, COL.date + 1, m, 1).getValues().forEach(function (r) {
      if (!(r[0] instanceof Date)) return;
      days[Utilities.formatDate(r[0], CONFIG.TZ, 'yyyy-MM-dd')] = 1; last = Math.max(last, r[0].getTime());
    });
  }
  return { days: Object.keys(days).length, last: last };
}

/** Посчитать сегменты и сохранить список. Ничего не выдаёт. → saved или null (не успел). */
function wbScan_() {
  CacheService.getScriptCache().remove('A_FAMILIES');
  var t0 = Date.now(), props = PropertiesService.getScriptProperties().getProperties(), lead = String(CONFIG.ADMIN_ID), list = [];
  var fams = tFamilies_().filter(function (f) { return f.status !== 'отключена' && f.chatId !== lead && props[f.prefix + 'FIRST_SAVE'] !== undefined; });
  for (var i = 0; i < fams.length; i++) {
    if (Date.now() - t0 > 5 * 60000) return null;
    var f = fams[i];
    try {
      var d = wbFamilyDays_(f.sheetId);
      if (!d.days) continue;
      var ago = Math.floor((t0 - d.last) / 86400000), seg = ago <= WB_RECENT_DAYS ? 'month' : (d.days >= WB_MIN_DAYS ? 'week' : 'none');
      list.push({ chat: f.chatId, label: String(f.label), type: f.type, seg: seg, days: d.days, last: wbDay_(new Date(d.last)), ago: ago, status: 'найден' });
    } catch (e) { console.error('premium scan ' + f.label + ': ' + e); }
  }
  var saved = { at: new Date().toISOString(), list: list };
  wbSave_(saved);
  return saved;
}

/** Выдать Премиум сегментам month и week (повторно — не выдаёт). → {month, week, had, err} или null без тарифа. */
function wbGift_(saved) {
  var prem = fmTariffs_().premium;
  if (!prem) return null;
  CacheService.getScriptCache().remove('A_FAMILIES');
  var byChat = {}; tFamilies_().forEach(function (f) { if (f.status !== 'отключена') byChat[f.chatId] = f; });
  var now = new Date(), st = { month: 0, week: 0, had: 0, err: 0 };
  saved.list.forEach(function (it) {
    if (it.seg === 'none' || it.status !== 'найден') return;
    var fam = byChat[it.chat];
    if (!fam) { it.status = 'ошибка'; st.err++; return; }
    var nu = new Date(now.getTime() + wbSegDays_(it.seg) * 86400000);
    var paid = fam.paidTill ? new Date(fam.paidTill) : null, isPrem = fam.tariff === prem.name || fam.tariff === prem.key;
    if (isPrem && paid && paid >= nu) { it.status = 'Премиум уже был'; st.had++; return; }
    try {
      tUpdateFamily_(fam, { tariff: prem.name, paidTill: nu });
      fmGift_(fam, 'тариф', prem.key, now, nu, 'Премиум в подарок на ' + wbSegDays_(it.seg) + ' дн.; было: ' + (fam.tariff || '—') + (paid ? ' до ' + fmFmt_(paid) : ''), { name: '/премиум' });
      var c = CacheService.getScriptCache(); c.remove('VOICE_ALLOW_' + fam.chatId); c.remove('DASH_ALLOW_' + fam.chatId);
      it.status = 'выдан'; st[it.seg]++;
    } catch (e) { it.status = 'ошибка'; st.err++; console.error('premium gift ' + fam.label + ': ' + e); }
  });
  wbSave_(saved);
  return st;
}

// ---------------------------------------------------------------- рассылка (Broadcast.gs, сегмент gift)

var WB_SEG_ = null;
/** {chat: 'month'|'week'} — кому Премиум выдан. */
function wbGifted_() {
  if (WB_SEG_) return WB_SEG_;
  var saved = wbLoad_(), out = {};
  (saved && saved.list || []).forEach(function (it) { if (it.status === 'выдан' && it.seg !== 'none') out[it.chat] = it.seg; });
  return (WB_SEG_ = out);
}

/** Образцы для «Тест мне»: месяц и неделя, ru и uz. */
function wbGiftSamples_() { return [{ chat: '#month', lang: 'ru' }, { chat: '#week', lang: 'ru' }, { chat: '#month', lang: 'uz' }, { chat: '#week', lang: 'uz' }]; }

var WB_LIST = {
  ru: '🎤 <b><u>записываю траты голосом</u></b>\n🧠 <b><u>лучше понимаю, как вы пишете</u></b>\n🏷 <b><u>сам раскладываю траты по группам</u></b>\n🤝 <b><u>веду долги: кому дали и кто вернул</u></b>',
  uz: '🎤 <b><u>xarajatlarni ovozli xabardan yozaman</u></b>\n🧠 <b><u>yozganlaringizni yaxshiroq tushunaman</u></b>\n🏷 <b><u>xarajatlarni oʻzim guruhlarga ajrataman</u></b>\n🤝 <b><u>qarzlarni yuritaman: kimga berdingiz, kim qaytardi</u></b>',
  en: '🎤 <b><u>I record expenses from voice messages</u></b>\n🧠 <b><u>I understand how you write much better</u></b>\n🏷 <b><u>I sort expenses into groups myself</u></b>\n🤝 <b><u>I keep track of debts: who you lent to and who paid back</u></b>'
};
var WB_TEXTS = {
  month: {
    ru: 'Мяу{name}! Это котик из Нуль Забот 🐱\n\nСпасибо, что ведёте со мной расходы! Я всё время учусь новому:\n{list}\n\nВ подарок дарю вам Премиум на месяц — он уже включён: голос без ограничений и лимиты по группам. Дальше Премиум будет пополняться новыми возможностями.\n\nПопробуйте: отправьте голосовое о последней покупке 👇',
    uz: 'Miyov{name}! Bu Nul Zabot mushugi 🐱\n\nMen bilan xarajatlarni yozib borayotganingiz uchun rahmat! Men doim yangi narsalarni oʻrganaman:\n{list}\n\nSovgʻa sifatida sizga bir oylik Premium beraman — u allaqachon yoqilgan: cheklovsiz ovozli yozuvlar va guruhlar boʻyicha limitlar. Premium yangi imkoniyatlar bilan boyib boradi.\n\nSinab koʻring: oxirgi xaridingiz haqida ovozli xabar yuboring 👇',
    en: 'Meow{name}! It’s the Nul Zabot cat 🐱\n\nThank you for tracking your expenses with me! I keep learning new things:\n{list}\n\nAs a gift, Premium is yours for a month — it’s already on: unlimited voice entries and limits by group. Premium will keep getting new features.\n\nTry it: send a voice message about your last purchase 👇'
  },
  week: {
    ru: 'Мяу{name}! Это котик из Нуль Забот 🐱\n\nВы несколько дней вели со мной расходы, а потом пропали. Пока вас не было, я многому научился:\n{list}\n\nДарю вам Премиум на 7 дней — он уже включён: голос без ограничений и лимиты по группам.\n\nПопробуйте: отправьте голосовое о последней покупке 👇',
    uz: 'Miyov{name}! Bu Nul Zabot mushugi 🐱\n\nSiz bir necha kun men bilan xarajatlarni yozib bordingiz, keyin gʻoyib boʻldingiz. Siz yoʻqligingizda men koʻp narsani oʻrgandim:\n{list}\n\nSizga 7 kunlik Premium sovgʻa qilaman — u allaqachon yoqilgan: cheklovsiz ovozli yozuvlar va guruhlar boʻyicha limitlar.\n\nSinab koʻring: oxirgi xaridingiz haqida ovozli xabar yuboring 👇',
    en: 'Meow{name}! It’s the Nul Zabot cat 🐱\n\nYou tracked expenses with me for a few days and then disappeared. While you were away, I learned a lot:\n{list}\n\nHere’s Premium for 7 days — it’s already on: unlimited voice entries and limits by group.\n\nTry it: send a voice message about your last purchase 👇'
  }
};

/** Текст письма одному человеку: сегмент по чату («#month»/«#week» — образцы для теста), язык, имя (уже без разметки). */
function wbGiftText_(chat, lang, name) {
  var seg = chat === '#month' ? 'month' : (chat === '#week' ? 'week' : (wbGifted_()[chat] || 'month'));
  var l = WB_TEXTS[seg][lang] ? lang : 'ru';
  return WB_TEXTS[seg][l].split('{name}').join(name ? ', ' + esc_(name) : '').split('{list}').join(WB_LIST[l]);
}
