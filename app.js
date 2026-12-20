'use strict';
// Profondo: interfaccia. La logica pura è in core.js.
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const hashStr = s => { let h = 5381; for (const c of s) h = (h * 33 ^ c.codePointAt(0)) >>> 0; return h.toString(36); };
const KEY = 'profondo';
const HUES = [330, 200, 150, 28, 265, 0, 180, 52];
const BETS = [['Poco', 5], ['Abbastanza', 15], ['Sicurissimo', 30]];

const PROMPT = `Fai un riassunto del testo o del libro che ti do, per la mia app di studio "Profondo". Scrivi in italiano, con frasi brevi e semplici, e usa ESATTAMENTE questo formato:

# Titolo del libro

## Titolo della sezione 1
Le idee chiave della sezione, una frase per idea.
V :: un'affermazione VERA sulla sezione :: perché è vera, in una frase
F :: un'affermazione FALSA ma credibile :: qual è la verità, in una frase

## Titolo della sezione 2
...

Regole:
- Sezioni brevi, da 80 a 200 parole: meglio tante sezioni corte che poche lunghe.
- Dopo il testo di ogni sezione scrivi 2 o 3 righe V/F, mescolando vere e false.
- Ogni affermazione falsa cambia un solo dettaglio importante (una causa, un numero, un nome, un effetto), così sembra vera a chi non ha letto.
- Le affermazioni non devono essere ovvie: si scoprono solo leggendo la sezione.
- Ogni riga V o F sta su una riga sola. Niente elenchi puntati, niente grassetto.
- Copri tutte le idee importanti; salta aneddoti secondari e ripetizioni.`;

const EXAMPLE = `# Esempio: come funziona l'attenzione

## La dopamina non è il piacere
Molti pensano che la dopamina sia la molecola del piacere. In realtà è soprattutto la molecola della ricerca e dell'attesa. Il cervello ne libera di più quando aspetta una ricompensa incerta. Per questo le notifiche e lo scroll infinito ci tengono agganciati: non sappiamo mai cosa arriverà dopo. Una ricompensa sicura, invece, dopo un po' smette di emozionarci. Il cervello si abitua e cerca qualcosa di nuovo.
V :: La dopamina sale soprattutto quando aspettiamo una ricompensa incerta :: È l'incertezza a tenere acceso il sistema della ricerca.
F :: Una ricompensa sicura ci emoziona sempre di più col passare del tempo :: Succede il contrario: il cervello si abitua e l'effetto cala.
V :: Lo scroll infinito sfrutta il fatto che non sappiamo cosa arriverà dopo :: Ogni nuovo contenuto è una piccola sorpresa possibile.

## La sorpresa aiuta a ricordare
Il cervello impara di più quando qualcosa va diversamente da come si aspettava. Questo scarto tra previsione e realtà si chiama errore di previsione. Per questo provare a indovinare prima di studiare aiuta la memoria, anche quando la risposta è sbagliata. Chi ha tentato una risposta legge con più curiosità, perché vuole sapere se aveva ragione. Gli psicologi chiamano questo fenomeno effetto pretest.
V :: Provare a indovinare prima di studiare aiuta a ricordare anche se si sbaglia :: È l'effetto pretest: il tentativo prepara la memoria.
F :: Lo scarto tra previsione e realtà si chiama effetto pretest :: Si chiama errore di previsione; l'effetto pretest è un'altra cosa.

## L'attenzione si allena
L'attenzione funziona un po' come un muscolo. Se chiedi troppo all'inizio, ti stanchi e molli. Se aumenti il carico un poco alla volta, la resistenza cresce. Gli atleti lo chiamano sovraccarico progressivo. Leggere card che si allungano piano piano segue la stessa idea: ogni giorno chiedi al cervello un piccolo sforzo in più.
V :: Aumentare lo sforzo un poco alla volta fa crescere la resistenza :: È il principio del sovraccarico progressivo.
F :: Per allenare l'attenzione conviene partire subito con testi molto lunghi :: Partire troppo forte fa stancare e mollare: meglio salire piano.

## Le pause contano
Il cervello consolida i ricordi anche quando non studi. Il sonno è il momento in cui i ricordi della giornata vengono rinforzati. Ripassare a distanza di giorni funziona meglio che ripetere tutto in una sera. Per questo l'app ti ripropone gli errori dopo uno, due, quattro e otto giorni.
V :: Il sonno aiuta a rinforzare i ricordi della giornata :: Durante il sonno il cervello consolida quello che hai imparato.
F :: Ripetere tutto in una sola sera funziona meglio che ripassare a distanza di giorni :: È il contrario: il ripasso distanziato funziona meglio.`;

