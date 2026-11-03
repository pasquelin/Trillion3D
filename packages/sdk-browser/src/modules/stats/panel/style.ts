import type { FrameVerdict } from '../../../../../sdk-core/src/contracts/metrics.ts'

/** The two lines' colours and the budget line's, shared by the sparkline, the legend and the stylesheet. */
export const GPU_COLOUR = '#60a5fa',
  CPU_COLOUR = '#e879f9',
  BUDGET_COLOUR = 'rgba(255,255,255,.45)'

/** Each verdict's colour on the image strip: a drawn image bright, a held one dim, a refusal
 *  red. */
export const VERDICT_COLOURS: Readonly<Record<FrameVerdict, string>> = {
  drawn: '#38bdf8',
  still: '#334155',
  heldOnAnswer: '#f59e0b',
  targetsAwaited: '#fb923c',
  swapped: '#a78bfa',
  noiseFinal: '#2dd4bf',
  withheld: '#ef4444',
}

/** The strip's marks: on top an image the still pose's measurement forced, at the foot one that
 *  names a cause. */
export const FORCED_COLOUR = '#f472b6',
  CAUSED_COLOUR = '#facc15'

/** The one background of the instruments: the panel, the details window and the window's sticky
 *  table headers wear the same colour, so every level reads as one surface. */
export const SURFACE_COLOUR = 'rgba(15,18,24,.9)'

/** The surface's declarations, shared by the panel and the details window (`details/style.ts`):
 *  its colour over a blur of the view, its edge and its shadow. */
export const SURFACE = `background:${SURFACE_COLOUR};-webkit-backdrop-filter:blur(12px) saturate(1.2);
  backdrop-filter:blur(12px) saturate(1.2);border:1px solid rgba(255,255,255,.12);
  box-shadow:0 .6em 2em rgba(0,0,0,.4)`

