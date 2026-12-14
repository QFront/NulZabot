/**
 * Праздники и напоминалки: короткое сообщение от бота всем активным чатам (личные и группы) в HOL_HOUR:00 по Ташкенту.
 * Календарь — HOL_CAL: ключ 'MM-DD' (каждый год) или 'yyyy-MM-dd' (один раз, перекрывает 'MM-DD'). Текст на ru/uz/en, язык — у чата.
 * Взвод — holidayArm_ (из monthEndArm_, раз в 10 минут): в день с записью ставит разовый триггер holidayStep на HOL_HOUR:00.
 * holidayStep шлёт кусками по 4,5 минуты, курсор — свойство HOL_RUN, готово — HOL_DONE = yyyyMMdd. После HOL_STOP_HOUR не шлёт.
 * Отписавшиеся (BC_OFF_<chat>) пропускаются. Ночная пауза обычных рассылок (8:30) здесь не действует — нужно ровно 8:00.
 *
 * Плавающие даты (Рамазон и Курбан хайит) зависят от луны — сверять с официальным календарём и править ключи на следующий год.
 */
var HOL_HOUR = 8, HOL_STOP_HOUR = 11;

var HOL_CAL = {
  '2026-12-01': {
    ru: '❄️ Доброе утро! Сегодня 1 декабря, первый день зимы.\n\nСамое время навести порядок в расходах. Напишите боту первую трату дня, например «кофе 18000», и начните с чистого листа ✨',
    uz: '❄️ Xayrli tong! Bugun 1-dekabr, qishning birinchi kuni.\n\nXarajatlaringizni tartibga solish vaqti keldi. Botga bugungi birinchi xarajatni yozing, masalan «kofe 18000» ✨',
    en: '❄️ Good morning! It is December 1st, the first day of winter.\n\nTime to put your spending in order. Send the bot your first expense today, like “coffee 18000” ✨'
  },
  '12-08': {
    ru: '🇺🇿 С Днём Конституции!\n\nПусть в семье и в бюджете будет порядок. Запишите первую трату дня боту 💰',
    uz: '🇺🇿 Konstitutsiya kuni muborak!\n\nOilada ham, byudjetda ham tartib bo‘lsin. Botga bugungi birinchi xarajatni yozing 💰',
    en: '🇺🇿 Happy Constitution Day!\n\nHere is to order in the family and in the budget. Send the bot your first expense today 💰'
  },
  '12-31': {
    ru: '🎄 С наступающим Новым годом!\n\nПраздничные траты тоже можно записывать: так в январе не будет вопроса «куда всё ушло» ✨',
    uz: '🎄 Yangi yil bilan!\n\nBayram xarajatlarini ham yozib boring: yanvarda «pul qayoqqa ketdi» degan savol tug‘ilmaydi ✨',
    en: '🎄 Happy New Year’s Eve!\n\nTrack the holiday spending too, and January will not ask “where did it all go” ✨'
  },
  '01-01': {
    ru: '🎆 С Новым годом!\n\nНачните год с порядка в деньгах: запишите первую трату года боту 🎁',
    uz: '🎆 Yangi yil muborak!\n\nYilni pul hisobi bilan boshlang: botga yilning birinchi xarajatini yozing 🎁',
    en: '🎆 Happy New Year!\n\nStart the year with your money in order: send the bot the first expense of the year 🎁'
  },
  '01-14': {
    ru: '🎖 С Днём защитников Родины!\n\nПусть дом будет надёжным, а бюджет крепким 💪',
    uz: '🎖 Vatan himoyachilari kuni muborak!\n\nUy mustahkam, byudjet baquvvat bo‘lsin 💪',
    en: '🎖 Happy Defenders of the Motherland Day!\n\nWishing you a safe home and a strong budget 💪'
  },
  '03-08': {
    ru: '🌷 С 8 Марта!\n\nПусть в кошельке всегда будет приятный запас, а на цветы денег не жалко 💐',
    uz: '🌷 8-mart muborak!\n\nHamyoningiz hamisha to‘la, gullarga esa pul ayamaydigan bo‘lsin 💐',
    en: '🌷 Happy International Women’s Day!\n\nMay your wallet always have a pleasant reserve, and flowers never feel expensive 💐'
  },
  '03-21': {
    ru: '🌱 С Навруз!\n\nПусть весна принесёт достаток, а расходы будут под контролем ✨',
    uz: '🌱 Navro‘z muborak!\n\nBahor baraka olib kelsin, xarajatlar esa nazoratda bo‘lsin ✨',
    en: '🌱 Happy Navruz!\n\nMay spring bring abundance and keep your spending under control ✨'
  },
  '2027-03-10': {                                   // Рамазон хайит: дата ориентировочная, сверить с календарём
    ru: '🌙 Рамазон хайит муборак!\n\nМира, добра и достатка вашему дому 🤲',
    uz: '🌙 Ramazon hayiti muborak!\n\nUyingizga tinchlik, mehr va baraka tilaymiz 🤲',
    en: '🌙 Eid Mubarak!\n\nPeace, kindness and prosperity to your home 🤲'
  },
  '05-09': {
    ru: '🕊 День памяти и почестей.\n\nПомним и чтим. Мира вашему дому.',
    uz: '🕊 Xotira va qadrlash kuni.\n\nEslaymiz va hurmat qilamiz. Uyingizga tinchlik tilaymiz.',
    en: '🕊 Day of Remembrance and Honor.\n\nWe remember and honor. Peace to your home.'
  },
  '2027-05-17': {                                   // Курбан хайит: дата ориентировочная, сверить с календарём
    ru: '🐑 Курбан хайит муборак!\n\nДобра, здоровья и достатка вашей семье 🤲',
    uz: '🐑 Qurbon hayiti muborak!\n\nOilangizga mehr, sog‘lik va baraka tilaymiz 🤲',
    en: '🐑 Eid al-Adha Mubarak!\n\nKindness, health and prosperity to your family 🤲'
  },
  '06-01': {
    ru: '🎈 С Днём защиты детей!\n\nДетские радости бесценны, а траты на них стоит записывать 😉',
    uz: '🎈 Xalqaro bolalar himoyasi kuni muborak!\n\nBolalar quvonchi bebaho, ularga qilingan xarajatlarni esa yozib borgan yaxshi 😉',
    en: '🎈 Happy Children’s Day!\n\nKids’ joy is priceless, but spending on them is worth tracking 😉'
  },
  '09-01': {
    ru: '🇺🇿 С Днём независимости!\n\nПусть в семье будет мир, а в бюджете порядок 💙',
    uz: '🇺🇿 Mustaqillik kuni muborak!\n\nOilada tinchlik, byudjetda tartib bo‘lsin 💙',
    en: '🇺🇿 Happy Independence Day!\n\nPeace in the family and order in the budget 💙'
  },
  '10-01': {
    ru: '🍎 С Днём учителя!\n\nСпасибо тем, кто учит нас и наших детей. Хорошего праздника!',
    uz: '🍎 O‘qituvchi va murabbiylar kuni muborak!\n\nBizni va farzandlarimizni o‘qitayotganlarga rahmat. Bayramingiz bilan!',
    en: '🍎 Happy Teachers’ Day!\n\nThank you to everyone who teaches us and our children.'
  }
};

