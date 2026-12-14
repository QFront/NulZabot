// ============================================================================
// Families.gs — этап 1 ТЗ «Управление семьями»: изменение семьи с оповещением по шаблону или без, подарки, журнал
// ============================================================================
// Одна точка входа: fmApply_(сотрудник, чат семьи, действие, параметры, {notify, reason, voice, comment, urgent, opKey}).
// Каждое изменение пишется в лист «Изменения семей» (всегда, даже без оповещения).
// Оповещение: шаблон причины на языке семьи, голосом кота или руководителя; ночью (с 22:00) ждёт утра: 8:30 в будни, 9:30 в выходные;
// изменения одной семьи за 10 минут собираются в одно сообщение; не больше 3 сообщений семье в день (кроме срочных).
// Шаблоны, функции и тарифы — листы NZ_ADMIN, правятся без кода. Панель управления подключится на этапе 2.
// Пока панели нет — команды руководителя в личке с ботом: /podarok, /izmeneniya.

var FM_LOG_HEADERS = ['Время', 'Сотрудник', 'Чат', 'Семья', 'Действие', 'Было', 'Стало', 'Причина', 'Голос', 'Режим', 'Доставлено', 'Операция', 'Ключ операции', 'Обратимо', 'Отменено', 'Комментарий', 'Текст уведомления'];
var FM_TPL_HEADERS = ['Ключ', 'Название', 'Действия', 'Голос по умолчанию', 'ru кот', 'ru руководитель', 'uz кот', 'uz руководитель', 'en кот', 'en руководитель', 'uz проверен', 'Активен'];
var FM_FEAT_HEADERS = ['Ключ', 'Название ru', 'Название uz', 'Название en', 'Статус', 'Тарифы'];
var FM_TARIFF_HEADERS = ['Ключ', 'Название', 'Функции', 'Цена'];
var FM_GIFT_HEADERS = ['ID', 'Чат', 'Семья', 'Тип', 'Что', 'С', 'До', 'Причина', 'Кто', 'Уведомлена', 'Статус'];
var FM_REG_EXTRA = ['Записей', 'Первая запись', 'Теги', 'Заметка', 'Приостановлена'];      // колонки 18–22 реестра «Семьи»
var FM_DAY_LIMIT = 3, FM_PACK_MS = 10 * 60000, FM_MOD_ONCE = 30, FM_MOD_MONTH = 90;

var FM_ACTIONS = {
  gift_days: { perm: 'gifts.give', reason: 'gift_days', title: 'подарить дни подписки' },
  extend_trial: { perm: 'gifts.give', reason: 'gift_days', title: 'продлить пробный период' },
  gift_feature: { perm: 'gifts.give', reason: 'gift_feature', title: 'подарить функцию' },
  set_tariff: { perm: 'families.edit_billing', reason: 'gift_sub', title: 'сменить тариф' },
  revoke_feature: { perm: 'families.edit_billing', reason: 'tech', title: 'выключить функцию' },
  set_lang: { perm: 'families.edit_billing', reason: 'requested', title: 'сменить язык' },
  note: { perm: 'families.note', reason: '', title: 'заметка', silentOnly: true }
};

var FM_TXT = {
  ru: { days: '{n} дн. подписки', feat: 'функция «{f}» {u}', tariff: 'тариф «{t}» до {d}', until: 'до {d}', forever: 'навсегда', off: 'функция «{f}» выключена', lang: 'язык бота: {l}', langs: { ru: 'русский', uz: 'узбекский', en: 'английский' } },
  uz: { days: '{n} kunlik obuna', feat: '«{f}» funksiyasi {u}', tariff: '«{t}» tarifi {d} gacha', until: '{d} gacha', forever: 'muddatsiz', off: '«{f}» funksiyasi oʻchirildi', lang: 'bot tili: {l}', langs: { ru: 'rus', uz: 'oʻzbek', en: 'ingliz' } },
  en: { days: '{n} days of subscription', feat: 'the “{f}” feature {u}', tariff: 'the “{t}” plan until {d}', until: 'until {d}', forever: 'for good', off: 'the “{f}” feature was turned off', lang: 'bot language: {l}', langs: { ru: 'Russian', uz: 'Uzbek', en: 'English' } }
};

