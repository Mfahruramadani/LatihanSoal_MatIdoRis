/* ==========================================================
   MENTAL LAB — Game melawan bot
   1) Sambung Kata vs Bot   2) Lengkapi Kata vs Bot   3) Tanding Matematika vs Bot
   Reward XP memakai awardSession() yang sama dengan latihan soal.
========================================================== */
import { CHAIN_TEXT, FILL_ID, FILL_EN } from "./words.js";
import { awardSession, newSessionId } from "../progress.js";
import { renderRewardPanel } from "../progress-ui.js";
import { shuffle, choose, randInt, normWord } from "../utils.js";
import { TOPICS } from "../generator.js";
import { isCorrect } from "../checker.js";

const $ = s => document.querySelector(s);
const esc = v => String(v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);
const root = () => $("#game-view");
const GKEY = "mentallab-games-v1";
let ctx = { show() {}, home() {} };
let timer = null, botTimer = null;
const stopAll = () => { clearInterval(timer); clearTimeout(botTimer); timer = botTimer = null; };

/* ---------- Statistik sederhana ---------- */
const loadStats = () => { try { return JSON.parse(localStorage.getItem(GKEY)) || {}; } catch { return {}; } };
function saveStat(game, win, score) {
  try {
    const s = loadStats(), g = s[game] || (s[game] = { played: 0, wins: 0, best: 0 });
    g.played++; if (win) g.wins++; g.best = Math.max(g.best, score);
    localStorage.setItem(GKEY, JSON.stringify(s));
  } catch { /* storage diblokir: abaikan */ }
}

/* ==========================================================
   LOGIKA MURNI (diuji tanpa DOM)
========================================================== */
export const BANK = [...new Set(CHAIN_TEXT.split(/[\s,]+/).filter(w => w.length >= 2))];
const BANK_SET = new Set(BANK);
export const lastLetter = w => w[w.length - 1];

export function checkWord(raw, letter, used, strict) {
  const w = String(raw).trim().toLowerCase();
  if (!/^[a-z]+$/.test(w)) return { ok: false, msg: "Gunakan huruf a–z saja, satu kata." };
  if (w.length < 2 || (w.length < 3 && !BANK_SET.has(w))) return { ok: false, msg: "Kata terlalu pendek." };
  if (letter && w[0] !== letter) return { ok: false, msg: `Kata harus diawali huruf “${letter.toUpperCase()}”.` };
  if (used.has(w)) return { ok: false, msg: "Kata itu sudah dipakai." };
  if (strict && !BANK_SET.has(w)) return { ok: false, msg: "Kata tidak ada di kamus game. Coba kata lain." };
  return { ok: true, w, unknown: !BANK_SET.has(w) };
}

// easy: kata pendek | medium: acak | hard: menjebak (pilih akhiran yang sisa katanya paling sedikit)
export function botPick(used, letter, level) {
  const cands = BANK.filter(w => !used.has(w) && (!letter || w[0] === letter));
  if (!cands.length) return null;
  if (level === "easy") return choose([...cands].sort((a, b) => a.length - b.length).slice(0, Math.max(1, Math.ceil(cands.length / 2))));
  if (level === "medium") return choose(cands);
  const left = w => BANK.filter(x => !used.has(x) && x !== w && x[0] === lastLetter(w)).length;
  return choose(cands.map(w => [left(w), w]).sort((a, b) => a[0] - b[0]).slice(0, 3))[1];
}

export function maskWord(word, ratio) {
  const n = word.length, hide = Math.min(n - 1, Math.max(2, Math.round(n * ratio)));
  const set = new Set(shuffle([...Array(n).keys()].slice(1)).slice(0, hide)); // huruf pertama selalu terlihat
  return Array.from({ length: n }, (_, i) => set.has(i));
}