function holFmt_(d, f) { return Utilities.formatDate(d, CONFIG.TZ, f); }
function holMin_(d) { return Number(holFmt_(d, 'H')) * 60 + Number(holFmt_(d, 'm')); }

/** Запись календаря на день d: точная дата важнее ежегодной. */
function holEntry_(d) { return HOL_CAL[holFmt_(d, 'yyyy-MM-dd')] || HOL_CAL[holFmt_(d, 'MM-dd')] || null; }

function holClearTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'holidayStep') ScriptApp.deleteTrigger(t); });
}
function holSchedule_(ms) { holClearTriggers_(); ScriptApp.newTrigger('holidayStep').timeBased().after(Math.max(ms, 60000)).create(); }

/** Взвести рассылку: сегодня есть запись, ещё не отправлено, до HOL_STOP_HOUR — поставить триггер на HOL_HOUR:00 (или на минуту вперёд, если уже позже). */
function holidayArm_() {
  var now = new Date(), min = holMin_(now), day = holFmt_(now, 'yyyyMMdd'), sp = PropertiesService.getScriptProperties();
  if (!holEntry_(now) || min >= HOL_STOP_HOUR * 60 || sp.getProperty('HOL_DONE') === day) return;
  if (sp.getProperty('HOL_ARMED') === day) return;
  sp.setProperty('HOL_ARMED', day);
  holSchedule_(Math.max(HOL_HOUR * 60 - min, 0) * 60000 - Number(holFmt_(now, 's')) * 1000);
}

/** Шаг рассылки (разовый триггер). */
function holidayStep__() {
  holClearTriggers_();
  var sp = PropertiesService.getScriptProperties(), now = new Date(), day = holFmt_(now, 'yyyyMMdd'), min = holMin_(now), ent = holEntry_(now);
  if (!ent || sp.getProperty('HOL_DONE') === day) { sp.deleteProperty('HOL_RUN'); return; }
  var st = null; try { st = JSON.parse(sp.getProperty('HOL_RUN') || 'null'); } catch (e) {}
  if (!st || st.d !== day) st = { d: day, i: 0, sent: 0, skip: 0, err: 0 };
  if (min < HOL_HOUR * 60) { holSchedule_((HOL_HOUR * 60 - min) * 60000); return; }
  if (min >= HOL_STOP_HOUR * 60) return holFinish_(sp, st, 'остановлено в ' + HOL_STOP_HOUR + ':00 (слишком поздно)');
  var aud = bcAudience_({ key: 'all', n: 0, lang: '', kind: 'pg' }).list, props = sp.getProperties(), t0 = Date.now();
  for (; st.i < aud.length; st.i++) {
    if (Date.now() - t0 > 4.5 * 60000) { sp.setProperty('HOL_RUN', JSON.stringify(st)); holSchedule_(60000); return; }
    var r = aud[st.i], lang = /^(ru|uz|en)$/.test(r.lang) ? r.lang : 'ru';
    if (props['BC_OFF_' + r.chat]) { st.skip++; continue; }
    var res = bcTg_('sendMessage', { chat_id: r.chat, text: esc_(ent[lang] || ent.ru), parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
    if (res && res.ok) st.sent++; else { st.err++; console.error('праздник ' + r.label + ': ' + (res && res.description)); }
    sp.setProperty('HOL_RUN', JSON.stringify({ d: st.d, i: st.i + 1, sent: st.sent, skip: st.skip, err: st.err }));   // сбой — не шлём повторно
    Utilities.sleep(BC_PAUSE_MS);
  }
  holFinish_(sp, st, 'готово');
}

function holFinish_(sp, st, how) {
  sp.setProperty('HOL_DONE', st.d); sp.deleteProperty('HOL_RUN'); holClearTriggers_();
  var msg = '🎉 Рассылка дня ' + st.d.slice(6) + '.' + st.d.slice(4, 6) + ': ' + how + '\nотправлено: ' + st.sent + ', пропущено: ' + st.skip + ', ошибок: ' + st.err;
  console.log(msg);
  try { send_(String(CONFIG.ADMIN_ID), msg); } catch (e) {}
}