// ---------- stato, salvato sul telefono ----------
const DEFAULT = {
  books: [], cur: null, pos: {}, round: null,
  wpc: 14, calibrated: false, day: '', dayStart: 14, win: { cards: 0, fast: 0, right: 0, total: 0 },
  points: 0, hist: {}, fav: [], rev: [], tts: false,
};
let S;
try { S = { ...structuredClone(DEFAULT), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; }
catch { localStorage.setItem(KEY + '-rotto-' + Date.now(), localStorage.getItem(KEY)); S = structuredClone(DEFAULT); }

let saveT = 0;
function flush() {
  clearTimeout(saveT);
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch { toast('⚠️ Memoria piena: esporta un backup ed elimina un riassunto'); }
}
const save = () => { clearTimeout(saveT); saveT = setTimeout(flush, 200); };
addEventListener('pagehide', flush);
navigator.storage?.persist?.();

function today() {
  const d = Core.dayKey();
  if (S.day !== d) { S.day = d; S.dayStart = S.wpc; }
  return d;
}
const hist = () => (S.hist[today()] ||= { wpc: S.wpc, cards: 0, pts: 0 });

const bookById = id => S.books.find(b => b.id === id);
const curBook = () => bookById(S.cur) || S.books[0] || null;
const nextBook = b => S.books[(S.books.indexOf(b) + 1) % S.books.length];
const posOf = b => ({ sec: 0, unit: 0, ...S.pos[b.id] });
const hueOf = (b, sec) => (b.hue + sec * 24) % 360;
const pools = new Map();
const poolOf = b => { if (!pools.has(b.id)) pools.set(b.id, Core.makePool(b)); return pools.get(b.id); };
const dueCount = () => S.rev.filter(r => r.due <= today()).length;

// ---------- punti e messaggi ----------
let toastT = 0;
function toast(msg, big = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (big ? ' big' : '');
  clearTimeout(toastT);
  toastT = setTimeout(() => (t.className = ''), big ? 2600 : 2000);
}
function addPoints(n) {
  if (!n) return;
  const before = Core.level(S.points).n;
  S.points = Math.max(0, S.points + n);
  hist().pts += n;
  const L = Core.level(S.points);
  if (L.n > before) toast(`⬆️ Livello ${L.n} · ${L.name}`, true);
  if (F) {
    $('#hudPts').textContent = '⚡ ' + S.points;
    const f = document.createElement('span');
    f.className = 'fly ' + (n > 0 ? 'up' : 'down');
    f.textContent = (n > 0 ? '+' : '−') + Math.abs(n);
    $('#hud').append(f);
    setTimeout(() => f.remove(), 1100);
  }
  save();
}
function adapt() {
  const before = S.wpc;
  S.wpc = Core.nextWpc(S.wpc, S.win, S.dayStart);
  if (S.win.cards >= 12) S.win = { cards: 0, fast: 0, right: 0, total: 0 };
  hist().wpc = S.wpc;
  if (S.wpc > before) toast(`📏 Le tue card si allungano: ${S.wpc} parole`);
  save();
}

// ---------- schermate ----------
function show(id, push = true) {
  if (push) history.state?.id && history.state.id !== 'home' ? history.replaceState({ id }, '') : history.pushState({ id }, '');
  if (id !== 'feed') stopFeed();
  document.querySelectorAll('.screen').forEach(s => (s.hidden = s.id !== id));
  scrollTo(0, 0);
  if (id === 'home') renderHome();
  if (id === 'stats') renderStats();
  if (id === 'favs') renderFavs();
}
addEventListener('popstate', e => show(e.state?.id || 'home', false));
document.querySelectorAll('[data-back]').forEach(b => (b.onclick = () => history.back()));

function renderHome() {
  const L = Core.level(S.points);
  $('#lvl').textContent = `Livello ${L.n} · ${L.name}`;
  $('#lvlBar').style.width = Math.min(100, (S.points - L.from) / (L.to - L.from) * 100) + '%';
  $('#lvlPts').textContent = `${S.points} punti · prossimo livello a ${L.to}`;
  $('#homeWpc').innerHTML = S.calibrated ? `📏 Oggi le tue card sono lunghe <b>${S.wpc} parole</b>` : '🧪 La prima volta c\'è un test di un minuto per capire da dove partire';
  const due = dueCount();
  $('#homeRev').textContent = due ? `🔁 ${due} ${due === 1 ? 'errore da ripassare' : 'errori da ripassare'} oggi: arrivano nel feed` : '';
  const cur = curBook();
  $('#books').innerHTML = S.books.map(b => {
    const p = posOf(b), n = b.sections.length;
    return `<div class="book${b === cur ? ' on' : ''}" style="--h:${b.hue}">
      <span class="dot" aria-hidden="true"></span>
      <div class="bt"><b>${esc(b.title)}</b><small>Sezione ${Math.min(p.sec + 1, n)} di ${n}</small></div>
      <button data-read="${b.id}">Leggi</button>
      <button data-del="${b.id}" aria-label="Elimina ${esc(b.title)}">🗑</button>
    </div>`;
  }).join('') || `<p class="empty">Ancora niente. Aggiungi un riassunto oppure prova l'esempio.</p>`;
  $('#startBtns').hidden = !S.books.length;
  $('#tryExample').hidden = S.books.some(b => b.example);
}

$('#books').onclick = e => {
  const r = e.target.closest('[data-read]'), d = e.target.closest('[data-del]');
  if (r) { S.cur = r.dataset.read; save(); startFeed('infinite'); }
  if (d) {
    const b = bookById(d.dataset.del);
    if (!confirm(`Eliminare «${b.title}»? Non si può annullare.`)) return;
    S.books = S.books.filter(x => x !== b);
    delete S.pos[b.id];
    if (S.round?.book === b.id) S.round = null;
    if (S.cur === b.id) S.cur = S.books[0]?.id || null;
    flush();
    renderHome();
  }
};
$('#startInf').onclick = () => startFeed('infinite');
$('#startMin').onclick = () => startFeed('minute');
$('#goAdd').onclick = () => show('add');
$('#goStats').onclick = () => show('stats');
$('#goFavs').onclick = () => show('favs');
$('#tryExample').onclick = () => addBook(EXAMPLE, '', true);

// ---------- aggiungere un riassunto ----------
function addBook(raw, title, example = false) {
  const p = Core.parse(raw);
  if (!p.sections.length) return toast('Non trovo testo da leggere');
  const b = {
    id: Date.now().toString(36), example,
    title: title || p.title || p.sections[0].title || 'Riassunto del ' + new Date().toLocaleDateString('it-IT'),
    hue: HUES[S.books.length % HUES.length], sections: p.sections, added: Core.dayKey(),
  };
  S.books.push(b);
  S.cur = b.id;
  flush();
  startFeed('infinite');
}
function preview() {
  const p = Core.parse($('#addText').value);
  const n = p.sections.reduce((a, s) => a + s.units.reduce((w, u) => w + Core.unitWords(u), 0), 0);
  const tf = p.sections.reduce((a, s) => a + s.tf.length, 0);
  const qa = p.sections.some(s => s.units.some(u => u.q));
  $('#addInfo').textContent = !n ? '' : `✓ ${p.sections.length} ${p.sections.length === 1 ? 'sezione' : 'sezioni'} · ${n} parole · ` +
    (tf ? `${tf} vero/falso scritti dall'AI` : qa ? 'vero/falso creati dalle tue flashcard' : 'vero/falso creati in automatico');
  $('#addTitle').placeholder = p.title || 'Titolo (facoltativo)';
}
$('#addText').addEventListener('input', preview);
$('#addFile').onchange = async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  if (!/^text\/|^$/.test(f.type) && !/\.(txt|md)$/i.test(f.name)) return alert('Per ora l\'app legge solo file di testo (.txt o .md). Da un PDF o da Word copia il testo e incollalo qui.');
  $('#addText').value = await f.text();
  if (!$('#addTitle').value) $('#addTitle').value = f.name.replace(/\.(txt|md)$/i, '');
  preview();
};
$('#addSave').onclick = () => addBook($('#addText').value, $('#addTitle').value.trim());
$('#promptText').textContent = PROMPT;
$('#copyPrompt').onclick = () => navigator.clipboard.writeText(PROMPT).then(
  () => toast('Prompt copiato ✓ Incollalo nella chat con l\'AI'),
  () => { $('#promptBox').open = true; toast('Copia il prompt a mano qui sotto'); });

