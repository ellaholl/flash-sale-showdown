import { createGame, LOOK_BONUS, LIMIT_PER_ITEM, CHECKOUT_STEPS, looksIn } from "./engine.js";
import { renderWaterfall, renderTimeline, hideStaleTip } from "./charts.js";

const $ = id => document.getElementById(id);
const els = Object.fromEntries([
  "setup", "crowd", "crowd-out", "seed", "reseed", "start", "bests",
  "hud", "score", "score-sub", "time", "time-bar", "rank", "rank-sub", "slots", "waiting", "countdown",
  "play", "products", "bag-items", "bag-count", "bag-total", "sub-total", "bag-empty", "stage", "clear", "checkout", "steps", "msg", "looks", "lb", "lb-meta", "ticker",
  "dock", "dock-text", "dock-checkout",
  "end", "end-eyebrow", "end-t", "end-rank", "end-best", "again", "new-seed", "share", "breakdown", "lessons", "waterfall", "wf-meta", "timeline", "final",
].map(id => [id.replace(/-(\w)/g, (_, c) => c.toUpperCase()), $(id)]));
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const money = n => `$${Math.round(n).toLocaleString("en-US")}`;
const secs = ms => `${(ms / 1000).toFixed(1)} s`;
const ordinal = n => { const suf = ["th", "st", "nd", "rd"], v = n % 100; return n + (suf[(v - 20) % 10] || suf[v] || suf[0]); };
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const CAT = { top: "top", bottom: "bottom", accessory: "bag / accessory" };

// Event colours and names, shared with the charts.
const KINDS = {
  "cart.created":   { color: "var(--k-cart)",    event: "cart.created" },
  "cart.updated":   { color: "var(--k-cart)",    event: "cart.updated" },
  "order.placed":   { color: "var(--k-order)",   event: "order.placed" },
  "stock.reserved": { color: "var(--k-reserve)", event: "stock.reserved" },
};
const kindOf = t => KINDS[t] || { color: "var(--dim)", event: t };