const parseFill = (text, lang) => text.trim().split("\n").map(l => { const [w, clue] = l.split("|"); return { w: w.trim(), clue: clue.trim(), lang }; });
const LEN = { easy: [3, 6], medium: [5, 9], hard: [7, 20] };
export function pickFill(lang, level, n) {
  const all = [...(lang !== "en" ? parseFill(FILL_ID, "id") : []), ...(lang !== "id" ? parseFill(FILL_EN, "en") : [])];
  const [lo, hi] = LEN[level], fit = shuffle(all.filter(x => x.w.length >= lo && x.w.length <= hi));
  const rest = shuffle(all.filter(x => !fit.includes(x)));
  return [...fit, ...rest].slice(0, n);
}

/* ==========================================================
   KOMPONEN UI BERSAMA
========================================================== */
const sel = (name, label, opts, def) => `
  <label class="form-field"><span class="field-label">${label}</span>
    <select name="${name}">${opts.map(([v, t]) => `<option value="${v}"${v === def ? " selected" : ""}>${t}</option>`).join("")}</select>
  </label>`;

function setupView(key, title, desc, rules, fields, onStart) {
  const st = loadStats()[key];
  root().innerHTML = `
    <button class="back-button" data-act="home"><span>←</span> KEMBALI KE MENU</button>
    <div class="setup-layout">
      <div class="setup-intro">
        <span class="section-kicker">GAME MODE / VS BOT</span>
        <h1>${esc(title)}</h1>
        <p>${esc(desc)}</p>
        <ul class="game-rules">${rules.map(r => `<li>${esc(r)}</li>`).join("")}</ul>
        ${st ? `<p class="settings-note">Dimainkan ${st.played}× · menang ${st.wins}× · rekor ${st.best}</p>` : ""}
      </div>
      <form class="setup-card" id="g-setup">
        <div class="form-heading"><span>GAME SETTINGS</span><span>VS BOT</span></div>
        ${fields}
        <button type="submit" class="primary-button">MAIN SEKARANG <span>↗</span></button>
      </form>
    </div>`;
  root().querySelector("[data-act=home]").onclick = () => { stopAll(); ctx.home(); };
  $("#g-setup").onsubmit = e => { e.preventDefault(); onStart(Object.fromEntries(new FormData(e.target))); };
}

function resultView({ win, draw, sub, rows, reward, again }) {
  const head = draw ? "SERI<br><span>IMBANG.</span>" : win ? "YOU<br><span>WIN.</span>" : "GAME<br><span>OVER.</span>";
  root().innerHTML = `
    <div class="result-top"><span class="section-kicker">GAME COMPLETE</span><span class="result-tag">${draw ? "DRAW" : win ? "VICTORY" : "DEFEAT"}</span></div>
    <div class="result-hero"><div class="result-title"><span class="result-label">${esc(sub)}</span><h1>${head}</h1></div></div>
    <div class="result-stats">${rows.map(([l, v]) => `<div class="result-stat"><span class="stat-label">${esc(l)}</span><strong>${esc(v)}</strong></div>`).join("")}</div>
    <section id="g-reward" class="reward-panel hidden"></section>
    <div class="result-actions">
      <button class="secondary-button" data-act="home">← MENU UTAMA</button>
      <button class="primary-button" data-act="again">MAIN LAGI ↗</button>
    </div>`;
  renderRewardPanel($("#g-reward"), reward);
  root().querySelector("[data-act=home]").onclick = () => ctx.home();
  root().querySelector("[data-act=again]").onclick = again;
}

const hearts = n => "♥".repeat(Math.max(0, n)) + "♡".repeat(Math.max(0, 3 - n));
const quitBtn = `<button class="back-button" data-act="quit">← KELUAR</button>`;
function bindQuit(back) {
  root().querySelector("[data-act=quit]").onclick = () => { if (confirm("Keluar dari game? Progres game ini tidak dihitung.")) { stopAll(); back(); } };
}

/* ==========================================================
   GAME 1 — SAMBUNG KATA VS BOT
========================================================== */
const CHAIN_LV = { easy: { limit: 20, fail: 0.18 }, medium: { limit: 15, fail: 0.07 }, hard: { limit: 10, fail: 0 } };