// ---------- impostazioni ----------
$('#exportBtn').onclick = () => {
  flush();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(S)], { type: 'application/json' }));
  a.download = `profondo-backup-${Core.dayKey()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
$('#importFile').onchange = async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!Array.isArray(data.books)) throw new Error();
    if (!confirm(`Sostituire tutti i dati di adesso con il backup (${data.books.length} riassunti)?`)) return;
    S = { ...structuredClone(DEFAULT), ...data };
    pools.clear();
    flush();
    renderHome();
    toast('Backup caricato ✓');
  } catch { alert('Questo file non è un backup di Profondo.'); }
};
$('#recalib').onclick = () => { S.calibrated = false; save(); startFeed('infinite'); };

// ---------- feed ----------
const feedEl = $('#feedList');
let F = null; // sessione in corso

function startFeed(mode) {
  if (!curBook()) return show('add');
  today();
  show('feed');
  F = { items: [], active: null, mode, easy: mode === 'minute' ? 3 : 0, gap: 9, left: 60, t: 0, revShown: new Set() };
  F.gen = makeGen();
  feedEl.innerHTML = '';
  feedEl.classList.remove('lock');
  $('#timer').hidden = mode !== 'minute';
  $('#timer').textContent = '1:00';
  if (mode === 'minute') F.t = setInterval(tick, 1000);
  fill();
  setActive(F.items[0]);
}
function stopFeed() {
  if (!F) return;
  clearInterval(F.t);
  window.speechSynthesis?.cancel();
  F = null;
  flush();
}
function tick() {
  if (document.hidden) return;
  F.left--;
  $('#timer').textContent = '0:' + String(Math.max(0, F.left)).padStart(2, '0');
  if (F.left > 0) return;
  clearInterval(F.t);
  $('#timer').hidden = true;
  F.mode = 'infinite';
  addPoints(10);
  insertAfter(F.active, { type: 'info', blocking: true, hue: 140, html: '<h2>✅ 1 minuto fatto!</h2><p>Hai iniziato, ed era la parte più difficile. +10 punti.</p>', btns: [['Continuo', 'go'], ['Basta per ora', 'home']] });
}

const cardWpc = () => F && F.easy > 0 ? Math.max(Core.MIN_WPC, Math.round(S.wpc * .6)) : S.wpc;

function cardItem(book, at, end) {
  if (F.easy > 0) F.easy--;
  return { type: 'card', book, secIdx: at.sec, units: book.sections[at.sec].units.slice(at.unit, end), pos: { ...at }, hue: hueOf(book, at.sec) };
}

function* calibration() {
  const book = curBook();
  yield { type: 'info', blocking: true, hue: 280, html: `<h2>🧪 Test di partenza</h2><p>Leggi 5 card, una più lunga dell'altra. Dopo ognuna c'è un vero o falso veloce.</p><p>Così capisco da quanto far partire le tue card.</p>`, btns: [['Iniziamo', 'go']] };
  let at = posOf(book), passed = 0;
  for (const w of Core.CALIB) {
    const sec = book.sections[at.sec];
    if (!sec) break;
    const end = Core.takeCard(sec.units, at.unit, w);
    const card = { ...cardItem(book, at, end), calib: true };
    at = end >= sec.units.length ? { sec: at.sec + 1, unit: 0 } : { sec: at.sec, unit: end };
    yield card;
    const tf = Core.autoTF(card.units, Core.poolFor(poolOf(book), sec), 1)[0];
    const q = tf ? { type: 'quiz', kind: 'calib', tf, hue: card.hue, blocking: true }
      : { type: 'info', blocking: true, hue: card.hue, html: '<h2>👍</h2><p>Avanti con la prossima.</p>', btns: [['Avanti', 'go']] };
    yield q;
    // si arriva qui solo dopo la risposta: fill() non va oltre una domanda senza risposta
    if (card.fast || q.right === false) break;
    passed = w;
  }
  S.wpc = S.dayStart = Math.max(Core.MIN_WPC, Math.round(passed * .8)); // un po' sotto il massimo: si parte vincendo
  S.calibrated = true;
  hist().wpc = S.wpc;
  save();
  yield { type: 'info', blocking: true, hue: 140, html: `<h2>Si parte da ${S.wpc} parole per card</h2><p>Ogni giorno, se resti concentrato e rispondi bene, le card si allungano un po'. Se ti distrai, ti aspettano.</p>`, btns: [['Via!', 'go']] };
  return at; // il feed riparte dopo l'ultima card del test
}

