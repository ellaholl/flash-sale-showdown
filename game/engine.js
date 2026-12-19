// Flash Sale Showdown: the game engine. No DOM here, so it runs in the browser and in tests.
//
// It models a typical online store during a flash sale (no particular platform):
//  - Checking out takes 7 API requests: address, shipping rates, shipping choice, tax,
//    payment intent, payment authorization, and placing the order.
//  - The server handles `slots` requests at a time; the rest wait in a queue.
//  - A cart doesn't hold stock ("reserve at checkout", the common default). Stock is checked
//    and reserved only when the order is placed. If any item has sold out by then,
//    the whole order fails and the cart stays as it was.
//  - Every simulated shopper draws its choices and timings from its own seeded sequence,
//    and the game runs on an injectable clock, so a seed replays the same crowd exactly.
//
//  - The seed also decides the drop itself: which pieces, their colours and their prices (catalogFor).
//
// Score = value of the items you secured + $100 for each complete look (a top, a bottom and a bag or accessory).

// The sample drop used by the tests. A real round draws its own drop from the seed (catalogFor below).
export const SAMPLE_CATALOG = [
  { id: "leather-mini-bag", title: "Leather Mini Bag", subtitle: "Cognac", cat: "accessory", price: 184, swatch: "#A8642F", scarcity: 6 },
  { id: "linen-blazer", title: "Linen Blazer", subtitle: "Oat", cat: "top", price: 148, swatch: "#D9CBB0", scarcity: 5 },
  { id: "wide-leg-trouser", title: "Wide-Leg Trouser", subtitle: "Charcoal", cat: "bottom", price: 118, swatch: "#4A4A52", scarcity: 5 },
  { id: "silk-slip-skirt", title: "Silk Slip Skirt", subtitle: "Champagne", cat: "bottom", price: 96, swatch: "#E8D3B4", scarcity: 4 },
  { id: "cat-eye-sunglasses", title: "Cat-Eye Sunglasses", subtitle: "Tortoise", cat: "accessory", price: 64, swatch: "#6B4A2E", scarcity: 4 },
  { id: "ribbed-knit-tank", title: "Ribbed Knit Tank", subtitle: "Rose", cat: "top", price: 42, swatch: "#E7A9B4", scarcity: 3 },
];

