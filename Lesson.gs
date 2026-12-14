// ============================================================================
// Lesson.gs — «живой урок»: виджет в личке, который сам меняется после первой записи человека
// ============================================================================
// Как работает:
//  1) после «Вести траты здесь» человек из группы A получает виджет-урок (группа B — прежний текстовый призыв);
//  2) человек ПИШЕТ трату текстом в обычное поле Telegram — бот записывает её как всегда;
//  3) после каждой сохранённой записи (до 3 раз за сутки) бот меняет состояние виджета: «Готово!» с настоящими суммами.
// Включение: свойство скрипта LESSON_ON = 1. Доля урока: LESSON_PCT (по умолчанию 50, руководитель — всегда урок).
// Сейчас Telegram показывает виджеты только в личке с ботом; без поддержки виджетов человек видит подпись-инструкцию.

var LSN_TTL_MS = 24 * 3600000, LSN_MAX_UPD = 3, LSN_HEIGHT = 440;
var LSN_EMOJI = { G01: '🛒', G02: '☕', G03: '🚕', G04: '💡', G05: '🧸', G06: '💊', G07: '💅', G08: '👕', G09: '🏠', G10: '📱', G11: '📚', G12: '🏢', G13: '🎁',
  G14: '👪', G15: '🎬', G16: '✈️', G17: '🐾', G18: '⚠️', G19: '📄', G20: '🏦', G21: '💳', G22: '💳', G23: '🧾', G24: '📝', G25: '📦', G26: '🏦' };
