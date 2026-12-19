// Two small SVG charts, drawn by hand (no library):
//   renderWaterfall: one action, step by step: each Store API request as a bar, each event as a dot when it reached the feed
//   renderTimeline:  the last two minutes: your requests and every event, one lane per event name, so bursts show up as clusters
const NS = "http://www.w3.org/2000/svg";
const svgEl = (tag, attrs = {}, text) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text != null) n.textContent = text;
  return n;
};
const fmtMs = ms => (ms >= 1000 ? `${(ms / 1000).toFixed(ms % 1000 ? 1 : 0)} s` : `${Math.round(ms)} ms`);
const fit = (text, px, charPx = 6.7) => { const max = Math.floor(px / charPx); return text.length > max ? text.slice(0, max - 1) + "…" : text; };
function niceStep(max, maxTicks = 6) {
  for (const s of [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000]) if (max / s <= maxTicks) return s;
  return 20000;
}

// ---------- shared hover tooltip (also on keyboard focus) ----------
let tip = null, tipOwner = null;
function tipEl() {
  if (!tip) { tip = document.createElement("div"); tip.className = "tip"; tip.setAttribute("role", "tooltip"); tip.hidden = true; document.body.append(tip); }
  return tip;
}
function place(x, y) {
  const t = tipEl();
  t.style.left = `${Math.max(8, Math.min(x + 12, innerWidth - t.offsetWidth - 8))}px`;
  t.style.top = `${Math.max(8, y - t.offsetHeight - 12)}px`;
}
function hint(node, text) {
  node.setAttribute("tabindex", "0");
  node.setAttribute("aria-label", text);
  const show = () => { const t = tipEl(); t.textContent = text; t.hidden = false; tipOwner = node; };
  node.addEventListener("pointerenter", e => { show(); place(e.clientX, e.clientY); });
  node.addEventListener("pointermove", e => place(e.clientX, e.clientY));
  node.addEventListener("pointerleave", () => { tipEl().hidden = true; tipOwner = null; });
  node.addEventListener("focus", () => { show(); const r = node.getBoundingClientRect(); place(r.right, r.top); });
  node.addEventListener("blur", () => { tipEl().hidden = true; tipOwner = null; });
}
export function hideStaleTip() { if (tipOwner && !tipOwner.isConnected) { tipEl().hidden = true; tipOwner = null; } }

const empty = (host, text) => { const p = document.createElement("p"); p.className = "chart-empty"; p.textContent = text; host.append(p); };