function* makeGen() {
  const afterTest = S.calibrated ? null : yield* calibration();
  let book = curBook(), at = afterTest || posOf(book), resume = S.round, since = 0;
  while (book) {
    const sec = book.sections[at.sec];
    const saved = resume && resume.book === book.id && resume.sec === at.sec && at.unit >= resume.start && at.unit <= resume.end ? resume : null;
    if (sec && at.unit >= sec.units.length && !saved) { at = { sec: at.sec + 1, unit: 0 }; continue; }
    if (!sec) {
      const nb = nextBook(book), same = nb === book;
      yield { type: 'info', hue: book.hue, book, pos: { sec: 0, unit: 0 }, html: `<h2>🎉 Hai finito «${esc(book.title)}»</h2><p>${same ? 'Si ricomincia: stavolta le card saranno più lunghe.' : `Ora si passa a «${esc(nb.title)}».`}</p>` };
      book = nb;
      at = same ? { sec: 0, unit: 0 } : posOf(nb);
      continue;
    }
    resume = null;
    let round = saved;
    if (!round) {
      const explicit = sec.tf.length > 0;
      const end = explicit ? sec.units.length : Core.roundEnd(sec.units, at.unit, cardWpc());
      const tfs = explicit ? Core.shuffle(sec.tf).slice(0, 3) : Core.autoTF(sec.units.slice(at.unit, end), Core.poolFor(poolOf(book), sec), 2);
      round = { book: book.id, sec: at.sec, start: at.unit, end, guesses: tfs.map(t => ({ ...t, pre: null, bet: 0, post: null })) };
      if (round.guesses.length) yield { type: 'guess', round, book, blocking: true, hue: hueOf(book, at.sec), title: sec.title };
    }
    while (at.unit < round.end) {
      if (since >= 6) {
        const r = S.rev.find(x => x.due <= today() && !F.revShown.has(x.id));
        if (r) { since = 0; F.revShown.add(r.id); yield { type: 'quiz', kind: 'review', tf: r, blocking: true, hue: 200 }; }
      }
      const end = Core.takeCard(sec.units, at.unit, cardWpc(), round.end);
      yield cardItem(book, at, end);
      at = { sec: at.sec, unit: end };
      since++;
    }
    if (round.guesses.length) yield { type: 'verdict', round, book, blocking: true, hue: hueOf(book, at.sec), title: sec.title, after: { ...at } };
  }
}