// [ключ, название, к каким действиям подходит, голос по умолчанию, ru кот, ru руководитель, uz кот, uz руководитель, en кот, en руководитель]
var FM_TPL_SEED = [
  ['gift_days', 'Подарок: дни подписки', 'gift_days,extend_trial', 'кот', 'Мур-мур! Для вас подарок: {days} дн. подписки, до {until}.', 'Дарю вам {days} дн. подписки, она действует до {until}. Спасибо, что пользуетесь ботом.', 'Mur-mur! Sizga sovgʻa: {days} kunlik obuna, {until} gacha.', 'Sizga {days} kunlik obuna sovgʻa qilaman, u {until} gacha amal qiladi. Botdan foydalanganingiz uchun rahmat.', 'Purr! A gift for you: {days} days of subscription, until {until}.', 'I’m giving you {days} days of subscription, valid until {until}. Thank you for using the bot.'],
  ['gift_feature', 'Подарок: функция', 'gift_feature', 'кот', 'Мяу! Дарю вам функцию «{feature}» {until_text}. Пользуйтесь на здоровье!', 'Дарю вам функцию «{feature}» {until_text}. Спасибо, что вы со мной!', 'Miyov! Sizga «{feature}» funksiyasini sovgʻa qilaman, {until_text}. Maroqli foydalaning!', 'Sizga «{feature}» funksiyasini sovgʻa qilaman, {until_text}. Men bilan ekaningiz uchun rahmat!', 'Meow! I’m giving you the “{feature}” feature {until_text}. Enjoy!', 'I’m giving you the “{feature}” feature {until_text}. Thank you for staying with me!'],
  ['gift_sub', 'Подарок: подписка', 'set_tariff', 'кот', 'Мур! Для вас подарок: тариф «{tariff}» до {until}.', 'Дарю вам тариф «{tariff}» до {until}.', 'Mur! Sizga sovgʻa: «{tariff}» tarifi {until} gacha.', 'Sizga «{tariff}» tarifini {until} gacha sovgʻa qilaman.', 'Purr! A gift for you: the “{tariff}” plan until {until}.', 'I’m giving you the “{tariff}” plan until {until}.'],
  ['thanks_feedback', 'Благодарность за обратную связь', 'gift_days,gift_feature,extend_trial', 'кот', 'Мяу, спасибо за ответ! Подарок: {gift}.', 'Спасибо за ваш ответ, он мне очень помог. В благодарность: {gift}.', 'Miyov, javobingiz uchun rahmat! Sovgʻa: {gift}.', 'Javobingiz uchun rahmat, u menga juda yordam berdi. Minnatdorchilik sifatida: {gift}.', 'Meow, thanks for your answer! A gift: {gift}.', 'Thank you for your answer, it really helped me. As a thank-you: {gift}.'],
  ['compensation', 'Компенсация за неудобство', 'gift_days,gift_feature,extend_trial', 'руководитель', 'Ой, мяу! Я поймал ошибку за хвост и починил. Держите {gift} в качестве извинений.', 'Простите за неудобство: ошибка исправлена. В знак извинения: {gift}.', 'Voy, miyov! Xatoni dumidan ushlab, tuzatdim. Uzr sifatida: {gift}.', 'Noqulaylik uchun uzr: xato tuzatildi. Uzr sifatida: {gift}.', 'Oops, meow! I caught the bug by the tail and fixed it. Here’s {gift} as an apology.', 'Sorry for the trouble: the bug is fixed. As an apology: {gift}.'],
  ['promo', 'Акция', 'set_tariff,gift_days', 'кот', 'Мур! Для вас акция: {gift}.', 'Для вас действует акция: {gift}.', 'Mur! Siz uchun aksiya: {gift}.', 'Siz uchun aksiya amal qiladi: {gift}.', 'Purr! A special offer for you: {gift}.', 'A special offer is active for you: {gift}.'],
  ['referral', 'Награда за приглашение', 'gift_days', 'кот', 'Мяу, спасибо, что привели друзей! Вам +{days} дн.', 'Спасибо, что пригласили друзей! Вам +{days} дн. подписки.', 'Miyov, doʻstlaringizni olib kelganingiz uchun rahmat! Sizga +{days} kun.', 'Doʻstlaringizni taklif qilganingiz uchun rahmat! Sizga +{days} kunlik obuna.', 'Meow, thanks for bringing friends! +{days} days for you.', 'Thanks for inviting friends! +{days} days of subscription for you.'],
  ['beta', 'Тестовый доступ', 'gift_feature', 'руководитель', 'Мур! Вы первые попробуете «{feature}» {until_text}. Расскажите, как вам.', 'Вы получили ранний доступ к «{feature}» {until_text}. Расскажите, что думаете.', 'Mur! «{feature}»ni birinchilardan boʻlib sinab koʻrasiz, {until_text}. Fikringizni ayting.', 'Siz «{feature}»ga erta kirish huquqini oldingiz, {until_text}. Fikringizni yozing.', 'Purr! You’ll be among the first to try “{feature}” {until_text}. Tell me how you like it.', 'You’ve got early access to “{feature}” {until_text}. Tell me what you think.'],
  ['payment', 'Оплата получена', 'set_tariff,gift_days', 'руководитель', 'Мур! Оплата пришла, подписка до {until}.', 'Оплата получена, спасибо. Подписка действует до {until}.', 'Mur! Toʻlov keldi, obuna {until} gacha.', 'Toʻlov qabul qilindi, rahmat. Obuna {until} gacha amal qiladi.', 'Purr! Payment received, subscription until {until}.', 'Payment received, thank you. Your subscription is valid until {until}.'],
  ['requested', 'По вашей просьбе', 'любое', 'руководитель', 'Мяу, сделал, как вы просили: {what}.', 'Как вы просили, мы изменили: {what}.', 'Miyov, aytganingizdek qildim: {what}.', 'Soʻraganingizdek oʻzgartirdik: {what}.', 'Meow, done as you asked: {what}.', 'As you asked, we changed: {what}.'],
  ['tech', 'Обновление настроек', 'любое', 'руководитель', 'Мур, я обновил ваши настройки: {what}.', 'Мы обновили настройки вашего учёта: {what}.', 'Mur, sozlamalaringizni yangiladim: {what}.', 'Hisobingiz sozlamalarini yangiladik: {what}.', 'Purr, I updated your settings: {what}.', 'We updated your settings: {what}.'],
  ['expire_soft', 'Срок закончился', 'set_tariff', 'руководитель', 'Мяу… срок подписки закончился, но все ваши записи со мной.', 'Срок подписки закончился. Все ваши записи сохранены; если захотите продолжить, напишите мне.', 'Miyov… obuna muddati tugadi, lekin barcha yozuvlaringiz men bilan.', 'Obuna muddati tugadi. Barcha yozuvlaringiz saqlangan; davom ettirmoqchi boʻlsangiz, menga yozing.', 'Meow… your subscription has ended, but all your records are safe with me.', 'Your subscription has ended. All your records are saved; write to me if you’d like to continue.'],
  ['winback', 'Возврат молчащих', 'gift_days', 'кот', 'Мяу, давно не писали! Дарю {days} дн., чтобы вам было легче вернуться.', 'Давно вас не видно. Дарю {days} дн. подписки, буду рад, если вернётесь.', 'Miyov, anchadan beri yozmadingiz! Qaytishingiz oson boʻlishi uchun {days} kun sovgʻa qilaman.', 'Sizni anchadan beri koʻrmadim. {days} kunlik obuna sovgʻa qilaman, qaytsangiz xursand boʻlaman.', 'Meow, it’s been a while! Here are {days} days to make coming back easier.', 'Haven’t seen you for a while. I’m giving you {days} days of subscription; I’d be glad if you came back.'],
  ['custom', 'Другое (свой текст)', 'любое', 'руководитель', '', '', '', '', '', ''],
  ['streak', 'Награда за регулярность', 'gift_days,extend_trial', 'кот', 'Мур-мур! Вы каждый день записываете расходы, вот это порядок! В награду {days} дн. подписки, до {until}.', 'Вы каждый день записываете расходы, это здорово. В награду дарю {days} дн. подписки, до {until}.', 'Mur-mur! Har kuni xarajatlaringizni yozib boryapsiz, mana bu tartib! Mukofot sifatida {days} kunlik obuna, {until} gacha.', 'Har kuni xarajatlaringizni yozib boryapsiz, bu juda zoʻr. Mukofot sifatida {days} kunlik obuna sovgʻa qilaman, {until} gacha.', 'Purr-purr! You record your expenses every day, now that’s order! As a reward, {days} days of subscription, until {until}.', 'You record your expenses every day, that’s great. As a reward I’m giving you {days} days of subscription, until {until}.'],
  ['first_record', 'Бонус за первую запись', 'gift_days,extend_trial', 'кот', 'Мяу, первая запись есть! За почин дарю {days} дн. подписки.', 'Первая запись сделана, поздравляю! За хорошее начало дарю {days} дн. подписки.', 'Miyov, birinchi yozuv tayyor! Boshlanishi uchun {days} kunlik obuna sovgʻa qilaman.', 'Birinchi yozuv qilindi, tabriklayman! Yaxshi boshlanish uchun {days} kunlik obuna sovgʻa qilaman.', 'Meow, the first record is in! For a good start, here are {days} days of subscription.', 'Your first record is done, congratulations! For a good start I’m giving you {days} days of subscription.'],
  ['first_week', 'Первая неделя учёта', 'gift_days,extend_trial', 'кот', 'Мур! Целая неделя учёта позади, вы молодец. Держите {days} дн. в подарок.', 'Позади целая неделя учёта, вы молодец. Дарю {days} дн. подписки.', 'Mur! Bir haftalik hisob ortda qoldi, barakalla. Sizga {days} kun sovgʻa.', 'Bir haftalik hisob ortda qoldi, barakalla. {days} kunlik obuna sovgʻa qilaman.', 'Purr! A whole week of tracking is behind you, well done. Here are {days} days as a gift.', 'A whole week of tracking is behind you, well done. I’m giving you {days} days of subscription.'],
  ['full_month', 'Месяц без пропусков', 'gift_days,extend_trial', 'кот', 'Мяу! Ни одного пропущенного дня за месяц. Это достойно награды: {days} дн. подписки.', 'За месяц ни одного пропущенного дня. Это достойно награды: дарю {days} дн. подписки.', 'Miyov! Bir oy davomida birorta kun ham oʻtkazib yuborilmadi. Bu mukofotga loyiq: {days} kunlik obuna.', 'Bir oy davomida birorta kun ham oʻtkazib yuborilmadi. Bu mukofotga loyiq: {days} kunlik obuna sovgʻa qilaman.', 'Meow! Not a single day missed this month. That deserves a reward: {days} days of subscription.', 'Not a single day missed this month. That deserves a reward: I’m giving you {days} days of subscription.'],
  ['lesson_done', 'Урок пройден', 'gift_days,extend_trial', 'кот', 'Мур, урок пройден на отлично! Дарю {days} дн., чтобы закрепить привычку.', 'Урок пройден, отличная работа! Дарю {days} дн. подписки, чтобы закрепить привычку.', 'Mur, dars aʼlo darajada oʻtildi! Odatni mustahkamlash uchun {days} kun sovgʻa qilaman.', 'Dars oʻtildi, ajoyib! Odatni mustahkamlash uchun {days} kunlik obuna sovgʻa qilaman.', 'Purr, lesson passed with flying colours! Here are {days} days to make it a habit.', 'Lesson passed, great job! I’m giving you {days} days of subscription to make it a habit.'],
  ['income_added', 'Записан доход', 'gift_days,extend_trial', 'кот', 'Мяу, теперь я вижу и доходы, и траты, и могу считать остаток! За это {days} дн. в подарок.', 'Теперь в учёте есть и доходы, и траты, и остаток считается точно. За это дарю {days} дн. подписки.', 'Miyov, endi daromadlarni ham, xarajatlarni ham koʻryapman va qoldiqni hisoblay olaman! Buning uchun {days} kun sovgʻa.', 'Endi hisobda daromadlar ham, xarajatlar ham bor, qoldiq aniq hisoblanadi. Buning uchun {days} kunlik obuna sovgʻa qilaman.', 'Meow, now I see both income and expenses and can count the balance! For that, {days} days as a gift.', 'Now your tracking has both income and expenses, so the balance is accurate. For that I’m giving you {days} days of subscription.'],
  ['milestone', 'Важная отметка', 'gift_days,extend_trial', 'кот', 'Мур! Вы прошли важную отметку в учёте, так держать! Дарю {days} дн.', 'Вы прошли важную отметку в учёте, так держать! Дарю {days} дн. подписки.', 'Mur! Hisobda muhim marraga yetdingiz, shunday davom eting! {days} kun sovgʻa qilaman.', 'Hisobda muhim marraga yetdingiz, shunday davom eting! {days} kunlik obuna sovgʻa qilaman.', 'Purr! You’ve passed an important milestone in your tracking, keep it up! Here are {days} days.', 'You’ve passed an important milestone in your tracking, keep it up! I’m giving you {days} days of subscription.'],
  ['month_with_bot', 'Месяц с ботом', 'gift_days,extend_trial', 'кот', 'Мяу, мы вместе уже месяц! Спасибо, что вы со мной. Дарю {days} дн.', 'Мы вместе уже месяц, спасибо, что пользуетесь ботом. Дарю {days} дн. подписки.', 'Miyov, birga boʻlganimizga bir oy boʻldi! Men bilan ekaningiz uchun rahmat. {days} kun sovgʻa qilaman.', 'Birga boʻlganimizga bir oy boʻldi, botdan foydalanganingiz uchun rahmat. {days} kunlik obuna sovgʻa qilaman.', 'Meow, we’ve been together for a month already! Thank you for staying with me. Here are {days} days.', 'We’ve been together for a month, thank you for using the bot. I’m giving you {days} days of subscription.'],
  ['anniversary', 'Год с ботом', 'gift_days,extend_trial', 'кот', 'Мяу! Ровно год вместе! В честь этого {days} дн. подписки.', 'Ровно год, как вы ведёте учёт со мной. В честь этого дарю {days} дн. подписки.', 'Miyov! Birga roppa-rosa bir yil! Shu munosabat bilan {days} kunlik obuna.', 'Men bilan hisob yuritayotganingizga roppa-rosa bir yil boʻldi. Shu munosabat bilan {days} kunlik obuna sovgʻa qilaman.', 'Meow! Exactly one year together! To celebrate, {days} days of subscription.', 'It’s been exactly a year since you started tracking with me. To celebrate, I’m giving you {days} days of subscription.'],
  ['debt_closed', 'Долг закрыт', 'gift_days,extend_trial', 'кот', 'Мур! Долг закрыт, а в учёте порядок. Отметим это: {days} дн. в подарок.', 'Долг закрыт, в учёте порядок. Отметим это: дарю {days} дн. подписки.', 'Mur! Qarz yopildi, hisobda esa tartib. Buni nishonlaymiz: {days} kun sovgʻa.', 'Qarz yopildi, hisobda tartib. Buni nishonlaymiz: {days} kunlik obuna sovgʻa qilaman.', 'Purr! The debt is closed and your tracking is in order. Let’s celebrate: {days} days as a gift.', 'The debt is closed and your tracking is in order. Let’s celebrate: I’m giving you {days} days of subscription.'],
  ['family_joined', 'Бот в семейной группе', 'gift_days,extend_trial', 'кот', 'Мяу! Теперь я считаю деньги всей семьи. За доверие дарю {days} дн.', 'Теперь бот ведёт учёт всей семьи. Спасибо за доверие, дарю {days} дн. подписки.', 'Miyov! Endi butun oilaning pulini hisoblayman. Ishonchingiz uchun {days} kun sovgʻa qilaman.', 'Endi bot butun oilaning hisobini yuritadi. Ishonchingiz uchun rahmat, {days} kunlik obuna sovgʻa qilaman.', 'Meow! Now I count the whole family’s money. For your trust, here are {days} days.', 'Now the bot tracks the whole family. Thank you for your trust, I’m giving you {days} days of subscription.'],
  ['member_joined', 'Новый участник', 'gift_days,extend_trial', 'кот', 'Мур, нас стало больше! В честь пополнения {days} дн. подписки.', 'В учёте новый участник, добро пожаловать! В честь этого дарю {days} дн. подписки.', 'Mur, biz koʻpaydik! Shu munosabat bilan {days} kunlik obuna.', 'Hisobga yangi ishtirokchi qoʻshildi, xush kelibsiz! Shu munosabat bilan {days} kunlik obuna sovgʻa qilaman.', 'Purr, there are more of us now! To celebrate, {days} days of subscription.', 'A new member has joined your tracking, welcome! To celebrate, I’m giving you {days} days of subscription.'],
  ['bug_report', 'Сообщил об ошибке', 'gift_days,extend_trial', 'кот', 'Мяу, спасибо, что нашли ошибку, я её уже ловлю за хвост! Держите {days} дн.', 'Спасибо, что сообщили об ошибке, это очень помогает. Дарю {days} дн. подписки.', 'Miyov, xatoni topganingiz uchun rahmat, uni allaqachon dumidan ushlayapman! Sizga {days} kun.', 'Xato haqida xabar berganingiz uchun rahmat, bu juda yordam beradi. {days} kunlik obuna sovgʻa qilaman.', 'Meow, thanks for finding the bug, I’m already catching it by the tail! Here are {days} days.', 'Thank you for reporting the bug, it really helps. I’m giving you {days} days of subscription.'],
  ['idea', 'Предложил идею', 'gift_days,extend_trial', 'кот', 'Мур! Отличная идея, спасибо! За неё дарю {days} дн.', 'Спасибо за идею, она отличная! За неё дарю {days} дн. подписки.', 'Mur! Ajoyib gʻoya, rahmat! Buning uchun {days} kun sovgʻa qilaman.', 'Gʻoyangiz uchun rahmat, u ajoyib! Buning uchun {days} kunlik obuna sovgʻa qilaman.', 'Purr! Great idea, thank you! For it, here are {days} days.', 'Thank you for the idea, it’s a great one! For it I’m giving you {days} days of subscription.'],
  ['winback_deep', 'Давно не писали (30+ дней)', 'gift_days,extend_trial', 'кот', 'Мяу… я скучаю по вашим записям. Возвращайтесь, а я дарю {days} дн., чтобы начать заново было легче.', 'Давно вас не было, и мне вас не хватает. Дарю {days} дн. подписки, чтобы вернуться было легче.', 'Miyov… yozuvlaringizni sogʻindim. Qayting, qaytadan boshlash oson boʻlishi uchun {days} kun sovgʻa qilaman.', 'Anchadan beri yoʻqsiz, sizni sogʻindim. Qaytish oson boʻlishi uchun {days} kunlik obuna sovgʻa qilaman.', 'Meow… I miss your records. Come back, and here are {days} days to make starting over easier.', 'You haven’t been around for a while, and I miss you. I’m giving you {days} days of subscription to make coming back easier.'],
  ['trial_extend', 'Продление пробного периода', 'extend_trial,gift_days', 'кот', 'Мур! Не успели всё попробовать? Продлеваю пробный период на {days} дн., до {until}.', 'Если не успели всё попробовать, продлеваю пробный период на {days} дн., до {until}.', 'Mur! Hammasini sinab koʻrishga ulgurmadingizmi? Sinov muddatini {days} kunga, {until} gacha uzaytiraman.', 'Agar hammasini sinab koʻrishga ulgurmagan boʻlsangiz, sinov muddatini {days} kunga, {until} gacha uzaytiraman.', 'Purr! Didn’t get to try everything? I’m extending your trial by {days} days, until {until}.', 'If you didn’t get to try everything, I’m extending your trial by {days} days, until {until}.'],
  ['navruz', 'Навруз', 'gift_days,extend_trial', 'кот', 'Мур! С Наврузом! Пусть в доме будет достаток, а в учёте порядок. Дарю {days} дн.', 'С праздником Навруз! Желаю достатка вашему дому. Дарю {days} дн. подписки.', 'Mur! Navroʻz muborak! Uyingizda farovonlik, hisobingizda tartib boʻlsin. {days} kun sovgʻa qilaman.', 'Navroʻz bayramingiz muborak! Uyingizga farovonlik tilayman. {days} kunlik obuna sovgʻa qilaman.', 'Purr! Happy Navruz! May your home be prosperous and your tracking in order. Here are {days} days.', 'Happy Navruz! I wish your home prosperity. I’m giving you {days} days of subscription.'],
  ['hayit', 'Хайит', 'gift_days,extend_trial', 'кот', 'Мяу! Хайит муборак! Мира и благополучия вашей семье. Дарю {days} дн. подписки.', 'Хайит муборак! Мира и благополучия вашей семье. Дарю {days} дн. подписки.', 'Miyov! Hayitingiz muborak! Oilangizga tinchlik va farovonlik tilayman. {days} kunlik obuna sovgʻa.', 'Hayitingiz muborak! Oilangizga tinchlik va farovonlik tilayman. {days} kunlik obuna sovgʻa qilaman.', 'Meow! Hayit muborak! Peace and wellbeing to your family. Here are {days} days of subscription.', 'Hayit muborak! Peace and wellbeing to your family. I’m giving you {days} days of subscription.'],
  ['new_year', 'Новый год', 'gift_days,extend_trial', 'кот', 'Мур-мур! С Новым годом! Пусть он будет щедрым. Держите {days} дн. в подарок.', 'С Новым годом! Пусть он будет щедрым для вашей семьи. Дарю {days} дн. подписки.', 'Mur-mur! Yangi yilingiz bilan! U saxovatli boʻlsin. Sizga {days} kun sovgʻa.', 'Yangi yilingiz bilan! U oilangiz uchun saxovatli boʻlsin. {days} kunlik obuna sovgʻa qilaman.', 'Purr-purr! Happy New Year! May it be generous. Here are {days} days as a gift.', 'Happy New Year! May it be generous for your family. I’m giving you {days} days of subscription.'],
  ['women_day', '8 Марта', 'gift_days,extend_trial', 'кот', 'Мяу! С 8 Марта! Спасибо за заботу о семейном бюджете. Дарю {days} дн.', 'С 8 Марта! Спасибо за заботу о семейном бюджете. Дарю {days} дн. подписки.', 'Miyov! 8-mart bayramingiz bilan! Oilaviy byudjetga gʻamxoʻrligingiz uchun rahmat. {days} kun sovgʻa.', '8-mart bayramingiz bilan! Oilaviy byudjetga gʻamxoʻrligingiz uchun rahmat. {days} kunlik obuna sovgʻa qilaman.', 'Meow! Happy March 8th! Thank you for taking care of the family budget. Here are {days} days.', 'Happy March 8th! Thank you for taking care of the family budget. I’m giving you {days} days of subscription.'],
  ['independence', 'День независимости', 'gift_days,extend_trial', 'кот', 'Мур! С Днём независимости! В честь праздника {days} дн. подписки.', 'С Днём независимости! В честь праздника дарю {days} дн. подписки.', 'Mur! Mustaqillik kuni bilan! Bayram munosabati bilan {days} kunlik obuna.', 'Mustaqillik kuni bilan! Bayram munosabati bilan {days} kunlik obuna sovgʻa qilaman.', 'Purr! Happy Independence Day! To celebrate, {days} days of subscription.', 'Happy Independence Day! To celebrate, I’m giving you {days} days of subscription.'],
  ['holiday', 'Любой праздник', 'gift_days,extend_trial', 'кот', 'Мур! С праздником! Дарю {days} дн. подписки.', 'С праздником! Дарю вам {days} дн. подписки.', 'Mur! Bayramingiz bilan! {days} kunlik obuna sovgʻa qilaman.', 'Bayramingiz bilan! Sizga {days} kunlik obuna sovgʻa qilaman.', 'Purr! Happy holidays! Here are {days} days of subscription.', 'Happy holidays! I’m giving you {days} days of subscription.'],
  ['trial_ending', 'Пробный скоро закончится', 'служебное', 'кот', 'Мяу, пробный период закончится {until}. Все записи останутся с вами.', 'Пробный период закончится {until}. Все ваши записи сохранятся.', 'Miyov, sinov muddati {until} da tugaydi. Barcha yozuvlar siz bilan qoladi.', 'Sinov muddati {until} da tugaydi. Barcha yozuvlaringiz saqlanib qoladi.', 'Meow, your trial ends on {until}. All your records stay with you.', 'Your trial ends on {until}. All your records will be kept.'],
  ['sub_ending', 'Подписка скоро закончится', 'служебное', 'кот', 'Мур, подписка действует до {until}. Чтобы продлить, напишите мне.', 'Подписка действует до {until}. Чтобы продлить, напишите мне.', 'Mur, obuna {until} gacha amal qiladi. Uzaytirish uchun menga yozing.', 'Obuna {until} gacha amal qiladi. Uzaytirish uchun menga yozing.', 'Purr, your subscription is valid until {until}. To extend it, write to me.', 'Your subscription is valid until {until}. To extend it, write to me.'],
  ['feature_launch', 'Новая функция в боте', 'служебное', 'кот', 'Мяу! У меня новое умение: «{feature}». Попробуйте!', 'В боте появилась новая функция: «{feature}». Попробуйте!', 'Miyov! Menda yangi koʻnikma bor: «{feature}». Sinab koʻring!', 'Botda yangi funksiya paydo boʻldi: «{feature}». Sinab koʻring!', 'Meow! I’ve learned something new: “{feature}”. Give it a try!', 'The bot has a new feature: “{feature}”. Give it a try!']
];

