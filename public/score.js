/* One score color scale for everything: list chips, map dots, legend and score bars.
   A standard red → yellow → green ramp (bad fit → good fit), so a 72 is the same color everywhere. */
(() => {
  const STOPS = [[0, '#C0392B'], [30, '#E0662A'], [50, '#E9B330'], [65, '#A7C04A'], [80, '#4FA65B'], [100, '#1E8449']];
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const toHex = (rgb) => '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

  function scoreColor(score) {
    const s = Math.max(0, Math.min(100, Number(score) || 0));
    for (let i = 1; i < STOPS.length; i++) {
      const [s1, c1] = STOPS[i - 1], [s2, c2] = STOPS[i];
      if (s <= s2) {
        const t = (s - s1) / (s2 - s1), a = hex(c1), b = hex(c2);
        return toHex(a.map((v, k) => v + (b[k] - v) * t));
      }
    }
    return STOPS.at(-1)[1];
  }
  // Text on a score color: dark on the light half of the ramp, paper on the dark half.
  function scoreInk(score) {
    const [r, g, b] = hex(scoreColor(score)).map((v) => v / 255);
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return lum > 0.5 ? '#2B1D14' : '#FFFFFF';
  }
  // The same ramp as a MapLibre expression and a CSS gradient.
  const mapExpr = (prop = 'score') => ['interpolate', ['linear'], ['get', prop], ...STOPS.flat()];
  const cssGradient = (dir = '90deg') => `linear-gradient(${dir}, ${STOPS.map(([s, c]) => `${c} ${s}%`).join(', ')})`;
  // Zoning answers exist for one use (a sports facility). A project for any other use is ranked on everything
  // except zoning, so its score must not look like a verdict: no color, and an asterisk.
  const UNREAD_NOTE = 'Zoning for this use has not been read. This score ranks the other things you asked for; it does not say the use is allowed.';
  function unread(spec) {
    if (!spec) return false;
    const checks = [...(spec.requirements ?? []), ...(spec.preferences ?? [])].some((x) => x.field === 'zoning.sports_facility');
    if (checks) return false;
    const use = spec.uses?.[0]?.use;
    return (spec.pending ?? []).some((x) => x.key === 'other_use_zoning') || Boolean(use && use !== 'sports_facility');
  }
  const chip = (score, opts = {}) => (opts.unread
    ? `<span class="score unread" title="${UNREAD_NOTE}">${Math.round(score)}<sup aria-hidden="true">*</sup><span class="vh"> (zoning not read)</span></span>`
    : `<span class="score" style="background:${scoreColor(score)};color:${scoreInk(score)}">${Math.round(score)}</span>`);
  // Map dots for an unread project: one brown ramp (low → high rank), never red or green.
  const mapExprPlain = (prop = 'score') => ['interpolate', ['linear'], ['get', prop], 0, '#E4D8C4', 100, '#3A2A1E'];

  window.paydirtScore = { STOPS, scoreColor, scoreInk, mapExpr, mapExprPlain, cssGradient, chip, unread, UNREAD_NOTE };
  document.documentElement.style.setProperty('--score-gradient', cssGradient());
})();
