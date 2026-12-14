// ============================================================================
// AiLabel.gs — подсказка Gemini для слов, которых нет в словаре
// ============================================================================
// Как работает:
//  1) трата записана, но слово словарю незнакомо (группа «Не размечено» или запасное «Смешанное» с незнакомыми словами) —
//     processMessage_ кладёт слова в очередь (aiQueue_, внутри общей очереди: только память, без сети);
//  2) после ответа человеку и ПОСЛЕ освобождения общей очереди (doPost → tRunPost_) — один запрос к Gemini на все слова
//     сообщения (aiRun_). Медленный Gemini не держит бота: так однажды уже зависла вся очередь;
//  3) уверенность ≥ AI_LABEL_MIN — как ответ в мастере разметки: правило в «Словарь» семьи (автор «gemini», испытательное),
//     переразметка только затронутых строк, вопрос по слову закрывается. Ниже порога — группа идёт в «Догадку» вопроса;
//  4) ответы общие для всех семей: кэш на 6 ч + лист «Ответы ИИ» в NZ_ADMIN — слово, понятое для одной семьи,
//     у другой не стоит второго запроса. Правила, которые семья выучила сама, всегда главнее (её слово уже не «незнакомое»).
// Ограничения: AI_LABEL_MAX_WORDS слов на сообщение, AI_LABEL_DAY_FAMILY в день на семью, AI_LABEL_DAY_ALL в день на всех.
// Выключатель: свойство AI_LABEL_OFF = 1 (или AI_LABEL_ON = false). Любой сбой — тихо остаётся обычный мастер вопросов.
// AI_LABEL_OFF выключает живую и ночную разметку; разовый проход aiBackfill (ручной запуск) работает и при нём.
// В Gemini уходят только текст категории и список групп: без имён авторов и номеров чатов.

var AI_LABEL_ON = true;
var AI_LABEL_MIN = 0.8;                 // с этой уверенности ответ Gemini становится правилом словаря
var AI_LABEL_MAX_WORDS = 5;             // слов на одно сообщение
var AI_LABEL_DAY_FAMILY = 50;           // запросов-слов в день на семью
var AI_LABEL_DAY_ALL = 2000;            // запросов-слов в день на весь бот
var AI_LABEL_SHEET = 'Ответы ИИ';       // лист в NZ_ADMIN
var AI_LABEL_HEADERS = ['Слово', 'Группа', 'Уверенность', 'Для кого', 'Начальная форма', 'Модель', 'Когда'];
var AI_LABEL_AUTHOR = 'gemini';

/** Запуск вручную (редактор): включить живую и ночную ИИ-разметку (удаляет свойство AI_LABEL_OFF). */
function aiLabelEnable() {
  if (!ownerOnly_('aiLabelEnable')) return;
  PropertiesService.getScriptProperties().deleteProperty('AI_LABEL_OFF');
  console.log('ИИ-разметка: AI_LABEL_OFF удалён. Сейчас включено: ' + aiLabelOn_() + (aiLabelOn_() ? '' : ' (нет GEMINI_KEY?)'));
}

/** Запуск вручную (редактор): выключить живую и ночную ИИ-разметку (AI_LABEL_OFF = 1). Разовый aiBackfill при этом работает. */
function aiLabelDisable() {
  if (!ownerOnly_('aiLabelDisable')) return;
  PropertiesService.getScriptProperties().setProperty('AI_LABEL_OFF', '1');
  console.log('ИИ-разметка: AI_LABEL_OFF = 1, живая и ночная разметка выключены');
}

/** Включено? Константа, выключатель AI_LABEL_OFF, ключ Gemini и функция запроса из Voice.gs. */
function aiLabelOn_() {
  if (!AI_LABEL_ON || typeof voiceGemini_ !== 'function') return false;
  var sp = PropertiesService.getScriptProperties();
  return sp.getProperty('AI_LABEL_OFF') !== '1' && !!sp.getProperty('GEMINI_KEY');
}

/**
 * Из processMessage_ (внутри общей очереди): незнакомые слова записанных строк → отложенная работа после ответа.
 * Ничего не читает из таблиц и не ходит в сеть.
 */
function aiQueue_(rows, msg) {
  if (!aiLabelOn_()) return 0;
  var seen = {}, items = [];
  (rows || []).forEach(function (r) {
    if (!r || r.type === 'Сверка' || !(r._unknown && r._unknown.length)) return;
    if (r.gid !== XD_UNLABELED && r.gid !== XD_MIXED) return;
    var kind = r.type === 'Доход' ? 'приход' : 'трата';
    r._unknown.forEach(function (w) {
      if (items.length >= AI_LABEL_MAX_WORDS || seen[w + '|' + kind]) return;
      seen[w + '|' + kind] = true;
      items.push({ word: w, kind: kind, text: String(r.category || '').slice(0, 80), key: r.key });
    });
  });
  if (!items.length) return 0;
  var fam = XK_CTX, uid = msg && msg.from && msg.from.id, chat = msg && msg.chat ? String(msg.chat.id) : '';
  T_POST_.push(function () { aiRun_(items, fam, uid, chat); });
  return items.length;
}

