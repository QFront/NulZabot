// ============================================================================
// DashboardWidget.gs — «Мой бюджет»: живой дашборд в личке (Bot API 10.4) и лимиты по группам трат
// ============================================================================
// ДАШБОРД. Вкладки День · Неделя · Месяц в одном формате: период, три плитки, чип сравнения, столбики, 4 группы.
// «День» и «Неделя» — бесплатно всегда. «Месяц» входит в премиум-тариф «Главбух»: закрыт размытием, кнопка
// «Попробовать 2 месяца бесплатно» включает пробу с момента нажатия (TRIAL_UNTIL). Ничего не списывается само;
// за 7 дней до конца — одно напоминание, после конца «Месяц» снова закрыт, «День» и «Неделя» остаются.
// Личный учёт: бот сам присылает виджет после первой записи и закрепляет его вместо карточки дня — как только
// виджет сообщит, что Telegram у человека новый (widget_query 'hi'). Старый Telegram виджет не покажет:
// там остаётся закреплённой карточка дня. Удалили виджет руками — бот его не навязывает (вернуть: /widget).
// Где что лежит, чтобы ничего не догружать по сети:
//   HTML — код и подписи на языке семьи (вшиваются при отправке);  public_data — названия групп и их цвета;
//   chat_data — цифры трёх вкладок, записи за сегодня, лимиты, цитата (до 1024 байт, обновляется молча).
// По нажатию виджет спрашивает только «Ещё N групп» (ответ из кэша, считается заранее) и пробу/тариф.
// Цитата у каждого своя, случайная, меняется каждые 10 минут (триггер dashQuoteTick), список — лист «Цитаты» в NZ_ADMIN.
// ЛИМИТЫ. «лимит кофе 500», «хочу тратить на продукты не больше 3 млн», «/limit» — список. Группа определяется тем же
// словарём, что и траты; человек подтверждает кнопками. Лимит действует, пока его не изменят или не удалят.
// При 80% — одно предупреждение на группу в месяц. Только по подписке (см. dashLimitsAllowed_).
// Узбекские тексты ниже перед запуском должен вычитать носитель языка.
//
// ⏸ ВИДЖЕТЫ ВЫКЛЮЧЕНЫ (ноябрь 2026): Telegram закрыл HTML-виджеты из-за уязвимостей. Код не удаляем —
// вернуть всё: TG_WIDGETS_ON = true. Пока выключено: виджет не шлётся и не обновляется, /widget скрыт из меню,
// урок-виджет (Lesson.gs) не шлётся, в закрепе снова текстовая карточка дня. Старый закреп виджета снимается
// сам в почасовой задаче (dashTick_). Лимиты по группам работают как раньше — они текстовые.
var TG_WIDGETS_ON = false;

var DASH_TRIAL_HAS_LIMITS = true;   // пробный период открывает лимиты; false — только платный тариф с функцией limits или подарок
var DASH_WARN_PCT = 80;
var DASH_V = '5';                    // версия HTML виджета: изменилась → бот пришлёт виджет заново (5: столбики рядом через flex — Android не применял сетку)
var DASH_TRIAL_DAYS = 60;            // проба «Месяца» (премиум «Главбух») с момента нажатия кнопки
var DASH_QUOTE_MIN = 10;             // цитата меняется раз в столько минут (у каждого человека своя, случайная)
var DASH_ICON = { G01: '🛒', G02: '☕', G03: '🚕', G04: '💡', G05: '🧸', G06: '💊', G07: '💅', G08: '👕', G09: '🏠', G10: '📱',
  G11: '📚', G12: '🏢', G13: '🎁', G14: '🤝', G15: '🎬', G16: '✈️', G17: '🐾', G18: '🚓', G19: '📄', G20: '🏦', G21: '👪',
  G22: '💸', G23: '🧩', G24: '🏷', G25: '📦', G26: '💳' };
/** Оттенок (hue) группы в виджете. -1 — серая (служебные). Без лимита — бледный фон, с лимитом насыщенность растёт с долей. */
var DASH_HUE = { G01: 145, G02: 28, G03: 212, G04: 175, G05: 190, G06: 350, G07: 330, G08: 300, G09: 262, G10: 230, G11: 252,
  G12: 20, G13: 8, G14: 160, G15: 48, G16: 200, G17: 95, G18: 0, G19: 220, G20: 40, G21: 280, G22: 120, G23: -1, G24: -1,
  G25: 315, G26: 15 };

/** Подписи внутри виджета — вшиваются в HTML на языке семьи (предел Telegram — 4096 байт после сжатия: мерить!). */
var DASH_S = {
  ru: { tabs: ['День', 'Неделя', 'Месяц'], cur: 'сум', k: 'тыс', m: 'млн', sp: ' ', dc: ',',
    t: ['Потрачено', 'Записей ›', 'В среднем', 'В день', 'Пик · {d}', 'Приход', 'Прогноз'],
    c: ['на {p}% {m} {b}', ['меньше', 'больше'], ['обычного дня', 'прошлой недели', 'прошлого месяца']],
    lb: [['ночь', 'утро', 'день', 'вечер'], ['0–6', '6–12', '12–18', '18–24']],
    dn: ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'], fut: 'ещё впереди', bdg: 'лимит {p}%',
    oth: ['Ещё {k} группа', 'Ещё {k} группы', 'Ещё {k} групп'], back: 'Назад', dt: 'Записи за сегодня', ear: 'и ещё {k} раньше',
    err: 'Не загрузилось, попробуйте ещё раз', pr: 'Премиум · ещё {n} дн.', cap: 'Мой бюджет', upd: 'обновлено {t}' },
  uz: { tabs: ['Kun', 'Hafta', 'Oy'], cur: 'soʻm', k: 'ming', m: 'mln', sp: ' ', dc: ',',
    t: ['Sarflandi', 'Yozuvlar ›', 'Oʻrtacha', 'Kuniga', 'Eng koʻp · {d}', 'Kirim', 'Prognoz'],
    c: ['{b} {p}% {m}', ['kam', 'koʻp'], ['odatdagi kundan', 'oʻtgan haftadan', 'oʻtgan oydan']],
    lb: [['tun', 'ertalab', 'kunduz', 'kechqurun'], ['0–6', '6–12', '12–18', '18–24']],
    dn: ['du', 'se', 'ch', 'pa', 'ju', 'sh', 'ya'], fut: 'hali oldinda', bdg: 'limit {p}%',
    oth: ['Yana {k} ta guruh', 'Yana {k} ta guruh'], back: 'Orqaga', dt: 'Bugungi yozuvlar', ear: 'yana {k} ta oldinroq',
    err: 'Yuklab boʻlmadi, qayta urinib koʻring', pr: 'Premium · yana {n} kun', cap: 'Mening byudjetim', upd: '{t} da yangilandi' },
  en: { tabs: ['Day', 'Week', 'Month'], cur: 'sum', k: 'K', m: 'M', sp: ',', dc: '.',
    t: ['Spent', 'Entries ›', 'Average', 'Per day', 'Peak · {d}', 'Income', 'Forecast'],
    c: ['{p}% {m} than {b}', ['less', 'more'], ['a usual day', 'last week', 'last month']],
    lb: [['night', 'morning', 'day', 'evening'], ['0–6', '6–12', '12–18', '18–24']],
    dn: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'], fut: 'still ahead', bdg: 'limit {p}%',
    oth: ['{k} more group', '{k} more groups'], back: 'Back', dt: 'Today’s entries', ear: 'and {k} earlier',
    err: 'Could not load, try again', pr: 'Premium · {n} days left', cap: 'My budget', upd: 'updated {t}' }
};

/** Цитаты по умолчанию — только про деньги, их счёт и контроль (ими заполняется лист «Цитаты» в NZ_ADMIN). Автор на экране
 *  не показывается, но в листе записан: выдуманных цитат быть не должно. Узбекский и английский — черновик, вычитать носителю. */
var DASH_Q = [
  ['Копейка рубль бережёт', 'Tiyin soʻmni asraydi', 'Look after the pennies and the pounds will look after themselves', 'пословица'],
  ['Деньги счёт любят', 'Pul hisobni yaxshi koʻradi', 'Money loves to be counted', 'пословица'],
  ['Счёт дружбы не портит', 'Hisob doʻstlikni buzmaydi', 'Keeping count never spoils a friendship', 'пословица'],
  ['Курочка по зёрнышку клюёт', 'Tovuq don-don terib toʻyadi', 'Little by little the bird builds its nest', 'пословица'],
  ['По одёжке протягивай ножки', 'Koʻrpangga qarab oyoq uzat', 'Cut your coat according to your cloth', 'пословица'],
  ['Береги денежку на чёрный день', 'Oq tanga qora kun uchun', 'Save for a rainy day', 'пословица'],
  ['Капля за каплей — и озеро', 'Tomchi-tomchi koʻl boʻlur', 'Drop by drop, a lake is formed', 'узбекская пословица'],
  ['Берегитесь мелких расходов: маленькая течь потопит большой корабль', 'Mayda xarajatlardan ehtiyot boʻling: kichik teshik katta kemani choʻktiradi', 'Beware of little expenses; a small leak will sink a great ship', 'Бенджамин Франклин'],
  ['Хочешь узнать цену деньгам — попробуй взять их в долг', 'Pulning qadrini bilmoqchi boʻlsang, qarz olib koʻr', 'If you would know the value of money, go and try to borrow some', 'Бенджамин Франклин'],
  ['Бережливость — большой доход', 'Tejamkorlik — katta daromad', 'Thrift is a great revenue', 'Цицерон'],
  ['Время — деньги', 'Vaqt — pul', 'Time is money', 'Бенджамин Франклин'],
  ['Что записано — то под контролем', 'Yozilgan narsa — nazoratda', 'What is written down stays under control', 'Нуль Забот'],
  ['Мелкие траты незаметнее всего — записывайте и их', 'Mayda xarajatlar koʻzga tashlanmaydi — ularni ham yozing', 'Small expenses hide best — write them down too', 'Нуль Забот'],
  ['Минута на запись — и весь месяц как на ладони', 'Bir daqiqalik yozuv — butun oy kaftdagidek', 'A minute to write it down — the whole month at a glance', 'Нуль Забот']
];
/** Первый список (до 13.11): если лист «Цитаты» ещё точно такой, его заменяет новый DASH_Q (правки владельца не трогаем). */
var DASH_Q_OLD = ['Копейка рубль бережёт', 'Капля за каплей — и озеро', 'Мало-помалу учась, станешь мудрым; капля за каплей соберётся река',
  'Берегитесь мелких расходов: маленькая течь потопит большой корабль', 'Время — деньги', 'Деньги счёт любят',
  'Не откладывай на завтра то, что можно сделать сегодня', 'Семь раз отмерь — один раз отрежь', 'Терпение и труд всё перетрут', 'Повторение — мать учения'];