// ---------- setup ----------
const params = new URLSearchParams(location.search);
const clampCrowd = n => Math.max(1, Math.min(40, Math.round(n) || 12));
function setCrowd(n) {
  els.crowd.value = String(clampCrowd(n));
  els.crowdOut.value = els.crowdOut.textContent = els.crowd.value;
  document.querySelectorAll(".presets button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.n === els.crowd.value)));
}
const newSeed = () => { els.seed.value = String(1000 + Math.floor(Math.random() * 9000)); };
if (params.get("seed")) els.seed.value = String(Math.max(1, Math.min(99999, Number(params.get("seed")) || 1))); else newSeed();
setCrowd(params.get("shoppers") != null ? Number(params.get("shoppers")) : 12);
els.reseed.addEventListener("click", newSeed);
els.crowd.addEventListener("input", () => setCrowd(Number(els.crowd.value)));
document.querySelectorAll(".presets button").forEach(b => b.addEventListener("click", () => setCrowd(Number(b.dataset.n))));

const BEST_KEY = "flash-sale-showdown-best";
const loadBest = () => { try { return JSON.parse(localStorage.getItem(BEST_KEY) || "{}"); } catch { return {}; } };
const saveBest = b => { try { localStorage.setItem(BEST_KEY, JSON.stringify(b)); } catch {} };
function renderBests() {
  const best = loadBest(), rows = Object.entries(best).sort((a, b) => Number(a[0]) - Number(b[0]));
  els.bests.textContent = "";
  if (!rows.length) return;
  const t = el("table");
  t.innerHTML = "<thead><tr><th>Your bests</th><th>Score</th><th>Seed</th></tr></thead>";
  const tb = el("tbody");
  for (const [crowd, b] of rows) {
    const tr = el("tr");
    tr.append(el("td", "", `${crowd} shopper${crowd === "1" ? "" : "s"}`));
    const td = el("td"); td.append(el("b", "", money(b.score)), ` · ${ordinal(b.rank)}`); tr.append(td);
    tr.append(el("td", "", String(b.seed)));
    tb.append(tr);
  }
  t.append(tb); els.bests.append(t);
}
renderBests();

// ---------- round state ----------
let game = null, running = false, countingDown = false, busy = false;
let events = [], spans = new Map(), queue = [], checkouts = [], current = null, fails = [], soldOutNotes = new Set();
let startedAt = 0, endsAt = 0, timeRaf = 0, lastScore = 0, lastStandings = new Map(), round = null;

function say(text, tone = "") { els.msg.textContent = text; els.msg.className = `msg ${tone}`; }

// ---------- the drop ----------
function renderShop() {
  const cart = game.cart();
  els.products.textContent = "";
  for (const p of game.products()) {
    const inBag = cart.items.find(i => i.productId === p.id)?.quantity ?? 0;
    const li = el("li", `product${p.stock === 0 ? " gone" : ""}`);
    const sw = el("span", "swatch"); sw.style.background = p.swatch;
    const body = el("div", "p-body");
    const t = el("span", "p-title", p.title); t.append(el("span", "cat", CAT[p.cat]));
    body.append(t, el("span", "p-sub", p.subtitle));
    const row = el("div", "p-row");
    row.append(el("span", "", money(p.price)));
    const st = el("span", `stock${p.stock === 0 ? " out" : p.stock <= 2 ? " low" : ""}`, p.stock === 0 ? "sold out" : `${p.stock} left`);
    row.append(st);
    const bar = el("span", "sbar"); const fill = el("i", p.stock / p.initialStock <= .34 ? "low" : ""); fill.style.width = `${(p.stock / Math.max(1, p.initialStock)) * 100}%`; bar.append(fill);
    const add = el("button", "btn ghost add", p.stock === 0 ? "Sold out" : inBag >= LIMIT_PER_ITEM ? `Limit ${LIMIT_PER_ITEM}` : "Add to bag");
    add.type = "button";
    add.disabled = !running || countingDown || game.isClosed() || p.stock === 0 || inBag >= LIMIT_PER_ITEM;
    add.setAttribute("aria-label", `Add ${p.title} to bag`);
    add.addEventListener("click", () => act(`Add ${p.title}`, () => game.addToBag(p.id)));
    body.append(row, bar, add);
    li.append(sw, body);
    els.products.append(li);
  }
}

function renderBag() {
  const cart = game.cart(), locked = busy || !running || countingDown || game.isClosed();
  els.bagItems.textContent = "";
  els.checkout.disabled = !cart.count || locked;
  els.clear.disabled = !cart.count || locked;
  els.bagCount.textContent = cart.count ? `${cart.count} item${cart.count === 1 ? "" : "s"}` : "empty";
  els.subTotal.textContent = money(cart.total || 0);
  els.bagTotal.textContent = money(cart.total || 0);
  els.bagEmpty.hidden = !!cart.count;
  els.checkout.textContent = busy && current?.name === "Check out" ? "Placing order…" : cart.count ? `Check out · ${money(cart.total)}` : "Check out";
  // small screens: a bar pinned to the bottom, so checkout is always one tap away
  els.dock.hidden = !running;
  els.dockText.textContent = cart.count ? `${cart.count} in bag · ${money(cart.total)}${cart.items.some(i => game.products().find(p => p.id === i.productId).stock < i.quantity) ? " · something sold out" : ""}` : "Bag empty";
  els.dockCheckout.disabled = els.checkout.disabled;
  for (const i of cart.items) {
    const p = game.products().find(x => x.id === i.productId);
    const li = el("li");
    const qty = el("span", "qty");
    const minus = el("button", "", "−"); minus.type = "button"; minus.setAttribute("aria-label", `One fewer ${i.title}`);
    minus.addEventListener("click", () => act(`One fewer ${i.title}`, () => game.removeFromBag(i.productId)));
    const plus = el("button", "", "+"); plus.type = "button"; plus.setAttribute("aria-label", `One more ${i.title}`);
    plus.addEventListener("click", () => act(`Add ${i.title}`, () => game.addToBag(i.productId)));
    const x = el("button", "", "×"); x.type = "button"; x.setAttribute("aria-label", `Remove ${i.title}`);
    x.addEventListener("click", () => act(`Remove ${i.title}`, () => game.removeFromBag(i.productId, { all: true })));
    [minus, x].forEach(b => { b.disabled = locked; });
    plus.disabled = locked || i.quantity >= LIMIT_PER_ITEM || p.stock === 0;
    qty.append(minus, el("span", "n", String(i.quantity)), plus);
    const thumb = el("span", "thumb"); thumb.style.background = p.swatch;
    const info = el("span", "info");
    const name = el("span", "name", i.title);
    const meta = el("span", "meta", `${p.subtitle} · ${money(i.unit_price)} each`);
    // The bag doesn't hold stock: warn when this line can no longer be filled.
    if (p.stock < i.quantity) { meta.textContent = p.stock === 0 ? "Sold out: remove it to check out" : `Only ${p.stock} left`; meta.classList.add("warn"); name.classList.add("short"); }
    info.append(name, meta);
    li.append(thumb, info, qty, el("span", "line-total", money(i.unit_price * i.quantity)), x);
    els.bagItems.append(li);
  }
  renderLooks();
}

function renderLooks() {
  const secured = game.secured(), cart = game.cart().items;
  const looks = looksIn(secured);
  const count = cat => secured.filter(s => s.cat === cat).reduce((n, s) => n + s.quantity, 0);
  els.looks.textContent = "";
  els.looks.append("Looks secured: ", el("b", "", String(looks)), ` (+${money(looks * LOOK_BONUS)})`);
  const need = el("span", "need");
  for (const cat of ["top", "bottom", "accessory"]) {
    need.append(el("span", count(cat) > looks ? "have" : "", CAT[cat]));
  }
  els.looks.append(el("br"), "Next look: ", need);
}

// The seven checkout steps, in plain words, in the same order as CHECKOUT_STEPS.
const STAGES = ["Entering your address", "Getting shipping rates", "Choosing shipping", "Calculating tax", "Starting payment", "Authorizing your card", "Placing the order"];
function renderSteps() {
  els.steps.textContent = "";
  const co = current?.name === "Check out" ? current : null;
  const sps = co ? co.spans.filter(s => s.label !== "POST /cart" && !s.label.startsWith("POST /cart/items") && !s.label.includes("/cart/items/")) : [];
  let stage = null;
  for (let i = 0; i < CHECKOUT_STEPS.length; i++) {
    const li = el("li"), sp = sps[i];
    if (sp) li.className = sp.end == null ? (sp.begin == null ? "wait" : "run") : sp.ok === false ? "bad" : "done";
    if (sp && (sp.end == null || sp.ok === false)) stage ??= { i, sp };
    li.title = `${i + 1}. ${STAGES[i]}`;
    els.steps.append(li);
  }
  const cap = els.stage;
  cap.className = "stage";
  if (!co) cap.textContent = "Checkout: 7 steps, from your address to placing the order";
  else if (co.ok === true) { cap.textContent = "Order placed: all 7 steps done"; cap.classList.add("done"); }
  else if (stage?.sp.ok === false || co.ok === false) { const i = stage?.i ?? sps.length - 1; cap.textContent = `Stopped at step ${i + 1} of 7: ${STAGES[i]}`; cap.classList.add("bad"); }
  else if (stage) { cap.textContent = `Step ${stage.i + 1} of 7 · ${STAGES[stage.i]}${stage.sp.begin == null ? " · waiting for the server" : "…"}`; cap.classList.add(stage.sp.begin == null ? "wait" : "run"); }
  else { const i = Math.min(sps.length, 6); cap.textContent = `Step ${i + 1} of 7 · ${STAGES[i]}…`; cap.classList.add("run"); }
}

// ---------- HUD, leaderboard, ticker ----------
function renderHud() {
  const st = game.standings(), me = st.find(s => s.id === "you"), rank = st.indexOf(me) + 1;
  const score = game.scoreOf("you");
  els.score.textContent = money(score);
  if (score > lastScore && !reduceMotion) { els.score.classList.remove("bump"); void els.score.offsetWidth; els.score.classList.add("bump"); }
  lastScore = score;
  els.scoreSub.textContent = `items ${money(me.value)} · looks ${money(me.looks * LOOK_BONUS)}`;
  els.rank.textContent = score > 0 || st[0].score > 0 ? ordinal(rank) : "–";
  els.rankSub.textContent = `of ${st.length} shoppers`;
  els.lbMeta.textContent = `${st.filter(s => s.score > 0).length} have scored`;
  els.lb.textContent = "";
  const top = st.slice(0, 5);
  const rows = top.some(s => s.id === "you") ? top : [...top, null, me];
  rows.forEach(s => {
    if (!s) { els.lb.append(el("li", "gap", "⋯")); return; }
    const li = el("li", s.id === "you" ? "you" : "");
    const prev = lastStandings.get(s.id);
    if (prev != null && prev !== s.score && !reduceMotion) li.classList.add("moved");
    const name = el("span", "", s.label); if (s.looks) name.append(el("span", "lk", `${s.looks} look${s.looks === 1 ? "" : "s"}`));
    li.append(el("span", "r", String(st.indexOf(s) + 1)), name, el("span", "s", money(s.score)));
    els.lb.append(li);
  });
  lastStandings = new Map(st.map(s => [s.id, s.score]));
}
function tick(text, color, cls = "") {
  const li = el("li", cls); const dot = el("i"); dot.style.setProperty("--c", color); li.append(dot, el("span", "", text));
  els.ticker.prepend(li);
  while (els.ticker.children.length > 7) els.ticker.lastChild.remove();
}
function renderSlots(q) {
  if (els.slots.children.length !== game.slots) { els.slots.textContent = ""; for (let i = 0; i < game.slots; i++) els.slots.append(el("i", "srv-slot")); }
  [...els.slots.children].forEach((s, i) => s.classList.toggle("on", i < q.busy));
  els.waiting.textContent = `${q.waiting} waiting`;
  els.waiting.classList.toggle("hot", q.waiting > 0);
}
function tickTime() {
  const left = game.timeLeft();
  els.time.textContent = secs(left);
  els.timeBar.style.width = `${(left / 45000) * 100}%`;
  els.timeBar.classList.toggle("low", left < 10000);
  if (running && !game.isClosed()) timeRaf = requestAnimationFrame(tickTime);
}

// ---------- your actions ----------
async function act(name, fn) {
  if (busy || !running) return;
  busy = true;
  current = { name, t0: Date.now(), spans: [], events: [] };
  if (name === "Check out") checkouts.push(current);
  say(name === "Check out" ? "Checking out…" : "Working…");
  renderBag(); renderSteps();
  try {
    const out = await fn();
    if (name === "Check out") { current.ok = true; say(`Order #${out.display_id}: +${money(out.value)}${out.newLooks ? `, plus ${money(out.newLooks * LOOK_BONUS)} look bonus` : ""}.`, "ok"); }
    else say(`${name.replace(/^Add /, "") } ${name.startsWith("Add") ? "added" : "done"}.`, "ok");
  } catch (e) {
    if (name === "Check out") current.ok = false;
    say(e.message || "Something went wrong", "err");
  } finally {
    busy = false;
    renderBag(); renderShop(); renderSteps(); renderHud();
  }
}
els.checkout.addEventListener("click", () => act("Check out", () => game.checkout()));
els.dockCheckout.addEventListener("click", () => act("Check out", () => game.checkout()));
els.clear.addEventListener("click", () => act("Clear bag", () => game.clearBag()));

// ---------- a round ----------
async function countdown() {
  els.countdown.hidden = false;
  for (const n of ["3", "2", "1", "Go!"]) {
    els.countdown.textContent = n;
    if (!reduceMotion) els.countdown.animate([{ transform: "scale(1.6)", opacity: 0 }, { transform: "scale(1)", opacity: 1, offset: .35 }, { opacity: 1, offset: .8 }, { opacity: 0 }], { duration: 650 });
    await new Promise(r => setTimeout(r, 650));
  }
  els.countdown.hidden = true;
}

async function startRound() {
  if (running) return;
  const crowd = clampCrowd(Number(els.crowd.value));
  const seed = Math.max(1, Math.min(99999, Number(els.seed.value) || 1));
  els.seed.value = String(seed);
  round = { crowd, seed };
  game = createGame({ crowd, seed });
  events = []; spans = new Map(); queue = []; checkouts = []; current = null; fails = []; soldOutNotes = new Set(); lastScore = 0; lastStandings = new Map();
  els.ticker.textContent = ""; say("");

  game.on("event", ev => {
    ev.at = new Date(ev.at).toISOString(); ev.arrived = Date.now();
    events.push(ev);
    if (current && ev.mine && busy) current.events.push(ev);
    if (ev.type === "order.placed") tick(`${ev.title.replace(/: order #\d+/, "")} checked out ${ev.detail}`, kindOf(ev.type).color, ev.mine ? "mine" : "");
  });
  game.on("trace", sp => {
    spans.set(sp.id, sp);
    if (sp.who === "you" && current && busy && !current.spans.includes(sp)) current.spans.push(sp);
    if (sp.who === "you") renderSteps();
  });
  game.on("queue", q => { queue.push({ t: q.t, depth: q.depth }); renderSlots(q); });
  game.on("failed", f => {
    if (f.player === "you") fails.push(f);
    tick(`${f.player === "you" ? "Your" : `Shopper ${f.player.slice(1)}'s`} checkout failed: ${f.why}`, "var(--bad)", `fail${f.player === "you" ? " mine" : ""}`);
  });
  game.on("stock", products => {
    for (const p of products) if (p.stock === 0 && !soldOutNotes.has(p.id)) { soldOutNotes.add(p.id); tick(`${p.title} sold out`, "var(--k-restock)"); }
    renderShop(); renderBag();
  });
  game.on("score", () => renderHud());
  game.on("closed", c => { cancelAnimationFrame(timeRaf); tickTime(); say(c.soldOut ? "Everything sold out." : "Time's up.", ""); renderShop(); renderBag(); });
  game.on("end", showEnd);

  running = true; countingDown = true;
  els.hud.classList.remove("over");
  els.setup.hidden = true; els.end.hidden = true; els.hud.hidden = false; els.play.hidden = false;
  els.time.textContent = "45.0 s"; els.timeBar.style.width = "100%"; els.timeBar.classList.remove("low");
  renderSlots({ busy: 0, waiting: 0 }); renderShop(); renderBag(); renderSteps(); renderHud();
  els.hud.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  await countdown();
  countingDown = false;
  const done = game.start();
  startedAt = Date.now(); endsAt = startedAt + 45000;
  renderShop(); renderBag(); tickTime();
  await done;
}
els.start.addEventListener("click", startRound);
els.again.addEventListener("click", startRound);
els.newSeed.addEventListener("click", () => { newSeed(); startRound(); });
els.share.addEventListener("click", async () => {
  const url = new URL(location.href);
  url.search = `?seed=${round.seed}&shoppers=${round.crowd}`;
  try { await navigator.clipboard.writeText(url.href); els.share.textContent = "Link copied"; }
  catch { prompt("Copy this challenge link:", url.href); }
  setTimeout(() => { els.share.textContent = "Copy challenge link"; }, 1800);
});

// ---------- the end ----------
function confetti(host) {
  if (reduceMotion) return;
  const colors = ["var(--k-cart)", "var(--k-order)", "var(--k-reserve)", "var(--k-restock)", "var(--violet)"];
  const box = el("div", "confetti");
  for (let i = 0; i < 40; i++) {
    const c = el("i"); c.style.background = colors[i % colors.length]; c.style.left = `${5 + Math.random() * 90}%`; box.append(c);
    c.animate([{ transform: "translate(0,0) rotate(0)", opacity: 1 }, { transform: `translate(${(Math.random() - .5) * 260}px, ${180 + Math.random() * 140}px) rotate(${Math.random() * 720}deg)`, opacity: 0 }],
      { duration: 1200 + Math.random() * 700, easing: "cubic-bezier(.2,.6,.4,1)", delay: Math.random() * 150 });
  }
  host.append(box); setTimeout(() => box.remove(), 2300);
}

function showEnd(r) {
  running = false;
  els.dock.hidden = true;
  els.hud.classList.add("over"); // stop pinning the scoreboard so it doesn't cover the results
  cancelAnimationFrame(timeRaf);
  renderShop(); renderBag();
  const me = r.you, n = r.standings.length, winner = r.standings[0];
  els.end.hidden = false;
  els.endEyebrow.textContent = r.soldOutAt != null ? `Sold out in ${secs(r.soldOutAt)}` : "Time's up";
  els.endT.textContent = money(me.score);
  els.endRank.textContent = "";
  els.endRank.append(me.score > 0 ? el("b", "", `${ordinal(r.rank)} of ${n}`) : el("b", "", "No score this time"), ` · seed ${r.seed} · ${r.crowd} shoppers`);

  const best = loadBest(), key = String(r.crowd), prev = best[key];
  if (me.score > 0 && (!prev || me.score > prev.score)) {
    best[key] = { score: me.score, rank: r.rank, seed: r.seed }; saveBest(best);
    els.endBest.textContent = prev ? `New best with ${r.crowd} shoppers (was ${money(prev.score)}).` : `Your first score with ${r.crowd} shoppers.`;
  } else els.endBest.textContent = prev ? `Your best with ${r.crowd} shoppers: ${money(prev.score)} (seed ${prev.seed}).` : "";
  if (r.rank === 1 && me.score > 0) confetti(els.end);

  // breakdown
  els.breakdown.textContent = "";
  const card = (k, v, small) => { const d = el("div"); d.append(el("dt", "", k)); const dd = el("dd", "", v); if (small) dd.append(el("small", "", small)); d.append(dd); els.breakdown.append(d); };
  card("Items secured", money(me.value), me.secured.map(s => `${s.quantity} × ${s.title}`).join(", ") || "none");
  card("Look bonus", money(me.looks * LOOK_BONUS), `${me.looks} complete look${me.looks === 1 ? "" : "s"}`);
  card("Orders placed", String(me.orders), `${me.failed} checkout${me.failed === 1 ? "" : "s"} failed`);
  card("Waiting in the queue", secs(me.waitMs), `across ${me.requests} requests`);
  card("Busiest moment", `${r.peakQueue} requests`, `in flight at once; the server handles ${game.slots}`);

  // lessons
  els.lessons.textContent = "";
  const lesson = html => { const li = el("li"); li.innerHTML = html; els.lessons.append(li); };
  const seen = new Set();
  for (const f of fails) {
    if (seen.has(f.why)) continue; seen.add(f.why);
    if (f.item) lesson(`A checkout failed at the very last request because <b>${f.why.replace(" sold out first", "")}</b> sold out while you were paying. Your bag never held it: this store only reserves stock when the order is placed. A store that reserves at add-to-cart would have held it for you, at the cost of stock sitting in abandoned bags.`);
    else lesson(`A checkout was still running when the sale ended, so it failed at the last step.`);
  }
  const waitShare = me.requests ? me.waitMs / Math.max(1, me.requests) : 0;
  if (me.waitMs > 800) lesson(`You spent <b>${secs(me.waitMs)}</b> waiting in the queue. With ${r.crowd} shoppers, the server's ${game.slots} slots were often full (up to ${r.peakQueue} requests in flight), and every one of your 7 checkout requests had to wait its turn.`);
  else if (me.requests) lesson(`Your requests barely queued (${secs(me.waitMs)} in total). Try a bigger crowd to see the server fill up.`);
  if (me.looks > 0) lesson(`Your ${me.looks} complete look${me.looks === 1 ? "" : "s"} earned <b>${money(me.looks * LOOK_BONUS)}</b> on top of the items.`);
  else if (me.secured.length) {
    const have = new Set(me.secured.map(s => s.cat)); const missing = ["top", "bottom", "accessory"].filter(c => !have.has(c)).map(c => CAT[c]);
    lesson(`No complete look this time: adding ${missing.join(" and ")} would have earned another ${money(LOOK_BONUS)}.`);
  }
  if (!me.orders && !fails.length) lesson(`You didn't complete a checkout. Checking out takes 7 requests, so grab one or two items and check out early, then go back for more.`);
  if (r.rank > 1 && winner.score > 0) lesson(`${winner.label} won with <b>${money(winner.score)}</b>${winner.looks ? `, including ${winner.looks} look${winner.looks === 1 ? "" : "s"}` : ""}${winner.orders > 1 ? ` over ${winner.orders} orders` : ""}.`);

  lastResult = r;
  drawCharts(r);

  // final standings
  els.final.textContent = "";
  const top = r.standings.slice(0, 8), rows = top.some(s => s.id === "you") ? top : [...top, null, r.standings.find(s => s.id === "you")];
  rows.forEach(s => {
    if (!s) { els.final.append(el("li", "gap", "⋯")); return; }
    const li = el("li", s.id === "you" ? "you" : "");
    const name = el("span", "", s.label); if (s.looks) name.append(el("span", "lk", `${s.looks} look${s.looks === 1 ? "" : "s"}`));
    li.append(el("span", "r", String(r.standings.indexOf(s) + 1)), name, el("span", "s", money(s.score)));
    els.final.append(li);
  });
  renderBests();
  hideStaleTip();
  if (!reduceMotion) els.end.animate([{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }], { duration: 450, easing: "ease-out" });
  els.end.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
}

let lastResult = null;
function drawCharts(r) {
  const last = [...checkouts].reverse().find(c => c.spans.length) || null;
  renderWaterfall(els.waterfall, last, kindOf);
  if (!last) els.waterfall.firstChild.textContent = "You didn't check out this round, so there's nothing to break down.";
  els.wfMeta.textContent = last ? `${last.ok ? "succeeded" : "failed"} · ${last.spans.length} requests · ${secs(last.spans.reduce((s, sp) => s + Math.max(0, (sp.begin ?? sp.end) - sp.start), 0))} of it queued` : "";
  renderTimeline(els.timeline, { spans: [...spans.values()], events, queue, capacity: game.slots, kindOf, from: startedAt - 300, to: r.endedAt, zero: startedAt });
}
let resizeT;
new ResizeObserver(() => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (lastResult && !els.end.hidden && !running) drawCharts(lastResult); }, 150); }).observe(els.end);

// When embedded in a page, report height so the frame fits.
if (window.parent !== window) {
  const post = () => window.parent.postMessage({ type: "flash-sale-height", height: Math.ceil(document.querySelector(".app").getBoundingClientRect().bottom + scrollY) }, location.origin);
  new ResizeObserver(post).observe(document.body); post();
}
window.addEventListener("storage", e => { if (e.key === "theme" && e.newValue) document.documentElement.dataset.theme = e.newValue; });