var LESSON_HTML = "<style>\nbody{margin:0}\n.w{--a:var(--tg-theme-button-color,#3390ec);--s:var(--tg-theme-secondary-bg-color,#eef2f6);--h:var(--tg-theme-hint-color,#8a96a3);position:relative;height:440px;overflow:hidden;display:flex;flex-direction:column;font:14px/1.35 system-ui,sans-serif;color:var(--tg-theme-text-color,#17212b)}\n.hd{display:flex;align-items:center;gap:10px;padding:12px 14px;color:#fff;background:linear-gradient(120deg,#7b5cff,#3390ec 60%,#24c6dc)}\n.ct{width:46px;height:46px;border-radius:50%;background:#fff;display:grid;place-items:center;font-size:27px;animation:bob 2.4s ease-in-out infinite}\n.hd b{display:block;font-size:16px}.hd span{font-size:12.5px}\n.bd{flex:1;padding:14px}\n.tx{font-size:15px;margin-bottom:10px}\n.ip{display:flex;align-items:center;gap:8px;padding:7px 8px 7px 14px;border-radius:20px;background:var(--s)}\n.ip i{flex:1;font-style:normal;white-space:nowrap;overflow:hidden;min-height:20px}\n.ip i:after{content:\"|\";color:var(--a);animation:bl 1s steps(2) infinite}\n.ip u{width:30px;height:30px;border-radius:50%;background:var(--a);color:#fff;display:grid;place-items:center;text-decoration:none}\n.ar{text-align:center;font-size:30px;margin-top:16px;animation:dn 1.2s ease-in-out infinite}\n.ar small{display:block;font-size:12.5px;color:var(--h)}\n.it{display:flex;justify-content:space-between;gap:8px;padding:7px 10px;border-radius:12px;background:var(--s);margin-bottom:6px;animation:pop .35s ease-out backwards}\n.tt{margin-top:8px;font-weight:600;font-size:15px;line-height:1.5}\n.tp{margin-top:8px;color:var(--h);font-size:13px}\n.ft{padding:0 14px 14px}\n.go{width:100%;border:0;border-radius:14px;padding:12px;font:inherit;font-weight:600;color:#fff;background:linear-gradient(120deg,#7b5cff,#3390ec)}\n.cf{position:absolute;top:-12px;width:8px;height:12px;border-radius:2px;animation:fall 1.6s ease-in forwards}\n@keyframes bob{50%{transform:translateY(-3px) rotate(-4deg)}}\n@keyframes bl{50%{color:transparent}}\n@keyframes dn{50%{transform:translateY(6px)}}\n@keyframes pop{from{transform:scale(.7)}}\n@keyframes fall{to{transform:translateY(470px) rotate(540deg)}}\n@media (prefers-reduced-motion:reduce){.w *{animation:none!important}}\n</style>\n<div class=\"w\" id=\"w\"><div class=\"hd\"><div class=\"ct\" id=\"c\">😺</div><div><b id=\"h1\"></b><span id=\"h2\"></span></div></div><div class=\"bd\" id=\"bd\"></div><div class=\"ft\"><button class=\"go\" id=\"go\"></button></div></div>\n<script>\nvar T={ru:['Шаг 1 из 2','Напишите трату в чат ниже','Напишите в поле «Сообщение» внизу, например:','пишите здесь, в обычном поле Telegram','Другой пример','Не понял 🙀','Попробуйте так, просто текстом:','Готово!','Записано: ','💸 Траты: ','💰 Приход: ',' сум','Ещё попробуйте: ',['хлеб 10 такси 20 сыр 30','вчера аптека 50','+500 зарплата']],\nuz:['1-qadam (2 tadan)','Xarajatni pastdagi chatga yozing','Pastdagi «Xabar» maydoniga yozing, masalan:','shu yerga, oddiy Telegram maydoniga yozing','Boshqa misol','Tushunmadim 🙀','Shunday yozib koʻring, oddiy matn bilan:','Tayyor!','Yozildi: ','💸 Xarajat: ','💰 Kirim: ',' soʻm','Yana sinab koʻring: ',['non 10 taksi 20 pishloq 30','kecha dorixona 50','+500 maosh']],\nen:['Step 1 of 2','Write an expense in the chat below','Type in the “Message” field at the bottom, e.g.:','type here, in the regular Telegram field','Another example','Didn’t get it 🙀','Try like this, just plain text:','Done!','Recorded: ','💸 Spent: ','💰 Income: ',' sum','Try next: ',['bread 10 taxi 20 cheese 30','yesterday pharmacy 50','+500 salary']]};\nvar W=window.TelegramWidget,$=function(i){return document.getElementById(i)},S={s:0},L=T.ru,ex=0,run=0,\nq=!!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches);\nfunction rd(){var o=null;try{o=JSON.parse(W.chatData)}catch(e){}S=o&&typeof o=='object'?o:{s:0};L=T[S.l]||T.ru}\nfunction f(n){return String(Math.round(n)).replace(/\\B(?=(\\d{3})+$)/g,' ')}\nfunction later(ms,fn){var id=run;setTimeout(function(){if(id===run)fn()},q?Math.min(ms,30):ms)}\nfunction el(t,c,x,p){var e=document.createElement(t);if(c)e.className=c;if(x)e.textContent=x;p.appendChild(e);return e}\nfunction type(){var p=L[13][ex%3],k=0,e=$('ip');if(!e)return;if(q){e.textContent=p;return}e.textContent='';\n(function t(){e.textContent=p.slice(0,++k);if(k<p.length)later(70,t);else later(2200,function(){ex++;type()})})()}\nfunction seen(){try{return localStorage.getItem('cf')}catch(e){return 1}}\nfunction mark(){try{localStorage.setItem('cf','1')}catch(e){}}\nfunction boom(){if(q)return;var cl=['#7b5cff','#3390ec','#24c6dc','#ffcc00','#ff5c8a','#4cd964'],w=$('w');for(var i=0;i<12;i++){var c=el('i','cf','',w);c.style.left=(4+i*8)+'%';c.style.background=cl[i%6];c.style.animationDelay=(i%4)*.08+'s';(function(c){setTimeout(function(){if(c.parentNode)c.parentNode.removeChild(c)},2000)})(c)}}\nfunction cnt(e,v,p){var k=0,N=q?1:14;(function t(){k++;e.textContent=p+f(v*k/N)+L[11];if(k<N)later(40,t)})()}\nfunction render(anim){run++;var d=$('bd'),go=$('go');d.innerHTML='';\nif(S.s==1){$('c').textContent='😻';$('h1').textContent=L[7];$('h2').textContent=L[8]+(S.n||0);go.style.display='none';\n(S.i||[]).forEach(function(x,j){var r=el('div','it','',d);r.style.animationDelay=j*.1+'s';el('span','',x[0]+' '+x[1],r);var b=el('b','',(x[0]=='💰'?'+':'')+f(x[2])+L[11],r);if(anim)cnt(b,x[2],x[0]=='💰'?'+':'')});\nvar t=el('div','tt','',d);if(S.sp)el('div','',L[9]+f(S.sp)+L[11],t);if(S.inc)el('div','',L[10]+f(S.inc)+L[11],t);\nel('div','tp',L[12]+L[13][1],d);if(anim){boom();mark();try{W.HapticFeedback.notificationOccurred('success')}catch(e){}}return}\nvar m=S.s==2;$('c').textContent=m?'🙀':'😺';$('h1').textContent=m?L[5]:L[0];$('h2').textContent=m?L[6]:L[1];\nel('div','tx',m?L[6]:L[2],d);var ip=el('div','ip','',d);el('i','',' ',ip).id='ip';el('u','','➤',ip);\nvar a=el('div','ar','👇',d);el('small','',L[3],a);go.style.display='';go.textContent=L[4];type()}\n$('go').onclick=function(){ex++;run++;type()};\nif(W){rd();W.onEvent('chatDataChanged',function(){var was=S.s;rd();render(S.s==1&&was!=1)});render(S.s==1&&!seen())}\nelse{render(0);setTimeout(function(){S={s:1,l:'ru',n:3,i:[['🛒','Хлеб',10000],['🚕','Такси',20000],['🛒','Сыр',30000]],sp:60000};render(1)},6500)}\nif(W&&W.ready)W.ready();\n</script>\n";