// Everything a drop can contain: [name, lowest price, highest price] per category, and the colourways.
const POOL = {
  top: [["Linen Blazer", 120, 180], ["Ribbed Knit Tank", 32, 58], ["Silk Camisole", 58, 98], ["Cropped Cardigan", 68, 118], ["Poplin Shirt", 64, 110], ["Cashmere Crewneck", 140, 220], ["Corset Top", 48, 88]],
  bottom: [["Wide-Leg Trouser", 98, 148], ["Silk Slip Skirt", 78, 128], ["Pleated Midi Skirt", 88, 138], ["Barrel Jeans", 98, 168], ["Tailored Shorts", 58, 92], ["Satin Cargo Pants", 88, 140]],
  accessory: [["Leather Mini Bag", 150, 240], ["Cat-Eye Sunglasses", 48, 96], ["Woven Tote", 68, 128], ["Pearl Hoops", 38, 78], ["Silk Scarf", 42, 88], ["Ballet Flats", 98, 168], ["Shoulder Bag", 120, 210]],
};
const COLOURS = [["Cognac", "#A8642F"], ["Oat", "#D9CBB0"], ["Charcoal", "#4A4A52"], ["Champagne", "#E8D3B4"], ["Tortoise", "#6B4A2E"], ["Rose", "#E7A9B4"], ["Sage", "#A7B59A"], ["Butter", "#F1DC98"], ["Navy", "#2F3C5C"], ["Cherry", "#9E2B3A"], ["Ivory", "#F3ECDD"], ["Chocolate", "#4E3426"], ["Powder Blue", "#B8CDE0"], ["Lilac", "#C9B6DE"]];
const SCARCITY_BY_PRICE = [6, 5, 5, 4, 4, 3]; // the priciest piece is the scarcest
const slug = t => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// The seed decides the drop: two tops, two bottoms and two accessories (so complete looks are always possible),
// their colours and their prices. Same seed, same drop, so a challenge link replays the same round.
export function catalogFor(seed) {
  const r = seeded((Math.imul(seed >>> 0, 2654435761) ^ 0x5bd1e995) >>> 0);
  const take = (list, n) => { const pool = [...list], out = []; while (out.length < n) out.push(pool.splice(Math.floor(r() * pool.length), 1)[0]); return out; };
  const colours = take(COLOURS, 6);
  const items = ["top", "bottom", "accessory"].flatMap(cat => take(POOL[cat], 2).map(([title, lo, hi]) => ({ title, cat, price: Math.round((lo + r() * (hi - lo)) / 2) * 2 })));
  items.forEach((it, i) => { it.subtitle = colours[i][0]; it.swatch = colours[i][1]; it.id = slug(it.title); });
  [...items].sort((a, b) => b.price - a.price).forEach((it, i) => { it.scarcity = SCARCITY_BY_PRICE[i]; });
  return take(items, items.length); // shuffle the shelf order too
}
export const LOOK_BONUS = 100;
export const LIMIT_PER_ITEM = 2;
export const CHECKOUT_STEPS = [
  ["PUT /cart/address", 110, 180, "email + address"],
  ["GET /shipping-rates", 60, 110],
  ["PUT /cart/shipping", 120, 200],
  ["POST /tax/quote", 50, 90],
  ["POST /payments/intent", 90, 150],
  ["POST /payments/authorize", 110, 180],
  ["POST /orders", 320, 520],
];

// mulberry32: small seeded random number generator.
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const realClock = () => ({ now: () => Date.now(), sleep: ms => new Promise(r => setTimeout(r, Math.max(0, ms))) });

// A clock that jumps straight to the next timer: whole rounds play instantly, in exactly the same order every time.
export function virtualClock(start = 0) {
  let t = start, seq = 0;
  const timers = [];
  const flush = () => new Promise(r => (typeof setImmediate === "function" ? setImmediate(r) : setTimeout(r, 0)));
  return {
    now: () => t,
    sleep: ms => new Promise(r => timers.push({ at: t + Math.max(0, ms), r, seq: seq++ })),
    async run() {
      await flush();
      while (timers.length) {
        timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
        const next = timers.shift();
        t = next.at;
        next.r();
        await flush();
      }
    },
  };
}

// How a look is counted: one top, one bottom and one bag or accessory per look.
export function looksIn(items) {
  const n = cat => items.filter(i => i.cat === cat).reduce((s, i) => s + i.quantity, 0);
  return Math.min(n("top"), n("bottom"), n("accessory"));
}

export function stockFor(crowd, catalog = SAMPLE_CATALOG) {
  return Object.fromEntries(catalog.map(p => [p.id, Math.max(1, Math.ceil(crowd / p.scarcity))]));
}