/** Ключ дня и счётчики лимитов (кэш на сутки: счётчик сам исчезает, свойства не копятся). */
function aiDay_() { return Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyyMMdd'); }
function aiCount_(key) { return Number(CacheService.getScriptCache().get(key) || 0); }
function aiCountAdd_(key, n) { CacheService.getScriptCache().put(key, String(aiCount_(key) + n), 90000); }
function aiFamKey_(fam) { return (fam && (fam.prefix || fam.chatId)) || 'main'; }

/**
 * После ответа и вне общей очереди: кэш → Gemini (одним запросом) → запись под коротким замком.
 * @return {applied, hint, none, cached, error} — для диагностики и тестов
 */
function aiRun_(items, fam, uid, chat) {
  var st = { applied: 0, hint: 0, none: 0, cached: 0, error: '', cap: 0 };
  try {
    if (!aiLabelOn_()) return st;
    if (fam && tMulti_()) tEnter_(fam);
    var ev = function (note, w) { fn_('ai_label', uid, { chat: chat, type: fam && fam.type, note: note + (w ? ':' + w : '') }); };
    var answers = {}, ask = [];
    items.forEach(function (it) {
      var c = aiCacheGet_(it.word, it.kind);
      if (c) { answers[it.word + '|' + it.kind] = c; st.cached++; ev('cached', it.word); }
      else ask.push(it);
    });
    if (ask.length) {
      var day = aiDay_(), fk = 'AIN_' + day + '_' + aiFamKey_(fam), ak = 'AIN_' + day + '_ALL';
      var room = Math.min(AI_LABEL_DAY_FAMILY - aiCount_(fk), AI_LABEL_DAY_ALL - aiCount_(ak));
      if (room < ask.length) { st.cap = ask.length - Math.max(room, 0); ask = ask.slice(0, Math.max(room, 0)); }
      if (ask.length) {
        aiCountAdd_(fk, ask.length); aiCountAdd_(ak, ask.length);
        var res = aiAsk_(ask);
        if (res.error) {                                              // ответа нет — дневной лимит не тратим, слова доразметит ночной проход
          aiCountAdd_(fk, -ask.length); aiCountAdd_(ak, -ask.length);
          st.error = res.error; aiErr_(res.error); ev('error');
        }
        else ask.forEach(function (it) {
          var a = res.byWord[it.word] || { gid: '', conf: 0, who: '', base: '' };
          answers[it.word + '|' + it.kind] = a;
          aiCachePut_(it.word, it.kind, a, res.model);
        });
      }
    }
    // решение по каждому слову
    var dec = [];
    items.forEach(function (it) {
      var a = answers[it.word + '|' + it.kind];
      if (!a) return;
      var out = !a.gid ? 'none' : (a.conf >= AI_LABEL_MIN ? 'applied' : 'hint');
      if (out === 'none') { st.none++; ev('none', it.word); return; }
      dec.push({ word: it.word, kind: it.kind, gid: a.gid, conf: a.conf, who: a.who || '', base: a.base || '', out: out, key: it.key });
    });
    if (!dec.length) return st;
    var lock = LockService.getScriptLock(), w;
    lock.waitLock(20000);                                             // запись — коротко, Gemini уже ответил
    try { w = aiApplyLocked_(dec); } finally { lock.releaseLock(); }
    st.applied = w.applied; st.hint = w.hint;
    dec.forEach(function (d) { ev(d.done || d.out, d.word); });
    if (w.questions) { try { xdRenderWizard_('группа'); } catch (e) { console.error('ИИ-разметка: окно вопросов: ' + e); } }
  } catch (e) {
    st.error = String(e && e.message || e);
    aiErr_(st.error);
  }
  return st;
}

/** Корень правила, как у ответа в мастере (xdAnswer_); начальная форма от Gemini — только если это и правда начало слова. */
function aiRuleWord_(word, base) {
  var b = xdNorm(base || '').trim();
  var src = b && b.indexOf(' ') < 0 && b.length >= 3 && b.length <= word.length && word.indexOf(b.slice(0, 3)) === 0 ? b : word;
  var stem = xdStem(src), w = stem.length >= 5 ? stem : src;
  return { word: w, match: w.length <= 4 ? 'точное' : 'начало' };
}

/**
 * Под замком: правила в «Словарь», вопросы (закрыть / догадка), переразметка только затронутых строк.
 * @return {applied, hint, questions: bool}
 */
function aiApplyLocked_(dec) {
  var out = { applied: 0, hint: 0, questions: false, rows: 0 }, now = new Date(), G = xdGroups_();
  XD_CACHE = null; xdDropRulesCache_();
  var have = {}; xdFamRules_().forEach(function (r) { if (r[0]) have[xdNorm(r[0]).trim()] = true; });
  var ds = xdSS_().getSheetByName('Словарь'), add = [], log = [], ruleWords = [];
  var gname = function (gid) { var g = G.byId[gid]; return g ? (g.names[CONFIG.TABLE_LANG] || g.names.ru) : ''; };
  dec.forEach(function (d) {
    if (d.out !== 'applied') return;
    var rw = aiRuleWord_(d.word, d.base);
    if (have[rw.word] || have[d.word] || !gname(d.gid)) { d.done = 'skip'; return; }   // семья уже знает слово — её правило главнее
    have[rw.word] = true;
    add.push([rw.word, rw.match, gname(d.gid), xdPublicWho_(d.who) === '@автор' ? '' : xdPublicWho_(d.who), '', '', '',
      AI_LABEL_AUTHOR, 'испытательное', now, 0, 0, '']);
    log.push([now, 'Новое правило словаря', '', AI_LABEL_AUTHOR, '', '', '', rw.word + ' → ' + gname(d.gid),
      'испытательное, уверенность ' + Math.round(d.conf * 100) + '%', '', '']);
    ruleWords.push(rw.word); d.rule = rw.word; out.applied++;
  });
  if (add.length) {
    ds.getRange(ds.getLastRow() + 1, 1, add.length, XD_DICT_HEADERS.length).setValues(add);
    XD_CACHE = null; xdDropRulesCache_();
  }
  // вопросы: по выученному слову — закрыть, по неуверенному — подсказка в «Догадку»
  var qs = xdQuestions_().filter(function (q) { return q.status === 'открыт' || q.status === 'отложен'; });
  dec.forEach(function (d) {
    var st = xdStem(d.word);
    qs.forEach(function (q) {
      if (q.word !== d.word && q.stem !== st) return;
      if (d.out === 'applied' && d.done !== 'skip') {
        xdSetQ_(q, { status: 'закрыт', answer: gname(d.gid), by: 'Gemini', when: now }); q.status = 'закрыт'; out.questions = true;
      } else if (d.out === 'hint' && q.guess !== d.gid) {
        xdSetQ_(q, { guess: d.gid }); q.guess = d.gid; out.questions = true;
      }
    });
    if (d.out === 'hint') out.hint++;
  });
  // переразметка: только строки «Не размечено» / запасное «Смешанное», где есть выученное слово (или строки этого сообщения)
  if (ruleWords.length) {
    var keys = {}; dec.forEach(function (d) { if (d.key) keys[d.key] = true; });
    var sh = txSheet_(), changedLog = [];
    readStored_(sh).forEach(function (r) {
      if ((r.gid !== XD_UNLABELED && r.gid !== XD_MIXED) || r.src === 'ручная правка' || r.type === 'Сверка') return;
      var toks = xdTokens(xdNorm(r.category || r.original || ''));
      var hit = keys[r.key] || toks.some(function (t) { return ruleWords.some(function (w) { return t.indexOf(w) === 0; }); });
      if (!hit) return;
      var oldGid = r.gid, oldName = r.group;
      xdLabelRow_(r);
      if (r.gid === oldGid) return;
      sh.getRange(r.row, COL.group + 1, 1, 8).setValues([[r.group || '', r.who || '', r.where || '', r.src || '', r.rule || '', r.inTotal || '', r.gid || '', r.object || '']]);
      sh.getRange(r.row, COL.flag + 1).setValue(r.flag || '');
      out.rows++;
      changedLog.push([now, 'Переразметка', r.msgId, AI_LABEL_AUTHOR, r.date, r.type, r.amount, r.category, 'группа была: ' + oldName + ' → ' + r.group, r.original, r.key]);
    });
    log = log.concat(changedLog);
  }
  writeLog_(log);
  return out;
}

// ---------------------------------------------------------------- запрос к Gemini

var AI_LABEL_SCHEMA = { type: 'OBJECT', properties: { items: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
  word: { type: 'STRING' }, gid: { type: 'STRING' }, confidence: { type: 'NUMBER' }, base: { type: 'STRING' }, who: { type: 'STRING' } },
  required: ['word', 'gid', 'confidence'] } } }, required: ['items'] };

