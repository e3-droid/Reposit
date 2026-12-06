/*
 * Small SVG charts for the history page. Single series each (title names it, no legend box),
 * one y-axis, recessive grid, 4px rounded bar tops anchored to the baseline, 2px gaps between bars,
 * 2px lines with ≥8px markers, a labelled target reference line, and a hover/touch tooltip.
 * Time runs left→right (dir=ltr) even in the RTL page, as on a calendar axis.
 */
let W = 640;
const H = 220, PAD = { t: 16, r: 12, b: 26, l: 44 };

const fmt = (v) => Math.round(v).toLocaleString("he-IL");
const shortDate = (d) => { const [, m, day] = d.split("-"); return `${+day}.${+m}`; };

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v)), n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

function grid(yMax, y, ticks = 4) {
  let s = "";
  for (let i = 0; i <= ticks; i++) {
    const v = (yMax / ticks) * i, yy = y(v);
    s += `<line x1="${PAD.l}" x2="${W - PAD.r}" y1="${yy}" y2="${yy}" class="ch-grid"/>`;
    s += `<text x="${PAD.l - 6}" y="${yy + 4}" class="ch-tick" text-anchor="end">${fmt(v)}</text>`;
  }
  return s;
}

function xLabels(items, x, every) {
  return items.map((d, i) => ((items.length - 1 - i) % every === 0)
    ? `<text x="${x(i)}" y="${H - 8}" class="ch-tick" text-anchor="middle">${shortDate(d.date)}</text>` : "").join("");
}

function attachTooltip(el, hits, text) {
  const tip = el.querySelector(".ch-tip");
  const svg = el.querySelector("svg");
  const show = (i, evt) => {
    const r = svg.getBoundingClientRect(), box = el.getBoundingClientRect();
    tip.innerHTML = text(i);
    tip.hidden = false;
    const cx = hits[i].cx * (r.width / W) + (r.left - box.left);
    tip.style.left = Math.min(Math.max(cx - tip.offsetWidth / 2, 0), box.width - tip.offsetWidth) + "px";
    tip.style.top = Math.max(hits[i].cy * (r.height / H) - tip.offsetHeight - 10, 0) + "px";
    el.querySelectorAll("[data-i]").forEach((n) => n.classList.toggle("hl", +n.dataset.i === i));
  };
  el.querySelectorAll(".ch-hit").forEach((h) => {
    const i = +h.dataset.hit;
    h.addEventListener("pointerenter", (e) => show(i, e));
    h.addEventListener("pointerdown", (e) => show(i, e));
  });
  el.addEventListener("pointerleave", () => { tip.hidden = true; el.querySelectorAll("[data-i]").forEach((n) => n.classList.remove("hl")); });
}

/** days: [{date, value|null}] — null = nothing logged that day */
export function barChart(el, { days, target, color, unit, label }) {
  W = Math.max(Math.round(el.clientWidth) || 640, 280);
  const max = niceMax(Math.max(target || 0, ...days.map((d) => d.value || 0)) * 1.1);
  const iw = (W - PAD.l - PAD.r) / days.length;
  const bw = Math.max(Math.min(iw - 2, 28), 2);
  const x = (i) => PAD.l + iw * i + iw / 2;
  const y = (v) => PAD.t + (H - PAD.t - PAD.b) * (1 - v / max);
  const base = y(0);
  let bars = "", hitsSvg = "";
  const hits = days.map((d, i) => ({ cx: x(i), cy: d.value ? y(d.value) : base }));
  days.forEach((d, i) => {
    if (d.value) {
      const top = y(d.value), h = base - top, r = Math.min(4, h, bw / 2), x0 = x(i) - bw / 2;
      bars += `<path data-i="${i}" class="ch-bar" fill="${color}" d="M${x0},${base} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x0 + bw - r} Q${x0 + bw},${top} ${x0 + bw},${top + r} V${base} Z"/>`;
    }
    hitsSvg += `<rect class="ch-hit" data-hit="${i}" x="${PAD.l + iw * i}" y="${PAD.t}" width="${iw}" height="${H - PAD.t - PAD.b}" fill="transparent"/>`;
  });
  const ty = target ? y(target) : null;
  el.innerHTML = `<div class="ch" dir="ltr">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">
      ${grid(max, y)}
      ${bars}
      ${target ? `<line x1="${PAD.l}" x2="${W - PAD.r}" y1="${ty}" y2="${ty}" class="ch-target"/>
        <text x="${W - PAD.r}" y="${ty - 6}" class="ch-target-label" text-anchor="end">יעד ${fmt(target)}</text>` : ""}
      <line x1="${PAD.l}" x2="${W - PAD.r}" y1="${base}" y2="${base}" class="ch-axis"/>
      ${xLabels(days, x, Math.max(1, Math.ceil(days.length / Math.max(2, Math.floor(W / 70)))))}
      ${hitsSvg}
    </svg><div class="ch-tip" hidden></div></div>`;
  attachTooltip(el.querySelector(".ch"), hits, (i) => {
    const d = days[i];
    return `<b>${shortDate(d.date)}</b><br>${d.value ? `${fmt(d.value)} ${unit}${target ? ` · ${Math.round((d.value / target) * 100)}% מהיעד` : ""}` : "לא נרשם"}`;
  });
}