/** Код виджета (собран из widget.html). Метку S в нём dashHtml_ заменяет подписями на языке семьи при отправке. */
var DASH_TPL = "<style>\nbody{margin:0;padding:10px 12px 8px;font:15px/1.3 system-ui,sans-serif;color:var(--tg-theme-text-color);--h:var(--tg-theme-hint-color);--s:var(--tg-theme-secondary-bg-color);--k:var(--tg-theme-link-color);--l:light-dark(#dfe5ea,#3a4652)}\nbutton{font:inherit;border:0;background:none;color:inherit;padding:0;text-align:left}\n.f{display:flex;gap:8px;align-items:center}\n.col{display:flex;flex-direction:column}\n#tb{display:grid;grid-template-columns:1fr 1fr 1fr;gap:3px;padding:3px;border-radius:12px;background:var(--s)}\n#tb button{height:38px;border-radius:10px;font-size:14px;font-weight:700;color:var(--h);text-align:center}\n#tb .on{background:var(--tg-theme-bg-color);color:var(--tg-theme-text-color);box-shadow:0 1px 0 rgba(0,0,0,.15)}\n#c{height:321px;margin-top:10px;overflow:hidden;position:relative}\n#in{height:100%;gap:9px}\n.h{font-size:12px;color:var(--h);font-weight:600}\n.pl{padding:2px 8px;border-radius:8px;font-size:11px;font-weight:800;white-space:nowrap;background:light-dark(#fff4d6,#3a2e12);color:light-dark(#8a5a00,#f5c95a)}\n.tl{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px}\n.tl button{height:57px;padding:6px 9px;border-radius:12px;background:light-dark(#eaf1fb,#1d3550);color:light-dark(#14396f,#e3eeff);justify-content:center;min-width:0}\n.tl small{font-size:11px;font-weight:700;color:light-dark(#3d5f8f,#9db8e0);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n.tl b{font-size:19px;font-weight:900;white-space:nowrap}\n.tl i{font-size:11px;font-style:normal}\n.ch{align-self:flex-start;padding:4px 9px;border-radius:10px;font-size:13px;font-weight:700;background:light-dark(#e2f4e8,#1c3a28);color:light-dark(#1a7f45,#7fd6a0)}\n.ch.o{background:light-dark(#fff3e6,#3a2a17);color:light-dark(#9c4d00,#f5b06a)}\n.r{height:25px;padding:0 8px;border-radius:8px;font-size:14px}\n.r i{width:9px;height:9px;border-radius:5px;flex:none}\n.n{flex:1;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n.v{font-weight:800;white-space:nowrap}\n.bd{padding:1px 7px;border-radius:7px;font-size:11px;font-weight:800;background:light-dark(rgba(255,255,255,.75),rgba(0,0,0,.28))}\n.mo{border:1px dashed var(--l);color:var(--k)}\n.bs{display:flex;gap:6px;align-items:flex-end;height:58px}\n.bs button{flex:1;min-width:0;height:58px;justify-content:flex-end;align-items:center;gap:3px;font-size:11px;font-weight:700;color:var(--h)}\n.bs u{width:100%;border-radius:5px;background:light-dark(#b9c6d1,#4a5a6b)}\n.bs .on{color:var(--k)}\n.bs .on u{background:var(--tg-theme-button-color)}\n.bs .fu u{background:none;border:1.5px dashed var(--l);box-sizing:border-box}\n.bk{height:40px;padding:0 10px;border-radius:10px;background:var(--s);font-size:13px;font-weight:700}\n.er{min-height:42px;border-bottom:1px solid var(--l)}\n#lk{position:absolute;top:0;left:0;right:0;bottom:0;align-items:center;justify-content:center;padding:0 4px}\n#lk div{padding:16px 14px;border-radius:16px;background:var(--tg-theme-bg-color);border:1.5px solid #e0a21b;align-items:center;gap:9px;text-align:center}\n#lk button{width:100%;min-height:46px;border-radius:12px;background:linear-gradient(120deg,#f7d36e,#e09a1c);color:#2b1a00;font-weight:800;text-align:center}\n#q{height:21px;margin-top:6px;overflow:hidden;font-size:12px;line-height:1.35;font-style:italic;text-decoration:underline;text-align:center}\n#f{justify-content:space-between;font-size:12px;font-weight:600;margin-top:4px}\n</style>\n<div id=tb></div><div id=c><div id=in class=col></div><div id=lk class=col></div></div><div id=q></div><div id=f class=f></div>\n<script>\nconst W=window.TelegramWidget,S=/*S*/,$=i=>document.getElementById(i);\nlet D,N={},st={t:0,b:-1,v:0,x:0},wt=0;\nconst F=n=>String(Math.round(n)).replace(/\\B(?=(\\d{3})+(?!\\d))/g,S.sp),\nK=n=>n<1e6?[Math.round(n/1e3),S.k]:[String(Math.round(n/1e4)/100).replace('.',S.dc),S.m],\nP=(t,o)=>{for(const k in o)t=t.split('{'+k+'}').join(o[k]);return t},\nPL=(k,a)=>P(a[a.length<3?+(k!=1):k%10==1&&k%100!=11?0:k%10>1&&k%10<5&&(k%100<12||k%100>14)?1:2],{k}),\nnm=g=>N[g]?N[g][0]:g,\nlp=g=>{const l=D.L[g];return l?Math.round(l[1]*100/l[0]):-1},\nC=g=>{let h=N[g]?N[g][1]:-1,p=lp(g),t=p<0?0:Math.min(p,100)/100,s=h<0?0:p<0?.5:1;if(p>100)h=4;const k=W.colorScheme=='dark'?[25,45,16,9,65,25,55,6,85,0,74,0]:[45,45,95,-14,60,30,52,-10,80,0,26,0],o=[];\nfor(let i=0;i<12;i+=4)o.push('hsl('+h+','+Math.round((k[i]+k[i+1]*t)*s)+'%,'+Math.round(k[i+2]+k[i+3]*t)+'%)');return o},\nrows=a=>a.map(x=>{const c=C(x[0]),p=lp(x[0]);return'<div class=\"r f\" style=\"background:'+(p<0?'none':c[0])+'\"><i style=\"background:'+c[1]+'\"></i><span class=n>'+nm(x[0])+'</span>'+(p<0?'':'<span class=bd style=\"color:'+c[2]+'\">'+P(S.bdg,{p})+'</span>')+'<span class=v>'+F(x[1])+'</span></div>'}).join(''),\nback=t=>'<div class=f><button class=bk data-a=k>‹ '+S.back+'</button><b>'+t+'</b></div>',\nbox=t=>'<div class=\"col h\" style=\"flex:1;align-items:center;justify-content:center\">'+t+'</div>';\nfunction tab(T,y){const[pe,ti,ch,va,lb,sel0,ro,mo]=T,s=st.b<0?sel0:st.b,v=va[s],m=Math.max(1,...va),bl=i=>y==1?S.dn[i]:y?lb[i]:S.lb[0][i];\nlet h='<div class=f style=\"justify-content:space-between\"><span class=h>'+pe+'</span>'+(y==2&&D.tr?'<span class=pl>'+P(S.pr,{n:D.tr})+'</span>':'')+'</div><div class=tl>';\nh+=ti.map(x=>{const k=typeof x[1]=='number'?K(x[1]):[x[1],''];return'<button class=col'+(x[0]==1?' data-a=d':'')+'><small>'+P(S.t[x[0]],{d:S.dn[x[2]]})+'</small><b>'+(x[0]==6?'≈ ':'')+k[0]+' <i>'+k[1]+'</i></b></button>'}).join('');\nconst p=ch[1]>0?Math.round((ch[0]-ch[1])*100/ch[1]):null;\nh+='</div>'+(p==null?'':'<span class=\"ch'+(p>0?' o':'')+'\">'+P(S.c[0],{p:Math.abs(p),m:S.c[1][+(p>0)],b:S.c[2][y]})+'</span>');\nh+='<div class=bs>'+va.map((x,i)=>'<button class=\"col'+(x==null?' fu':i==s?' on':'')+'\" data-a=b'+i+'><u style=\"height:'+Math.max(8,x*38/m)+'px\"></u>'+bl(i)+'</button>').join('')+'</div>';\nh+='<span class=h>'+(y?bl(s):bl(s)+' ('+S.lb[1][s]+')')+': '+(v==null?S.fut:F(v)+' '+S.cur)+'</span>';\nreturn h+'<div class=col style=\"gap:2px\">'+rows(ro)+(mo[0]?'<button class=\"r f mo\" data-a=a><span class=n>'+PL(mo[0],S.oth)+' ›</span><span class=v>'+F(mo[1])+'</span></button>':'')+'</div>'}\nfunction draw(){try{D=JSON.parse(W.chatData)}catch(e){D=0}try{N=JSON.parse(W.publicData)||N}catch(e){}\n$('tb').innerHTML=S.tabs.map((t,i)=>'<button data-a=t'+i+(i==st.t?' class=on':'')+'>'+t+'</button>').join('');\nconst I=$('in'),L=$('lk');L.innerHTML='';L.style.display='none';I.style.filter='none';\nif(!D||D.v!=3){I.innerHTML=box('…');return}\nconst x=st.x;\nif(st.v==1)I.innerHTML=back(S.dt)+D.e.map(e=>'<div class=\"er f\"><span class=h style=\"width:38px\">'+e[0]+'</span><span class=\"n col\"><span>'+e[1]+'</span><span class=h>'+nm(e[2])+'</span></span><b>'+F(e[3])+'</b></div>').join('')+(D.n>D.e.length?'<span class=h>'+P(S.ear,{k:D.n-D.e.length})+'</span>':'');\nelse if(st.v==2){const T=D[st.t],o=T?T[7]:D.W[7];let h=back(PL(o[0],S.oth));\nh+=!x?box('…'):x.e?box(S.err):'<div class=col style=\"gap:2px\">'+rows(x.g)+'</div>'+(x.r?'<span class=h>'+PL(x.r[0],S.oth)+' · '+F(x.r[1])+'</span>':'');I.innerHTML=h}\nelse{const T=D[st.t];I.innerHTML=tab(T||D[1],T?st.t:1);\nif(!T){I.style.filter='blur(7px)';L.style.display='flex';const z=D.lk==2;L.innerHTML='<div class=col><b>'+D.lt[0]+'</b><span class=h style=\"font-size:13px\">'+D.lt[1]+'</span><button data-a='+(z?'y':'x')+'>'+(wt?'…':D.lt[2])+'</button></div>'}}\n$('q').textContent=D.q||'';$('f').innerHTML='<span>'+S.cap+'</span><span class=h>'+(D.u?P(S.upd,{t:D.u}):'')+'</span>'}\nconst rq=c=>{try{return W.request(c)}catch(e){return Promise.reject(e)}};\ndocument.body.addEventListener('click',e=>{let t=e.target;while(t&&!(t.dataset&&t.dataset.a))t=t.parentNode;if(!t||!D)return;const a=t.dataset.a,c=a[0],i=+a.slice(1);\nif(c=='t')st={t:i,b:-1,v:0,x:0};else if(c=='b')st.b=i;else if(c=='d')st.v=1;else if(c=='k')st.v=0;\nelse if(c=='a'){st.v=2;st.x=0;rq('g:'+'dwm'[st.t]).then(r=>{st.x=JSON.parse(r.result)}).catch(()=>{st.x={e:1}}).then(draw)}\nelse if(!wt){wt=1;rq(c=='x'?'tr':'pay').catch(()=>0).then(()=>{wt=0;draw()})}draw()});\nif(W){W.onEvent('chatDataChanged',()=>{if(!st.v)draw()});W.onEvent('themeChanged',draw);draw();W.ready&&W.ready();\nlet o;try{o=localStorage.getItem('ok')}catch(e){}if(!o&&!W.isForward&&!W.isPreview)rq('hi').then(()=>{try{localStorage.setItem('ok',1)}catch(e){}},()=>0)}\n</script>";