// Non si genera oltre una domanda senza risposta: così il generatore conosce i risultati prima di andare avanti.
function fill() {
  if (!F) return;
  while (F.items.length - F.items.indexOf(F.active) <= 3) {
    const last = F.items[F.items.length - 1];
    if (last && last.blocking && !last.done) break;
    const r = F.gen.next();
    if (r.done) break;
    push(r.value);
  }
}
function push(it) { F.items.push(it); feedEl.append(render(it)); }
function insertAfter(ref, it) { F.items.splice(F.items.indexOf(ref) + 1, 0, it); ref.el.after(render(it)); }

function render(it) {
  const el = document.createElement('section');
  el.className = 'item ' + it.type;
  el.style.setProperty('--h', it.hue ?? 260);
  el._it = it;
  it.el = el;
  draw(it);
  return el;
}
function draw(it) {
  ({ card: drawCard, info: drawInfo, guess: drawGuess, verdict: drawVerdict, quiz: drawQuiz })[it.type](it);
}

const cardText = it => it.units.map(u => u.t || `${u.q} ${u.a}`).join(' ');
const favId = it => hashStr(cardText(it));
const isFav = it => S.fav.some(f => f.id === favId(it));

function drawCard(it) {
  it.words = it.units.reduce((n, u) => n + Core.unitWords(u), 0);
  const fs = Math.max(17, Math.min(30, 31 - it.words * .1));
  let html = '', para = [];
  const close = () => { if (para.length) html += `<p>${para.map(esc).join(' ')}</p>`; para = []; };
  for (const u of it.units) {
    if (u.q) { close(); html += `<div class="qa"><p class="q">${esc(u.q)}</p><p>${esc(u.a)}</p></div>`; }
    else { if (u.p) close(); para.push(u.t); }
  }
  close();
  const sec = it.book.sections[it.secIdx];
  it.el.innerHTML = `<div class="meta">${esc(it.book.title)}${sec.title ? ' · ' + esc(sec.title) : ''}</div>
    <div class="body" style="font-size:${fs}px">${html}</div>
    <button class="heart${isFav(it) ? ' on' : ''}" aria-label="Salva tra le preferite">♥</button>`;
}
function drawInfo(it) {
  it.el.innerHTML = `<div class="info">${it.html}</div>` +
    (it.btns ? `<div class="row">${it.btns.map(([l, a]) => `<button class="big" data-go="${a}"${it.done ? ' disabled' : ''}>${l}</button>`).join('')}</div>` : '');
}

const stmt = tf => `<div class="stmt">${tf.q ? `<p class="q">${esc(tf.q)}</p><p><small>Risposta:</small> ${esc(tf.s)}</p>` : `<p>${esc(tf.s)}</p>`}</div>`;
const VF = '<div class="row"><button class="big" data-a="v">Vero</button><button class="big" data-a="f">Falso</button></div>';
const sectionName = it => it.title ? ` «${esc(it.title)}»` : '';

function drawGuess(it) {
  const g = it.round.guesses, k = it.k ||= 0;
  if (k >= g.length) {
    it.el.innerHTML = `<div class="kicker">🔮 Indovina prima</div><h2>👇 Ora leggi</h2><p class="sub">Cerca le risposte mentre leggi${sectionName(it)}. Il verdetto arriva alla fine.</p>`;
    return;
  }
  const cur = g[k];
  it.el.innerHTML = `<div class="kicker">🔮 Indovina prima · ${k + 1} di ${g.length}</div>
    <p class="sub">${k ? 'E questa?' : `Non hai ancora letto${sectionName(it)}. Tira a indovinare e scommetti: la risposta la scopri leggendo.`}</p>
    ${stmt(cur)}
    ${it.pick == null ? VF : `<p class="sub">Hai detto <b>${it.pick ? 'Vero' : 'Falso'}</b>. Quanto sei sicuro?</p>
      <div class="row">${BETS.map(([n, p], i) => `<button data-b="${i}">${n}<small>±${p}</small></button>`).join('')}</div>`}`;
}