function lsnSp_() { return PropertiesService.getScriptProperties(); }
function lsnOn_() { return TG_WIDGETS_ON && lsnSp_().getProperty('LESSON_ON') === '1'; }   // TG_WIDGETS_ON — DashboardWidget.gs
function lsnPct_() { var v = lsnSp_().getProperty('LESSON_PCT'); var n = Number(v); return v === null || v === '' || isNaN(n) || n < 0 || n > 100 ? 50 : n; }
function lsnBytes_(s) { return unescape(encodeURIComponent(String(s))).length; }

/** Группа человека в сравнении: A — урок, B — прежний текст. Постоянная для человека; руководитель всегда в A. */
function lsnArm_(uid) {
  if (isLead_({ id: uid })) return 'A';
  var n = parseInt(String(uid).replace(/\D/g, '').slice(-3) || '0', 10) % 100;
  return n < lsnPct_() ? 'A' : 'B';
}

/** Вместо текстового призыва после «Вести траты здесь». @return ответ Telegram (урок отправлен) или null (показать прежний текст) */
function lsnTry_(chatId, from, lang) {
  if (!from || !lsnOn_()) return null;
  var arm = lsnArm_(from.id);
  fn_('lesson', from.id, { chat: chatId, type: 'P', note: arm, lang: lang || '' });
  return arm === 'A' ? lsnSend_(chatId, lang) : null;
}

/** Отправить урок-виджет в личку. Подпись видна в списке чатов и у тех, чей Telegram не поддерживает виджеты. */
function lsnSend_(chatId, lang) {
  lang = /^(ru|uz|en)$/.test(lang) ? lang : 'ru';
  var r = null;
  try {
    r = tg_('sendWidget', { chat_id: String(chatId), html: LESSON_HTML, height: LSN_HEIGHT, chat_data: JSON.stringify({ s: 0, l: lang }), caption: L('lsn_caption', null, lang) });
  } catch (e) { console.error('lesson send: ' + e); }
  if (!r || !r.ok || !r.result) { console.error('lesson send failed: ' + String(JSON.stringify(r)).slice(0, 200)); return null; }
  lsnSp_().setProperty('LSN_' + chatId, JSON.stringify({ m: r.result.message_id, t: Date.now(), n: 0, u: 0, i: [], sp: 0, inc: 0, l: lang, miss: 0 }));
  return r;
}