// Слово в команде /podarok → шаблон причины (можно писать и сам ключ: /podarok bobur 7 streak)
var FM_TPL_WORDS = { 'подарок': 'gift_days', 'отзыв': 'thanks_feedback', 'извинение': 'compensation', 'акция': 'promo', 'друзья': 'referral', 'возврат': 'winback', 'оплата': 'payment',
  'регулярность': 'streak', 'первая': 'first_record', 'неделя': 'first_week', 'идеальный': 'full_month', 'урок': 'lesson_done', 'доход': 'income_added',
  'отметка': 'milestone', 'месяц': 'month_with_bot', 'годовщина': 'anniversary', 'долг': 'debt_closed', 'семья': 'family_joined', 'участник': 'member_joined',
  'ошибка': 'bug_report', 'идея': 'idea', 'скучаю': 'winback_deep', 'продление': 'trial_extend', 'навруз': 'navruz', 'хайит': 'hayit', 'новыйгод': 'new_year',
  '8марта': 'women_day', 'независимость': 'independence', 'праздник': 'holiday' };

var FM_FEAT_SEED = [
  ['debts', 'Долги', 'Qarzlar', 'Debts', 'работает', ''],
  ['voice', 'Голосовой ввод', 'Ovozli kiritish', 'Voice input', 'работает', ''],
  ['receipt_scan', 'Сканирование чеков', 'Cheklarni skanerlash', 'Receipt scanning', 'работает', ''],
  ['limits', 'Умные лимиты', 'Aqlli limitlar', 'Smart limits', 'в разработке', ''],
  ['multicurrency', 'Несколько валют', 'Bir nechta valyuta', 'Multiple currencies', 'работает', ''],
  ['piggy', 'Копилки', 'Jamgʻarmalar', 'Savings goals', 'в разработке', ''],
  ['recurring', 'Регулярные платежи', 'Muntazam toʻlovlar', 'Recurring payments', 'в разработке', ''],
  ['profiles', 'Профили «Семья» и «Бизнес»', '«Oila» va «Biznes» profillari', 'Family and Business profiles', 'в разработке', ''],
  ['ai_advisor', 'AI-советник', 'AI-maslahatchi', 'AI advisor', 'в разработке', ''],
  ['export', 'Экспорт данных', 'Maʼlumotlarni eksport qilish', 'Data export', 'в разработке', '']
];
var FM_TARIFF_SEED = [['free', 'Бесплатный', 'debts', '0'], ['premium', 'Премиум', 'debts,voice,receipt_scan,limits,multicurrency,piggy,recurring,export', '']];

