/**
 * Нуль Забот — Rates.gs
 * Мультивалютность (Премиум, функция multicurrency): курсы ЦБ Узбекистана и проверка доступа.
 * Учёт ведётся только в сумах; сумма в валюте пересчитывается при записи по курсу ЦБ на дату сообщения,
 * курс сохраняется в строке и потом не меняется.
 * Валюты: USD, EUR, RUB, KZT. Источник: https://cbu.uz/ru/arkhiv-kursov-valyut/json/{CCY}/{ГГГГ-ММ-ДД}/
 */
var FX_CODES = ['USD', 'EUR', 'RUB', 'KZT'];
var FX_PROP = 'FX_RATES';           // {USD: {'2026-12-03': 12045.97, ...}, ...}; общий для всех семей
var FX_KEEP_DAYS = 40;
var FX_MEM_ = null;                 // копия хранилища на время одного запуска

function fxYmd_(d) { return Utilities.formatDate(d || new Date(), CONFIG.TZ, 'yyyy-MM-dd'); }

function fxStore_() {
  if (FX_MEM_) return FX_MEM_;
  try { FX_MEM_ = JSON.parse(PropertiesService.getScriptProperties().getProperty(FX_PROP) || '{}'); } catch (e) { FX_MEM_ = {}; }
  return FX_MEM_;
}
function fxSave_() {
  var st = fxStore_();
  FX_CODES.forEach(function (c) {
    var m = st[c]; if (!m) return;
    var keys = Object.keys(m).sort();
    while (keys.length > FX_KEEP_DAYS) delete m[keys.shift()];
  });
  try { PropertiesService.getScriptProperties().setProperty(FX_PROP, JSON.stringify(st)); } catch (e) { console.error('fxSave_: ' + e); }
}

/** Курс одной валюты на дату из ЦБ (сумы за 1 единицу) или null. */
function fxFetch_(ccy, ymd) {
  try {
    var resp = UrlFetchApp.fetch('https://cbu.uz/ru/arkhiv-kursov-valyut/json/' + ccy + '/' + ymd + '/', { muteHttpExceptions: true });
    if (resp.getResponseCode() !== 200) return null;
    var arr = JSON.parse(resp.getContentText());
    if (!arr || !arr.length) return null;
    var rate = parseFloat(String(arr[0].Rate).replace(',', '.')), nom = parseFloat(arr[0].Nominal) || 1;
    return rate > 0 ? rate / nom : null;
  } catch (e) { console.error('fxFetch_ ' + ccy + ' ' + ymd + ': ' + e); return null; }
}

/**
 * Курс ЦБ на дату. Нет данных за день — берём из ЦБ; ЦБ недоступен — последний сохранённый (stale: true).
 * @return {{rate:number, date:string, stale:boolean}|null}
 */
function fxRate_(ccy, date) {
  ccy = String(ccy || '').toUpperCase();
  if (FX_CODES.indexOf(ccy) < 0) return null;
  var today = fxYmd_(new Date()), ymd = fxYmd_(date || new Date());
  if (ymd > today) ymd = today;
  var st = fxStore_(), m = (st[ccy] = st[ccy] || {});
  if (m[ymd]) return { rate: m[ymd], date: ymd, stale: false };
  var r = fxFetch_(ccy, ymd);
  if (!r && ymd === today) {                       // ЦБ публикует курс на сегодня не сразу: пробуем вчера
    var yd = fxYmd_(new Date(Date.now() - 86400000));
    r = m[yd] || fxFetch_(ccy, yd);
    if (r) { m[yd] = r; fxSave_(); return { rate: r, date: yd, stale: false }; }
  }
  if (r) { m[ymd] = r; fxSave_(); return { rate: r, date: ymd, stale: false }; }
  var best = Object.keys(m).filter(function (k) { return k <= ymd; }).sort().pop() || Object.keys(m).sort().pop();
  return best ? { rate: m[best], date: best, stale: true } : null;
}

/** Обновить курсы на сегодня (можно повесить на суточный триггер; без него курсы подтягиваются по первому запросу дня). */
function fxRefresh() {
  var out = [];
  FX_CODES.forEach(function (c) { var r = fxRate_(c, new Date()); out.push(c + ' ' + (r ? r.rate + ' (' + r.date + (r.stale ? ', устарел' : '') + ')' : 'нет')); });
  console.log(out.join('; '));
  return out.join('; ');
}

/** Мультивалютность открыта: подарок функции, тариф с multicurrency, руководитель проекта (как voiceAllowed_). */
function curAllowed_() {
  if (!tMulti_() || !XK_CTX) return true;
  var f = XK_CTX, c = CacheService.getScriptCache(), ck = 'CUR_ALLOW_' + f.chatId, v = c.get(ck);
  if (v) return v === '1';
  var till = f.paidTill ? new Date(f.paidTill).getTime() : 0, ok = false;
  if (String(f.architectId) === String(CONFIG.ADMIN_ID)) ok = true;
  else {
    try { ok = typeof fmFeatureGifts_ === 'function' && !!fmFeatureGifts_(f.chatId).multicurrency; } catch (e) {}
    if (!ok && !(till && till < Date.now())) ok = dashTariffHas_(f.tariff, 'multicurrency');
  }
  c.put(ck, ok ? '1' : '0', 600);
  return ok;
}
