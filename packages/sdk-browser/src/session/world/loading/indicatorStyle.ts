/**
 * The loading indicator's stylesheet, in its box's shadow root (`indicator.ts`): no rule of the
 * page reaches its elements, and none of it reaches the page. One group fills the box, laid over
 * the canvas' box. Sober and unbranded, legible over any image: light text with a shadow, over a
 * dark veil while the first image is to come (`veil`, `fault`), over a dark band on the canvas'
 * lower edge for a later load (`line`), the image left visible. The step's words — and, beside
 * them under the veil, the share of the opening done in figures of one width —, the bar under
 * them and its count under the bar in figures of one width stand together, centred: a step that
 * counts nothing keeps the count's line, so the bar never jumps (a band's count stays over its
 * bar, at the canvas' edge, and drops away when empty); the veil's bar fills to the share of the
 * opening, a band's to its count, or slides where its step counts nothing; under `prefers-reduced-motion` it neither
 * slides nor eases. The box inherits nothing of the page (its inline `all:initial`), so the group
 * states its own font and colour, and none of the page's pseudo-elements is drawn on it (an
 * `!important` of the shadow root outranks the page's). The line's words stand at the start of the
 * page's writing direction.
 */
export const LOADING_STYLE = `
.t3l-box{position:absolute;inset:0;box-sizing:border-box;
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.6em;padding:1em;
  font:13px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f3f4f6;
  text-shadow:0 1px 2px rgba(0,0,0,.6);overflow:hidden;text-align:center}
:host([data-mode=veil]) .t3l-box,:host([data-mode=fault]) .t3l-box{background:rgba(12,14,18,.8)}
:host([data-mode=line]) .t3l-box{justify-content:flex-end;align-items:stretch;padding:0;background:none}
.t3l-head{display:flex;align-items:baseline;justify-content:center;gap:.6em;max-width:40em}
:host([data-mode=line]) .t3l-head,:host([data-mode=fault]) .t3l-head{display:contents}
.t3l-share{font-variant-numeric:tabular-nums;opacity:.8}
.t3l-share:empty{display:none}
.t3l-words,.t3l-count{margin:0;max-width:40em}
:host::before,:host::after{content:none!important}
:host([data-mode=line]) .t3l-words,:host([data-mode=line]) .t3l-count{align-self:flex-start;
  margin:0 0 .4em;margin-inline-start:.6em;padding:.15em .6em;border-radius:.3em;background:rgba(12,14,18,.7);font-size:12px}
.t3l-count{order:1;min-height:1.4em;opacity:.8;font-variant-numeric:tabular-nums}
:host([data-mode=line]) .t3l-count{order:0;min-height:0}
:host([data-mode=line]) .t3l-count:empty,:host([data-mode=fault]) .t3l-count,:host([data-mode=fault]) .t3l-bar{display:none}
.t3l-bar{position:relative;width:min(60%,20em);height:3px;border-radius:2px;overflow:hidden;
  background:rgba(255,255,255,.2)}
:host([data-mode=line]) .t3l-bar{width:100%;border-radius:0}
.t3l-fill{position:absolute;inset:0 auto 0 0;width:0;background:#e5e7eb;transition:width .3s}
.t3l-bar[data-indeterminate] .t3l-fill{width:30%;animation:t3l-slide 1.4s ease-in-out infinite}
@keyframes t3l-slide{from{transform:translateX(-100%)}to{transform:translateX(340%)}}
@media (prefers-reduced-motion:reduce){.t3l-fill{transition:none;animation:none!important}}
`