// ---------------------------------------------------------------- листы и справочники

var FM_READY_ = false;
function fmSeed_(sh, rows) { if (sh.getLastRow() < 2 && rows.length) sh.getRange(2, 1, rows.length, rows[0].length).setValues(rows); }
function fmSetup_() {
  if (FM_READY_) return;
  var tsh = tAdminSheet_('Шаблоны причин', FM_TPL_HEADERS), have = {}, tn = tsh.getLastRow() - 1;
  if (tn > 0) tsh.getRange(2, 1, tn, 1).getValues().forEach(function (r) { have[String(r[0])] = true; });
  var miss = FM_TPL_SEED.filter(function (r) { return !have[r[0]]; }).map(function (r) { return r.concat(['нет', 'да']); });
  if (miss.length) tsh.getRange(tsh.getLastRow() + 1, 1, miss.length, FM_TPL_HEADERS.length).setValues(miss);      // новые шаблоны дописываются, ваши правки в старых остаются
  fmSeed_(tAdminSheet_('Функции', FM_FEAT_HEADERS), FM_FEAT_SEED);
  fmSeed_(tAdminSheet_('Тарифы', FM_TARIFF_HEADERS), FM_TARIFF_SEED);
  tAdminSheet_('Подарки', FM_GIFT_HEADERS); tAdminSheet_('Изменения семей', FM_LOG_HEADERS);
  var reg = tAdminSS_().getSheetByName('Семьи');
  if (reg && !reg.getRange(1, 18).getValue()) reg.getRange(1, 18, 1, FM_REG_EXTRA.length).setValues([FM_REG_EXTRA]);
  FM_READY_ = true;
}
function fmRows_(name, headers) { var sh = tAdminSheet_(name, headers), n = sh.getLastRow() - 1; return n > 0 ? sh.getRange(2, 1, n, headers.length).getValues() : []; }