var DASH_T = {
  caption: { ru: '📊 Траты за день, неделю и месяц', uz: '📊 Kun, hafta va oy xarajatlari', en: '📊 Spending: day, week and month' },
  months: { ru: 'январь,февраль,март,апрель,май,июнь,июль,август,сентябрь,октябрь,ноябрь,декабрь',
    uz: 'yanvar,fevral,mart,aprel,may,iyun,iyul,avgust,sentabr,oktabr,noyabr,dekabr',
    en: 'January,February,March,April,May,June,July,August,September,October,November,December' },
  months_gen: { ru: 'января,февраля,марта,апреля,мая,июня,июля,августа,сентября,октября,ноября,декабря',
    uz: 'yanvar,fevral,mart,aprel,may,iyun,iyul,avgust,sentabr,oktabr,noyabr,dekabr',
    en: 'Jan,Feb,Mar,Apr,May,Jun,Jul,Aug,Sep,Oct,Nov,Dec' },
  dn: { ru: 'пн,вт,ср,чт,пт,сб,вс', uz: 'du,se,ch,pa,ju,sh,ya', en: 'Mon,Tue,Wed,Thu,Fri,Sat,Sun' },
  p_day: { ru: 'Сегодня · {d}', uz: 'Bugun · {d}', en: 'Today · {d}' },
  p_week: { ru: 'Неделя · {r}', uz: 'Hafta · {r}', en: 'Week · {r}' },
  lk_t: { ru: 'Итоги месяца, прогноз и сравнение', uz: 'Oy yakunlari, prognoz va solishtirish', en: 'Month summary, forecast and comparison' },
  lk_x: { ru: 'Премиум-тариф «Главбух»: 2 месяца бесплатно, дальше — по желанию. Ничего не спишется само.', uz: '«Bosh hisobchi» premium tarifi: 2 oy bepul, keyin — xohishingizga koʻra. Hech narsa oʻzi yechilmaydi.', en: '“Chief Accountant” premium: 2 months free, then up to you. Nothing is charged automatically.' },
  lk_b: { ru: 'Попробовать 2 месяца бесплатно', uz: '2 oy bepul sinab koʻrish', en: 'Try 2 months free' },
  end_t: { ru: 'Пробные 2 месяца закончились', uz: '2 oylik sinov tugadi', en: 'Your 2-month trial has ended' },
  end_x: { ru: '«День» и «Неделя» остаются бесплатными. «Месяц» — в премиум-тарифе «Главбух».', uz: '«Kun» va «Hafta» bepul qoladi. «Oy» — «Bosh hisobchi» premium tarifida.', en: '“Day” and “Week” stay free. “Month” is in the “Chief Accountant” premium plan.' },
  end_b: { ru: 'Подключить «Главбух»', uz: '«Bosh hisobchi»ni ulash', en: 'Get “Chief Accountant”' },
  tr_on: { ru: '🎁 Премиум-тариф «Главбух» включён бесплатно до {d}. «Месяц» в виджете открыт.\nНичего не спишется само: после пробы «День» и «Неделя» останутся бесплатными.',
    uz: '🎁 «Bosh hisobchi» premium tarifi {d} gacha bepul yoqildi. Vidjetdagi «Oy» ochiq.\nHech narsa oʻzi yechilmaydi: sinovdan keyin «Kun» va «Hafta» bepul qoladi.',
    en: '🎁 The “Chief Accountant” premium plan is on for free until {d}. “Month” in the widget is open.\nNothing is charged automatically: after the trial “Day” and “Week” stay free.' },
  tr_rem: { ru: '⏳ Через {d} дн. закончится пробный премиум «Главбух».\nЗа это время вы сделали {n} записей — так держать!\nПродолжить «Месяц» — премиум-тариф «Главбух». Не захотите — «День» и «Неделя» останутся бесплатными.',
    uz: '⏳ {d} kundan keyin «Bosh hisobchi» premium sinovi tugaydi.\nShu vaqt ichida {n} ta yozuv qildingiz — barakalla!\n«Oy»ni davom ettirish — «Bosh hisobchi» premium tarifi. Xohlamasangiz, «Kun» va «Hafta» bepul qoladi.',
    en: '⏳ Your “Chief Accountant” premium trial ends in {d} days.\nYou made {n} entries meanwhile — keep it up!\nTo keep “Month” — the “Chief Accountant” premium plan. If not, “Day” and “Week” stay free.' },
  btn_pay: { ru: '💎 Подключить', uz: '💎 Ulash', en: '💎 Get it' },
  btn_no: { ru: 'Не сейчас', uz: 'Hozir emas', en: 'Not now' },
  ok_no: { ru: 'Хорошо, больше не напомню', uz: 'Yaxshi, boshqa eslatmayman', en: 'OK, no more reminders' },
  pay_msg: { ru: '💎 Премиум-тариф «Главбух»: «Месяц» в виджете — итоги, прогноз и сравнение с прошлым месяцем.\nЧтобы подключить, напишите <code>/support хочу Главбух</code> — ответим и подключим.',
    uz: '💎 «Bosh hisobchi» premium tarifi: vidjetdagi «Oy» — yakunlar, prognoz va oʻtgan oy bilan solishtirish.\nUlash uchun yozing: <code>/support Bosh hisobchi kerak</code> — javob beramiz va ulaymiz.',
    en: '💎 The “Chief Accountant” premium plan: “Month” in the widget — summary, forecast and comparison with last month.\nTo get it, send <code>/support I want Chief Accountant</code> — we will reply and turn it on.' },
  private_only: { ru: '📊 «Мой бюджет» живёт в личном чате с ботом: откройте @{bot} и напишите /widget', uz: '📊 «Mening byudjetim» bot bilan shaxsiy chatda: @{bot} ni oching va /widget deb yozing', en: '📊 “My budget” lives in your private chat with the bot: open @{bot} and send /widget' },
  fail: { ru: '⚠️ Не получилось показать дашборд. Мы уже знаем и разбираемся.', uz: '⚠️ Dashboardni koʻrsatib boʻlmadi. Biz bilamiz va hal qilyapmiz.', en: '⚠️ Could not show the dashboard. We know and are on it.' },
  lim_paywall: { ru: '🎯 Лимиты по группам трат — в подписке Премиум.\nПодключить: напишите <code>/support хочу Премиум</code>', uz: '🎯 Xarajat guruhlari boʻyicha limitlar — Premium obunada.\nUlash uchun yozing: <code>/support Premium kerak</code>', en: '🎯 Spending limits by group are part of Premium.\nTo get it, send <code>/support I want Premium</code>' },
  lim_pick: { ru: '🎯 На что поставить лимит? Выберите группу:', uz: '🎯 Qaysi guruhga limit qoʻyamiz? Tanlang:', en: '🎯 Which group gets the limit? Pick one:' },
  lim_ask: { ru: '🎯 Лимит на <b>{g}</b>: {sum} в месяц.\nВ этом месяце уже потрачено {spent}.\nВерно?', uz: '🎯 <b>{g}</b> uchun limit: oyiga {sum}.\nBu oyda allaqachon {spent} sarflangan.\nToʻgʻrimi?', en: '🎯 Limit for <b>{g}</b>: {sum} a month.\nSpent this month so far: {spent}.\nIs that right?' },
  lim_suggest: { ru: '🎯 Лимит на <b>{g}</b>: предлагаю {sum} в месяц.\nВ прошлом месяце было {last}, это на 10% меньше.\nПодойдёт?', uz: '🎯 <b>{g}</b> uchun limit: oyiga {sum} taklif qilaman.\nOtgan oy {last} boʻlgan, bu 10% kam.\nMos keladimi?', en: '🎯 Limit for <b>{g}</b>: I suggest {sum} a month.\nLast month was {last}, this is 10% less.\nOK?' },
  lim_need_sum: { ru: '🎯 Сколько в месяц тратить на <b>{g}</b>? Напишите сумму, например: 500 000', uz: '🎯 <b>{g}</b> uchun oyiga qancha? Summani yozing, masalan: 500 000', en: '🎯 How much a month for <b>{g}</b>? Send the amount, e.g. 500 000' },
  lim_yes: { ru: '✅ Да', uz: '✅ Ha', en: '✅ Yes' },
  lim_sum: { ru: '✏️ Своя сумма', uz: '✏️ Boshqa summa', en: '✏️ Other amount' },
  lim_other: { ru: '🔁 Другая группа', uz: '🔁 Boshqa guruh', en: '🔁 Other group' },
  lim_cancel: { ru: '✖ Отмена', uz: '✖ Bekor', en: '✖ Cancel' },
  lim_saved: { ru: '✅ Лимит на <b>{g}</b>: {sum} в месяц. Предупрежу, когда будет потрачено 80%.\nВсе лимиты: /limit', uz: '✅ <b>{g}</b> uchun limit: oyiga {sum}. 80% sarflanganda ogohlantiraman.\nBarcha limitlar: /limit', en: '✅ Limit for <b>{g}</b>: {sum} a month. I will warn you at 80%.\nAll limits: /limit' },
  lim_list_head: { ru: '🎯 <b>Лимиты на месяц</b>', uz: '🎯 <b>Oylik limitlar</b>', en: '🎯 <b>Monthly limits</b>' },
  lim_row: { ru: '{i} {g} — {spent} из {sum} ({p}%)', uz: '{i} {g} — {sum} dan {spent} ({p}%)', en: '{i} {g} — {spent} of {sum} ({p}%)' },
  lim_list_tail: { ru: 'Добавить или изменить: «лимит кофе 500». Убрать — кнопкой ниже.', uz: 'Qoʻshish yoki oʻzgartirish: «limit kofe 500». Olib tashlash — pastdagi tugma.', en: 'Add or change: “limit coffee 500”. Remove with a button below.' },
  lim_empty: { ru: '🎯 Лимитов пока нет. Напишите обычными словами, например:\n<code>лимит кофе 500</code>\n<code>хочу тратить на продукты не больше 3 млн</code>', uz: '🎯 Hali limit yoʻq. Oddiy soʻzlar bilan yozing, masalan:\n<code>limit kofe 500</code>\n<code>limit oziq-ovqat 3 mln</code>', en: '🎯 No limits yet. Just write, for example:\n<code>limit coffee 500</code>\n<code>limit groceries 3 mln</code>' },
  lim_del: { ru: '🗑 {g}', uz: '🗑 {g}', en: '🗑 {g}' },
  lim_deleted: { ru: 'Лимит убран', uz: 'Limit olib tashlandi', en: 'Limit removed' },
  lim_old: { ru: 'Устарело — напишите лимит ещё раз', uz: 'Eskirdi — limitni qaytadan yozing', en: 'Expired — send the limit again' },
  lim_warn: { ru: '⚠️ <b>{g}</b>: потрачено {spent} из {sum} ({p}%). До конца месяца {d} дн.', uz: '⚠️ <b>{g}</b>: {sum} dan {spent} sarflandi ({p}%). Oy tugashiga {d} kun.', en: '⚠️ <b>{g}</b>: {spent} of {sum} spent ({p}%). {d} days left in the month.' }
};

