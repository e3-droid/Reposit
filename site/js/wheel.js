/*
 * The progress wheel.
 * Outer ring: the day's calorie target split into protein / carbs / fat, each slice sized by
 * its share of the target calories. Each slice starts grey (its own shade) and fills with its
 * colour as you eat. Inner ring: average % of vitamin & mineral targets reached (green).
 */
(function () {
  "use strict";
  const SIZE = 260, C = SIZE / 2;
  const R_OUT = 108, W_OUT = 26, R_IN = 80, W_IN = 12;
  const GAP = 0.012; // fraction of the circle left blank between slices

  function ring(r, w, color, start, len, circumference) {
    const dash = Math.max(len, 0) * circumference;
    return `<circle cx="${C}" cy="${C}" r="${r}" stroke="${color}" stroke-width="${w}"
      stroke-dasharray="${dash} ${circumference}" stroke-dashoffset="${-start * circumference}"
      stroke-linecap="butt"/>`;
  }

  /**
   * slices: [{ share, pct, color, grey }], share = fraction of circle, pct = 0..1+ eaten/target
   * vitPct: 0..1
   */
  function render(el, { slices, vitPct, centerBig, centerSmall }) {
    const cOut = 2 * Math.PI * R_OUT;
    const cIn = 2 * Math.PI * R_IN;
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
      <svg viewBox="0 0 ${SIZE} ${SIZE}" role="img" aria-label="התקדמות יומית">${svg}</svg>
      <div class="wheel-center"><div class="big num">${centerBig}</div><div class="sm">${centerSmall}</div></div>`;
  }
  window.Wheel = { render };
})();