function fmTemplates_() {
  var out = {};
  fmRows_('Шаблоны причин', FM_TPL_HEADERS).forEach(function (r) {
    if (!r[0]) return;
    out[String(r[0])] = { key: String(r[0]), name: String(r[1]), acts: String(r[2] || '').split(',').map(function (x) { return x.trim(); }).filter(String),
      voice: String(r[3]) === 'руководитель' ? 'lead' : 'cat', active: String(r[11]) !== 'нет',
      t: { ru: { cat: String(r[4] || ''), lead: String(r[5] || '') }, uz: { cat: String(r[6] || ''), lead: String(r[7] || '') }, en: { cat: String(r[8] || ''), lead: String(r[9] || '') } } };
  });
  return out;
}
function fmFeatures_() {
  var out = {};
  fmRows_('Функции', FM_FEAT_HEADERS).forEach(function (r) { if (r[0]) out[String(r[0])] = { names: { ru: String(r[1]), uz: String(r[2] || r[1]), en: String(r[3] || r[1]) }, status: String(r[4]) }; });
  return out;
}
function fmTariffs_() {
  var out = {};
  fmRows_('Тарифы', FM_TARIFF_HEADERS).forEach(function (r) { if (r[0]) out[String(r[0])] = { key: String(r[0]), name: String(r[1]) }; });
  return out;
}

function fmFamily_(chat) { return tFamilies_().filter(function (f) { return String(f.chatId) === String(chat); })[0] || null; }
function fmFmt_(d) { return Utilities.formatDate(d, CONFIG.TZ, 'dd.MM.yyyy'); }
function fmSub_(s, v) { return String(s).replace(/\{(\w+)\}/g, function (m, k) { return v[k] === undefined ? m : String(v[k]); }); }
function fmDays_(v) { var n = Number(v); return Math.floor(n) === n && n >= 1 && n <= 365 ? n : null; }

/** Активные подарки-функции семьи: {ключ: {row, until}} */
function fmFeatureGifts_(chat) {
  var out = {}, now = Date.now();
  fmRows_('Подарки', FM_GIFT_HEADERS).forEach(function (r, i) {
    if (String(r[1]) !== String(chat) || String(r[3]) !== 'функция' || String(r[10]) !== 'действует') return;
    if (r[6] instanceof Date && r[6].getTime() < now) return;
    out[String(r[4])] = { row: i + 2, until: r[6] instanceof Date ? r[6] : null };
  });
  return out;
}
function fmMonthDays_(chat) {
  var m = Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyyMM'), sum = 0;
  fmRows_('Подарки', FM_GIFT_HEADERS).forEach(function (r) {
    if (String(r[1]) === String(chat) && String(r[3]) === 'дни' && r[5] instanceof Date && Utilities.formatDate(r[5], CONFIG.TZ, 'yyyyMM') === m) sum += parseInt(String(r[4]), 10) || 0;
  });
  return sum;
}
function fmGift_(fam, type, what, from, until, reason, actor) {
  tAdminSheet_('Подарки', FM_GIFT_HEADERS).appendRow(['G' + Date.now().toString(36), String(fam.chatId), fam.label, type, what, from, until || '', reason || '', actor && actor.name || '', '', 'действует']);
}

// ---------------------------------------------------------------- Премиум в подарок всем семьям (разово, к рассылке)

var FM_GIFT_ALL_DAYS = 30;

/** Запуск вручную (редактор): кому и до какой даты дастся Премиум. НИЧЕГО не записывает. */
function premiumGiftAllPreview() { if (!ownerOnly_('premiumGiftAllPreview')) return; return fmGiftAll_(true); }

/** Запуск вручную (редактор): Премиум на FM_GIFT_ALL_DAYS дней всем активным семьям. Уведомлений не шлёт — о подарке скажет рассылка. Повторный запуск продлит ещё раз. */
function premiumGiftAll() { if (!ownerOnly_('premiumGiftAll')) return; return fmGiftAll_(false); }

/**
 * Премиум до (сейчас + N дней). У кого Премиум уже оплачен дольше — не трогаем; у кого Премиум до даты раньше — продлеваем от сегодня.
 * Прежний тариф (например, «Семья» у пробных) записывается в «Подарки» → «Причина»: видно, что было до подарка.
 */