function openChain() {
  setupView("chain", "Sambung Kata vs Bot",
    "Bergantian menyambung kata. Kata barumu harus diawali huruf terakhir kata lawan.",
    [
      "Kamu dan bot masing-masing punya 3 nyawa ♥.",
      "Waktu habis atau bot kehabisan kata = lawan kehilangan 1 nyawa, lalu giliran lawan mulai dari kata bebas.",
      "Kata tidak boleh diulang. Siapa yang kehabisan nyawa lebih dulu kalah.",
      "Bot sulit akan menjebakmu dengan huruf akhir yang jarang dipakai."
    ],
    sel("level", "01. LEVEL BOT", [["easy", "Mudah (20 detik)"], ["medium", "Sedang (15 detik)"], ["hard", "Sulit (10 detik)"]], "medium") +
    sel("dict", "02. VALIDASI KATA", [["loose", "Longgar: kata di luar kamus game tetap diterima"], ["strict", "Ketat: hanya kata di kamus game"]], "loose"),
    startChain);
}

function startChain({ level, dict }) {
  const cfg = CHAIN_LV[level], strict = dict === "strict";
  const G = { used: new Set(), log: [], letter: null, hp: { p: 3, b: 3 }, words: { p: 0, b: 0 }, timeouts: 0, over: false, deadline: 0 };
  stopAll();
  root().innerHTML = `
    <div class="game-topbar">${quitBtn}<div class="practice-session"><span class="status-dot"></span>SAMBUNG KATA · VS BOT</div></div>
    <div class="game-players">
      <div class="gp" id="gp-p"><span class="stat-label">KAMU</span><strong id="hp-p" class="hearts"></strong><small id="wc-p"></small></div>
      <div class="gp" id="gp-b"><span class="stat-label">BOT (${{ easy: "MUDAH", medium: "SEDANG", hard: "SULIT" }[level]})</span><strong id="hp-b" class="hearts"></strong><small id="wc-b"></small></div>
    </div>
    <div class="game-stage">
      <span class="stat-label" id="g-turn">GILIRANMU</span>
      <div class="big-letter" id="g-letter">?</div>
      <p class="settings-note" id="g-msg"></p>
      <div class="progress-track"><div class="progress-fill" id="g-bar"></div></div>
    </div>
    <form class="game-input" id="g-form" autocomplete="off">
      <input id="g-input" type="text" placeholder="Ketik kata, lalu Enter..." autocapitalize="none" spellcheck="false">
      <button class="primary-button" type="submit">KIRIM ↗</button>
    </form>
    <ol class="chain-log" id="g-log"></ol>`;
  bindQuit(ctx.home);

  const msg = (t, bad) => { const m = $("#g-msg"); m.textContent = t; m.classList.toggle("bad", !!bad); };
  const input = $("#g-input"), form = $("#g-form");
  const enable = on => { input.disabled = on === false; form.querySelector("button").disabled = on === false; if (on) { input.value = ""; input.focus(); } };

  function paint() {
    $("#hp-p").textContent = hearts(G.hp.p); $("#hp-b").textContent = hearts(G.hp.b);
    $("#wc-p").textContent = `${G.words.p} kata`; $("#wc-b").textContent = `${G.words.b} kata`;
    $("#g-letter").textContent = G.letter ? G.letter.toUpperCase() : "★";
    $("#g-log").innerHTML = G.log.slice().reverse().slice(0, 40).map(e =>
      `<li class="${e.who}">${e.who === "sys" ? esc(e.text) : `<small>${e.who === "me" ? "KAMU" : "BOT"}</small> ${esc(e.text)}${e.unk ? " <em>*</em>" : ""}`}</li>`).join("");
  }
  const log = (who, text, unk) => G.log.push({ who, text, unk });

  function playerTurn() {
    if (G.over) return;
    $("#g-turn").textContent = G.letter ? "GILIRANMU · AWALI DENGAN" : "GILIRANMU · KATA BEBAS";
    $("#gp-p").classList.add("active"); $("#gp-b").classList.remove("active");
    paint(); enable(true);
    G.deadline = Date.now() + cfg.limit * 1000;
    clearInterval(timer);
    timer = setInterval(() => {
      const left = G.deadline - Date.now();
      $("#g-bar").style.width = Math.max(0, left / (cfg.limit * 10)) + "%";
      if (left <= 0) timeout();
    }, 120);
  }

  function timeout() {
    clearInterval(timer); enable(false);
    G.timeouts++; G.hp.p--; G.letter = null;
    log("sys", "⏱ Waktu habis! Nyawamu berkurang 1.");
    paint();
    if (G.hp.p <= 0) return end(false);
    botTurn();
  }

  function botMiss(text) {
    G.hp.b--; G.letter = null; log("sys", "🤖 " + text + " Nyawa bot berkurang 1."); paint();
    if (G.hp.b <= 0) return end(true);
    playerTurn();
  }

  function botTurn() {
    if (G.over) return;
    $("#g-turn").textContent = "GILIRAN BOT"; $("#gp-b").classList.add("active"); $("#gp-p").classList.remove("active");
    $("#g-bar").style.width = "0%"; msg("Bot sedang berpikir…"); enable(false);
    botTimer = setTimeout(() => {
      if (Math.random() < cfg.fail) return botMiss("Bot lupa kata!");
      const w = botPick(G.used, G.letter, level);
      if (!w) return botMiss(G.letter ? `Bot kehabisan kata berawalan “${G.letter.toUpperCase()}”!` : "Bot kehabisan kata!");
      G.used.add(w); G.words.b++; G.letter = lastLetter(w); log("bot", w); msg("");
      playerTurn();
    }, randInt(700, 1500));
  }

  form.onsubmit = e => {
    e.preventDefault();
    if (G.over || input.disabled) return;
    const r = checkWord(input.value, G.letter, G.used, strict);
    if (!r.ok) { msg(r.msg, true); input.classList.remove("shake"); void input.offsetWidth; input.classList.add("shake"); return; }
    clearInterval(timer); enable(false);
    G.used.add(r.w); G.words.p++; G.letter = lastLetter(r.w); log("me", r.w, r.unknown);
    msg(r.unknown ? "Kata di luar kamus game, tetap diterima (*)." : "");
    paint(); botTurn();
  };

  function end(win) {
    G.over = true; stopAll();
    saveStat("chain", win, G.words.p);
    const total = G.words.p + G.timeouts;
    const reward = awardSession(newSessionId(), { total, answered: G.words.p, correct: G.words.p });
    resultView({
      win, sub: win ? "Bot kehabisan nyawa" : "Nyawamu habis",
      rows: [["KATAMU", G.words.p], ["KATA BOT", G.words.b], ["WAKTU HABIS", G.timeouts], ["SISA NYAWA", `${Math.max(0, G.hp.p)} vs ${Math.max(0, G.hp.b)}`]],
      reward, again: () => startChain({ level, dict })
    });
  }

  msg("Mulai dengan kata apa saja!");
  playerTurn();
}