// ---------- one action, step by step ----------
export function renderWaterfall(host, action, kindOf) {
  host.textContent = "";
  if (!action) { empty(host, "Add something to your bag to see each request it makes and when each event reaches the feed."); return; }
  const now = Date.now();
  const rows = [
    ...action.spans.map(sp => ({ type: "req", label: sp.label, start: sp.start - action.t0, begin: (sp.begin ?? sp.end ?? now) - action.t0, end: (sp.end ?? now) - action.t0, done: sp.end != null, ok: sp.ok, queued: sp.begin != null || sp.end == null })),
    ...action.events.map(ev => ({ type: "event", label: kindOf(ev.type).event, start: ev.arrived - action.t0, ev })),
  ].sort((a, b) => a.start - b.start || (a.type === "req" ? -1 : 1));

  const W = Math.max(320, host.clientWidth || 600);
  const labelW = Math.round(Math.min(250, Math.max(140, W * 0.36)));
  const rowH = 22, top = 6, axisH = 24, right = 14;
  const H = top + rows.length * rowH + axisH;
  const maxT = Math.max(200, ...rows.map(r => r.end ?? r.start));
  const step = niceStep(maxT);
  const domain = Math.ceil(maxT / step) * step;
  const plotW = W - labelW - right;
  const x = t => labelW + (Math.max(0, t) / domain) * plotW;

  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: "chart", role: "group",
    "aria-label": `${action.name}: ${action.spans.length} requests and ${action.events.length} events over ${fmtMs(maxT)}` });
  for (let t = 0; t <= domain; t += step) {
    svg.append(svgEl("line", { x1: x(t), x2: x(t), y1: top, y2: H - axisH + 4, class: "grid" }));
    svg.append(svgEl("text", { x: x(t), y: H - 6, class: "tick", "text-anchor": t === 0 ? "start" : t === domain ? "end" : "middle" }, fmtMs(t)));
  }
  rows.forEach((r, i) => {
    const cy = top + i * rowH + rowH / 2;
    svg.append(svgEl("text", { x: labelW - 10, y: cy + 4, class: r.type === "req" ? "rl" : "rl rl-ev", "text-anchor": "end" }, fit(r.label, labelW - 14)));
    if (r.type === "req") {
      const waitMs = Math.max(0, r.begin - r.start);
      const g = svgEl("g", { class: "req-g" });
      if (waitMs > 1) g.append(svgEl("rect", { x: x(r.start), y: cy - 4, width: Math.max(2, x(r.begin) - x(r.start) - 2), height: 8, rx: 3, class: "queued" }));
      if (r.end > r.begin) g.append(svgEl("rect", { x: x(r.begin), y: cy - 5, width: Math.max(4, x(r.end) - x(r.begin)), height: 10, rx: 4,
        class: `req${r.ok === false ? " bad" : ""}${r.done ? "" : " pending"}` }));
      svg.append(g);
      hint(g, `${r.label}: ${r.done ? `${fmtMs(r.end - r.start)} total` : "in progress"}${waitMs > 1 ? `, ${fmtMs(waitMs)} waiting in the queue` : ""}${r.ok === false ? " (failed)" : ""}`);
    } else {
      const dot = svgEl("circle", { cx: x(r.start), cy, r: 5, class: "evdot", style: `fill:${kindOf(r.ev.type).color}` });
      svg.append(dot);
      hint(dot, `${r.label} reached the feed at ${fmtMs(r.start)}: ${r.ev.title}`);
    }
  });
  host.append(svg);
}

// ---------- one whole flash sale round ----------
export const LANES = ["cart.created", "cart.updated", "order.placed", "stock.reserved", "stock.updated"];