function dT_(k, v) {
  var row = DASH_T[k] || {}, s = row[fLang_()] || row.ru || k;
  if (v) Object.keys(v).forEach(function (x) { s = s.split('{' + x + '}').join(String(v[x])); });
  return s;
}
function dashName_(gid) { return xdShowName_(gid, fLang_()) || gid; }      // G24 — «Прочее», не «Не размечено»
function dashMonthKey_(d) { return Utilities.formatDate(d || new Date(), CONFIG.TZ, 'yyyyMM'); }
function dashBytes_(s) { return Utilities.newBlob(s).getBytes().length; }

// ---------------------------------------------------------------- цифры

/** Траты месяца по группам — по тем же правилам, что карточка дня и отчёт (расшифровки, внутренние переводы и сверки не считаются). */
function dashMonth_(rows, mk) {
  var out = { spend: 0, income: 0, by: {} };
  rows.forEach(function (r) {
    if (!(r.date instanceof Date) || r.type === 'Сверка' || r.inTotal === 'нет' || ctlInternalTransfer_(r)) return;
    if (dashMonthKey_(r.date) !== mk) return;
    if (r.type === 'Доход') { out.income += r.amount; return; }
    if (r.type !== 'Расход' && !CONFIG.TRANSFER_AS_EXPENSE) return;
    out.spend += r.amount;
    var g = r.gid || XD_UNLABELED;
    out.by[g] = (out.by[g] || 0) + r.amount;
  });
  return out;
}

// ---------------------------------------------------------------- «Мой бюджет»: даты

/** Сдвиг часового пояса учёта в мс (Ташкент +5, без перехода на летнее время). */
function dashTzOff_() {
  var z = Utilities.formatDate(new Date(), CONFIG.TZ, 'Z'), s = z.charAt(0) === '-' ? -1 : 1;
  return s * (Number(z.substr(1, 2)) * 60 + Number(z.substr(3, 2))) * 60000;
}
/** Номер дня (сутки по поясу учёта) — сравнивать дни числами быстрее, чем форматировать каждую строку. */
function dashDn_(d, off) { return Math.floor((d.getTime() + off) / 864e5); }
/** Номер дня → [год, месяц 0–11, число, день недели 0=пн]. */
function dashYmd_(dn) { var x = new Date(dn * 864e5); return [x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate(), (x.getUTCDay() + 6) % 7]; }

/** «13 ноября» (uz: «13-noyabr», en: «13 Nov»). */
function dashDate_(y) { var lg = fLang_(), m = dT_('months_gen').split(',')[y[1]]; return lg === 'uz' ? y[2] + '-' + m : y[2] + ' ' + m; }
/** «10–16 ноября», «28 октября – 3 ноября». */
function dashRange_(a, b) {
  var ya = dashYmd_(a), yb = dashYmd_(b);
  if (ya[1] !== yb[1]) return dashDate_(ya) + ' – ' + dashDate_(yb);
  return ya[2] + '–' + dashDate_(yb);
}

// ---------------------------------------------------------------- «Мой бюджет»: цифры

/** Траты (без прихода, сверок, «не в итоге» и внутренних переводов) — по тем же правилам, что карточка дня и отчёт. */
function dashSpend_(rows, off) {
  var out = [];
  rows.forEach(function (r) {
    if (!(r.date instanceof Date) || r.type === 'Сверка' || r.type === 'Доход' || r.inTotal === 'нет' || ctlInternalTransfer_(r)) return;
    if (r.type !== 'Расход' && !CONFIG.TRANSFER_AS_EXPENSE) return;
    if (!(r.amount > 0)) return;
    out.push({ dn: dashDn_(r.date, off), a: r.amount, g: r.gid || XD_UNLABELED, r: r });
  });
  return out;
}

/** Группы по убыванию: сначала с лимитом, потом остальные. → [[gid, сумма], …] */
function dashOrder_(by, lim) {
  return Object.keys(by).sort(function (a, b) { return ((lim[b] ? 1 : 0) - (lim[a] ? 1 : 0)) || (by[b] - by[a]); })
    .map(function (g) { return [g, Math.round(by[g])]; });
}
/** Первые n групп и «ещё N групп · сумма». */
function dashCut_(ord, n) {
  var rest = ord.slice(n);
  return [ord.slice(0, n), [rest.length, rest.reduce(function (s, x) { return s + x[1]; }, 0)]];
}

/** Все цифры одним проходом по таблице: день (по времени суток), неделя пн–вс, месяц, приход месяца, записи дня. */
function dashCalc_(rows) {
  var off = dashTzOff_(), now = new Date(), t0 = dashDn_(now, off), y = dashYmd_(t0), sp = dashSpend_(rows, off);
  var m0 = t0 - y[2] + 1, mLen = new Date(Date.UTC(y[0], y[1] + 1, 0)).getUTCDate(), pLen = new Date(Date.UTC(y[0], y[1], 0)).getUTCDate();
  var pm0 = m0 - pLen, pmEnd = pm0 + Math.min(y[2], pLen) - 1, w0 = t0 - y[3];
  var c = { t0: t0, y: y, m0: m0, mLen: mLen, w0: w0, off: off, byDn: {}, day: {}, week: {}, month: {}, mSum: 0, pm: 0, pw: 0, first: t0, today: [], tod: [0, 0, 0, 0], income: 0 };
  sp.forEach(function (x) {
    if (x.dn > t0) return;                                                     // будущие даты (ошибка ввода) не считаем
    if (x.dn < c.first) c.first = x.dn;
    c.byDn[x.dn] = (c.byDn[x.dn] || 0) + x.a;
    if (x.dn === t0) {
      c.day[x.g] = (c.day[x.g] || 0) + x.a; c.today.push(x);
      c.tod[Math.min(3, Math.floor(((x.r.date.getTime() + off) % 864e5) / 216e5))] += x.a;   // ночь 0–6, утро, день, вечер
    }
    if (x.dn >= w0) c.week[x.g] = (c.week[x.g] || 0) + x.a;
    else if (x.dn >= w0 - 7 && x.dn <= w0 - 7 + y[3]) c.pw += x.a;           // прошлая неделя — те же дни недели
    if (x.dn >= m0) { c.month[x.g] = (c.month[x.g] || 0) + x.a; c.mSum += x.a; }
    else if (x.dn >= pm0 && x.dn <= pmEnd) c.pm += x.a;                      // прошлый месяц — те же числа
  });
  rows.forEach(function (r) {                                                  // приход месяца — для плитки «Приход»
    if (r.type !== 'Доход' || !(r.date instanceof Date) || r.inTotal === 'нет' || ctlInternalTransfer_(r)) return;
    var dn = dashDn_(r.date, off);
    if (dn >= m0 && dn <= t0) c.income += Number(r.amount) || 0;
  });
  c.hour = Math.floor(((now.getTime() + off) % 864e5) / 36e5);
  return c;
}

/** Премиум «Главбух» оплачен или подарен (функция month): тогда «Месяц» открыт без пробы. */
function dashPaid_() {
  if (!tMulti_() || !XK_CTX) return false;
  var f = XK_CTX, till = f.paidTill ? new Date(f.paidTill).getTime() : 0;
  try { if (typeof fmFeatureGifts_ === 'function' && fmFeatureGifts_(f.chatId).month) return true; } catch (e) {}
  return !!(till && till > Date.now() && dashTariffHas_(f.tariff, 'month'));
}
/** Проба «Месяца»: {on: открыт ли месяц, days: дней пробы осталось (0 — не проба), ended: проба была и кончилась}. */
function dashTrial_() {
  if (dashPaid_()) return { on: true, days: 0, ended: false };
  var until = Number(P_().getProperty('TRIAL_UNTIL') || 0), now = Date.now();
  if (!until) return { on: false, days: 0, ended: false };
  if (until <= now) return { on: false, days: 0, ended: true };
  return { on: true, days: Math.ceil((until - now) / 864e5), ended: false };
}

/** Цитаты: лист «Цитаты» в NZ_ADMIN (ru, uz, en, вкл, источник); нет листа — создаётся и заполняется DASH_Q. Кэш 1 ч. */
function dashQuotes_() {
  var lg = fLang_(), col = lg === 'uz' ? 1 : lg === 'en' ? 2 : 0, c = CacheService.getScriptCache(), ck = 'DASH_QUOTES2_' + lg, hit = c.get(ck);
  if (hit) { try { return JSON.parse(hit); } catch (e) {} }
  var list = DASH_Q.map(function (q) { return q[col] || q[0]; });
  if (tMulti_()) {
    try {
      var ss = tAdminSS_(), sh = ss.getSheetByName('Цитаты');
      if (!sh) {
        sh = ss.insertSheet('Цитаты');
        sh.getRange(1, 1, 1, 5).setValues([['ru', 'uz', 'en', 'вкл', 'источник (на экране не показывается)']]).setFontWeight('bold');
        sh.getRange(2, 1, DASH_Q.length, 5).setValues(DASH_Q.map(function (q) { return [q[0], q[1], q[2], 'да', q[3]]; }));
        sh.setFrozenRows(1);
      }
      var v = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues() : [];
      if (v.map(function (r) { return String(r[0]).trim(); }).join('|') === DASH_Q_OLD.join('|')) {      // лист не правили — ставим новый список про деньги
        sh.getRange(2, 1, v.length, 5).clearContent();
        sh.getRange(2, 1, DASH_Q.length, 5).setValues(DASH_Q.map(function (q) { return [q[0], q[1], q[2], 'да', q[3]]; }));
        v = sh.getRange(2, 1, DASH_Q.length, 4).getValues();
      }
      var got = v.filter(function (r) { return String(r[3]).trim().toLowerCase() !== 'нет' && String(r[col] || r[0]).trim(); })
        .map(function (r) { return String(r[col] || r[0]).trim(); });
      if (got.length) list = got;
    } catch (e) { console.error('цитаты: ' + e); }
  }
  try { c.put(ck, JSON.stringify(list), 3600); } catch (e) {}
  return list;
}
/** Номер 10-минутного окна цитаты. */
function dashSlot_() { return Math.floor(Date.now() / (DASH_QUOTE_MIN * 60000)); }
/** Цитата человека на текущие 10 минут: своя у каждого (по номеру чата), внутри окна не меняется, подряд не повторяется. */
function dashQuote_() {
  var list = dashQuotes_(), n = list.length, chat = String((XK_CTX && XK_CTX.chatId) || ''), slot = dashSlot_();
  var pick = function (s) { var h = 2166136261, k = chat + ':' + s; for (var i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) % n; };
  var i = pick(slot); if (n > 1 && i === pick(slot - 1)) i = (i + 1) % n;
  var q = list[i] || '';
  return esc_(fLang_() === 'en' ? '“' + q + '”' : '«' + q + '»');
}

/** Остальные группы для «Ещё N групп» (по 9 строк + «и ещё N»): считаются вместе с виджетом и лежат в кэше 6 ч. */
function dashRest_(ord, shown) {
  var rest = ord.slice(shown), top = rest.slice(0, 9), more = rest.slice(9);
  return { g: top, r: more.length ? [more.length, more.reduce(function (s, x) { return s + x[1]; }, 0)] : 0 };
}
function dashRestKey_() { return 'DASH_REST_' + ((XK_CTX && XK_CTX.chatId) || 'main'); }