function drawVerdict(it) {
  const g = it.round.guesses, k = it.k ||= 0;
  if (k >= g.length) {
    const pre = g.filter(x => x.pre === x.v).length, post = g.filter(x => x.post === x.v).length;
    it.el.innerHTML = `<div class="kicker">⚖️ Il verdetto</div><h2>${it.sum >= 0 ? '+' : '−'}${Math.abs(it.sum)} punti</h2>
      <p class="sub">Prima di leggere: ${pre} su ${g.length}. Dopo aver letto: ${post} su ${g.length}.${post > pre ? ' Leggere ti è servito 💪' : ''}</p>`;
    return;
  }
  const cur = g[k], head = `<div class="kicker">⚖️ Il verdetto · ${k + 1} di ${g.length}</div>`;
  if (cur.post == null) {
    it.el.innerHTML = `${head}<p class="sub">Ora che hai letto: vero o falso?</p>${stmt(cur)}${VF}`;
    return;
  }
  const preOk = cur.pre === cur.v, postOk = cur.post === cur.v;
  it.el.innerHTML = `${head}${stmt(cur)}
    <div class="answer ${cur.v ? 'yes' : 'no'}">Era ${cur.v ? 'VERO' : 'FALSO'}</div>
    <div class="score"><span class="${preOk ? 'ok' : 'ko'}">Prima ${preOk ? '✓ +' : '✗ −'}${cur.bet}</span><span class="${postOk ? 'ok' : 'ko'}">Dopo ${postOk ? '✓ +10' : '✗'}</span></div>
    ${!preOk && postOk ? '<p class="aha">💡 L\'hai imparato leggendo!</p>' : ''}
    ${cur.why ? `<p class="why">${esc(cur.why)}</p>` : ''}
    <div class="row"><button class="big" data-next>Avanti</button></div>`;
}

const QUIZ = {
  fast: ['✋ Ehi, troppo veloce!', 'Vero o falso? Riguarda la card che hai appena passato.', 5],
  calib: ['🧪 Test di partenza', 'Vero o falso? Riguarda la card di prima.', 5],
  review: ['🔁 Ripasso', 'Questa l\'avevi sbagliata. Vero o falso?', 10],
};
function drawQuiz(it) {
  const [title, sub] = QUIZ[it.kind];
  if (it.ans == null) { it.el.innerHTML = `<div class="kicker">${title}</div><p class="sub">${sub}</p>${stmt(it.tf)}${VF}`; return; }
  const ok = it.ans === it.tf.v;
  it.el.innerHTML = `<div class="kicker">${title}</div>${stmt(it.tf)}
    <div class="answer ${it.tf.v ? 'yes' : 'no'}">${ok ? '✓ Giusto' : '✗ Sbagliato'}: era ${it.tf.v ? 'VERO' : 'FALSO'}</div>
    ${it.tf.why ? `<p class="why">${esc(it.tf.why)}</p>` : ''}
    <div class="row"><button class="big" data-next>Avanti</button></div>`;
}

function addReview(tf) {
  const id = hashStr((tf.q || '') + tf.s + tf.v);
  if (!S.rev.some(r => r.id === id)) S.rev.push({ id, q: tf.q, s: tf.s, v: tf.v, why: tf.why, box: 0, due: Core.addDays(today(), 1) });
}

// risposte e pulsanti dentro il feed
feedEl.addEventListener('click', e => {
  const el = e.target.closest('.item');
  if (!el || !F) return;
  const it = el._it, b = e.target.closest('button');
  if (!b) {
    if (it.type !== 'card') return;
    const now = Date.now(); // doppio tocco = mi piace, come su TikTok
    if (now - (it.tap || 0) < 320) isFav(it) ? heartBurst(it) : toggleFav(it);
    it.tap = now;
    return;
  }
  if (b.classList.contains('heart')) return toggleFav(it);
  const a = b.dataset.a == null ? null : b.dataset.a === 'v';

  if (b.dataset.go) {
    if (it.done) return;
    if (b.dataset.go === 'home') return history.back();
    return done(it, 200);
  }
  if (it.type === 'guess') {
    if (a != null) it.pick = a;
    if (b.dataset.b != null) {
      const cur = it.round.guesses[it.k];
      cur.pre = it.pick;
      cur.bet = BETS[+b.dataset.b][1];
      it.pick = null;
      it.k++;
      if (it.k >= it.round.guesses.length) {
        S.round = it.round;
        S.pos[it.book.id] = { sec: it.round.sec, unit: it.round.start };
        save();
        draw(it);
        return done(it, 1400);
      }
    }
  }
  if (it.type === 'verdict') {
    const cur = it.round.guesses[it.k];
    if (a != null && cur.post == null) {
      cur.post = a;
      const preOk = cur.pre === cur.v, postOk = cur.post === cur.v;
      const pts = (preOk ? cur.bet : -cur.bet) + (postOk ? 10 : 0);
      it.sum = (it.sum || 0) + pts;
      S.win.total++;
      if (postOk) S.win.right++;
      if (!preOk || !postOk) addReview(cur);
      addPoints(pts);
    }
    if (b.dataset.next != null) {
      it.k++;
      if (it.k >= it.round.guesses.length) {
        S.round = null;
        S.pos[it.book.id] = it.after;
        save();
        draw(it);
        return done(it, 1800);
      }
    }
  }
  if (it.type === 'quiz') {
    if (a != null && it.ans == null) {
      it.ans = a;
      it.right = a === it.tf.v;
      S.win.total++;
      if (it.right) { S.win.right++; addPoints(QUIZ[it.kind][2]); }
      if (it.kind === 'review') {
        const i = S.rev.findIndex(r => r.id === it.tf.id);
        const r = i < 0 ? undefined : Core.review(S.rev[i], it.right, today());
        if (r) S.rev[i] = r; else if (i >= 0) S.rev.splice(i, 1);
      } else if (!it.right && it.kind === 'fast') addReview(it.tf);
      save();
    }
    if (b.dataset.next != null) return done(it, 150);
  }
  draw(it);
});