/** The panel's stylesheet: inline, so the panel needs no file, font or framework of the page. */
export const STYLE = `
.t3s-frame{position:absolute;inset:0;container-type:size;pointer-events:none}
.t3s{--ok:#4ade80;--warn:#fb923c;--bad:#f87171;--gpu:${GPU_COLOUR};--cpu:${CPU_COLOUR};
  position:absolute;z-index:5;pointer-events:auto;box-sizing:border-box;
  --w1:clamp(14rem,27cqw,23rem);width:var(--w1);max-width:calc(100% - 1.5rem);max-height:calc(100% - 1.5rem);
  min-width:min-content;display:flex;flex-direction:column;
  font:500 clamp(9px,calc(0.38cqw + 6.6px),12px)/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  color:#e5e7eb;${SURFACE};border-radius:.6em;font-variant-numeric:tabular-nums;user-select:none;
  text-shadow:0 1px 1px rgba(0,0,0,.35)}
.t3s[data-empty]{display:none}
.t3s[data-corner=bottom-left]{left:.75rem;bottom:.75rem}
.t3s[data-corner=top-left]{left:.75rem;top:.75rem}
.t3s[data-corner=bottom-right]{right:.75rem;bottom:.75rem}
.t3s[data-corner=top-right]{right:.75rem;top:.75rem}
.t3s[data-compact]{width:auto}
.t3s[data-compact] .t3s-body,.t3s[data-compact] .t3s-tags{display:none}
.t3s[data-dragging]{opacity:.85;cursor:grabbing}
.t3s-head{display:flex;align-items:baseline;gap:.55em;padding:.45em .7em;cursor:pointer;
  flex-wrap:wrap;row-gap:.1em;white-space:nowrap;touch-action:none;outline:none;
  max-width:var(--w1);box-sizing:border-box}
.t3s-head:focus-visible{box-shadow:inset 0 0 0 2px var(--gpu);border-radius:.6em}
.t3s-dot{width:.55em;height:.55em;border-radius:50%;background:currentColor;align-self:center;flex:none}
.t3s-big{font-size:1.25em;font-weight:700;min-width:2.2ch;text-align:end}
.t3s-u{opacity:.6;font-size:.85em}
.t3s-tags{flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis}
.t3s-tag{font-size:.8em;opacity:.7;font-style:italic}
.t3s-tag:not(:empty)~.t3s-tag:not(:empty){margin-inline-start:.55em}
.t3s-cg{margin-inline-start:auto;opacity:.75;font-size:.9em}
.t3s-cg b{font-weight:600}
@container (max-width:600px){.t3s[data-compact] .t3s-cg{display:none}}
.t3s-ok{color:var(--ok)}.t3s-warn{color:var(--warn)}.t3s-bad{color:var(--bad)}
.t3s-body{padding:0 .7em .5em;border-top:1px solid rgba(255,255,255,.08);min-height:0;overflow-y:auto}
.t3s-spark{display:block;width:100%;height:3.6em;margin:.45em 0 .1em}
.t3s-legend{display:flex;gap:.9em;font-size:.8em;opacity:.7}
.t3s-legend i{display:inline-block;width:.9em;height:2px;vertical-align:middle;margin-inline-end:.35em}
.t3s-strip{display:block;width:100%;height:.9em;margin:.3em 0 .15em;cursor:crosshair}
.t3s-keys{flex-wrap:wrap;row-gap:0;column-gap:.7em;font-size:.72em}
.t3s-keys>b{font-weight:700;opacity:.9}
.t3s-keys i{height:.6em}
.t3s-sum,.t3s-group{margin-top:.35em;padding-bottom:.25em;border-bottom:1px solid rgba(255,255,255,.07)}
.t3s-line{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:.5em;padding:.04em 0}
.t3s-line[hidden]{display:none}
.t3s-line>span:first-child{opacity:.82}
.t3s-line>span:last-child{text-align:end;white-space:nowrap}
.t3s-line.t3s-faint>span:first-child,.t3s-none{opacity:.4}
.t3s-field{grid-template-columns:max-content minmax(0,1fr)}
.t3s-field>span:last-child{display:flex;justify-content:flex-end;align-items:center;gap:.3em}
.t3s-field>span:last-child>[hidden]{display:none}
.t3s-ctl,.t3s-switch{all:unset;box-sizing:border-box;cursor:pointer;flex:none;height:1.25em}
.t3s-ctl{line-height:calc(1.25em - 2px);padding:0 .45em;text-align:start;color:#cbd5e1;border:1px solid rgba(255,255,255,.15);
  border-radius:.35em}
.t3s-ctl[aria-pressed=true]{color:#e5e7eb;background:rgba(96,165,250,.25);border-color:var(--gpu)}
.t3s-ctl:focus-visible,.t3s-switch:focus-visible{outline:1px solid var(--gpu);outline-offset:1px}
.t3s-sel{flex-shrink:1;min-width:0;max-width:100%;padding-inline-end:1.4em;background:no-repeat right .45em center/.55em
  url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 8 5'%3E%3Cpath d='M0 0h8L4 5z' fill='%2394a3b8'/%3E%3C/svg%3E")}
.t3s-sel option{color:#e5e7eb;background:#0f1218}
.t3s-act{width:1.9em;padding:0;text-align:center}
.t3s-switch{position:relative;width:2.1em;border-radius:.625em;background:rgba(255,255,255,.18);transition:background .12s}
.t3s-switch::before{content:'';position:absolute;top:.15em;left:.15em;width:.95em;height:.95em;border-radius:50%;
  background:#e5e7eb;transition:transform .12s}
.t3s-switch[aria-pressed=true]{background:var(--gpu)}
.t3s-switch[aria-pressed=true]::before{transform:translateX(.85em)}
.t3s-state{font-size:.75em;font-style:italic;opacity:.7;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.t3s-state.t3s-none{opacity:.4}
.t3s-open{display:block;width:100%;margin-top:.45em;height:1.6em;line-height:calc(1.6em - 2px);text-align:center;
  font-weight:700;color:#e5e7eb}
.t3s-open:hover,.t3s-open[aria-expanded=true]{background:rgba(96,165,250,.25);border-color:var(--gpu)}
.t3s-row{position:relative;display:grid;grid-template-columns:minmax(0,1fr) auto auto 2.1em;column-gap:.5em;
  padding:.06em 0 .16em .9em;break-inside:avoid}
.t3s-row>span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:.82}
.t3s-row>span:nth-child(2){text-align:end}
.t3s-row>span:nth-child(3){opacity:.45;font-size:.85em;align-self:end}
.t3s-row>span:nth-child(4){opacity:.55}
.t3s-row[data-fold]{cursor:pointer}
.t3s-row[data-fold]>span:first-child::before{content:'\\25B8';position:absolute;left:0;opacity:.6;transition:transform .12s}
.t3s-row[data-fold=open]>span:first-child::before{transform:rotate(90deg)}
.t3s-rem>span:first-child{font-style:italic}
.t3s-row.t3s-faint>span{opacity:.4}
.t3s-txt>span:nth-child(2){max-width:16em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.t3s-child{padding-left:1.8em;font-size:.92em}
.t3s-bar{position:absolute;left:.9em;right:0;bottom:0;height:2px;background:var(--gpu);opacity:.75;
  transform-origin:left;transform:scaleX(0)}
.t3s-row[data-sec=cpu] .t3s-bar{background:var(--cpu)}
.t3s-row[data-sec=shadows] .t3s-bar{background:#facc15}
.t3s-row[data-sec=memory] .t3s-bar,.t3s-row[data-sec=scene] .t3s-bar{background:var(--ok)}
`