/** chat_data виджета (до 1024 байт). Ключи 0/1/2 — вкладки; у закрытого «Месяца» вместо цифр тексты кнопки пробы. */
function dashData3_(rows) {
  var c = dashCalc_(rows || readStored_(txSheet_())), t0 = c.t0, y = c.y, lim = dashLimitsAllowed_() ? dashLimits_() : {};
  var L = {};
  Object.keys(lim).forEach(function (g) { if (Number(lim[g]) > 0) L[g] = [Math.round(lim[g]), Math.round(c.month[g] || 0)]; });
  var sum = function (o) { return Math.round(Object.keys(o).reduce(function (s, g) { return s + o[g]; }, 0)); };
  // день: «В среднем» — обычный день за последние 30 дней (дни без трат тоже), если учёт идёт хотя бы неделю
  var days = Math.min(30, t0 - c.first), hist = 0;
  for (var dn = t0 - days; dn < t0; dn++) hist += c.byDn[dn] || 0;
  var avg = days >= 7 ? Math.round(hist / days) : 0, dTot = sum(c.day), bucket = Math.min(3, Math.floor(c.hour / 6));
  var dOrd = dashOrder_(c.day, lim), dCut = dashCut_(dOrd, 4);
  var D0 = [dT_('p_day', { d: dT_('dn').split(',')[y[3]] + ', ' + dashDate_(y) }),
    [[0, dTot], [1, String(c.today.length)], [2, avg || '—']], [dTot, dTot ? avg : 0],              // пустой день — без чипа «на 100% меньше»
    c.tod.map(function (v, i) { return i > bucket ? null : Math.round(v); }), 0, bucket, dCut[0], dCut[1]];
  // неделя пн–вс: будущие дни — null
  var wv = [], wTot = 0, peak = 0;
  for (var i = 0; i < 7; i++) {
    var v = c.w0 + i > t0 ? null : Math.round(c.byDn[c.w0 + i] || 0);
    wv.push(v); wTot += v || 0; if ((v || 0) > (wv[peak] || 0)) peak = i;
  }
  var wOrd = dashOrder_(c.week, lim), wCut = dashCut_(wOrd, 4);
  var D1 = [dT_('p_week', { r: dashRange_(c.w0, c.w0 + 6) }), [[0, wTot], [3, Math.round(wTot / (y[3] + 1))], [4, wv[peak] || 0, peak]],
    [wTot, Math.round(c.pw)], wv, 0, y[3], wCut[0], wCut[1]];
  // месяц: столбики по неделям месяца («3–9»), будущие — null; прогноз — с 5-го числа
  var mv = [], ml = [], mi = 0, s = c.m0, end = c.m0 + c.mLen - 1;
  while (s <= end) {
    var e = Math.min(end, s + 6 - dashYmd_(s)[3]), mvv = 0;
    if (s > t0) mvv = null; else for (var d2 = s; d2 <= Math.min(e, t0); d2++) mvv += c.byDn[d2] || 0;
    if (s <= t0 && t0 <= e) mi = mv.length;
    mv.push(mvv === null ? null : Math.round(mvv));
    ml.push(s === e ? String(s - c.m0 + 1) : (s - c.m0 + 1) + '–' + (e - c.m0 + 1));
    s = e + 1;
  }
  var mOrd = dashOrder_(c.month, lim), mCut = dashCut_(mOrd, 4), fc = y[2] >= 5 ? Math.round(c.mSum / y[2] * c.mLen / 1000) * 1000 : 0;
  var tr = dashTrial_(), mName = dT_('months').split(',')[y[1]];
  var D2 = [mName.charAt(0).toUpperCase() + mName.slice(1) + ' · 1–' + y[2], [[0, Math.round(c.mSum)], [5, Math.round(c.income)], [6, fc || '—']],
    [Math.round(c.mSum), Math.round(c.pm)], mv, ml, mi, mCut[0], mCut[1]];
  var ent = c.today.slice().sort(function (a, b) { return b.r.date.getTime() - a.r.date.getTime(); }).slice(0, 5).map(function (x) {
    var t = Array.from(String(x.r.category || x.r.original || '').replace(/\s+/g, ' ').trim());     // по символам: эмодзи не режем пополам
    return [Utilities.formatDate(x.r.date, CONFIG.TZ, 'HH:mm'), esc_(t.length > 22 ? t.slice(0, 21).join('') + '…' : t.join('')), x.g, Math.round(x.a)];
  });
  var d = { v: 3, k: y[0] * 10000 + (y[1] + 1) * 100 + y[2], qs: dashSlot_(), n: c.today.length, dl: c.mLen - y[2] + 1, L: L, q: dashQuote_(), e: ent,
    0: D0, 1: D1 };
  if (tr.on) { d[2] = D2; if (tr.days) d.tr = tr.days; }
  else { d.lk = tr.ended ? 2 : 1; d.lt = tr.ended ? [dT_('end_t'), dT_('end_x'), dT_('end_b')] : [dT_('lk_t'), dT_('lk_x'), dT_('lk_b')]; }
  // остальные группы — заранее в кэш: «Ещё N групп» откроется без чтения таблицы
  try { CacheService.getScriptCache().put(dashRestKey_(), JSON.stringify({ d: dashRest_(dOrd, 4), w: dashRest_(wOrd, 4), m: dashRest_(mOrd, 4) }), 21600); } catch (e) {}
  // предел Telegram — 1024 байта (запас под время «обновлено»): сначала короче список записей, потом меньше групп
  var fold = function (T) { var x = T[6].pop(); T[7][0]++; T[7][1] += x[1]; };
  while (dashBytes_(JSON.stringify(d)) > 990) {
    if (d.e.length > 2) d.e.pop();
    else if (d[2] && d[2][6].length > 2) fold(d[2]);
    else if (d[1][6].length > 2) fold(d[1]);
    else if (d[0][6].length > 2) fold(d[0]);
    else if (d.e.length) d.e.pop();
    else if (Object.keys(d.L).length > 2) delete d.L[Object.keys(d.L).pop()];
    else break;
  }
  return d;
}

/** Ответ на «Ещё N групп» (до 1024 байт): из кэша, а если его нет — пересчёт. */
function dashQueryData_(code) {
  var k = code.charAt(2), hit = CacheService.getScriptCache().get(dashRestKey_()), all = null;
  if (hit) { try { all = JSON.parse(hit); } catch (e) {} }
  if (!all) { dashData3_(); hit = CacheService.getScriptCache().get(dashRestKey_()); all = hit ? JSON.parse(hit) : null; }
  var out = all && all[k] ? all[k] : { g: [], r: 0 };
  while (dashBytes_(JSON.stringify(out)) > 1000 && out.g.length) out.g.pop();
  return out;
}

/** public_data: названия групп и оттенки на языке семьи {gid: [название, hue]} — до 1024 байт. */
function dashNames_() {
  var lg = fLang_(), G = {}, cut = 40;
  var list = xdGroups_().list.filter(function (g) { return g.kind !== 'приход'; });
  do {
    G = {};
    list.forEach(function (g) {
      var n = Array.from(String(g.gid === XD_UNLABELED ? xdShowName_(g.gid, lg) : (g.names[lg] || g.names.ru)));
      G[g.gid] = [esc_(n.length > cut ? n.slice(0, cut - 1).join('') + '…' : n.join('')), DASH_HUE.hasOwnProperty(g.gid) ? DASH_HUE[g.gid] : -1];
    });
    cut -= 2;
  } while (dashBytes_(JSON.stringify(G)) > 1024 && cut > 8);
  return G;
}

/** HTML виджета на языке семьи (подписи вшиты). */
function dashHtml_() {
  var S = DASH_S[fLang_()] || DASH_S.ru;
  return DASH_TPL.replace('/*S*/', function () { return JSON.stringify(S).replace(/</g, '\\u003c'); });
}

// ---------------------------------------------------------------- виджет

/** Личный учёт в личке — только там виджеты Telegram работают в боевом режиме. */
function dashPersonal_(chatId) { return !!(XK_CTX && XK_CTX.type === 'P' && Number(chatId) > 0); }

/**
 * После каждого изменения трат (из updateDigests_), сверки и в начале нового дня (dashTick_).
 * Личный учёт без виджета — бот сам присылает «Мой бюджет» (не чаще раза в сутки, если отправка не удалась;
 * удалённый руками виджет не возвращаем). Есть виджет — молча обновляем цифры. Лимиты — предупреждение 80%.
 */
function dashTouch_(chatId) {
  if (!chatId) return;
  if (!TG_WIDGETS_ON) {                                                     // виджеты выключены: остаются только лимиты
    if (!P_().getProperty('LIMITS')) return;
    try { dashWarnLimits_(chatId, readStored_(txSheet_())); } catch (e) { console.error('limit warn: ' + e); }
    return;
  }
  var props = P_(), mid = props.getProperty('DASH_MID'), lims = props.getProperty('LIMITS'), cur = props.getProperty('DASH_V') === DASH_V;
  var auto = dashPersonal_(chatId) && !cur && !props.getProperty('DASH_GONE') && Date.now() - Number(props.getProperty('DASH_TRY') || 0) > 864e5;
  if (!mid && !lims && !auto) return;
  var rows = readStored_(txSheet_());
  if (lims) { try { dashWarnLimits_(chatId, rows); } catch (e) { console.error('limit warn: ' + e); } }
  if (auto) { props.setProperty('DASH_TRY', String(Date.now())); dashSend_(chatId, rows); return; }
  if (mid && cur) {
    dashPush_(chatId, Number(mid), dashData3_(rows));
    try { dashTrialRemind_(chatId); } catch (e) { console.error('trial remind: ' + e); }
  }
}

/** Раз в час (tickHourlyOne_): наступил новый день — пересчитать виджет (цитаты меняет dashQuoteTick каждые 10 минут). */
function dashTick_() {
  if (!TG_WIDGETS_ON) { dashUnpinOff_(); return; }
  var props = P_();
  if (props.getProperty('DASH_V') !== DASH_V || !props.getProperty('DASH_MID')) return;
  var y = dashYmd_(dashDn_(new Date(), dashTzOff_())), key = 'd' + y[0] + '-' + y[1] + '-' + y[2];
  if (props.getProperty('DASH_TICK') === key) return;
  props.setProperty('DASH_TICK', key);
  dashTouch_(XK_CTX ? XK_CTX.chatId : familyChatId_());
}

/**
 * Каждые 10 минут (триггер dashQuoteTick): новая случайная цитата в виджете у каждого человека с личным учётом.
 * Таблицу не читает: берёт последние отправленные цифры (DASH_LAST) и меняет только цитату. Семья, у которой
 * прямо сейчас пишется трата, пропускается — её виджет и так обновится.
 */