function fmGiftAll_(preview) {
  if (!tMulti_()) { console.error('premiumGiftAll: работает только в режиме многих семей'); return null; }
  var now = new Date(), nu = new Date(now.getTime() + FM_GIFT_ALL_DAYS * 86400000), T = fmTariffs_(), prem = T.premium;
  if (!prem) { console.error('premiumGiftAll: в листе «Тарифы» нет тарифа premium'); return null; }
  CacheService.getScriptCache().remove('A_FAMILIES');
  var st = { gift: 0, skip: 0, err: 0 }, log = [];
  tFamilies_().forEach(function (fam) {
    if (fam.status === 'отключена') return;
    var paid = fam.paidTill ? new Date(fam.paidTill) : null, isPrem = fam.tariff === prem.name || fam.tariff === prem.key;
    if (isPrem && paid && paid >= nu) { st.skip++; log.push('  = ' + fam.label + ': Премиум уже до ' + fmFmt_(paid)); return; }
    log.push('  + ' + fam.label + ': ' + (fam.tariff || '—') + (paid ? ' до ' + fmFmt_(paid) : '') + ' → Премиум до ' + fmFmt_(nu));
    if (preview) { st.gift++; return; }
    try {
      tUpdateFamily_(fam, { tariff: prem.name, paidTill: nu });
      fmGift_(fam, 'тариф', prem.key, now, nu, 'Премиум всем на ' + FM_GIFT_ALL_DAYS + ' дн.; было: ' + (fam.tariff || '—') + (paid ? ' до ' + fmFmt_(paid) : ''), { name: 'premiumGiftAll' });
      var c = CacheService.getScriptCache(); c.remove('VOICE_ALLOW_' + fam.chatId); c.remove('DASH_ALLOW_' + fam.chatId);
      st.gift++;
    } catch (e) { st.err++; log.push('  ! ' + fam.label + ': ' + e); }
  });
  console.log((preview ? '🔎 Премиум всем — проверка (ничего не записано)' : '🎁 Премиум всем — готово') + '\nдо ' + fmFmt_(nu) +
    ': подарок ' + st.gift + ', уже есть ' + st.skip + ', ошибок ' + st.err + '\n' + log.join('\n'));
  return st;
}

// ---------------------------------------------------------------- расчёт изменения (ничего не пишет, пока не вызван apply)

function fmCompute_(fam, action, p, lang, actor, reason) {
  var X = FM_TXT[lang], now = new Date(), feats, f;
  var paid = fam.paidTill instanceof Date ? fam.paidTill : null;
  if (action === 'gift_days' || action === 'extend_trial') {
    var d = fmDays_(p.days); if (!d) return { error: 'Дни: целое число от 1 до 365' };
    var base = paid && paid > now ? paid : now, nu = new Date(base.getTime() + d * 86400000);
    return { before: 'оплачено до ' + (paid ? fmFmt_(paid) : '—'), after: 'оплачено до ' + fmFmt_(nu), reversible: true,
      vars: { days: d, until: fmFmt_(nu), gift: fmSub_(X.days, { n: d }) },
      apply: function () { tUpdateFamily_(fam, { paidTill: nu }); fmGift_(fam, 'дни', d + ' дн.', now, nu, reason, actor); } };
  }
  if (action === 'gift_feature' || action === 'revoke_feature') {
    feats = fmFeatures_(); f = feats[p.feature];
    if (!f) return { error: 'Нет такой функции: ' + p.feature + '. Есть: ' + Object.keys(feats).join(', ') };
    var gifts = fmFeatureGifts_(fam.chatId), cur = gifts[p.feature];
    if (action === 'revoke_feature') {
      if (!cur) return { error: 'У семьи нет функции «' + f.names.ru + '» в подарок' };
      return { before: '«' + f.names.ru + '»: есть', after: '«' + f.names.ru + '»: выключена', reversible: true, vars: { what: fmSub_(X.off, { f: f.names[lang] }) },
        apply: function () { tAdminSheet_('Подарки', FM_GIFT_HEADERS).getRange(cur.row, 11).setValue('отозван'); } };
    }
    if (f.status !== 'работает') return { error: 'Функция «' + f.names.ru + '» ещё в разработке: дарить её пока нельзя' };
    var days = p.days ? fmDays_(p.days) : 0; if (p.days && !days) return { error: 'Срок: целое число дней от 1 до 365 или «навсегда»' };
    var base2 = cur && cur.until && cur.until > now ? cur.until : now, until = days ? new Date(base2.getTime() + days * 86400000) : null;
    var ut = until ? fmSub_(X.until, { d: fmFmt_(until) }) : X.forever;
    return { before: '«' + f.names.ru + '»: ' + (cur ? (cur.until ? 'до ' + fmFmt_(cur.until) : 'навсегда') : 'нет'), after: '«' + f.names.ru + '»: ' + (until ? 'до ' + fmFmt_(until) : 'навсегда'), reversible: true,
      vars: { feature: f.names[lang], until_text: ut, until: until ? fmFmt_(until) : X.forever, gift: fmSub_(X.feat, { f: f.names[lang], u: ut }) },
      apply: function () {
        if (cur) { var sh = tAdminSheet_('Подарки', FM_GIFT_HEADERS); sh.getRange(cur.row, 7).setValue(until || ''); }       // второй подарок той же функции продлевает срок, а не создаёт дубль
        else fmGift_(fam, 'функция', p.feature, now, until, reason, actor);
      } };
  }
  if (action === 'set_tariff') {
    var T = fmTariffs_(), t = T[p.tariff] || null;
    if (!t) Object.keys(T).forEach(function (k) { if (T[k].name.toLowerCase() === String(p.tariff || '').toLowerCase()) t = T[k]; });
    if (!t) return { error: 'Нет такого тарифа: ' + p.tariff + '. Есть: ' + Object.keys(T).map(function (k) { return k + ' (' + T[k].name + ')'; }).join(', ') };
    var td = fmDays_(p.days); if (!td) return { error: 'Срок тарифа: целое число дней от 1 до 365' };
    var tu = new Date(now.getTime() + td * 86400000);
    return { before: (fam.tariff || '—') + ', до ' + (paid ? fmFmt_(paid) : '—'), after: t.name + ', до ' + fmFmt_(tu), reversible: true,
      vars: { tariff: t.name, until: fmFmt_(tu), gift: fmSub_(X.tariff, { t: t.name, d: fmFmt_(tu) }) },
      apply: function () { tUpdateFamily_(fam, { tariff: t.name, paidTill: tu }); fmGift_(fam, 'тариф', t.key, now, tu, reason, actor); } };
  }
  if (action === 'set_lang') {
    if (!/^(ru|uz|en)$/.test(p.lang || '')) return { error: 'Язык: ru, uz или en' };
    var X2 = FM_TXT[p.lang];
    return { before: 'язык ' + (fam.lang || 'ru'), after: 'язык ' + p.lang, reversible: true, lang: p.lang, vars: { what: fmSub_(X2.lang, { l: X2.langs[p.lang] }) },
      apply: function () { tUpdateFamily_(fam, { lang: p.lang }); } };
  }
  if (action === 'note') {
    var tx = String(p.text || '').trim(); if (!tx) return { error: 'Пустая заметка' };
    return { before: '', after: tx.slice(0, 200), reversible: false, vars: {},
      apply: function () { var reg = tAdminSS_().getSheetByName('Семьи'), c = reg.getRange(fam.row, 21), old = String(c.getValue() || ''); c.setValue((old ? old + '\n' : '') + fmFmt_(now) + ': ' + tx.slice(0, 500)); } };
  }
  return { error: 'Неизвестное действие' };
}

/** Текст уведомления (без разметки) или null, если у шаблона нет текста на этом языке. */
function fmRender_(tpl, lang, voice, vars, comment, custom) {
  var base = custom ? '' : (tpl.t[lang] && (tpl.t[lang][voice] || tpl.t[lang][voice === 'lead' ? 'cat' : 'lead'])) || '';
  if (!custom && !base) return null;
  var text = custom ? String(comment || '').trim() : fmSub_(base, vars) + (comment ? '\n\n' + String(comment).trim() : '');
  return text || null;
}

// ---------------------------------------------------------------- применить изменение

function fmDeny_(actor, action, chat, why) {
  try { if (typeof admAudit_ === 'function') admAudit_(actor || {}, 'denied', 'family.' + action + ' ' + chat, why, 'отказ'); } catch (e) {}
  return { ok: false, error: why };
}

