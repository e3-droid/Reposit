/*
 * The progress wheel. Outer ring: protein / carbs / fat, each slice sized by its share of the
 * target calories; each slice starts in its own shade of grey and fills with colour as you eat.
 * Inner ring: average % of vitamin & mineral targets reached (green).
 */
const SIZE = 260, C = SIZE / 2;
const R_OUT = 108, W_OUT = 26, R_IN = 80, W_IN = 12;
const GAP = 0.012;

function ring(r, w, color, start, len, circumference) {
  const dash = Math.max(len, 0) * circumference;
  return `<circle cx="${C}" cy="${C}" r="${r}" stroke="${color}" stroke-width="${w}"
    stroke-dasharray="${dash} ${circumference}" stroke-dashoffset="${-start * circumference}"/>`;
}

export function renderWheel(el, { slices, vitPct, centerBig, centerSmall, label }) {
  const cOut = 2 * Math.PI * R_OUT, cIn = 2 * Math.PI * R_IN;
  let start = 0, svg = "";
  for (const s of slices) {
    const len = s.share - GAP;
    svg += ring(R_OUT, W_OUT, s.grey, start + GAP / 2, len, cOut);
    svg += ring(R_OUT, W_OUT, s.color, start + GAP / 2, len * Math.min(s.pct, 1), cOut);
    start += s.share;
  }
  svg += ring(R_IN, W_IN, "var(--grey-vit)", 0, 1, cIn);
  svg += ring(R_IN, W_IN, "var(--vit)", 0, Math.min(vitPct, 1), cIn);
  el.innerHTML = `
    <svg viewBox="0 0 ${SIZE} ${SIZE}" role="img" aria-label="${label}">${svg}</svg>
    <div class="wheel-center"><div class="big num">${centerBig}</div><div class="sm">${centerSmall}</div></div>`;
}