/** Текст запроса: группы (номер, названия, вид) и слова с текстом записи. Без имён авторов и чатов. */
function aiPrompt_(items) {
  var groups = xdGroups_().list.filter(function (g) { return g.kind === 'трата' || g.kind === 'приход'; })
    .map(function (g) { return g.gid + ' | ' + g.names.ru + ' | ' + g.names.uz + ' | ' + g.names.en + ' | ' + g.kind; });
  return [
    'Бот семейного учёта расходов в Узбекистане (валюта — сум). Люди пишут по-русски, по-узбекски (латиницей и кириллицей, ' +
    'апостроф по-разному: oʻ, o\', o`) и по-английски, часто смешивают языки. Словарь бота не знает слов ниже. ' +
    'Для каждого слова выбери группу из списка — по смыслу слова в тексте записи. Группа должна быть того же вида, что и запись (трата / приход).',
    '',
    'Группы (номер | рус | узб | англ | вид):',
    groups.join('\n'),
    '',
    'Правила ответа:',
    '• gid — номер группы из списка; если слово не говорит, на что ушли или откуда пришли деньги (глагол, предлог, частица, имя человека, ' +
    'число, «купил», «oldim», «uchun», опечатка без смысла) — gid пустой и confidence 0;',
    '• confidence — от 0 до 1, насколько ты уверен, что ЭТО СЛОВО само по себе всегда относится к этой группе; сомневаешься — меньше 0.8;',
    '• base — слово без окончаний (падеж, -ga/-dan/-lar/-ni/-ning), тем же алфавитом: «kartoshkaga» → «kartoshka», «лепёшки» → «лепёшка»;',
    '• who — только если слово означает родственника-получателя: Мама, Папа, Брат, Сестра, Бабушка, Дедушка, Сын, Дочь, Ребёнок, Муж, Жена, Родные; иначе пусто.',
    '',
    'Слова (JSON по строке):',
    items.map(function (it) { return JSON.stringify({ word: it.word, text: it.text, kind: it.kind }); }).join('\n')
  ].join('\n');
}