/* ==========================================================
   GAME 2 — LENGKAPI KATA VS BOT
========================================================== */
const FILL_LV = {
  easy: { ok: 0.55, t: [9, 17], limit: 25, hide: 0.35 },
  medium: { ok: 0.75, t: [6, 13], limit: 22, hide: 0.5 },
  hard: { ok: 0.92, t: [3.5, 9], limit: 20, hide: 0.65 }
};

function openFill() {
  setupView("fill", "Lengkapi Kata vs Bot",
    "Huruf-huruf sebuah kata disembunyikan. Tebak kata utuhnya lebih cepat dari bot.",
    [
      "Setiap ronde ada petunjuk. Ketik kata lengkap lalu Enter.",
      "Jawaban benar sebelum bot = +10 poin. Bot yang lebih dulu = bot +10 poin.",
      "Tombol petunjuk membuka 1 huruf, tapi mengurangi 3 poin ronde itu (minimal 4).",
      "Skor tertinggi setelah semua ronde menang."
    ],
    sel("level", "01. LEVEL BOT", [["easy", "Mudah"], ["medium", "Sedang"], ["hard", "Sulit"]], "medium") +
    sel("lang", "02. BAHASA KATA", [["id", "Bahasa Indonesia"], ["en", "English"], ["mix", "Campuran"]], "id") +
    sel("rounds", "03. JUMLAH RONDE", [["5", "5 ronde"], ["8", "8 ronde"], ["10", "10 ronde"]], "8"),
    startFill);
}

