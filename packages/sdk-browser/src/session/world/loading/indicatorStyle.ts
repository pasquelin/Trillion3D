/**
 * The loading indicator's stylesheet: one box over the canvas' box, laid out of the page's flow
 * (`position:absolute`, so the page's layout never moves) and never taking a pointer. Sober and
 * unbranded, legible over any image: light text with a shadow, over a dark veil while the first
 * image is to come (`veil`, `fault`), over a dark band on the canvas' lower edge for a later load
 * (`line`), the image left visible. The step's count stands under its words, in figures of one
 * width; the bar fills to its count, or slides where the step counts
 * nothing; under `prefers-reduced-motion` it neither slides nor eases. It takes nothing from the
 * page: its box starts from the initial values, nothing inherited, and each of its elements first
 * drops what the page's own rules for its tag give it (a page's `p` or `div` rule outranked by a
 * class), so it stands the same over any page.
 */
export const LOADING_STYLE = `
.t3l-words,.t3l-count,.t3l-bar,.t3l-fill{all:unset;display:block}
.t3l{all:initial;position:absolute;z-index:1;box-sizing:border-box;pointer-events:none;
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.6em;padding:1em;
  font:13px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f3f4f6;
  text-shadow:0 1px 2px rgba(0,0,0,.6);overflow:hidden;text-align:center}
.t3l[data-mode=veil],.t3l[data-mode=fault]{background:rgba(12,14,18,.8)}
.t3l[data-mode=line]{justify-content:flex-end;align-items:stretch;padding:0;background:none}
.t3l-words,.t3l-count{max-width:40em}
.t3l[data-mode=line] .t3l-words,.t3l[data-mode=line] .t3l-count{align-self:flex-start;
  margin:0 0 .4em .6em;padding:.15em .6em;border-radius:.3em;background:rgba(12,14,18,.7);font-size:12px}
.t3l-count{opacity:.8;font-variant-numeric:tabular-nums}
.t3l-count:empty,.t3l[data-mode=fault] .t3l-bar{display:none}
.t3l-bar{position:relative;width:min(60%,20em);height:3px;border-radius:2px;overflow:hidden;
  background:rgba(255,255,255,.2)}
.t3l[data-mode=line] .t3l-bar{width:100%;border-radius:0}
.t3l-fill{position:absolute;inset:0 auto 0 0;width:0;background:#e5e7eb;transition:width .3s}
.t3l-bar[data-indeterminate] .t3l-fill{width:30%;animation:t3l-slide 1.4s ease-in-out infinite}
@keyframes t3l-slide{from{transform:translateX(-100%)}to{transform:translateX(340%)}}
@media (prefers-reduced-motion:reduce){.t3l-fill{transition:none;animation:none!important}}
`