/** Модель разметки (своя, не голосовая: 3.1-flash-lite перегружен); '' — как у голоса. Не ответила — цепочка запасных voiceGemini_. */
var AI_LABEL_MODEL = 'gemini-2.5-flash';

/** Один запрос на все слова. @return {byWord: {word: {gid, conf, who, base}}, model} или {error} */
function aiAsk_(items) {
  var sp = PropertiesService.getScriptProperties(), key = sp.getProperty('GEMINI_KEY');
  var model = AI_LABEL_MODEL || sp.getProperty('GEMINI_MODEL') || (typeof VOICE_MODEL !== 'undefined' ? VOICE_MODEL : '');
  if (!key || !model) return { error: 'нет GEMINI_KEY или модели' };
  var res;
  try { res = voiceGemini_(key, model, [{ text: aiPrompt_(items) }], 120 + 60 * items.length, null, AI_LABEL_SCHEMA); }
  catch (e) { return { error: 'Gemini: ' + (e && e.message || e) }; }
  if (!res || res.error) return { error: res ? res.error : 'Gemini: пустой ответ' };
  var js = null;
  try { js = JSON.parse(res.text); } catch (e) {}
  if (!js || !Array.isArray(js.items)) return { error: 'Gemini: ответ не JSON: ' + String(res.text).slice(0, 120) };
  var G = xdGroups_().byId, kindOf = {}, byWord = {};
  items.forEach(function (it) { kindOf[it.word] = it.kind; });
  js.items.forEach(function (x) {
    var w = xdNorm(x && x.word).trim(), g = G[String(x && x.gid || '').trim().toUpperCase()];
    if (!w || !kindOf[w]) return;
    var ok = g && g.kind === kindOf[w];                                   // группа не того вида или выдуманная — ответа нет
    var conf = Math.max(0, Math.min(1, Number(x.confidence) || 0));
    byWord[w] = { gid: ok ? g.gid : '', conf: ok ? conf : 0, who: String(x.who || ''), base: String(x.base || '') };
  });
  return { byWord: byWord, model: res.model || model };
}

// ---------------------------------------------------------------- общий кэш ответов

function aiCacheKey_(word, kind) { return 'AIW_' + (kind === 'приход' ? 'i_' : '') + word; }

/** Ответ по слову: кэш (6 ч) → лист «Ответы ИИ» NZ_ADMIN (весь лист в кэше на 30 мин). null — спрашивать Gemini. */
function aiCacheGet_(word, kind) {
  var c = CacheService.getScriptCache(), v = c.get(aiCacheKey_(word, kind));
  if (v) { try { return JSON.parse(v); } catch (e) {} }
  if (!tMulti_()) return null;
  var map = aiSheetMap_(), a = map[(kind === 'приход' ? 'i_' : '') + word];
  if (a) c.put(aiCacheKey_(word, kind), JSON.stringify(a), 21600);
  return a || null;
}