function startFill({ level, lang, rounds }) {
  const cfg = FILL_LV[level], N = Math.min(+rounds, 10);
  const pool = pickFill(lang, level, N), total = pool.length;
  const S = { i: 0, you: 0, bot: 0, wins: 0, botWins: 0, attempted: 0 };
  let R = null;
  stopAll();
  root().innerHTML = `
    <div class="game-topbar">${quitBtn}<div class="practice-session"><span class="status-dot"></span>LENGKAPI KATA · VS BOT</div></div>
    <div class="game-players">
      <div class="gp"><span class="stat-label">KAMU</span><strong id="f-you">0</strong><small>poin</small></div>
      <div class="gp"><span class="stat-label">BOT (${{ easy: "MUDAH", medium: "SEDANG", hard: "SULIT" }[level]})</span><strong id="f-bot">0</strong><small>poin</small></div>
    </div>
    <div class="game-stage">
      <span class="stat-label" id="f-round"></span>
      <div class="word-boxes" id="f-word"></div>
      <p class="clue" id="f-clue"></p>
      <p class="settings-note" id="f-msg"></p>
      <div class="progress-track"><div class="progress-fill" id="f-bar"></div></div>
    </div>
    <form class="game-input" id="f-form" autocomplete="off">
      <input id="f-input" type="text" placeholder="Ketik kata lengkap..." autocapitalize="none" spellcheck="false">
      <button class="primary-button" type="submit" id="f-submit">JAWAB ↗</button>
      <button class="secondary-button" type="button" id="f-hint">PETUNJUK −3</button>
    </form>`;
  bindQuit(ctx.home);
  const input = $("#f-input"), msg = (t, bad) => { const m = $("#f-msg"); m.textContent = t; m.classList.toggle("bad", !!bad); };

  function paintWord(reveal) {
    $("#f-word").innerHTML = [...R.it.w].map((c, i) => {
      const hidden = R.hid[i] && !reveal;
      return `<span class="wbox${hidden ? " hid" : ""}${reveal && R.hid[i] ? " rev" : ""}">${hidden ? "&nbsp;" : esc(c)}</span>`;
    }).join("");
    $("#f-hint").disabled = reveal || R.hid.filter(Boolean).length <= 1;
  }
  const paintScore = () => { $("#f-you").textContent = S.you; $("#f-bot").textContent = S.bot; };

  function round() {
    const it = pool[S.i];
    R = { it, hid: maskWord(it.w, cfg.hide), hints: 0, done: false, att: false, t0: Date.now(),
          botT: Math.random() < cfg.ok ? randInt(cfg.t[0] * 1000, cfg.t[1] * 1000) : Infinity };
    $("#f-round").textContent = `RONDE ${S.i + 1} DARI ${total}`;
    $("#f-clue").innerHTML = `${it.lang === "en" ? "<b>EN</b> · Arti: " : "Petunjuk: "}${esc(it.clue)}`;
    $("#f-submit").textContent = "JAWAB ↗"; input.disabled = false; input.value = ""; input.focus();
    msg("Bot juga sedang menebak…"); paintWord(false); paintScore();
    clearInterval(timer);
    timer = setInterval(() => {
      const el = Date.now() - R.t0;
      $("#f-bar").style.width = Math.max(0, 100 - el / (cfg.limit * 10)) + "%";
      if (el >= R.botT) endRound("bot"); else if (el >= cfg.limit * 1000) endRound("none");
    }, 100);
  }

  function endRound(who) {
    if (R.done) return;
    R.done = true; clearInterval(timer); input.disabled = true;
    if (who === "player") { const pts = Math.max(4, 10 - 3 * R.hints); S.you += pts; S.wins++; msg(`✔ Benar! +${pts} poin`); }
    else if (who === "bot") { S.bot += 10; S.botWins++; msg(`Bot lebih cepat! Jawabannya “${R.it.w}”. Bot +10`, true); }
    else msg(`Waktu habis. Jawabannya “${R.it.w}”.`, true);
    paintWord(true); paintScore();
    $("#f-submit").textContent = S.i >= total - 1 ? "LIHAT HASIL →" : "LANJUT →";
  }

  function next() { S.i++; if (S.i >= total) end(); else round(); }

  $("#f-form").onsubmit = e => {
    e.preventDefault();
    if (R.done) return next();
    const guess = normWord(input.value);
    if (!guess) return;
    if (!R.att) { R.att = true; S.attempted++; }
    if (guess === R.it.w) return endRound("player");
    msg("Belum tepat, coba lagi!", true);
    input.classList.remove("shake"); void input.offsetWidth; input.classList.add("shake");
  };

  $("#f-hint").onclick = () => {
    if (R.done) return;
    const hid = R.hid.map((h, i) => h ? i : -1).filter(i => i >= 0);
    if (hid.length <= 1) return;
    R.hid[choose(hid)] = false; R.hints++; paintWord(false); input.focus();
  };

  function end() {
    stopAll();
    const win = S.you > S.bot, draw = S.you === S.bot;
    saveStat("fill", win, S.you);
    const reward = awardSession(newSessionId(), { total, answered: S.attempted, correct: S.wins });
    resultView({
      win, draw, sub: `Skor akhir ${S.you} : ${S.bot}`,
      rows: [["SKORMU", S.you], ["SKOR BOT", S.bot], ["RONDE MENANG", `${S.wins}/${total}`], ["RONDE BOT", `${S.botWins}/${total}`]],
      reward, again: () => startFill({ level, lang, rounds })
    });
  }

  round();
}