function dashQuoteTick__() {
  if (!TG_WIDGETS_ON || !tMulti_()) return;
  var t0 = Date.now(), n = 0;
  tForEachFamily_(function () {
    if (Date.now() - t0 > 4.5 * 60000 || !XK_CTX || XK_CTX.type !== 'P') return;
    var p = P_(), mid = p.getProperty('DASH_MID'), last = p.getProperty('DASH_LAST');
    if (p.getProperty('DASH_V') !== DASH_V || !mid || !last) return;
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(2000)) return;
    try {
      var d = JSON.parse(p.getProperty('DASH_LAST') || last), q = dashQuote_();
      if (d.q === q) return;
      d.q = q;
      var body = JSON.stringify(d);
      d.u = p.getProperty('DASH_U') || '';
      var r = tg_('editMessageWidgetData', { chat_id: XK_CTX.chatId, message_id: Number(mid), chat_data: JSON.stringify(d) });
      if (r && (r.ok || /not modified/i.test(r.description || ''))) { p.setProperty('DASH_LAST', body); n++; }
    } catch (e) { console.error('цитата ' + XK_CTX.label + ': ' + e); }
    finally { lock.releaseLock(); }
  }, 'dashQuoteTick');
  if (n) console.log('цитаты обновлены: ' + n);
}

/** Поставить триггер dashQuoteTick (каждые 10 минут), если его ещё нет. Вызывается из почасовой задачи. */
function dashQuoteTrigger_() {
  if (!TG_WIDGETS_ON) {                                                     // виджеты выключены: триггер цитат не нужен
    ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'dashQuoteTick') ScriptApp.deleteTrigger(t); });
    return;
  }
  var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'dashQuoteTick'; });
  if (!has) ScriptApp.newTrigger('dashQuoteTick').timeBased().everyMinutes(10).create();
}

/** Молча обновить цифры в виджете. Те же цифры — запрос не делаем (экономим лимит сообщений бота). */
function dashPush_(chatId, mid, d) {
  var props = P_(), body = JSON.stringify(d);
  if (body === props.getProperty('DASH_LAST')) return true;
  d.u = Utilities.formatDate(new Date(), CONFIG.TZ, 'HH:mm');
  var r = tg_('editMessageWidgetData', { chat_id: chatId, message_id: mid, chat_data: JSON.stringify(d) });
  if (r && (r.ok || /not modified/i.test(r.description || ''))) { props.setProperty('DASH_LAST', body); props.setProperty('DASH_U', d.u); return true; }
  if (r && /not found|MESSAGE_ID_INVALID|message to edit/i.test(r.description || '')) {      // виджет удалили руками: не навязываем, закреп возвращается карточке дня
    ['DASH_MID', 'DASH_LAST', 'DASH_OK', 'DASH_V'].forEach(function (k) { props.deleteProperty(k); });
    props.setProperty('DASH_GONE', '1');
    return false;
  }
  dashErr_('edit', r);
  return false;
}

/** Прислать виджет (заменяет прежний). Закрепляет сразу, только если этот человек уже показал, что виджеты у него работают. */
function dashSend_(chatId, rows) {
  var props = P_(), old = props.getProperty('DASH_MID'), d = dashData3_(rows), body = JSON.stringify(d);
  d.u = Utilities.formatDate(new Date(), CONFIG.TZ, 'HH:mm');
  var r = tg_('sendWidget', { chat_id: chatId, html: dashHtml_(), caption: dT_('caption'), chat_data: JSON.stringify(d),
    public_data: JSON.stringify(dashNames_()), allow_queries: true });
  if (!r || !r.ok || !r.result) { dashErr_('send', r); return false; }
  var mid = r.result.message_id;
  if (old && old !== String(mid)) tg_('deleteMessage', { chat_id: chatId, message_id: Number(old) });
  props.setProperty('DASH_MID', String(mid));
  props.setProperty('DASH_LAST', body);
  props.setProperty('DASH_V', DASH_V);
  props.deleteProperty('DASH_GONE');
  noteLastMsgId_(mid);
  if (props.getProperty('DASH_OK')) dashPin_(chatId, mid);
  return true;
}

function dashPin_(chatId, mid) {
  var pin = tg_('pinChatMessage', { chat_id: chatId, message_id: Number(mid), disable_notification: true });
  if (!pin || !pin.ok) { dashErr_('pin', pin); return; }
  var props = P_(), pd = props.getProperty('PINNED_DIGEST');
  if (pd) { tg_('unpinChatMessage', { chat_id: chatId, message_id: Number(pd) }); props.deleteProperty('PINNED_DIGEST'); }
}

/** Виджет работает и закреплён — карточку дня больше не закрепляем (проверка в updateDigests_). */
function dashOwnsPin_() { var p = P_(); return TG_WIDGETS_ON && !!(p.getProperty('DASH_OK') && p.getProperty('DASH_MID')); }

/**
 * Разово после выключения виджетов (редактор → widgetsOffNow → «Выполнить»): у каждого учёта
 * обновить меню «/» (без /widget) и вернуть закреп карточке дня. Без запуска это сделает почасовая задача, кроме меню.
 */
function widgetsOffNow() {
  if (!ownerOnly_('widgetsOffNow')) return;
  var n = 0;
  dashQuoteTrigger_();
  tForEachFamily_(function () {
    try { dashUnpinOff_(); if (XK_CTX && XK_CTX.type === 'P') tSetMenu_(); n++; } catch (e) { console.error('widgetsOff ' + (XK_CTX && XK_CTX.label) + ': ' + e); }
  }, 'widgetsOffNow');
  console.log('виджеты выключены, учётов обработано: ' + n);
}

/**
 * Виджеты выключены: снять закреп со старого виджета и вернуть его карточке дня (если она уже есть).
 * DASH_OK тоже сбрасываем: после включения виджет заново подтвердит, что Telegram его показывает.
 */