function aiSheetMap_() {
  var c = CacheService.getScriptCache(), raw = c.get('AIW_MAP');
  if (raw) { try { return JSON.parse(raw); } catch (e) {} }
  var map = {}, sh = tAdminSS_().getSheetByName(AI_LABEL_SHEET);
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, AI_LABEL_HEADERS.length).getValues().forEach(function (r) {
    if (!r[0] || !r[1]) return;
    var g = xdGroups_().byName[xdKey_(r[1])];
    if (!g) return;
    map[(g.kind === 'приход' ? 'i_' : '') + xdNorm(r[0]).trim()] = { gid: g.gid, conf: Number(r[2]) || 0, who: String(r[3] || ''), base: String(r[4] || '') };
  });
  try { c.put('AIW_MAP', JSON.stringify(map), 1800); } catch (e) {}
  return map;
}

/** Запомнить ответ: кэш всем; ответ с группой — ещё и строкой в NZ_ADMIN (админ видит и может поправить). */
function aiCachePut_(word, kind, a, model) {
  try { CacheService.getScriptCache().put(aiCacheKey_(word, kind), JSON.stringify(a), 21600); } catch (e) {}
  if (!a.gid || !tMulti_()) return;
  try {
    tAdminSheet_(AI_LABEL_SHEET, AI_LABEL_HEADERS).appendRow([word, xdGroupName_(a.gid, 'ru'), a.conf, a.who || '', a.base || '', model || '', new Date()]);
    CacheService.getScriptCache().remove('AIW_MAP');
  } catch (e) { console.error('ИИ-разметка: лист ответов: ' + e); }
}

/** Сбой: в журнал и в /status, руководителю — не чаще раза в час. Обычный мастер вопросов работает как раньше. */
function aiErr_(t) {
  console.error('ИИ-разметка: ' + t);
  try { P_().setProperty('LAST_ERROR', Utilities.formatDate(new Date(), CONFIG.TZ, 'dd.MM HH:mm') + ' ИИ-разметка: ' + String(t).slice(0, 280)); } catch (e) {}
  if (/HTTP (429|500|503|504)\b/.test(t)) return;   // временная перегрузка Gemini (уже был повтор) — только журнал и /status
  var c = CacheService.getScriptCache();
  if (c.get('AI_ERR')) return;
  c.put('AI_ERR', '1', 3600);
  try { send_(String(CONFIG.ADMIN_ID), '⚠️ <b>ИИ-разметка</b> (' + esc_(XK_CTX ? XK_CTX.label : '?') + '): ' + esc_(String(t).slice(0, 300))); } catch (e) {}
}

/** Запуск вручную (редактор): спросить Gemini о нескольких словах, без лимитов и без записи. Результат и время — в журнал. */
function aiLabelDiag() {
  if (!ownerOnly_('aiLabelDiag')) return;
  var words = [['kartoshkaga', 'kartoshkaga', 'трата'], ['шаурма', 'шаурма', 'трата'], ['oldim', 'non oldim', 'трата'],
    ['репетитор', 'репетитор английского', 'трата'], ['qarz', 'qarz qaytardi', 'приход']];
  var items = words.map(function (w) { return { word: xdNorm(w[0]).trim(), text: w[1], kind: w[2] }; });
  var t0 = Date.now(), res = aiAsk_(items);
  console.log('aiLabelDiag: включено ' + aiLabelOn_() + ', ' + (Date.now() - t0) + ' мс, модель ' + (res.model || '?'));
  if (res.error) { console.log('ошибка: ' + res.error); return res; }
  items.forEach(function (it) {
    var a = res.byWord[it.word] || {};
    console.log(it.word + ' → ' + (a.gid ? a.gid + ' ' + xdGroupName_(a.gid, 'ru') : '—') + ', уверенность ' + (a.conf || 0) +
      (a.base ? ', форма ' + a.base : '') + (a.who ? ', для кого ' + a.who : '') + ' → ' + (!a.gid ? 'нет' : a.conf >= AI_LABEL_MIN ? 'правило' : 'догадка'));
  });
  return res;
}

// ================================================================ вся история и месяц: разовый проход и ночная доразметка
// Общая часть: собрать незнакомые слова строк «Не размечено» (и запасного «Смешанного») → кэш → Gemini пачками
// по AI_BATCH слов (вне замка) → запись под коротким замком тем же aiApplyLocked_, что и для живых сообщений.

var AI_BATCH = 25;                        // слов в одном запросе к Gemini
var AI_BACKFILL_MAX_WORDS = 5000;         // разовый проход: всего слов в Gemini (свои лимиты, не дневные)
var AI_BACKFILL_MS = 270000;              // 4,5 мин на запуск, дальше — продолжение разовым триггером
var AI_MONTH_MAX_WORDS = 100;             // ночью: слов на семью
var AI_MONTH_FAMILY_MS = 30000;           // ночью: время на семью
var AI_MONTH_NIGHT_MS = 120000;           // ночью: время на все семьи
var AI_NIGHT_T0_ = 0;