// from/to: the window to draw (ms timestamps); zero: the moment the bags dropped (axis reads "seconds since the drop").
export function renderTimeline(host, { spans, events, queue = [], capacity = null, kindOf, from, to, zero = from, zeroLabel = "drop" }) {
  host.textContent = "";
  const used = new Set(events.map(e => kindOf(e.type).event));
  const lanes = [
    { key: "you", label: "Your requests" },
    ...(spans.some(sp => sp.who === "shopper") ? [{ key: "shopper", label: "Shoppers' requests" }] : []),
    ...LANES.filter(k => used.has(k) || k !== "stock.updated").map(k => ({ key: k, label: k })),
  ];
  const W = Math.max(320, host.clientWidth || 600);
  const labelW = Math.round(Math.min(190, Math.max(130, W * 0.27)));
  const bandH = capacity ? 54 : 0, laneH = 22, top = 6, axisH = 24, right = 14;
  const lanesTop = top + bandH + (bandH ? 8 : 0);
  const H = lanesTop + lanes.length * laneH + axisH;
  const plotW = W - labelW - right;
  const x = t => labelW + ((Math.min(to, Math.max(from, t)) - from) / (to - from)) * plotW;
  const laneY = key => lanesTop + lanes.findIndex(l => l.key === key) * laneH + laneH / 2;

  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: "chart", role: "group",
    "aria-label": `Requests and events from ${Math.round((from - zero) / 1000)} to ${Math.round((to - zero) / 1000)} seconds` });

  const spanS = (to - from) / 1000;
  const every = [1, 2, 5, 10, 15, 30, 60].find(e => spanS / e <= 8) || 120;
  for (let s = Math.ceil((from - zero) / 1000 / every) * every; zero + s * 1000 <= to; s += every) {
    const t = zero + s * 1000;
    svg.append(svgEl("line", { x1: x(t), x2: x(t), y1: top, y2: H - axisH + 4, class: s === 0 ? "grid zero" : "grid" }));
    svg.append(svgEl("text", { x: x(t), y: H - 6, class: "tick", "text-anchor": "middle" }, s === 0 ? zeroLabel : `${s} s`));
  }

  // Queue depth: requests in the server or waiting for it. Above the dashed line, requests queue.
  if (capacity) {
    const pts = queue.filter(q => q.t >= from - 5000 && q.t <= to);
    const maxD = Math.max(capacity * 2, ...pts.map(q => q.depth));
    const y = d => top + bandH - (d / maxD) * bandH;
    svg.append(svgEl("text", { x: labelW - 10, y: top + bandH / 2 - 2, class: "rl", "text-anchor": "end" }, "Requests in flight"));
    svg.append(svgEl("text", { x: labelW - 10, y: top + bandH / 2 + 12, class: "tick", "text-anchor": "end" }, `peak ${Math.max(0, ...pts.map(q => q.depth))}`));
    svg.append(svgEl("line", { x1: labelW, x2: W - right, y1: top + bandH, y2: top + bandH, class: "lane" }));
    let d = `M${x(from)},${y(0)}`, last = 0;
    for (const q of pts) { const qx = x(q.t); d += ` L${qx},${y(last)} L${qx},${y(q.depth)}`; last = q.depth; }
    d += ` L${x(to)},${y(last)} L${x(to)},${y(0)} Z`;
    svg.append(svgEl("path", { d, class: "qarea" }));
    svg.append(svgEl("line", { x1: labelW, x2: W - right, y1: y(capacity), y2: y(capacity), class: "cap" }));
    svg.append(svgEl("text", { x: labelW + 6, y: y(capacity) - 4, class: "tick" }, `server handles ${capacity} at once; above this, requests wait`));
  }

  lanes.forEach((l, i) => {
    const cy = lanesTop + i * laneH + laneH / 2;
    svg.append(svgEl("line", { x1: labelW, x2: W - right, y1: cy, y2: cy, class: "lane" }));
    svg.append(svgEl("text", { x: labelW - 10, y: cy + 4, class: LANES.includes(l.key) ? "rl rl-ev" : "rl", "text-anchor": "end" }, fit(l.label, labelW - 14)));
  });
  for (const sp of spans) {
    const end = sp.end ?? to;
    if (end < from || sp.start > to) continue;
    const y = laneY(sp.who === "shopper" ? "shopper" : "you");
    const x1 = x(sp.start), xb = x(sp.begin ?? end);
    const g = svgEl("g", { class: "req-g" });
    if (xb - x1 > 1) g.append(svgEl("rect", { x: x1, y: y - 3, width: xb - x1, height: 6, rx: 2, class: "queued" }));
    g.append(svgEl("rect", { x: xb, y: y - 5, width: Math.max(2, x(end) - xb), height: 10, rx: 2, class: `req${sp.ok === false ? " bad" : ""}${sp.who === "shopper" ? " other" : ""}` }));
    svg.append(g);
    hint(g, `${sp.who === "shopper" ? `Shopper ${sp.shopper}` : "You"}: ${sp.label}${sp.end ? `, ${fmtMs(sp.end - sp.start)}` : ""}${sp.begin && sp.begin - sp.start > 1 ? ` (${fmtMs(sp.begin - sp.start)} queued)` : ""}${sp.ok === false ? ", failed" : ""}`);
  }
  for (const ev of events) {
    const t = Date.parse(ev.at);
    if (t < from || t > to) continue;
    const k = kindOf(ev.type);
    if (!lanes.some(l => l.key === k.event)) continue;
    const theirs = ev.shopper != null;
    const dot = svgEl("circle", { cx: x(t), cy: laneY(k.event), r: 4.5, class: `evdot${theirs ? " other" : ""}`, style: theirs ? `stroke:${k.color}` : `fill:${k.color}` });
    svg.append(dot);
    hint(dot, `${k.event} · ${ev.title}${ev.detail ? ` · ${ev.detail}` : ""} · ${zeroLabel === "drop" ? `${((t - zero) / 1000).toFixed(1)} s after the drop` : `${Math.round((zero - t) / 1000)} s ago`}`);
  }
  host.append(svg);
}
