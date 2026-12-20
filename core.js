// Profondo: logica pura, senza pagina. La usano app.js (nel browser) e test.js (con node).
(function (root) {
  'use strict';

  const MIN_WPC = 10, MAX_WPC = 300;
  const CALIB = [12, 20, 32, 50, 80];   // lunghezze delle card del test di partenza
  const BOX_DAYS = [1, 2, 4, 8, 16];    // ripasso errori: giorni di attesa per ogni "scatola"
  const LEVELS = ['Distratto', 'Curioso', 'Esploratore', 'Lettore', 'Concentrato', 'Immerso', 'Profondo', 'Abissale', 'Monaco', 'Maestro'];
  const STOP = new Set('soprattutto attraverso nonostante qualcosa qualcuno ciascuno altrimenti comunque inoltre infatti esempio durante secondo perfino davvero insieme proprio piuttosto soltanto'.split(' '));

  const words = s => (String(s).match(/\S+/g) || []).length;
  const unitWords = u => u.t ? words(u.t) : words(u.q) + words(u.a);
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const pick = (arr, rnd) => arr[Math.floor(rnd() * arr.length)];
  function shuffle(arr, rnd = Math.random) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const clean = s => s.replace(/\*\*|__|`/g, '').trim();

  // Divide un paragrafo in frasi. I pezzi di meno di 3 parole ("Ad es.") si attaccano alla frase dopo.
  function sentences(p) {
    const out = [];
    let carry = '';
    for (const s of p.split(/(?<=[.!?…][»"”')\]]*)\s+(?=[\p{Lu}0-9«"“(])/u)) {
      const t = (carry + ' ' + s).trim();
      if (words(t) < 3) { carry = t; continue; }
      out.push(t);
      carry = '';
    }
    if (carry && out.length) out[out.length - 1] += ' ' + carry;
    else if (carry) out.push(carry);
    return out;
  }

  // Formato: "# libro", "## sezione", "V :: frase :: perché", "F :: frase :: perché",
  // "Domanda :: Risposta" (file della skill /libro), e testo libero.
  function parse(raw) {
    let title = '', cur = null;
    const sections = [];
    const open = t => { cur = { title: t, units: [], tf: [] }; sections.push(cur); return cur; };
    const here = () => cur || open('');
    for (let line of String(raw).replace(/\r/g, '').split('\n')) {
      line = line.trim().replace(/^(?:[-*•▪◦]|\d+[.)])\s+/, '');
      if (!line || line.startsWith('%%')) continue;
      let m;
      if ((m = line.match(/^#\s+(.+)/)) && !title && !sections.length) title = clean(m[1]);
      else if ((m = line.match(/^#{1,6}\s+(.+)/) || line.match(/^\*\*([^*]{2,90})\*\*:?$/))) open(clean(m[1]));
      else if ((m = line.match(/^([VF])\s*::\s*(.+?)(?:\s*::\s*(.+))?$/i))) here().tf.push({ s: clean(m[2]), v: m[1].toUpperCase() === 'V', why: m[3] ? clean(m[3]) : '' });
      else if ((m = line.match(/^(.+?)\s*::\s*(.+)$/))) here().units.push({ q: clean(m[1]), a: clean(m[2]), p: 1 });
      else sentences(clean(line)).forEach((t, i) => here().units.push(i ? { t } : { t, p: 1 }));
    }
    return { title, sections: sections.filter(s => s.units.length) };
  }

  // Parole che si possono scambiare per creare un'affermazione falsa.
  function keywords(s) {
    const out = [];
    for (const m of s.matchAll(/\d+(?:[.,]\d+)?%?/g)) out.push({ w: m[0], kind: 'num', i: m.index });
    for (const m of s.matchAll(/(?<!\p{L})\p{Lu}\p{Ll}{2,}(?!\p{L})/gu)) {
      const before = s.slice(0, m.index).trim();
      if (before && !/[.!?:«"“]$/.test(before)) out.push({ w: m[0], kind: 'name', i: m.index });
    }
    for (const m of s.matchAll(/(?<!\p{L})\p{Ll}{7,}(?!\p{L})/gu))
      if (!STOP.has(m[0]) && !m[0].endsWith('mente')) out.push({ w: m[0], kind: 'word', i: m.index });
    return out;
  }

  function makePool(book) {
    const num = new Set(), name = new Set(), word = new Set(), answers = [];
    for (const sec of book.sections) for (const u of sec.units) {
      for (const k of keywords(u.t || u.q + ' ' + u.a)) ({ num, name, word })[k.kind].add(k.w);
      if (u.a) answers.push(u.a);
    }
    return { num: [...num], name: [...name], word: [...word], answers };
  }

  // Per le card "Domanda :: Risposta" le risposte sbagliate vengono dalla stessa sezione, se ce ne sono abbastanza.
  function poolFor(pool, sec) {
    const answers = sec.units.filter(u => u.a).map(u => u.a);
    return answers.length >= 3 ? { ...pool, answers } : pool;
  }

  function swapFor(k, pool, rnd, s) {
    if (k.kind === 'num') {
      const pct = k.w.endsWith('%');
      const same = pool.num.filter(n => n !== k.w && n.endsWith('%') === pct && !s.includes(n));
      if (same.length) return pick(same, rnd);
      const n = parseFloat(k.w.replace(',', '.'));
      if (!isFinite(n)) return null;
      let alt = Number.isInteger(n) && n >= 1000 && n <= 2100 ? n + (rnd() < .5 ? -1 : 1) * (5 + Math.floor(rnd() * 30)) // un anno
        : n < 3 ? n + 2 + Math.floor(rnd() * 3)
        : Math.round(n * pick([.5, 2, 3], rnd));
      if (pct && alt > 100) alt = Math.round(n / 2);
      return alt === n ? null : alt + (pct ? '%' : '');
    }
    // stesse ultime 3 lettere: in italiano di solito resta lo stesso tipo di parola (nome con nome, verbo con verbo);
    // stessa iniziale vocale/consonante, così "l'attenzione" non diventa "l'ragione"
    const vowel = w => /^[aeiouàèéìòùh]/i.test(w);
    const same = k.kind === 'name' ? pool.name.filter(w => w !== k.w) : pool.word.filter(w => w !== k.w && w.slice(-3) === k.w.slice(-3));
    const fresh = same.filter(w => !s.includes(w) && vowel(w) === vowel(k.w));
    return fresh.length ? pick(fresh, rnd) : null;
  }

  // Un vero/falso da una frase o da una coppia Domanda::Risposta. null se non si riesce.
  function makeTF(u, pool, rnd = Math.random, want = rnd() < .5) {
    if (u.q) {
      if (want) return { q: u.q, s: u.a, v: true, why: 'Giusto: è proprio la risposta.' };
      const others = (pool.answers || []).filter(a => a !== u.a);
      return others.length ? { q: u.q, s: pick(others, rnd), v: false, why: 'Risposta giusta: ' + u.a } : null;
    }
    const s = u.t, n = words(s);
    if (n < 6 || n > 45) return null;
    const ks = keywords(s);
    if (!ks.length) return null;
    if (want) return { s, v: true, why: 'Giusto: il testo dice proprio così.' };
    const order = ['num', 'name', 'word'];
    for (const k of shuffle(ks, rnd).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))) {
      const alt = swapFor(k, pool, rnd, s);
      if (alt) return { s: s.slice(0, k.i) + alt + s.slice(k.i + k.w.length), v: false, why: 'Il testo dice: «' + s + '»' };
    }
    return null;
  }

  // Fino a n vero/falso da unità diverse; vero o falso è deciso a caso per ognuno, così non c'è uno schema da indovinare.
  function autoTF(units, pool, n, rnd = Math.random) {
    const out = [];
    for (const i of shuffle(units.map((_, i) => i), rnd)) {
      if (out.length >= n) break;
      const tf = makeTF(units[i], pool, rnd) || makeTF(units[i], pool, rnd, true);
      if (tf) out.push(tf);
    }
    return out;
  }

  // Indice dopo l'ultima unità della card che parte da `start`, lunga circa `wpc` parole.
  function takeCard(units, start, wpc, end = units.length) {
    let i = start, n = 0;
    while (i < end) {
      const w = unitWords(units[i]);
      if (n && n + w > wpc * 1.3) break;
      n += w; i++;
      if (n >= wpc) break;
    }
    let rest = 0; // un avanzo piccolo in fondo si attacca a questa card
    for (let j = i; j < end && rest < wpc * .35; j++) rest += unitWords(units[j]);
    return rest && rest < wpc * .35 ? end : i;
  }

  // Fine di un giro "indovina prima": circa `cards` card; un avanzo sotto le 2 card si unisce al giro.
  function roundEnd(units, start, wpc, cards = 6) {
    let i = start;
    for (let c = 0; c < cards && i < units.length; c++) i = takeCard(units, i, wpc);
    let rest = 0;
    for (let j = i; j < units.length && rest < wpc * 2; j++) rest += unitWords(units[j]);
    return rest < wpc * 2 ? units.length : i;
  }

  // Ogni 12 card: se sei concentrato e rispondi bene le card crescono del 6%, se ti distrai calano del 5%.
  // Al massimo +20% rispetto all'inizio della giornata.
  function nextWpc(wpc, win, dayStart) {
    if (win.cards < 12) return wpc;
    const focus = 1 - win.fast / win.cards;
    const acc = win.total ? win.right / win.total : 1;
    const k = focus >= .85 && acc >= .6 ? 1.06 : focus < .6 || acc < .4 ? .95 : 1;
    return clamp(Math.round(wpc * k), MIN_WPC, Math.min(MAX_WPC, Math.max(MIN_WPC, Math.round(dayStart * 1.2))));
  }

  // Troppo veloce = più di 8 parole al secondo (circa il doppio di una lettura normale).
  const tooFast = (n, seconds) => seconds < Math.max(1.2, n / 8);

  const need = L => 60 * (L - 1) * L;
  function level(points) {
    let n = 1;
    while (need(n + 1) <= points) n++;
    return { n, name: LEVELS[Math.min(n, LEVELS.length) - 1], from: need(n), to: need(n + 1) };
  }

  // Ripasso a scatole: giusto = la domanda torna più tardi (dopo 5 giuste non torna più), sbagliato = torna domani.
  function review(item, right, today) {
    const box = right ? item.box + 1 : 0;
    return box >= BOX_DAYS.length ? null : { ...item, box, due: addDays(today, BOX_DAYS[box]) };
  }

  const dayKey = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  function addDays(key, n) {
    const d = new Date(key + 'T12:00:00');
    d.setDate(d.getDate() + n);
    return dayKey(d);
  }

  const Core = { MIN_WPC, CALIB, words, unitWords, shuffle, sentences, parse, keywords, makePool, poolFor, makeTF, autoTF, takeCard, roundEnd, nextWpc, tooFast, level, review, dayKey, addDays };
  if (typeof module !== 'undefined') module.exports = Core;
  else root.Core = Core;
})(this);