/**
 * Незнакомые слова строк семьи. Считаются заново по текущему словарю (выученное семьёй уже «знакомо»).
 * @param month 'yyyyMM' — только этот месяц; пусто — вся история
 * @return {rows: строк без группы, words: [{word, kind, text, n}]} — слова по убыванию числа строк
 */
function aiCollect_(month) {
  XD_CACHE = null;
  var comp = xdComp_(), by = {}, rows = 0;
  readStored_(txSheet_()).forEach(function (r) {
    if ((r.gid !== XD_UNLABELED && r.gid !== XD_MIXED) || r.src === 'ручная правка' || r.type === 'Сверка') return;
    if (month && !(r.date instanceof Date && Utilities.formatDate(r.date, CONFIG.TZ, 'yyyyMM') === month)) return;
    var kind = r.type === 'Доход' ? 'приход' : 'трата', c = xdClassify(r.category || r.original || '', kind, r.author, comp);
    if (!c.unknown.length || (c.gid !== XD_UNLABELED && c.gid !== XD_MIXED)) return;
    rows++;
    c.unknown.forEach(function (w) {
      var k = w + '|' + kind;
      if (!by[k]) by[k] = { word: w, kind: kind, text: String(r.category || '').slice(0, 80), n: 0 };
      by[k].n++;
    });
  });
  var words = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.n - a.n; });
  return { rows: rows, words: words };
}

/**
 * Ответы на слова: кэш, потом Gemini пачками. Останавливается по времени (deadline) или лимиту слов (room).
 * @param o {preview, deadline, room} — preview: ничего не записывать (кэш только читается)
 * @return {answers: {word|kind: {gid, conf, who, base}}, asked, cached, errors, stopped: '' | 'time' | 'cap' | 'busy'}
 */
function aiResolve_(words, o) {
  var st = { answers: {}, asked: 0, cached: 0, errors: 0, stopped: '' }, ask = [];
  words.forEach(function (it) {
    var c = aiCacheGet_(it.word, it.kind);
    if (c) { st.answers[it.word + '|' + it.kind] = c; st.cached++; } else ask.push(it);
  });
  for (var i = 0; i < ask.length; i += AI_BATCH) {
    if (o.deadline && Date.now() > o.deadline) { st.stopped = 'time'; break; }
    if (o.room !== undefined && st.asked >= o.room) { st.stopped = 'cap'; break; }
    var batch = ask.slice(i, i + Math.min(AI_BATCH, o.room !== undefined ? o.room - st.asked : AI_BATCH));
    var res = aiAsk_(batch);
    st.asked += batch.length;
    if (res.error && /HTTP (429|500|503|504)\b/.test(res.error)) {   // Gemini перегружен: слова не в кэше, спросим в следующий проход; руководителю не пишем
      st.errors++; st.stopped = 'busy'; console.error('ИИ-разметка: ' + res.error); break;
    }
    if (res.error) { st.errors++; if (o.preview) console.error('ИИ-разметка: ' + res.error); else aiErr_(res.error); continue; }   // пачка не удалась — остальные пробуем дальше
    batch.forEach(function (it) {
      var a = res.byWord[it.word] || { gid: '', conf: 0, who: '', base: '' };
      st.answers[it.word + '|' + it.kind] = a;
      if (!o.preview) aiCachePut_(it.word, it.kind, a, res.model);
    });
  }
  return st;
}

/** Ответы → решения для aiApplyLocked_ (уверенно — правило, иначе — догадка; без группы — ничего). */
function aiDecide_(words, answers) {
  var dec = [];
  words.forEach(function (it) {
    var a = answers[it.word + '|' + it.kind];
    if (!a || !a.gid) return;
    dec.push({ word: it.word, kind: it.kind, gid: a.gid, conf: a.conf, who: a.who || '', base: a.base || '', out: a.conf >= AI_LABEL_MIN ? 'applied' : 'hint', n: it.n });
  });
  return dec;
}

/** Записать решения семьи под коротким замком. */
function aiApplyFamily_(dec) {
  if (!dec.length) return { applied: 0, hint: 0, rows: 0, questions: false };
  var lock = LockService.getScriptLock(), w;
  lock.waitLock(30000);
  try { w = aiApplyLocked_(dec); } finally { lock.releaseLock(); }
  // в разовом проходе окно вопросов не трогаем: без сообщений в чатах семей, обновится при следующем обычном вопросе
  if (w.questions && !AI_QUIET_) { try { xdRenderWizard_('группа'); } catch (e) { console.error('ИИ-разметка: окно вопросов: ' + e); } }
  return w;
}

var AI_QUIET_ = false;                     // true на время aiBackfill_: без сообщений в чатах семей

// ---------------------------------------------------------------- разовый проход по всей истории

/** Запуск вручную (редактор): что сделал бы разовый проход. НИЧЕГО не записывает. Итог — в журнал выполнения. */
function aiBackfillPreview() { if (!ownerOnly_('aiBackfillPreview')) return; return aiBackfill_(true); }