/* ==========================================================
   GAME 3 — TANDING MATEMATIKA VS BOT
   Soal diambil dari semua generator materi Matematika (topik tanpa `group`).
========================================================== */
const MATH_KEYS = Object.entries(TOPICS).filter(([, t]) => !t.group).map(([k]) => k);
const MATH_LV = {
  easy: { ok: 0.5, t: [12, 30], limit: 45 },
  medium: { ok: 0.7, t: [8, 22], limit: 35 },
  hard: { ok: 0.88, t: [5, 15], limit: 30 }
};

export function makeMathQuestion(keys, level, seen) {
  let last = null;
  for (let t = 0; t < 30; t++) {
    const key = choose(keys), sub = choose(TOPICS[key].subtypes)[0], q = TOPICS[key].gen(sub, level);
    last = { q, key };
    const sig = q.prompt + "||" + q.answer;
    if (!seen.has(sig)) { seen.add(sig); return last; }
  }
  return last;
}

function openMath() {
  setupView("math", "Tanding Matematika vs Bot",
    "Adu cepat dan tepat menjawab soal matematika melawan bot. Soal diambil dari semua materi Matematika.",
    [
      "Setiap ronde satu soal. Jawaban benar sebelum bot = +10 poin; bot lebih dulu benar = bot +10.",
      "Jawaban salah mengunci kamu di ronde itu, tapi bot masih bisa menjawab (dan bisa salah juga).",
      "Level bot menentukan kesulitan soal, kecepatan, dan ketelitian bot.",
      "Setelah tiap ronde, jawaban dan pembahasan singkat ditampilkan."
    ],
    sel("level", "01. LEVEL BOT & SOAL", [["easy", "Mudah"], ["medium", "Sedang"], ["hard", "Sulit"]], "medium") +
    sel("topic", "02. MATERI", [["all", "Semua materi Matematika"], ...MATH_KEYS.map(k => [k, TOPICS[k].title])], "all") +
    sel("rounds", "03. JUMLAH RONDE", [["5", "5 ronde"], ["10", "10 ronde"], ["15", "15 ronde"]], "10"),
    startMath);
}