function done(it, delay) {
  it.done = true;
  if (it.type === 'info') draw(it);
  feedEl.classList.remove('lock');
  fill();
  setTimeout(() => { if (F && F.active === it) goNext(it); }, delay);
}
function goNext(it) {
  const n = F.items[F.items.indexOf(it) + 1];
  if (n) n.el.scrollIntoView({ behavior: 'smooth' });
}

// quale elemento è sullo schermo
let scrollT = 0;
feedEl.addEventListener('scroll', () => { clearTimeout(scrollT); scrollT = setTimeout(onScrollEnd, 90); }, { passive: true });
function onScrollEnd() {
  // ogni elemento è alto esattamente uno schermo
  if (F) setActive(F.items[Math.round(feedEl.scrollTop / feedEl.clientHeight)]);
}
function setActive(it) {
  if (!it || !F || it === F.active) return;
  const prev = F.active;
  const fwd = !prev || F.items.indexOf(it) > F.items.indexOf(prev);
  const q = prev && fwd ? leave(prev) : null;
  if (q) { q.el.scrollIntoView({ behavior: 'instant' }); it = q; }
  F.active = it;
  it.t0 = performance.now();
  if (it.blocking && !it.done) feedEl.classList.add('lock'); else feedEl.classList.remove('lock');
  if (it.type === 'card') { S.cur = it.book.id; S.pos[it.book.id] = it.pos; save(); }
  if (it.type === 'info' && it.pos) { S.pos[it.book.id] = it.pos; save(); }
  const title = it.book && (it.book.sections[it.secIdx ?? it.round?.sec]?.title || it.book.title);
  if (title) $('#hudTitle').textContent = title;
  $('#hudPts').textContent = '⚡ ' + S.points;
  speak(it);
  fill();
}

// Uscendo in avanti da una card: misura il tempo; se è stata saltata troppo in fretta, inserisce una domanda.
function leave(it) {
  if (it.type !== 'card' || it.counted) return null;
  it.counted = true;
  it.fast = !S.tts && Core.tooFast(it.words, (performance.now() - it.t0) / 1000);
  S.win.cards++;
  if (it.fast) S.win.fast++;
  hist().cards++;
  if (!it.fast) addPoints(1);
  adapt();
  F.gap++;
  if (!it.fast || it.calib || F.gap < 2) return null;
  const tf = Core.autoTF(it.units, Core.poolFor(poolOf(it.book), it.book.sections[it.secIdx]), 1)[0];
  if (!tf) return null;
  F.gap = 0;
  const q = { type: 'quiz', kind: 'fast', tf, blocking: true, hue: it.hue };
  insertAfter(it, q);
  return q;
}

// il tempo con l'app in background non conta
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = performance.now(); flush(); }
  else if (F?.active?.t0) F.active.t0 += performance.now() - hiddenAt;
});