/** Запуск вручную (редактор): разовая разметка всей истории всех семей. Продолжается сам (разовый триггер), повторный запуск безопасен. */
function aiBackfill() {
  if (!ownerOnly_('aiBackfill')) return;
  PropertiesService.getScriptProperties().deleteProperty('AI_BF');      // новый проход — с первой семьи
  return aiBackfill_(false);
}

/** Продолжение по разовому триггеру. Работает, только если проход начат владельцем (есть курсор AI_BF). */
function aiBackfillContinue() {
  aiBackfillTrigger_(false);
  if (!PropertiesService.getScriptProperties().getProperty('AI_BF')) return;
  return aiBackfill_(false);
}

/**
 * Разовый проход без редактора: tickHourly вызывает раз в час, проход ставится один раз на метку AI_BF_ONCE_TAG.
 * Чтобы прогнать ещё раз — сменить метку и выкатить.
 */
var AI_BF_ONCE_TAG = '2026-11-21';
function aiBackfillOnce_() { return aiBackfillStart_(AI_BF_ONCE_TAG); }

/** Поставить разовый проход по метке (повтор с той же меткой — ничего не делает). */
function aiBackfillStart_(tag) {
  var sp = PropertiesService.getScriptProperties();
  if (sp.getProperty('AI_BF_ONCE') === tag) return false;
  sp.setProperty('AI_BF_ONCE', tag);
  return aiBackfillKick_(tag);
}

/** Запустить проход по всем семьям сейчас (итог месяца, MonthEnd.gs). Уже идёт — не трогаем. */
function aiBackfillKick_(tag) {
  var sp = PropertiesService.getScriptProperties();
  if (sp.getProperty('AI_BF')) return false;
  sp.setProperty('AI_BF', JSON.stringify({ i: 0, at: -1, fams: 0, rows: 0, words: 0, asked: 0, cached: 0, applied: 0, hint: 0, moved: 0, errors: 0 }));
  aiBackfillTrigger_(true);                                            // aiBackfillContinue через минуту, дальше продолжается сам
  console.log('aiBackfillOnce: проход ' + tag + ' поставлен');
  return true;
}

function aiBackfillTrigger_(on, ms) {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'aiBackfillContinue') ScriptApp.deleteTrigger(t); });
  if (on) ScriptApp.newTrigger('aiBackfillContinue').timeBased().after(ms || 60000).create();
}