function startMath({ level, topic, rounds }) {
  const cfg = MATH_LV[level], N = +rounds, keys = topic === "all" ? MATH_KEYS : [topic];
  const S = { i: 0, you: 0, bot: 0, wins: 0, botWins: 0, attempted: 0 }, seen = new Set();
  let R = null;
  stopAll();
  root().innerHTML = `
    <div class="game-topbar">${quitBtn}<div class="practice-session"><span class="status-dot"></span>TANDING MATEMATIKA · VS BOT</div></div>
    <div class="game-players">
      <div class="gp"><span class="stat-label">KAMU</span><strong id="m-you">0</strong><small>poin</small></div>
      <div class="gp"><span class="stat-label">BOT (${{ easy: "MUDAH", medium: "SEDANG", hard: "SULIT" }[level]})</span><strong id="m-bot">0</strong><small>poin</small></div>
    </div>
    <div class="game-stage">
      <span class="stat-label" id="m-round"></span>
      <span class="section-kicker" id="m-topic"></span>
      <div class="math-prompt" id="m-q"></div>
      <div class="m-choices" id="m-choices"></div>
      <p class="settings-note" id="m-msg"></p>
      <p class="math-expl hidden" id="m-expl"></p>
      <div class="progress-track"><div class="progress-fill" id="m-bar"></div></div>
    </div>
    <form class="game-input" id="m-form" autocomplete="off">
      <input id="m-input" type="text" placeholder="Ketik jawabanmu..." autocapitalize="none" spellcheck="false">
      <button class="primary-button" type="submit">JAWAB ↗</button>
    </form>
    <div class="game-input"><button class="primary-button hidden" id="m-next" type="button"></button></div>`;
  bindQuit(ctx.home);
  const input = $("#m-input"), form = $("#m-form"), nextBtn = $("#m-next");
  const msg = (t, bad) => { const m = $("#m-msg"); m.textContent = t; m.classList.toggle("bad", !!bad); };
  const paintScore = () => { $("#m-you").textContent = S.you; $("#m-bot").textContent = S.bot; };
  const lock = () => { input.disabled = true; form.querySelector("button").disabled = true; $("#m-choices").querySelectorAll("button").forEach(b => b.disabled = true); };

  function round() {
    const { q, key } = makeMathQuestion(keys, level, seen);
    R = { q, done: false, locked: false, att: false, botDone: false, botLocked: false, t0: Date.now(),
          botT: randInt(cfg.t[0] * 1000, cfg.t[1] * 1000), botRight: Math.random() < cfg.ok };
    $("#m-round").textContent = `RONDE ${S.i + 1} DARI ${N}`;
    $("#m-topic").textContent = TOPICS[key].title.toUpperCase();
    $("#m-q").textContent = q.prompt;
    $("#m-expl").classList.add("hidden");
    nextBtn.classList.add("hidden");
    const isChoice = !!q.choices;
    form.classList.toggle("hidden", isChoice);
    $("#m-choices").innerHTML = isChoice ? q.choices.map(c => `<button type="button" class="m-choice" data-c="${esc(c)}">${esc(c)}</button>`).join("") : "";
    form.querySelector("button").disabled = false; input.disabled = false; input.value = ""; if (!isChoice) input.focus();
    msg("Bot juga sedang mengerjakan…"); paintScore();
    clearInterval(timer);
    timer = setInterval(() => {
      const el = Date.now() - R.t0;
      $("#m-bar").style.width = Math.max(0, 100 - el / (cfg.limit * 10)) + "%";
      if (!R.botDone && el >= R.botT) {
        R.botDone = true;
        if (R.botRight) return endRound("bot");
        R.botLocked = true;
        if (R.locked) return endRound("none");
        msg("Bot menjawab salah! Sekarang kesempatanmu.");
      }
      if (el >= cfg.limit * 1000) endRound("none");
    }, 100);
  }

  function answer(val) {
    if (R.done || R.locked) return;
    if (!R.att) { R.att = true; S.attempted++; }
    if (isCorrect(R.q, val)) return endRound("player");
    R.locked = true; lock();
    if (R.botDone && R.botLocked) return endRound("none");
    msg("Jawabanmu salah. Menunggu bot…", true);
  }

  function endRound(who) {
    if (R.done) return;
    R.done = true; clearInterval(timer); lock(); form.classList.add("hidden");
    if (who === "player") { S.you += 10; S.wins++; msg("✔ Benar! +10 poin"); }
    else if (who === "bot") { S.bot += 10; S.botWins++; msg("Bot lebih cepat dan benar. Bot +10", true); }
    else msg("Tidak ada yang mendapat poin di ronde ini.", true);
    const ex = $("#m-expl");
    ex.textContent = `Jawaban: ${R.q.answer}${R.q.explanation ? " — " + R.q.explanation : ""}`;
    ex.classList.remove("hidden");
    paintScore();
    nextBtn.textContent = S.i >= N - 1 ? "LIHAT HASIL →" : "RONDE BERIKUTNYA →";
    nextBtn.classList.remove("hidden"); nextBtn.focus();
  }

  const next = () => { S.i++; if (S.i >= N) end(); else round(); };
  nextBtn.onclick = next;
  form.onsubmit = e => { e.preventDefault(); if (input.value.trim()) answer(input.value); };
  $("#m-choices").onclick = e => { const b = e.target.closest("[data-c]"); if (b) { answer(b.dataset.c); if (!R.done) b.classList.add("wrong"); } };

  function end() {
    stopAll();
    const win = S.you > S.bot, draw = S.you === S.bot;
    saveStat("math", win, S.you);
    const reward = awardSession(newSessionId(), { total: N, answered: S.attempted, correct: S.wins });
    resultView({
      win, draw, sub: `Skor akhir ${S.you} : ${S.bot}`,
      rows: [["SKORMU", S.you], ["SKOR BOT", S.bot], ["RONDE MENANG", `${S.wins}/${N}`], ["RONDE BOT", `${S.botWins}/${N}`]],
      reward, again: () => startMath({ level, topic, rounds })
    });
  }

  round();
}

/* ==========================================================
   PINTU MASUK UNTUK app.js
========================================================== */
export const GAMES = {
  chain: { title: "Sambung Kata vs Bot", description: "Sambung kata dari huruf terakhir lawan. Bertahan lebih lama dari bot.", open: openChain },
  fill: { title: "Lengkapi Kata vs Bot", description: "Tebak huruf yang hilang lebih cepat dari bot. Ada petunjuk dan skor.", open: openFill },
  math: { title: "Tanding Matematika vs Bot", description: "Adu cepat menjawab soal dari semua materi Matematika melawan bot.", open: openMath }
};

export function gamesHTML() {
  return `<h2 class="group-heading">Game</h2>` + Object.entries(GAMES).map(([key, g], i) => `
    <button class="topic-card" data-game="${key}">
      <span class="topic-number">${String(i + 1).padStart(2, "0")}</span>
      <span class="topic-name">${esc(g.title)}</span>
      <span class="topic-description">${esc(g.description)}</span>
    </button>`).join("");
}

export function openGame(key) {
  if (!GAMES[key]) return;
  stopAll(); GAMES[key].open(); ctx.show("game-view");
}

export function initGames(hooks) { ctx = hooks; }
