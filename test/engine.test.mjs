import { test } from "node:test";
import assert from "node:assert/strict";
import { createGame, virtualClock, looksIn, stockFor, catalogFor, SAMPLE_CATALOG, LOOK_BONUS } from "../game/engine.js";

async function play(opts, you) {
  const clock = virtualClock(1_000_000);
  const g = createGame({ ...opts, clock });
  const trace = [];
  g.on("event", e => trace.push(`${e.at}|${e.type}|${e.title}`));
  const done = g.start();
  if (you) you(g, clock);
  await clock.run();
  return { res: await done, trace, g };
}

test("the same seed replays the same round exactly", async () => {
  const a = await play({ crowd: 20, seed: 4242 });
  const b = await play({ crowd: 20, seed: 4242 });
  assert.deepEqual(a.trace, b.trace);
  assert.deepEqual(a.res.standings, b.res.standings);
});

test("different seeds give different crowds", async () => {
  const a = await play({ crowd: 20, seed: 1 });
  const b = await play({ crowd: 20, seed: 2 });
  assert.notDeepEqual(a.trace, b.trace);
});

test("stock never goes negative and nothing sells twice", async () => {
  for (const seed of [3, 17, 99, 2024]) {
    const { res, g } = await play({ crowd: 30, seed });
    const catalog = catalogFor(seed);
    const sold = Object.fromEntries(catalog.map(p => [p.id, 0]));
    for (const p of g.players().values()) for (const s of p.secured) sold[s.productId] += s.quantity;
    const start = stockFor(30, catalog);
    for (const p of catalog) {
      assert.ok(res.stockLeft[p.id] >= 0, `${p.id} went negative`);
      assert.equal(sold[p.id] + res.stockLeft[p.id], start[p.id], `${p.id} sold count doesn't match stock`);
    }
  }
});

test("score = value of items secured + a bonus per complete look", async () => {
  const { g } = await play({ crowd: 25, seed: 7 });
  for (const p of g.players().values()) {
    const value = p.secured.reduce((s, i) => s + i.unit_price * i.quantity, 0);
    assert.equal(p.value, value);
    assert.equal(g.scoreOf(p.id), value + looksIn(p.secured) * LOOK_BONUS);
  }
});

test("a look needs a top, a bottom and an accessory", () => {
  assert.equal(looksIn([{ cat: "top", quantity: 2 }, { cat: "bottom", quantity: 1 }, { cat: "accessory", quantity: 3 }]), 1);
  assert.equal(looksIn([{ cat: "top", quantity: 2 }, { cat: "accessory", quantity: 2 }]), 0);
});

test("if an item sells out mid-checkout, the whole order fails and the bag is unchanged", async () => {
  // One bag in stock; you and one shopper both want it. The shopper's seed makes it check out first.
  let yourError = null, bagAfter = null;
  const stock = Object.fromEntries(SAMPLE_CATALOG.map(p => [p.id, p.id === "leather-mini-bag" ? 1 : 5]));
  const { res } = await play({ crowd: 0, seed: 1, stock, catalog: SAMPLE_CATALOG }, async (g, clock) => {
    await g.addToBag("leather-mini-bag");
    await g.addToBag("linen-blazer");
    // someone else buys the last bag while you're still at the shipping step
    const p = g.products().find(x => x.id === "leather-mini-bag");
    const checking = g.checkout().catch(e => { yourError = e.message; });
    await clock.sleep(300);
    p.stock = 0;
    await checking;
    bagAfter = g.cart().items.map(i => `${i.productId}×${i.quantity}`);
  });
  assert.match(yourError, /Leather Mini Bag sold out first/);
  assert.deepEqual(bagAfter, ["leather-mini-bag×1", "linen-blazer×1"]);
  assert.equal(res.you.value, 0);
  assert.equal(res.you.failed, 1);
});

test("the round ends when everything has sold out", async () => {
  const { res } = await play({ crowd: 30, seed: 5, durationMs: 120000 });
  if (res.soldOutAt != null) assert.ok(res.endedAt - res.startedAt < 120000);
  assert.ok(res.standings.length === 31);
});

test("the seed decides the drop: same seed, same pieces and prices; always two of each category", () => {
  assert.deepEqual(catalogFor(42), catalogFor(42));
  const drops = [1, 2, 3, 4, 5, 99, 2024].map(catalogFor);
  assert.ok(new Set(drops.map(d => JSON.stringify(d.map(p => [p.id, p.price])))).size > 5, "different seeds give different drops");
  for (const d of drops) {
    assert.equal(d.length, 6);
    for (const cat of ["top", "bottom", "accessory"]) assert.equal(d.filter(p => p.cat === cat).length, 2);
    assert.equal(new Set(d.map(p => p.id)).size, 6);
    assert.equal(new Set(d.map(p => p.subtitle)).size, 6);
    for (const p of d) assert.ok(Number.isInteger(p.price) && p.price > 0 && /^#[0-9A-F]{6}$/i.test(p.swatch));
    const byPrice = [...d].sort((a, b) => b.price - a.price);
    assert.ok(byPrice[0].scarcity >= byPrice[5].scarcity, "pricier pieces are scarcer");
  }
});