/** Действующий урок этого чата или null (нет, истёк за сутки, уже обновлён 3 раза). */
function lsnGet_(chatId) {
  var sp = lsnSp_(), v = sp.getProperty('LSN_' + chatId);
  if (!v) return null;
  var o = null; try { o = JSON.parse(v); } catch (e) {}
  if (!o || !o.m || Date.now() - Number(o.t || 0) > LSN_TTL_MS || o.u >= LSN_MAX_UPD) { sp.deleteProperty('LSN_' + chatId); return null; }
  return o;
}

/** Состояние «Готово» не больше 1024 байт: лишние строки отбрасываются. */
function lsnState_(o) {
  var st = { s: 1, l: o.l, n: o.n, i: o.i.slice(0, 6), sp: o.sp, inc: o.inc }, js = JSON.stringify(st);
  while (lsnBytes_(js) > 1000 && st.i.length > 1) { st.i.pop(); js = JSON.stringify(st); }
  return js;
}

function lsnEdit_(chatId, mid, data) {
  T_POST_.push(function () {                                                // после ответа человеку: запись не замедляется
    var e = null;
    try { e = tg_('editMessageWidgetData', { chat_id: String(chatId), message_id: mid, chat_data: data }); } catch (x) { console.error('lesson edit: ' + x); return; }
    if (e && !e.ok && !/not modified/i.test(e.description || '')) {
      console.error('lesson edit: ' + e.description);
      if (/not found|to edit|deleted|blocked/i.test(e.description || '')) lsnSp_().deleteProperty('LSN_' + chatId);
    }
  });
}

/** После сохранённых записей в личке: виджет показывает «Готово!» с настоящими суммами. @return true, если урок обновлён */
function lsnOnRecord_(chatId, rows) {
  if (!rows || !rows.length) return false;
  var o = lsnGet_(chatId);
  if (!o) return false;
  var any = false;
  rows.forEach(function (r) {
    if (!r || r.type === 'Сверка' || !(Number(r.amount) > 0)) return;
    any = true; o.n++;
    var inc = r.type === 'Доход';
    if (inc) o.inc += Number(r.amount); else o.sp += Number(r.amount);
    if (o.i.length < 6) o.i.push([inc ? '💰' : (LSN_EMOJI[r.gid] || '🧾'), String(r.category || '').slice(0, 16), Number(r.amount)]);
  });
  if (!any) return false;
  o.u++;
  lsnSp_().setProperty('LSN_' + chatId, JSON.stringify(o));
  if (o.u === 1) fn_('lesson_done', chatId, { chat: chatId, type: 'P' });
  lsnEdit_(chatId, o.m, lsnState_(o));
  return true;
}

/** Сообщение не распознано, а первой записи ещё не было: виджет подсказывает «Не понял. Попробуйте так…» (один раз). */
function lsnOnMiss_(chatId, text) {
  if (!text || String(text).charAt(0) === '/') return false;
  var o = lsnGet_(chatId);
  if (!o || o.n > 0 || o.miss) return false;
  o.miss = 1;
  lsnSp_().setProperty('LSN_' + chatId, JSON.stringify(o));
  lsnEdit_(chatId, o.m, JSON.stringify({ s: 2, l: o.l }));
  return true;
}

/** /urok — прислать урок ещё раз (всем в личке, когда урок включён; руководителю — всегда, для проверки). */
function lsnCommand_(msg, text) {
  if (!msg || !msg.chat || msg.chat.type !== 'private' || !/^\/(urok|урок|dars|lesson)(@\w+)?\s*$/i.test(String(text || '').trim())) return null;
  if (!lsnOn_() && !isLead_(msg.from)) return null;
  var chatId = String(msg.chat.id), lang = langOf_(msg);
  if (!lsnSend_(chatId, lang)) send_(chatId, L('lsn_caption', null, lang));
  return 'урок отправлен';
}