/** points: [{date, kg}] over the date range [from, to] */
export function lineChart(el, { points, from, to, color, label }) {
  W = Math.max(Math.round(el.clientWidth) || 640, 280);
  const t0 = Date.parse(from), t1 = Date.parse(to);
  const vals = points.map((p) => p.kg);
  // round the range so the 4 grid steps land on whole/half kilos
  const step = Math.max(0.5, Math.ceil(((Math.max(...vals) - Math.min(...vals)) + 1) / 4 * 2) / 2);
  const lo = Math.floor(Math.min(...vals) - step / 2), hi = lo + step * 4;
  const x = (d) => PAD.l + (W - PAD.l - PAD.r) * (t1 === t0 ? 0.5 : (Date.parse(d) - t0) / (t1 - t0));
  const y = (v) => PAD.t + (H - PAD.t - PAD.b) * (1 - (v - lo) / (hi - lo));
  let g = "";
  for (let i = 0; i <= 4; i++) {
    const v = lo + ((hi - lo) / 4) * i;
    g += `<line x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(v)}" y2="${y(v)}" class="ch-grid"/><text x="${PAD.l - 6}" y="${y(v) + 4}" class="ch-tick" text-anchor="end">${(Math.round(v * 10) / 10).toLocaleString("he-IL")}</text>`;
  }
  const path = points.map((p, i) => `${i ? "L" : "M"}${x(p.date)},${y(p.kg)}`).join(" ");
  const hits = points.map((p) => ({ cx: x(p.date), cy: y(p.kg) }));
  const dots = points.map((p, i) => `<circle data-i="${i}" class="ch-dot" cx="${x(p.date)}" cy="${y(p.kg)}" r="4" fill="${color}"/>`).join("");
  // hit areas: vertical bands around each point (nearest-point hover)
  const xs = hits.map((h) => h.cx);
  const hitsSvg = xs.map((cx, i) => {
    const l = i ? (xs[i - 1] + cx) / 2 : PAD.l, r = i < xs.length - 1 ? (xs[i + 1] + cx) / 2 : W - PAD.r;
    return `<rect class="ch-hit" data-hit="${i}" x="${l}" y="${PAD.t}" width="${Math.max(r - l, 1)}" height="${H - PAD.t - PAD.b}" fill="transparent"/>`;
  }).join("");
  el.innerHTML = `<div class="ch" dir="ltr">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">
      ${g}
      <path d="${path}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      ${dots}
      <text x="${PAD.l}" y="${H - 8}" class="ch-tick" text-anchor="start">${shortDate(from)}</text>
      <text x="${W - PAD.r}" y="${H - 8}" class="ch-tick" text-anchor="end">${shortDate(to)}</text>
      ${hitsSvg}
    </svg><div class="ch-tip" hidden></div></div>`;
  attachTooltip(el.querySelector(".ch"), hits, (i) => `<b>${shortDate(points[i].date)}</b><br>${points[i].kg.toLocaleString("he-IL")} ק"ג`);
}