function fmApply_(actor, chat, action, params, opts) {
  opts = opts || {}; params = params || {};
  var A = FM_ACTIONS[action];
  if (!A) return { ok: false, error: 'Неизвестное действие: ' + action };
  var can = function (p) { return !!actor && (actor.all || (actor.perms || []).indexOf(p) >= 0); };
  var notify = opts.notify !== false && !A.silentOnly;
  if (!can(A.perm) && !(A.perm === 'gifts.give' && can('families.edit_billing'))) return fmDeny_(actor, action, chat, 'Нет права: ' + A.perm);
  if (!notify && !A.silentOnly && !can('families.notify_silent')) return fmDeny_(actor, action, chat, 'Изменение без оповещения может делать только руководитель');
  if (opts.urgent && !(actor && actor.all)) return fmDeny_(actor, action, chat, 'Отметка «срочно» только у руководителя');
  var cache = CacheService.getScriptCache(), hk = opts.opKey ? 'FMK_' + opts.opKey : '';
  if (hk) { var prev = cache.get(hk); if (prev) { var pr = JSON.parse(prev); pr.duplicate = true; return pr; } }
  fmSetup_();
  var fam = fmFamily_(chat);
  if (!fam) return { ok: false, error: 'Семья не найдена: ' + chat };
  var reasonKey = notify ? (opts.reason || A.reason) : '';
  var lang = /^(ru|uz|en)$/.test(fam.lang) ? fam.lang : 'ru';
  if ((action === 'gift_days' || action === 'extend_trial') && !(actor && actor.all)) {
    var dd = fmDays_(params.days);
    if (dd && dd > FM_MOD_ONCE) return { ok: false, error: 'Модератор может подарить не больше ' + FM_MOD_ONCE + ' дней за раз' };
    var used = fmMonthDays_(fam.chatId);
    if (dd && used + dd > FM_MOD_MONTH) return { ok: false, error: 'Лимит на семью в этом месяце ' + FM_MOD_MONTH + ' дней: осталось ' + Math.max(0, FM_MOD_MONTH - used) };
  }
  var ch = fmCompute_(fam, action, params, lang, actor, reasonKey);
  if (ch.error) return { ok: false, error: ch.error };
  if (ch.lang) lang = ch.lang;
  var tpl = null, voice = '', text = '';
  if (notify) {
    tpl = fmTemplates_()[reasonKey];
    if (!tpl || !tpl.active) return { ok: false, error: 'Нет такого шаблона причины: ' + reasonKey };
    if (tpl.acts.indexOf('любое') < 0 && tpl.acts.indexOf(action) < 0) return { ok: false, error: 'Причина «' + tpl.name + '» не подходит к действию «' + A.title + '»' };
    voice = opts.voice === 'lead' || opts.voice === 'cat' ? opts.voice : tpl.voice;
    text = fmRender_(tpl, lang, voice, ch.vars, opts.comment, reasonKey === 'custom');
    if (!text) return { ok: false, error: reasonKey === 'custom' ? 'Для «Другое» нужен свой текст' : 'У шаблона «' + tpl.name + '» нет текста на языке семьи (' + lang + ')' };
  }
  ch.apply();
  var op = 'C' + Date.now().toString(36) + Utilities.getUuid().replace(/-/g, '').slice(-3);
  var delivered = 'без уведомления';
  if (notify) { try { delivered = fmNotify_(fam, text, op, !!opts.urgent, lang); } catch (e) { delivered = 'не доставлено: ' + String(e.message || e).slice(0, 80); } }
  tAdminSheet_('Изменения семей', FM_LOG_HEADERS).appendRow([new Date(), actor && actor.name || '', String(fam.chatId), fam.label, A.title, ch.before, ch.after,
    notify ? reasonKey : (opts.reasonInternal || 'внутренняя'), notify ? (voice === 'lead' ? 'руководитель' : 'кот') : '', notify ? 'уведомлено' : 'без уведомления', delivered,
    op, opts.opKey || '', ch.reversible ? 'да' : 'нет', '', opts.comment || '', text]);
  try { if (typeof admAudit_ === 'function') admAudit_(actor || {}, 'family.' + action, fam.label + ' (' + fam.chatId + ')', ch.before + ' → ' + ch.after + '; ' + (notify ? 'уведомлено: ' + delivered : 'без уведомления')); } catch (e) {}
  var res = { ok: true, op: op, family: fam.label, before: ch.before, after: ch.after, delivered: delivered, text: text };
  if (hk) cache.put(hk, JSON.stringify(res), 21600);
  return res;
}

// ---------------------------------------------------------------- доставка уведомления

function fmQuiet_(d) { return quietAt_(d); }                 // правило утра — Broadcast.gs (morningAt_)
function fmMorning_(d) { return nextMorning_(d); }
function fmScheduleMorning_(now) {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'familyNotifyStep') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('familyNotifyStep').timeBased().at(fmMorning_(now)).create();
}
function fmKb_(op, lang) { return { inline_keyboard: [[{ text: L('fm_btn_thanks', null, lang), callback_data: 'b|k|F' + op }, { text: L('fm_btn_question', null, lang), callback_data: 'b|r|F' + op }]] }; }

/** Отправить семье (личка — в личку, группа — в группу). @return строка «Доставлено» для журнала */
function fmNotify_(fam, text, op, urgent, lang) {
  var chat = String(fam.chatId), now = new Date(), sp = PropertiesService.getScriptProperties();
  if (!urgent && fmQuiet_(now)) { fmScheduleMorning_(now); return 'ждёт утра'; }
  var pk = 'FMN_' + chat, pv = null; try { pv = JSON.parse(sp.getProperty(pk) || 'null'); } catch (e) {}
  if (pv && Date.now() - pv.t < FM_PACK_MS) {                                  // ещё одно изменение за 10 минут — дописываем в то же сообщение
    var combined = pv.text + '\n\n' + text;
    var e1 = tg_('editMessageText', { chat_id: chat, message_id: pv.m, text: esc_(combined), parse_mode: 'HTML', reply_markup: fmKb_(pv.op, lang) });
    if (e1 && e1.ok) { sp.setProperty(pk, JSON.stringify({ m: pv.m, t: pv.t, text: combined, op: pv.op })); return 'да (в одном сообщении)'; }
  }
  var day = Utilities.formatDate(now, CONFIG.TZ, 'yyyyMMdd'), ck = 'FMC_' + chat, cnt = null; try { cnt = JSON.parse(sp.getProperty(ck) || 'null'); } catch (e) {}
  if (!cnt || cnt.d !== day) cnt = { d: day, n: 0 };
  if (!urgent && cnt.n >= FM_DAY_LIMIT) return 'не отправлено: уже ' + FM_DAY_LIMIT + ' сообщения сегодня';
  var send = typeof bcTg_ === 'function' ? bcTg_ : tg_;
  var r = send('sendMessage', { chat_id: chat, text: esc_(text), parse_mode: 'HTML', link_preview_options: { is_disabled: true }, reply_markup: fmKb_(op, lang) });
  if (r && r.ok && r.result) {
    cnt.n++; sp.setProperty(ck, JSON.stringify(cnt));
    sp.setProperty(pk, JSON.stringify({ m: r.result.message_id, t: Date.now(), text: text, op: op }));
    fmOpenWindow_(fam, op, r.result.message_id, lang);
    return 'да';
  }
  if (r && r.error_code === 403) return 'не доставлено: бот заблокирован';
  return 'не доставлено: ' + String(r && r.description || 'нет ответа').slice(0, 80);
}