function aiBackfill_(preview) {
  var sp = PropertiesService.getScriptProperties(), t0 = Date.now(), deadline = t0 + AI_BACKFILL_MS, log = [];
  // AI_LABEL_OFF здесь не мешает: разовый проход запускает владелец вручную — так историю можно разметить до включения живой разметки
  if (!AI_LABEL_ON || !sp.getProperty('GEMINI_KEY')) {
    console.log('ИИ-разметка выключена (AI_LABEL_ON = false / нет GEMINI_KEY) — проход не запускаю');
    sp.deleteProperty('AI_BF'); aiBackfillTrigger_(false); return null;
  }
  AI_QUIET_ = true;
  var st = { i: 0, at: -1, fams: 0, rows: 0, words: 0, asked: 0, cached: 0, applied: 0, hint: 0, moved: 0, errors: 0 };
  if (!preview) { try { st = JSON.parse(sp.getProperty('AI_BF') || '') || st; } catch (e) {} }
  var fams = tMulti_() ? tFamilies_().filter(function (f) { return f.status !== 'отключена'; }) : [null];
  for (; st.i < fams.length; st.i++) {
    var fam = fams[st.i], label = fam ? fam.label : 'семья';
    try {
      if (fam) tEnter_(fam);
      var col = aiCollect_('');
      if (st.at !== st.i) { st.rows += col.rows; st.words += col.words.length; st.at = st.i; }   // считаем при первом заходе в семью, не при продолжении
      var room = AI_BACKFILL_MAX_WORDS - st.asked;
      var res = aiResolve_(col.words, { preview: preview, deadline: deadline, room: Math.max(room, 0) });
      st.asked += res.asked; st.cached += res.cached; st.errors += res.errors;
      var dec = aiDecide_(col.words, res.answers);
      if (preview) {
        log.push(label + ': строк без группы ' + col.rows + ', слов ' + col.words.length + ', спросил ' + res.asked + ', из кэша ' + res.cached);
        dec.forEach(function (d) {
          log.push('  ' + d.word + ' → ' + d.gid + ' ' + xdGroupName_(d.gid, 'ru') + ', ' + Math.round(d.conf * 100) + '%' + (d.base ? ', форма ' + d.base : '') +
            (d.who ? ', для кого ' + d.who : '') + (d.out === 'applied' ? ' — правило, строк ' + d.n : ' — только догадка'));
        });
        col.words.forEach(function (it) {                                   // слова без группы: Gemini не знает или не спрашивали (лимит/время)
          var a = res.answers[it.word + '|' + it.kind];
          if (a && a.gid) return;
          log.push('  ' + it.word + (it.kind === 'приход' ? ' (приход)' : '') + ' ×' + it.n + ' «' + it.text + '» — ' + (a ? 'Gemini без группы' : 'не спрашивал'));
        });
      } else if (!res.stopped || dec.length) {
        var w = aiApplyFamily_(dec);
        st.applied += w.applied; st.hint += w.hint; st.moved += w.rows;
      }
      if (res.stopped) {                                                   // время или лимит: продолжим эту же семью позже
        if (preview || res.stopped === 'cap') { log.push('остановлено: ' + (res.stopped === 'cap' ? 'лимит ' + AI_BACKFILL_MAX_WORDS + ' слов' : 'время')); break; }
        var busy = res.stopped === 'busy';                                 // Gemini перегружен — пауза подольше
        sp.setProperty('AI_BF', JSON.stringify(st)); aiBackfillTrigger_(true, busy ? 600000 : 60000);
        console.log('aiBackfill: ' + (busy ? 'Gemini перегружен' : 'время вышло') + ' на «' + label + '» — продолжу через ' + (busy ? '10 минут' : 'минуту'));
        XK_CTX = null; return st;
      }
      st.fams++;
    } catch (e) { st.errors++; console.error('aiBackfill ' + label + ': ' + e); }
    if (!preview) sp.setProperty('AI_BF', JSON.stringify({ i: st.i + 1, at: st.at, fams: st.fams, rows: st.rows, words: st.words, asked: st.asked,
      cached: st.cached, applied: st.applied, hint: st.hint, moved: st.moved, errors: st.errors }));
    if (Date.now() > deadline && st.i + 1 < fams.length && !preview) {
      st.i++; aiBackfillTrigger_(true); XK_CTX = null; return st;
    }
  }
  XK_CTX = null;
  var sum = (preview ? '🔎 Проверка ИИ-разметки (ничего не записано)' : '🏷 ИИ-разметка истории: готово') + '\nсемей: ' + st.fams + ', строк без группы: ' + st.rows +
    ', слов: ' + st.words + '\nспросил Gemini: ' + st.asked + ', из кэша: ' + st.cached +
    (preview ? '' : '\nправил: ' + st.applied + ', строк переразмечено: ' + st.moved + ', догадок: ' + st.hint) + '\nошибок: ' + st.errors;
  console.log(sum + (log.length ? '\n' + log.join('\n') : ''));
  if (!preview) {
    sp.deleteProperty('AI_BF'); aiBackfillTrigger_(false);
    try { send_(String(CONFIG.ADMIN_ID), sum); } catch (e) {}
  }
  return st;
}

// ---------------------------------------------------------------- ночью: траты текущего месяца

/**
 * Из ночных задач семьи (scheduleReportOne_): траты этого месяца без группы — через Gemini, чтобы в «Месяце» их было меньше.
 * Ограничено: AI_MONTH_MAX_WORDS слов и AI_MONTH_FAMILY_MS на семью, AI_MONTH_NIGHT_MS на всю ночь, общий дневной лимит.
 * В /month (внутри очереди) Gemini не зовём никогда — там показывается то, что уже размечено. Сбой — просто дальше.
 */
function aiMonthLabel_() {
  if (!aiLabelOn_()) return null;
  if (!AI_NIGHT_T0_) AI_NIGHT_T0_ = Date.now();
  var left = AI_MONTH_NIGHT_MS - (Date.now() - AI_NIGHT_T0_);
  if (left <= 0) return null;
  try {
    var col = aiCollect_(Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyyMM'));
    if (!col.words.length) return { rows: 0 };
    var ak = 'AIN_' + aiDay_() + '_ALL', room = Math.min(AI_MONTH_MAX_WORDS, AI_LABEL_DAY_ALL - aiCount_(ak));
    var res = aiResolve_(col.words.slice(0, AI_MONTH_MAX_WORDS), { deadline: Date.now() + Math.min(AI_MONTH_FAMILY_MS, left), room: Math.max(room, 0) });
    if (res.asked) aiCountAdd_(ak, res.asked);
    var w = aiApplyFamily_(aiDecide_(col.words, res.answers));
    console.log('ИИ-разметка месяца: слов ' + col.words.length + ', спросил ' + res.asked + ', из кэша ' + res.cached + ', правил ' + w.applied + ', строк ' + w.rows);
    return { rows: col.rows, asked: res.asked, cached: res.cached, applied: w.applied, moved: w.rows, hint: w.hint };
  } catch (e) { console.error('ИИ-разметка месяца: ' + e); return null; }
}