function dashUnpinOff_() {
  var p = P_(), mid = p.getProperty('DASH_MID');
  if (!mid) return;
  var chatId = XK_CTX ? XK_CTX.chatId : familyChatId_();
  try { tg_('unpinChatMessage', { chat_id: chatId, message_id: Number(mid) }); } catch (e) {}
  ['DASH_MID', 'DASH_LAST', 'DASH_OK', 'DASH_V', 'DASH_U'].forEach(function (k) { p.deleteProperty(k); });
  var today = p.getProperty('DIGEST_' + Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyyMMdd'));
  if (CONFIG.PIN_TODAY_DIGEST && today) {
    var pin = tg_('pinChatMessage', { chat_id: chatId, message_id: Number(today), disable_notification: true });
    if (pin && pin.ok) p.setProperty('PINNED_DIGEST', today);
  }
}

/** Ошибка Telegram: в журнал и в /status, руководителю — не чаще раза в час. Семья технического не видит. */
function dashErr_(what, r) {
  var t = 'виджет ' + what + ': ' + JSON.stringify(r || 'нет ответа').slice(0, 300);
  console.error(t);
  P_().setProperty('LAST_ERROR', Utilities.formatDate(new Date(), CONFIG.TZ, 'dd.MM HH:mm') + ' ' + t);
  var c = CacheService.getScriptCache(), k = 'DASH_ERR_' + what;
  if (c.get(k)) return;
  c.put(k, '1', 3600);
  try { send_(String(CONFIG.ADMIN_ID), '⚠️ <b>Виджет</b> (' + esc_(XK_CTX ? XK_CTX.label : '?') + '): ' + esc_(t)); } catch (e) {}
}

/** /widget — прислать заново (в том числе после удаления руками). */
function dashCommand_(msg) {
  var chatId = String(msg.chat.id);
  if (msg.chat.type !== 'private') { send_(chatId, dT_('private_only', { bot: tBotName_() }), msg.message_id); cleanCommand_(msg); return 'команда /widget: не личка'; }
  try { tg_('deleteMessage', { chat_id: chatId, message_id: msg.message_id }); } catch (e) {}
  if (!dashSend_(chatId)) { send_(chatId, dT_('fail')); return 'команда /widget: ошибка'; }
  return 'команда /widget';
}

// ---------------------------------------------------------------- проба «Месяца» и тариф

/** Кнопка «Попробовать 2 месяца бесплатно»: отсчёт с момента нажатия, один раз на учёт. */
function dashTrialStart_(chatId) {
  var p = P_();
  if (p.getProperty('TRIAL_UNTIL') || dashPaid_()) return 'проба: уже была';
  var until = Date.now() + DASH_TRIAL_DAYS * 864e5;
  p.setProperty('TRIAL_UNTIL', String(until));
  dashTouch_(chatId);
  send_(chatId, dT_('tr_on', { d: Utilities.formatDate(new Date(until), CONFIG.TZ, 'dd.MM.yyyy') }));
  return 'проба: включена до ' + Utilities.formatDate(new Date(until), CONFIG.TZ, 'dd.MM');
}

/** За 7 дней до конца пробы — одно сообщение с итогом и кнопками «Подключить» / «Не сейчас». Больше не напоминаем. */
function dashTrialRemind_(chatId) {
  var p = P_(), until = Number(p.getProperty('TRIAL_UNTIL') || 0), left = until - Date.now();
  if (!until || left <= 0 || left > 7 * 864e5 || p.getProperty('TRIAL_REM') || dashPaid_()) return;
  p.setProperty('TRIAL_REM', '1');
  var start = until - DASH_TRIAL_DAYS * 864e5, n = 0;
  readStored_(txSheet_()).forEach(function (r) { if (r.date instanceof Date && r.date.getTime() >= start && r.type === 'Расход') n++; });
  tg_('sendMessage', { chat_id: chatId, parse_mode: 'HTML', text: dT_('tr_rem', { n: n, d: Math.ceil(left / 864e5) }),
    reply_markup: { inline_keyboard: [[{ text: dT_('btn_pay'), callback_data: 'lm|pay' }, { text: dT_('btn_no'), callback_data: 'lm|no' }]] } });
}

/** «Подключить премиум»: как подключить «Главбух» (оплаты в боте пока нет — через поддержку). */
function dashPayInfo_(chatId) { send_(chatId, dT_('pay_msg')); return 'тариф: показан'; }

function dashAnswer_(q, data) {
  var r = null;
  try { r = tg_('answerWidgetQuery', { widget_query_id: q.id, data: typeof data === 'string' ? data : JSON.stringify(data) }); } catch (e) { console.error('widget answer: ' + e); }
  DASH_ANS_ = r && r.ok ? 'ответ ок' : 'ответ НЕ принят: ' + JSON.stringify(r).slice(0, 160);
  if (!(r && r.ok)) console.error('widget answer: ' + DASH_ANS_);
}
var DASH_ANS_ = '';

/** Последние 15 запросов виджета — в кэш на 6 ч: dashDiag покажет, доходят ли они и что бот ответил. */
function dashQLog_(q, res) {
  try {
    var c = CacheService.getScriptCache(), log = [];
    try { log = JSON.parse(c.get('DASH_QLOG') || '[]'); } catch (e) {}
    log.unshift(Utilities.formatDate(new Date(), CONFIG.TZ, 'dd.MM HH:mm:ss') + ' «' + String(q.data || '').slice(0, 30) + '» чат ' + (q.chat && q.chat.id) + ' → ' + res + (DASH_ANS_ ? ' · ' + DASH_ANS_ : ''));
    c.put('DASH_QLOG', JSON.stringify(log.slice(0, 15)), 21600);
  } catch (e) {}
}

/**
 * widget_query (лимит Telegram — ответ за 15 с):
 *   'hi' — виджет показан в новом Telegram → закрепляем; 'tr' — включить пробу «Месяца»; 'pay' — как подключить премиум;
 *   'g:d|w|m' — остальные группы дня / недели / месяца (ответ — данные, из кэша).
 */
function dashWidgetQuery_(q) {
  var res;
  DASH_ANS_ = '';
  try { res = dashWidgetQueryCore_(q); } catch (e) {
    res = 'ошибка: ' + (e && e.message || e);
    console.error('widget query: ' + res);
    if (!DASH_ANS_ && /^g:/.test(String(q.data))) dashAnswer_(q, { e: 1 });          // без ответа виджет ждёт 15 с
  }
  dashQLog_(q, res);
  return res;
}

function dashWidgetQueryCore_(q) {
  var code = String(q.data || ''), fast = code === 'hi' || code === 'tr' || code === 'pay';
  if (fast) dashAnswer_(q, 'ok');                                             // этим данные не нужны: отвечаем сразу, работа — после
  if (!q.chat || q.chat.type !== 'private') { if (!fast) dashAnswer_(q, { e: 1 }); return 'виджет: не личка'; }
  var chatId = String(q.chat.id);
  if (tMulti_()) {
    var fam = tFamilyByChat_(chatId);
    if (!fam) { if (!fast) dashAnswer_(q, { e: 1 }); return 'виджет: нет учёта'; }
    tEnter_(fam);
  } else if (code === 'hi') return 'виджет: hi';
  if (/^g:[dwm]$/.test(code)) { dashAnswer_(q, dashQueryData_(code)); return 'виджет: ' + code; }
  if (!fast) { dashAnswer_(q, { e: 1 }); return 'виджет: ' + code.slice(0, 20); }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return 'виджет: очередь занята';
  try {
    if (code === 'tr') return dashTrialStart_(chatId);
    if (code === 'pay') return dashPayInfo_(chatId);
    var p = P_();
    if (p.getProperty('DASH_MID') !== String(q.message_id) || p.getProperty('DASH_OK')) return 'виджет: уже отмечен';
    p.setProperty('DASH_OK', '1');
    dashPin_(chatId, q.message_id);
    return 'виджет: работает, закреплён';
  } finally { lock.releaseLock(); }
}

/**
 * Диагностика виджета — запускать из редактора (dashDiag → «Выполнить»), отчёт в журнале выполнения.
 * Показывает: куда смотрит вебхук и включены ли widget_query, есть ли учёт в личке руководителя,
 * размеры виджета и данных, проба «Месяца», последние запросы виджета и ответы бота. Секрет вебхука не печатается.
 */
function dashDiag() {
  if (!ownerOnly_('dashDiag')) return;
  var out = [], add = function (s) { out.push(s); };
  var base = String(CONFIG.WEBAPP_URL || '').split('?')[0];
  add('ENV_WEBAPP_URL: ' + (base || 'НЕ ЗАДАН'));
  try {
    var wh = tg_('getWebhookInfo', {}), w = wh && wh.result || {};
    var url = String(w.url || '').split('?')[0];
    add('вебхук: ' + (url || 'НЕ УСТАНОВЛЕН') + (url && url === base ? '  ✅ совпадает с ENV_WEBAPP_URL' : '  ❌ НЕ совпадает с ENV_WEBAPP_URL'));
    var au = w.allowed_updates;
    add('allowed_updates: ' + (au ? au.join(', ') : 'не задан') + (au && au.indexOf('widget_query') >= 0 ? '  ✅' : '  ❌ нет widget_query → запустите setWebhook'));
    add('в очереди Telegram: ' + (w.pending_update_count || 0) + (w.last_error_message ? '; последняя ошибка доставки: ' + w.last_error_message : ''));
  } catch (e) { add('getWebhookInfo: ОШИБКА ' + e); }
  var chat = String(CONFIG.ADMIN_ID);
  if (tMulti_()) {
    var fam = tFamilyByChat_(chat);
    add('учёт в личке руководителя (' + chat + '): ' + (fam ? (fam.label || fam.chatId) + ', тип ' + fam.type : 'НЕТ'));
    if (fam) tEnter_(fam);
  }
  var p = P_();
  ['DASH_MID', 'DASH_V', 'DASH_OK', 'DASH_GONE', 'TRIAL_UNTIL', 'LAST_ERROR'].forEach(function (k) { add(k + ': ' + p.getProperty(k)); });
  try {
    var html = dashHtml_(), z = Utilities.zip([Utilities.newBlob(html)]).getBytes().length;
    add('HTML: ' + dashBytes_(html) + ' байт (сжатый zip ≈ ' + z + '; предел Telegram 4096 после zlib)');
    add('public_data (группы): ' + dashBytes_(JSON.stringify(dashNames_())) + ' байт из 1024');
  } catch (e) { add('HTML: ОШИБКА ' + e); }
  try { var d = dashData3_(); add('chat_data: ' + dashBytes_(JSON.stringify(d)) + ' байт из 1024, записей сегодня ' + d.n + ', месяц ' + (d[2] ? 'открыт' : 'закрыт') + ', цитата ' + d.q); }
  catch (e) { add('chat_data: ОШИБКА ' + e); }
  ['g:d', 'g:w', 'g:m'].forEach(function (c) {
    try { add('запрос ' + c + ': ' + dashBytes_(JSON.stringify(dashQueryData_(c))) + ' байт'); } catch (e) { add('запрос ' + c + ': ОШИБКА ' + e); }
  });
  var log = [];
  try { log = JSON.parse(CacheService.getScriptCache().get('DASH_QLOG') || '[]'); } catch (e) {}
  add('последние запросы виджета (' + log.length + '):' + (log.length ? '\n  ' + log.join('\n  ') : ' нет за 6 ч'));
  console.log(out.join('\n'));
  return out.join('\n');
}

// ---------------------------------------------------------------- лимиты: доступ и хранение

/** Лимиты — платная функция: подарок, тариф с функцией limits (Тарифы в NZ_ADMIN), пробный период (DASH_TRIAL_HAS_LIMITS). */
function dashLimitsAllowed_() {
  if (!tMulti_() || !XK_CTX) return true;                                    // тестовый проект с одной семьёй
  var f = XK_CTX, c = CacheService.getScriptCache(), ck = 'DASH_ALLOW_' + f.chatId, v = c.get(ck);
  if (v) return v === '1';
  var till = f.paidTill ? new Date(f.paidTill).getTime() : 0, ok = false;     // в кэше реестра дата — строка
  if (String(f.architectId) === String(CONFIG.ADMIN_ID)) ok = true;
  else {
    try { ok = typeof fmFeatureGifts_ === 'function' && !!fmFeatureGifts_(f.chatId).limits; } catch (e) {}
    if (!ok && !(till && till < Date.now())) ok = dashTariffHas_(f.tariff, 'limits') || (DASH_TRIAL_HAS_LIMITS && String(f.status) === 'пробный' && !!till);
  }
  c.put(ck, ok ? '1' : '0', 600);
  return ok;
}

function dashTariffHas_(name, key) {
  if (!name || typeof FM_TARIFF_HEADERS === 'undefined') return false;
  var sh = tAdminSS_().getSheetByName('Тарифы'), n = sh ? sh.getLastRow() - 1 : 0, hit = false;
  if (n > 0) sh.getRange(2, 1, n, 3).getValues().forEach(function (r) {
    if (String(r[0]) !== String(name) && String(r[1]) !== String(name)) return;
    if (String(r[2]).split(',').map(function (x) { return x.trim(); }).indexOf(key) >= 0) hit = true;
  });
  return hit;
}

function dashLimits_() { try { return JSON.parse(P_().getProperty('LIMITS') || '{}'); } catch (e) { return {}; } }
function dashSaveLimits_(m) { if (Object.keys(m).length) P_().setProperty('LIMITS', JSON.stringify(m)); else P_().deleteProperty('LIMITS'); }

function dashCanSet_(uid, chatId) { return XK_CTX ? tCanSetup_(uid, chatId) : !!CONFIG.USERS[String(uid)]; }

// ---------------------------------------------------------------- лимиты: разбор фразы

var DASH_LIM_RE = /(^|[^a-zа-я])(лимит|лимиты|лимита|limit|limitlar|limitni|не\s+больше|не\s+более|тратить\s+меньше|меньше\s+тратить|kamroq\s+sarf[a-z]*)(?![a-zа-я])/;
var DASH_LIM_FILL = /(^|\s)(хочу|хотим|хотела|хотел|буду|будем|давай|в|на|по|для|за|этом|этот|месяц[а-я]*|тратить|трачу|потратить|меньше|больше|не|чем|поставь|поставить|поставьте|установи|установить|сделай|сделать|сум|сумм|сумов|i|want|to|spend|less|than|per|a|month|for|on|oyiga|oyda|oy|uchun|bu|qoy|som|sum)(?=\s|$)/g;

/** «хочу тратить на кофе не больше 500к» → {amount: 500000, words: 'кофе'}; не про лимит — null. */
function dashParseLimit_(text) {
  var t = String(text || '').trim();
  if (!t || t.length > 160 || t.charAt(0) === '/') return null;
  try { if (/[$€₽₸]|[a-zа-я]{3}/i.test(t) && curAllowed_()) { xkSetRateProvider(fxRate_); t = xkCurRewrite(t, new Date(), []); } } catch (e) {}   // «лимит еда 500$» → в сумах по курсу ЦБ на сегодня
  var low = xkLower(t), m = low.match(DASH_LIM_RE);
  if (!m) return null;
  // «превысила лимит по карте 200», «обед 50 не больше» — это траты: перед маркером только служебные слова или фраза-намерение
  var before = low.slice(0, m.index + m[1].length).replace(DASH_LIM_FILL, ' ').replace(DASH_LIM_FILL, ' ').replace(/[^a-zа-я]/g, '');
  if (before && !/^\s*(хочу|хотим|давай|давайте|поставь|поставьте|установи|i want|want)(\s|$)/.test(low)) return null;
  var num = xkPreprocess(xkLiveNumbers(low.replace(DASH_LIM_RE, '$1 '))).replace(/\n/g, ' ');
  var fa = xkFirstAmount(num);
  var words = num.replace(/\d[\d.,\s]*/g, ' ').replace(/[^a-zа-я' ]+/g, ' ').replace(DASH_LIM_FILL, ' ').replace(DASH_LIM_FILL, ' ').replace(/\s+/g, ' ').trim();
  return { amount: fa && fa.amount ? fa.amount : 0, words: words };
}

/** Группа по словам: сначала название группы, потом словарь трат. Служебные группы не годятся. */
function dashGuessGroup_(words) {
  if (!words) return '';
  var g = xdGroups_().byName[xdKey_(words)];
  if (g && g.kind === 'трата' && g.gid !== XD_UNLABELED && g.gid !== XD_MIXED) return g.gid;
  if (!xdReady_()) return '';
  var c = xdClassify(words, 'трата', '', xdComp_());
  return c.gid && c.gid !== XD_UNLABELED && c.gid !== XD_MIXED ? c.gid : '';
}

// ---------------------------------------------------------------- лимиты: диалог

function dashDraft_(id) { var v = CacheService.getScriptCache().get('LIMD_' + id); try { return v ? JSON.parse(v) : null; } catch (e) { return null; } }
function dashDraftPut_(dr) { CacheService.getScriptCache().put('LIMD_' + dr.id, JSON.stringify(dr), 3600); }
function dashWaitKey_(chatId, uid) { return 'LIMS_' + chatId + '_' + uid; }

/** Нет суммы — предлагаем прошлый месяц минус 10%, округлённо до 10 000. */
function dashSuggest_(dr) {
  var d = new Date(), prev = dashMonthKey_(new Date(d.getFullYear(), d.getMonth() - 1, 15));
  var last = dashMonth_(readStored_(txSheet_()), prev).by[dr.gid] || 0, sug = Math.round(last * 0.9 / 10000) * 10000;
  if (sug >= 10000) { dr.amount = sug; dr.last = last; }
}

/** Показать (или обновить на месте) шаг диалога по черновику лимита. */
function dashConfirm_(chatId, dr) {
  var id = dr.id, kb, text, cb = function (a) { return 'lm|' + id + '|' + a; };
  var cancel = { text: dT_('lim_cancel'), callback_data: cb('x') }, other = { text: dT_('lim_other'), callback_data: cb('grp') };
  if (!dr.gid) {
    var gl = xdGroups_().list.filter(function (g) { return g.kind === 'трата' && g.gid !== XD_UNLABELED && g.gid !== XD_MIXED; });
    kb = [];
    for (var i = 0; i < gl.length; i += 2) kb.push(gl.slice(i, i + 2).map(function (g) { return { text: (DASH_ICON[g.gid] || '') + ' ' + (g.names[fLang_()] || g.names.ru), callback_data: cb('g|' + g.gid) }; }));
    kb.push([cancel]);
    text = dT_('lim_pick');
  } else if (!dr.amount) {
    CacheService.getScriptCache().put(dashWaitKey_(chatId, dr.uid), id, 900);
    text = dT_('lim_need_sum', { g: esc_(dashName_(dr.gid)) });
    kb = [[other, cancel]];
  } else {
    var spent = dashMonth_(readStored_(txSheet_()), dashMonthKey_()).by[dr.gid] || 0;
    text = dr.last ? dT_('lim_suggest', { g: esc_(dashName_(dr.gid)), sum: money_(dr.amount), last: money_(dr.last) })
      : dT_('lim_ask', { g: esc_(dashName_(dr.gid)), sum: money_(dr.amount), spent: money_(spent) });
    kb = [[{ text: dT_('lim_yes'), callback_data: cb('ok') }, { text: dT_('lim_sum'), callback_data: cb('sum') }], [other, cancel]];
  }
  var p = { chat_id: chatId, text: text, parse_mode: 'HTML', reply_markup: { inline_keyboard: kb } };
  if (dr.mid) { p.message_id = dr.mid; var e = tg_('editMessageText', p); if (e && (e.ok || /not modified/i.test(e.description || ''))) return; delete p.message_id; }
  var s = tg_('sendMessage', p);
  if (s && s.ok && s.result) { dr.mid = s.result.message_id; dashDraftPut_(dr); }
}

/**
 * Текст до записи трат (handleUpdate_): фраза про лимит или сумма, которую ждём после «Своя сумма».
 * @return строка для журнала, если сообщение обработано здесь; иначе null (дальше — обычная запись трат)
 */
function dashLimitText_(msg, text) {
  var chatId = String(msg.chat.id), uid = msg.from ? msg.from.id : 0, cache = CacheService.getScriptCache(), wk = dashWaitKey_(chatId, uid);
  var wait = cache.get(wk);
  if (wait && /^\s*\d[\d\s.,]*\s*(к|k|т|тыс[а-я]*\.?|млн|mln|ming|минг)?\s*$/i.test(String(text))) {
    var dr0 = dashDraft_(wait), fa = xkFirstAmount(xkPreprocess(String(text)));
    if (dr0 && fa && fa.amount) {
      cache.remove(wk);
      dr0.amount = fa.amount; dr0.last = 0;
      dashDraftPut_(dr0); dashConfirm_(chatId, dr0);
      return 'лимит: сумма';
    }
  }
  var p = dashParseLimit_(text);
  if (!p) return null;
  if (!dashLimitsAllowed_()) { send_(chatId, dT_('lim_paywall'), msg.message_id); return 'лимит: нет подписки'; }
  if (!dashCanSet_(uid, chatId)) { send_(chatId, L('no_rights', { name: esc_((XK_CTX && XK_CTX.architect) || L('treasurer')) }), msg.message_id); return 'лимит: нет прав'; }
  if (!p.words && !p.amount) { dashLimitsList_(chatId); return 'лимит: список'; }
  var dr = { id: Utilities.getUuid().replace(/-/g, '').slice(0, 8), uid: uid, gid: dashGuessGroup_(p.words), amount: p.amount, last: 0, mid: 0 };
  if (dr.gid && !dr.amount) dashSuggest_(dr);
  dashDraftPut_(dr);
  dashConfirm_(chatId, dr);
  return 'лимит: черновик';
}

/** /limit — список с прогрессом и кнопками «убрать». Работает и в старом Telegram, и в группе. */
function dashLimitsList_(chatId, editMid) {
  var lim = dashLimits_(), gids = Object.keys(lim), text, kb = [];
  if (!gids.length) text = dT_('lim_empty');
  else {
    var m = dashMonth_(readStored_(txSheet_()), dashMonthKey_());
    text = [dT_('lim_list_head'), ''].concat(gids.map(function (g) {
      var s = m.by[g] || 0;
      return dT_('lim_row', { i: DASH_ICON[g] || '🏷', g: esc_(dashName_(g)), spent: xkFmt(s), sum: xkFmt(lim[g]), p: Math.round(s * 100 / lim[g]) });
    })).concat(['', dT_('lim_list_tail')]).join('\n');
    for (var i = 0; i < gids.length; i += 2) kb.push(gids.slice(i, i + 2).map(function (g) { return { text: dT_('lim_del', { g: dashName_(g).slice(0, 20) }), callback_data: 'lm|del|' + g }; }));
  }
  var p = { chat_id: chatId, text: text, parse_mode: 'HTML', reply_markup: { inline_keyboard: kb } };
  if (editMid) { p.message_id = editMid; return tg_('editMessageText', p); }
  return tg_('sendMessage', p);
}

function dashLimitsCommand_(msg) {
  var chatId = String(msg.chat.id);
  if (!dashLimitsAllowed_()) { send_(chatId, dT_('lim_paywall')); return 'команда /limit: нет подписки'; }
  dashLimitsList_(chatId);
  return 'команда /limit';
}

/** Кнопки lm|… */
function dashLimitCallback_(cq) {
  var p = String(cq.data || '').split('|'), from = cq.from || {}, chatId = cq.message ? String(cq.message.chat.id) : '', mid = cq.message ? cq.message.message_id : 0;
  var ans = function (t, alert) { tg_('answerCallbackQuery', { callback_query_id: cq.id, text: t || '', show_alert: !!alert }); };
  if (!chatId || (tMulti_() && !XK_CTX)) { ans(); return 'лимит: нет учёта'; }
  if (p[1] === 'pay') { ans(); dashPayInfo_(chatId); return 'тариф: показан'; }                 // кнопки напоминания о конце пробы
  if (p[1] === 'no') { ans(dT_('ok_no')); tg_('editMessageReplyMarkup', { chat_id: chatId, message_id: mid, reply_markup: { inline_keyboard: [] } }); return 'тариф: не сейчас'; }
  if (!dashCanSet_(from.id, chatId)) { ans(L('no_rights', { name: (XK_CTX && XK_CTX.architect) || L('treasurer') }), true); return 'лимит: нет прав'; }
  if (!dashLimitsAllowed_()) { ans(); send_(chatId, dT_('lim_paywall')); return 'лимит: нет подписки'; }
  if (p[1] === 'del') {
    var m = dashLimits_(); delete m[p[2]]; dashSaveLimits_(m);
    ans(dT_('lim_deleted')); dashLimitsList_(chatId, mid); dashTouch_(chatId);
    return 'лимит: убран ' + p[2];
  }
  var dr = dashDraft_(p[1]);
  if (!dr) { ans(dT_('lim_old')); tg_('editMessageReplyMarkup', { chat_id: chatId, message_id: mid, reply_markup: { inline_keyboard: [] } }); return 'лимит: устарел'; }
  dr.mid = mid; dr.uid = from.id;
  var act = p[2];
  if (act === 'x') { ans(); tg_('deleteMessage', { chat_id: chatId, message_id: mid }); CacheService.getScriptCache().remove('LIMD_' + dr.id); return 'лимит: отмена'; }
  if (act === 'grp') { dr.gid = ''; dashDraftPut_(dr); ans(); dashConfirm_(chatId, dr); return 'лимит: выбор группы'; }
  if (act === 'g') {
    if (!xdGroups_().byId[p[3]]) { ans(); return 'лимит: группа?'; }
    dr.gid = p[3];
    if (!dr.amount) dashSuggest_(dr);
    dashDraftPut_(dr); ans(); dashConfirm_(chatId, dr);
    return 'лимит: группа ' + p[3];
  }
  if (act === 'sum') { dr.amount = 0; dr.last = 0; dashDraftPut_(dr); ans(); dashConfirm_(chatId, dr); return 'лимит: жду сумму'; }
  if (act === 'ok') {
    if (!dr.gid || !dr.amount) { ans(); dashConfirm_(chatId, dr); return 'лимит: не готов'; }
    var lm = dashLimits_(); lm[dr.gid] = dr.amount; dashSaveLimits_(lm);
    var props = P_(), wk = 'LIM_WARN_' + dashMonthKey_(), done = {};
    try { done = JSON.parse(props.getProperty(wk) || '{}'); } catch (e) {}
    if (done[dr.gid]) { delete done[dr.gid]; props.setProperty(wk, JSON.stringify(done)); }       // новый лимит — предупредим заново
    CacheService.getScriptCache().remove('LIMD_' + dr.id);
    CacheService.getScriptCache().remove(dashWaitKey_(chatId, from.id));
    ans('✅');
    tg_('editMessageText', { chat_id: chatId, message_id: mid, parse_mode: 'HTML', text: dT_('lim_saved', { g: esc_(dashName_(dr.gid)), sum: money_(dr.amount) }) });
    dashTouch_(chatId);
    return 'лимит: ' + dr.gid + ' = ' + dr.amount;
  }
  ans(); return 'лимит: ?';
}

/** 80% лимита — одно сообщение на группу в месяц, в чат учёта. */
function dashWarnLimits_(chatId, rows) {
  if (!dashLimitsAllowed_()) return;
  var lim = dashLimits_(), now = new Date(), mk = dashMonthKey_(now), m = dashMonth_(rows, mk), props = P_(), wk = 'LIM_WARN_' + mk, done = {}, out = [];
  try { done = JSON.parse(props.getProperty(wk) || '{}'); } catch (e) {}
  var left = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate();
  Object.keys(lim).forEach(function (g) {
    var s = m.by[g] || 0, pc = Math.round(s * 100 / lim[g]);
    if (pc < DASH_WARN_PCT || done[g]) return;
    done[g] = 1;
    out.push(dT_('lim_warn', { g: esc_(dashName_(g)), spent: money_(s), sum: money_(lim[g]), p: pc, d: left }));
  });
  if (!out.length) return;
  props.setProperty(wk, JSON.stringify(done));
  props.deleteProperty('LIM_WARN_' + dashMonthKey_(new Date(now.getFullYear(), now.getMonth() - 1, 15)));
  var r = send_(chatId, out.join('\n'));
  if (r && r.ok && r.result) noteLastMsgId_(r.result.message_id);
}