/** Ответ человека на уведомление (текст, голос, «Вопрос») в течение 3 суток приходит руководителю — как ответы на рассылку. */
function fmOpenWindow_(fam, op, mid, lang) {
  if (typeof bcRcptSheet_ !== 'function') return;
  try {
    var now = new Date();
    bcRcptSheet_().appendRow(['F' + op, String(fam.chatId), fam.label, 'отправлено', mid, '', Utilities.formatDate(now, CONFIG.TZ, 'dd.MM HH:mm:ss'), lang, fam.type || 'P', now.getTime()]);
    PropertiesService.getScriptProperties().setProperty('BC_LASTSEND', String(now.getTime()));
    CacheService.getScriptCache().remove('BCWM');
  } catch (e) { console.error('fm window: ' + e); }
}

/** Утром (триггер): ночные уведомления — по одному сообщению на семью. */
function familyNotifyStep__() {
  var now = new Date();
  if (fmQuiet_(now)) { fmScheduleMorning_(now); return 'ещё ночь'; }
  var sh = tAdminSheet_('Изменения семей', FM_LOG_HEADERS), n = sh.getLastRow() - 1;
  if (n < 1) return 'нечего отправлять';
  var v = sh.getRange(2, 1, n, FM_LOG_HEADERS.length).getValues(), byChat = {}, order = [];
  v.forEach(function (r, i) { if (String(r[10]) !== 'ждёт утра') return; var c = String(r[2]); if (!byChat[c]) { byChat[c] = []; order.push(c); } byChat[c].push(i); });
  order.forEach(function (c) {
    var fam = fmFamily_(c), idx = byChat[c], res;
    if (!fam) res = 'не доставлено: семья не найдена';
    else {
      var lang = /^(ru|uz|en)$/.test(fam.lang) ? fam.lang : 'ru';
      res = fmNotify_(fam, idx.map(function (i) { return String(v[i][16]); }).join('\n\n'), String(v[idx[0]][11]), true, lang);
    }
    idx.forEach(function (i) { sh.getRange(i + 2, 11).setValue(res); });
  });
  return 'отправлено семей: ' + order.length;
}

// ---------------------------------------------------------------- команды руководителя (до панели)

function fmLeadCommand_(msg, text) {
  if (!msg || !msg.chat || msg.chat.type !== 'private' || !isLead_(msg.from)) return null;
  var raw = String(text || '').trim(), sp0 = raw.search(/\s/), word = sp0 < 0 ? raw : raw.slice(0, sp0), args = sp0 < 0 ? '' : raw.slice(sp0 + 1).trim();
  if (typeof bcFixMixed_ === 'function') word = bcFixMixed_(word);
  var chat = String(msg.chat.id), lead = { tg: String(msg.from.id), name: 'Руководитель', all: true };
  var isGift = /^\/(podarok|подарок)(@\w+)?$/i.test(word), isLog = /^\/(izmeneniya|изменения)(@\w+)?$/i.test(word), isTpl = /^\/(shablony|шаблоны)(@\w+)?$/i.test(word);
  if (!isGift && !isLog && !isTpl) return null;
  if (isTpl) { fmSetup_(); send_(chat, fmTplList_()); return 'семьи: шаблоны'; }
  if (!args) {
    send_(chat, isGift ? '🎁 <b>Подарок дней подписки</b>\n<code>/podarok @ник 7</code> — подарить 7 дней, уведомить голосом кота\n<code>/podarok @ник 7 регулярность</code> — с причиной «награда за регулярность» (все слова: /shablony)\nДобавки: <code>тихо</code> — без уведомления, <code>от_меня</code> — от вашего имени, <code>срочно</code> — даже ночью.\nНайти можно по @нику, имени или номеру чата.'
      : '📒 <code>/izmeneniya @ник</code> — последние изменения семьи');
    return 'семьи: подсказка';
  }
  var tk = args.split(/\s+/), who = tk[0], found = typeof bcFind_ === 'function' ? bcFind_(who) : [];
  if (!found.length) { send_(chat, 'Не нашёл «' + esc_(who) + '».'); return 'семьи: не найдено'; }
  if (found.length > 1 && found[0].label.toLowerCase() !== who.replace(/^@/, '').toLowerCase() && found[0].chat !== who) {
    send_(chat, 'Нашлось несколько, укажите номер чата:\n' + found.map(function (x) { return '• ' + esc_(x.label) + (x.type === 'G' ? ' (группа)' : '') + ' — <code>' + x.chat + '</code>'; }).join('\n'));
    return 'семьи: выбор';
  }
  var fam = found[0];
  if (isLog) {
    fmSetup_();
    var rows = fmRows_('Изменения семей', FM_LOG_HEADERS).filter(function (r) { return String(r[2]) === fam.chat; }).slice(-10).reverse();
    send_(chat, rows.length ? '📒 <b>' + esc_(fam.label) + '</b>, последние изменения:\n\n' + rows.map(function (r) {
      return '• ' + (r[0] instanceof Date ? Utilities.formatDate(r[0], CONFIG.TZ, 'dd.MM HH:mm') : '') + ' — ' + esc_(r[4]) + ': ' + esc_(r[5]) + ' → ' + esc_(r[6]) + ' · ' + esc_(r[9]) + (r[9] === 'уведомлено' ? ' (' + esc_(r[10]) + ')' : '');
    }).join('\n') : 'У «' + esc_(fam.label) + '» изменений пока нет.');
    return 'семьи: журнал';
  }
  var flags = tk.slice(2).map(function (x) { return x.toLowerCase().replace(/ё/g, 'е'); }), reason = '', T = null, bad = [];
  flags.forEach(function (f) {
    if (f === 'тихо' || f === 'от_меня' || f === 'срочно') return;
    var key = FM_TPL_WORDS[f] || FM_TPL_WORDS[f.replace(/е/g, 'ё')] || '';
    if (!key) { T = T || (fmSetup_(), fmTemplates_()); if (T[f]) key = f; }
    if (key) reason = key; else bad.push(f);
  });
  if (bad.length) { send_(chat, '⚠️ Не знаю причину «' + esc_(bad[0]) + '». Список слов: /shablony'); return 'семьи: причина?'; }
  var res = fmApply_(lead, fam.chat, 'gift_days', { days: tk[1] }, { notify: flags.indexOf('тихо') < 0, reason: reason, voice: flags.indexOf('от_меня') >= 0 ? 'lead' : '', urgent: flags.indexOf('срочно') >= 0, opKey: 'm' + chat + '_' + msg.message_id });
  if (!res.ok) { send_(chat, '⚠️ ' + esc_(res.error)); return 'семьи: отказ'; }
  send_(chat, '🎁 <b>' + esc_(res.family) + '</b>: ' + esc_(res.before) + ' → ' + esc_(res.after) + '\nУведомление: ' + esc_(res.delivered) + (res.text ? '\n\n<i>' + esc_(res.text) + '</i>' : ''));
  return 'семьи: подарок';
}

/** /shablony — шаблоны причин и слова для команды /podarok. */
function fmTplList_() {
  var T = fmTemplates_(), byKey = {}, used = {};
  Object.keys(FM_TPL_WORDS).forEach(function (w) { byKey[FM_TPL_WORDS[w]] = w; });
  var gift = [], other = [];
  Object.keys(T).forEach(function (k) {
    var t = T[k]; if (!t.active) return;
    var w = byKey[k], line = '• ' + (w ? '<code>' + esc_(w) + '</code>' : '<code>' + esc_(k) + '</code>') + ' — ' + esc_(t.name);
    if (t.acts.indexOf('gift_days') >= 0) gift.push(line); else other.push('• <code>' + esc_(k) + '</code> — ' + esc_(t.name));
  });
  return '🎁 <b>Причины для</b> <code>/podarok @ник 7 слово</code>:\n' + gift.join('\n') +
    (other.length ? '\n\n<b>Другие шаблоны</b> (для панели и автоматических сообщений):\n' + other.join('\n') : '') +
    '\n\nТексты правятся в NZ_ADMIN, лист «Шаблоны причин».';
}