export function createGame({ crowd = 12, seed = 1, durationMs = 45000, slots = 4, clock = realClock(), stock, catalog = catalogFor(seed) } = {}) {
  const listeners = {};
  const on = (type, fn) => { (listeners[type] ||= new Set()).add(fn); return () => listeners[type].delete(fn); };
  const fire = (type, x) => listeners[type]?.forEach(f => f(x));
  let idSeq = 0;
  const uid = p => `${p}${++idSeq}`;

  const initial = stock || stockFor(crowd, catalog);
  const products = catalog.map(p => ({ ...p, stock: initial[p.id] ?? 0, initialStock: initial[p.id] ?? 0 }));
  const byId = id => products.find(p => p.id === id);
  let startedAt = null, endsAt = null, closed = false, soldOutAt = null, orderNo = 1041, ended = false;

  // ---------- players ----------
  const players = new Map();
  const mkPlayer = (id, label, rng) => ({ id, label, rng, cart: new Map(), secured: [], value: 0, orders: 0, failed: 0, waitMs: 0, requests: 0, state: "arriving", firstOrderAt: null, busy: false });
  const you = mkPlayer("you", "You", null);
  players.set("you", you);
  for (let n = 1; n <= crowd; n++) players.set(`s${n}`, mkPlayer(`s${n}`, `Shopper ${n}`, seeded(seed * 7919 + n * 104729)));
  const setState = (p, state) => { p.state = state; fire("player", { id: p.id, state }); };
  const scoreOf = p => p.value + looksIn(p.secured) * LOOK_BONUS;
  const standings = () => [...players.values()]
    .map(p => ({ id: p.id, label: p.label, value: p.value, looks: looksIn(p.secured), score: scoreOf(p), orders: p.orders, failed: p.failed, firstOrderAt: p.firstOrderAt }))
    .sort((a, b) => b.score - a.score || (a.firstOrderAt ?? Infinity) - (b.firstOrderAt ?? Infinity) || (a.id === "you" ? -1 : b.id === "you" ? 1 : 0));

  // ---------- the server: `slots` at a time, the rest wait ----------
  let busy = 0, peak = 0;
  const waiting = [];
  const queueChanged = () => { const depth = busy + waiting.length; peak = Math.max(peak, depth); fire("queue", { busy, waiting: waiting.length, depth, peak, t: clock.now() }); };
  async function request(p, label, min, max) {
    const span = { id: uid("r"), label, who: p.id === "you" ? "you" : "shopper", shopper: p.id === "you" ? null : Number(p.id.slice(1)), start: clock.now(), begin: null, end: null, ok: true };
    p.requests++;
    fire("trace", span);
    if (busy >= slots) await new Promise(r => { waiting.push(r); queueChanged(); });
    busy++; queueChanged();
    span.begin = clock.now();
    p.waitMs += span.begin - span.start;
    fire("trace", span);
    const r = p.rng || Math.random;
    await clock.sleep(min + r() * (max - min));
    return ok => {
      busy--; span.end = clock.now(); span.ok = ok !== false;
      const next = waiting.shift(); if (next) next();
      queueChanged(); fire("trace", span);
    };
  }
  const call = async (p, label, min, max) => (await request(p, label, min, max))(true);
  const emit = e => fire("event", { id: uid("e"), at: clock.now(), ...e, mine: e.player === "you", shopper: e.player === "you" ? null : Number(e.player.slice(1)) });

  // ---------- cart actions (the same for you and the shoppers) ----------
  const cartCount = p => [...p.cart.values()].reduce((s, q) => s + q, 0);
  const cartItems = p => [...p.cart].map(([id, quantity]) => { const pr = byId(id); return { productId: id, title: pr.title, cat: pr.cat, quantity, unit_price: pr.price }; });
  const guard = () => { if (closed) throw new Error("The sale has ended"); if (startedAt == null) throw new Error("The sale hasn't started yet"); };

  async function add(p, id) {
    guard();
    const pr = byId(id), q = p.cart.get(id) ?? 0;
    if (!pr) throw new Error("That item isn't in the drop");
    if (pr.stock <= 0) throw new Error(`${pr.title} is sold out`);
    if (q >= LIMIT_PER_ITEM) throw new Error(`Limit ${LIMIT_PER_ITEM} ${pr.title} per order`);
    if (!p.cartOpen) {
      await call(p, "POST /cart", 90, 160);
      p.cartOpen = true;
      emit({ type: "cart.created", player: p.id, title: `${p.label} opened a bag` });
    }
    await call(p, "POST /cart/items", 120, 220);
    p.cart.set(id, (p.cart.get(id) ?? 0) + 1);
    if (p.state === "arriving") setState(p, "shopping");
    emit({ type: "cart.updated", player: p.id, title: `${p.label} added ${pr.title}` });
    fire("cart", { id: p.id });
  }
  async function remove(p, id, all = false) {
    const q = p.cart.get(id) ?? 0;
    if (!q) throw new Error("That item isn't in the bag");
    const whole = all || q === 1;
    await call(p, whole ? "DELETE /cart/items/:id" : "PATCH /cart/items/:id", 100, 180);
    if (whole) p.cart.delete(id); else p.cart.set(id, q - 1);
    emit({ type: "cart.updated", player: p.id, title: `${p.label} ${whole ? "removed" : "took one fewer"} ${byId(id).title}` });
    fire("cart", { id: p.id });
  }
  async function checkout(p) {
    guard();
    if (!p.cart.size) throw new Error("Your bag is empty");
    setState(p, "checkout");
    for (const [label, min, max] of CHECKOUT_STEPS.slice(0, -1)) {
      await call(p, label, min, max);
      if (label === "PUT /cart/address" || label === "PUT /cart/shipping") emit({ type: "cart.updated", player: p.id, title: `${p.label} ${label.endsWith("address") ? "added an address" : "chose shipping"}` });
    }
    const [label, min, max] = CHECKOUT_STEPS[CHECKOUT_STEPS.length - 1];
    const finish = await request(p, label, min, max);
    // Placing the order: stock is checked and reserved now, not when the item went in the bag.
    const lines = [...p.cart].map(([id, q]) => [byId(id), q]);
    const short = lines.find(([pr, q]) => pr.stock < q);
    if (closed || short) {
      finish(false);
      p.failed++;
      setState(p, "shopping");
      const why = closed ? "the sale had ended" : `${short[0].title} sold out first`;
      fire("failed", { player: p.id, at: clock.now(), why, item: short?.[0].id ?? null });
      throw new Error(`Checkout failed: ${why}. Your bag is unchanged.`);
    }
    lines.forEach(([pr, q]) => { pr.stock -= q; });
    finish(true);
    const value = lines.reduce((s, [pr, q]) => s + pr.price * q, 0);
    const before = looksIn(p.secured);
    lines.forEach(([pr, q]) => {
      const have = p.secured.find(s => s.productId === pr.id);
      if (have) have.quantity += q; else p.secured.push({ productId: pr.id, title: pr.title, cat: pr.cat, quantity: q, unit_price: pr.price });
    });
    p.value += value; p.orders++; p.firstOrderAt ??= clock.now() - startedAt;
    p.cart.clear(); p.cartOpen = false;
    const display_id = orderNo++;
    const newLooks = looksIn(p.secured) - before;
    emit({ type: "order.placed", player: p.id, title: `${p.label}: order #${display_id}`, detail: `$${value}${newLooks > 0 ? ` + $${newLooks * LOOK_BONUS} look bonus` : ""}`, value });
    lines.forEach(([pr, q]) => emit({ type: "stock.reserved", player: p.id, title: `Reserved ${q} × ${pr.title}` }));
    setState(p, "bought");
    fire("stock", products);
    fire("cart", { id: p.id });
    fire("score", standings());
    if (!soldOutAt && products.every(x => x.stock === 0)) { soldOutAt = clock.now() - startedAt; endSoon(); }
    return { display_id, value, newLooks };
  }

  // ---------- simulated shoppers ----------
  async function shopper(p) {
    const R = p.rng;
    const rand = (a, b) => a + R() * (b - a);
    // A strategy drawn from the seed: what they like, how fast they are, how greedy.
    const pricey = R() < 0.55, greedy = R() < 0.35, speed = rand(0.5, 1.3), rounds = 1 + (R() < 0.6 ? 1 : 0) + (R() < 0.3 ? 1 : 0) + (R() < 0.1 ? 1 : 0);
    const think = () => clock.sleep(rand(250, 1200) * speed);
    const prefs = [...products].map(x => ({ x, w: (pricey ? x.price : 200 - x.price) * rand(0.3, 1.7) })).sort((a, b) => b.w - a.w).map(o => o.x.id);
    await clock.sleep(rand(0, 3000));
    setState(p, "shopping");
    for (let round = 0; round < rounds && !closed; round++) {
      if (round > 0) setState(p, "shopping");
      const want = 1 + (R() < 0.5 ? 1 : 0) + (R() < 0.2 ? 1 : 0);
      const picks = prefs.filter(id => byId(id).stock > 0).slice(0, want);
      if (!picks.length) break;
      try {
        for (const id of picks) { await add(p, id); if (greedy && R() < 0.5 && byId(id).stock > 1) await add(p, id); await think(); }
        // Retry after a failed checkout: drop what sold out, try again with the rest.
        for (let attempt = 0; attempt < 3 && p.cart.size && !closed; attempt++) {
          try { await checkout(p); break; }
          catch (e) {
            if (closed) break;
            for (const [id] of [...p.cart]) if (byId(id).stock < (p.cart.get(id) ?? 0)) await remove(p, id, true);
            await think();
          }
        }
      } catch { /* sold out before they could add it, or the sale ended */ }
      await think();
    }
    if (p.state !== "bought") setState(p, p.orders ? "bought" : "missed");
  }

  // ---------- the round ----------
  let endTimer = null, resolveEnd;
  const done = new Promise(r => { resolveEnd = r; });
  function endSoon() { if (!closed) { closed = true; fire("closed", { at: clock.now() - startedAt, soldOut: soldOutAt != null }); } }
  async function finishRound() {
    while (busy + waiting.length > 0) await clock.sleep(50); // let requests already in the server finish
    if (ended) return;
    ended = true;
    const st = standings();
    const res = {
      seed, crowd, durationMs, startedAt, endedAt: clock.now(), soldOutAt,
      standings: st, rank: st.findIndex(s => s.id === "you") + 1,
      you: { ...st.find(s => s.id === "you"), failed: you.failed, waitMs: you.waitMs, requests: you.requests, secured: you.secured },
      stockLeft: Object.fromEntries(products.map(p => [p.id, p.stock])),
      totalStock: products.reduce((s, p) => s + p.initialStock, 0),
      peakQueue: peak,
    };
    fire("end", res);
    resolveEnd(res);
  }

  return {
    products: () => products,
    players: () => players,
    standings,
    cart: () => ({ items: cartItems(you), count: cartCount(you), total: cartItems(you).reduce((s, i) => s + i.unit_price * i.quantity, 0), currency: "usd" }),
    secured: () => you.secured,
    scoreOf: id => scoreOf(players.get(id)),
    timeLeft: () => (endsAt == null ? durationMs : Math.max(0, endsAt - clock.now())),
    isClosed: () => closed,
    slots,
    on,
    addToBag: id => add(you, id),
    removeFromBag: (id, { all = false } = {}) => remove(you, id, all),
    async clearBag() { if (!you.cart.size) throw new Error("Your bag is already empty"); for (const id of [...you.cart.keys()]) await remove(you, id, true); },
    checkout: () => checkout(you),
    // Starts the round. Resolves with the results when it ends.
    start() {
      startedAt = clock.now(); endsAt = startedAt + durationMs;
      fire("start", { startedAt, endsAt, stock: initial });
      for (const p of players.values()) fire("player", { id: p.id, state: "arriving" });
      const bots = [...players.values()].filter(p => p !== you).map(shopper);
      (async () => { await clock.sleep(durationMs); endSoon(); })();
      (async () => {
        // the round ends when time is up or everything has sold out
        while (!closed) await clock.sleep(100);
        await Promise.race([Promise.all(bots), clock.sleep(4000)]);
        await finishRound();
      })();
      return done;
    },
  };
}