// ---------- preferite ----------
function toggleFav(it) {
  const id = favId(it), i = S.fav.findIndex(f => f.id === id);
  if (i >= 0) S.fav.splice(i, 1);
  else { S.fav.unshift({ id, html: it.el.querySelector('.body').innerHTML, book: it.book.title, sec: it.book.sections[it.secIdx].title, hue: it.hue }); heartBurst(it); }
  it.el.querySelector('.heart').classList.toggle('on', i < 0);
  save();
}
function heartBurst(it) {
  const h = document.createElement('div');
  h.className = 'burst';
  h.textContent = '♥';
  it.el.append(h);
  setTimeout(() => h.remove(), 800);
}
function renderFavs() {
  $('#favList').innerHTML = S.fav.map(f => `<article class="fav" style="--h:${f.hue}">
      <div class="meta">${esc(f.book)}${f.sec ? ' · ' + esc(f.sec) : ''}</div>${f.html}
      <button data-unfav="${f.id}" aria-label="Togli dalle preferite">Togli ♥</button></article>`).join('')
    || '<p class="empty">Nessuna card salvata. Nel feed tocca ♥ o fai doppio tocco su una card.</p>';
}
$('#favList').onclick = e => {
  const b = e.target.closest('[data-unfav]');
  if (!b) return;
  S.fav = S.fav.filter(f => f.id !== b.dataset.unfav);
  save();
  renderFavs();
};

// ---------- progressi ----------
function renderStats() {
  const days = Object.keys(S.hist).sort().slice(-30);
  const vals = days.map(d => S.hist[d].wpc);
  const first = vals[0] || S.wpc;
  const cards = Object.values(S.hist).reduce((n, h) => n + h.cards, 0);
  const L = Core.level(S.points);
  const growth = Math.round((S.wpc / first - 1) * 100);
  $('#tiles').innerHTML = `
    <div><b>${S.wpc}</b><small>parole per card oggi</small></div>
    <div><b>${growth >= 0 ? '+' : ''}${growth}%</b><small>dal primo giorno (${first} parole)</small></div>
    <div><b>≈ ${Math.max(1, Math.round(S.wpc / 4))} s</b><small>di lettura concentrata per card</small></div>
    <div><b>${cards}</b><small>card lette</small></div>
    <div><b>${L.n}</b><small>livello · ${esc(L.name)}</small></div>
    <div><b>${dueCount()}</b><small>errori da ripassare oggi</small></div>`;
  const box = $('#chart');
  if (vals.length < 2) { box.innerHTML = '<p class="empty">Il grafico compare dal secondo giorno di lettura.</p>'; return; }
  const W = 320, H = 170, P = 28, lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
  const x = i => P + i * (W - 2 * P) / (vals.length - 1), y = v => H - P - (v - lo) / span * (H - 2 * P);
  const pts = vals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const dm = d => d.slice(8) + '/' + d.slice(5, 7);
  box.innerHTML = `<h2>Parole per card, giorno per giorno</h2><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Parole per card: da ${first} il ${dm(days[0])} a ${vals.at(-1)} il ${dm(days.at(-1))}">
    <polygon points="${x(0)},${H - P} ${pts} ${x(vals.length - 1)},${H - P}" fill="hsl(330 90% 60% / .15)"/>
    <polyline points="${pts}" fill="none" stroke="hsl(330 90% 65%)" stroke-width="2.5" stroke-linejoin="round"/>
    <circle cx="${x(vals.length - 1)}" cy="${y(vals.at(-1))}" r="4.5" fill="hsl(330 90% 65%)"/>
    <text x="${x(vals.length - 1)}" y="${y(vals.at(-1)) - 10}" text-anchor="end" class="lab">${vals.at(-1)} parole</text>
    <text x="${P}" y="${H - 8}" class="ax">${dm(days[0])}</text>
    <text x="${W - P}" y="${H - 8}" text-anchor="end" class="ax">${dm(days.at(-1))}</text>
  </svg>`;
}

// ---------- lettura ad alta voce ----------
$('#hudTts').onclick = () => {
  S.tts = !S.tts;
  save();
  $('#hudTts').setAttribute('aria-pressed', S.tts);
  toast(S.tts ? '🔊 Lettura ad alta voce: le card scorrono da sole' : '🔇 Lettura ad alta voce spenta');
  if (S.tts) speak(F?.active); else window.speechSynthesis?.cancel();
};
function speak(it) {
  if (!window.speechSynthesis) return;
  speechSynthesis.cancel();
  if (!S.tts || !it) return;
  const text = it.type === 'card' ? cardText(it) : it.el.querySelector('.stmt')?.textContent;
  if (!text) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'it-IT';
  const v = speechSynthesis.getVoices().find(v => v.lang?.toLowerCase().startsWith('it'));
  if (v) u.voice = v;
  if (it.type === 'card') u.onend = () => setTimeout(() => { if (F?.active === it && S.tts) goNext(it); }, 500);
  speechSynthesis.speak(u);
}

$('#hudClose').onclick = () => history.back();
$('#hudTts').setAttribute('aria-pressed', S.tts);

// ---------- avvio ----------
today();
history.replaceState({ id: 'home' }, '');
show('home', false);
// in locale niente cache offline, così ogni modifica si vede subito
if ('serviceWorker' in navigator && !['localhost', '127.0.0.1'].includes(location.hostname)) navigator.serviceWorker.register('sw.js');
