import type { FrameVerdict } from '../../../../../sdk-core/src/contracts/metrics.ts'

/** The two lines' colours and the budget line's, shared by the sparkline, the legend and the stylesheet. */
export const GPU_COLOUR = '#60a5fa',
  CPU_COLOUR = '#e879f9',
  BUDGET_COLOUR = 'rgba(255,255,255,.45)'

/** Each verdict's colour on the image strip: a drawn image bright, a held one dim, a refusal or
 *  an image asked and not drawn red. */
export const VERDICT_COLOURS: Readonly<Record<FrameVerdict, string>> = {
  drawn: '#38bdf8',
  still: '#334155',
  heldOnAnswer: '#f59e0b',
  targetsAwaited: '#fb923c',
  swapped: '#a78bfa',
  noiseFinal: '#2dd4bf',
  withheld: '#ef4444',
  notDrawn: '#e11d48',
  drawnOwed: '#0ea5e9',
}

/** The strip's marks: on top an image the still pose's measurement forced, at the foot one that
 *  names a cause. */
export const FORCED_COLOUR = '#f472b6',
  CAUSED_COLOUR = '#facc15'

/** A slot of the strip no new image reached: a dim neutral ground crossed by a hatch of a lighter
 *  one, `HATCH` pixels apart, so it never reads as a held image's flat slate (`still`); its legend's
 *  swatch draws the same hatch (`NONE_SWATCH`). */
export const NONE_COLOURS = ['#1a1d23', '#4b5563'] as const,
  HATCH = 4,
  NONE_SWATCH = `repeating-linear-gradient(135deg,${NONE_COLOURS[1]} 0 1px,${NONE_COLOURS[0]} 1px ${HATCH}px)`

/** The one background of the instruments: the panel, the details window and the window's sticky
 *  table headers wear the same colour, so every level reads as one surface; opaque enough to read
 *  over any view without blurring it, which would have the compositor filter the view under the
 *  panel on every image. Its edge, its shadow and its radius, the text's colour and shadow: the
 *  frame's tokens (`--surface`, `--surface-edge`, `--surface-shadow`, `--surface-r`, `--text`,
 *  `--text-shadow`). */
const SURFACE_TOKENS = `--surface:rgba(15,18,24,.94);--surface-edge:1px solid rgba(255,255,255,.12);
  --surface-shadow:0 .6em 2em rgba(0,0,0,.4);--surface-r:.6em;--text:#e5e7eb;--text-shadow:0 1px 1px rgba(0,0,0,.35)`

/** The verdicts' colours of the image's time: within the budget, within twice it, past it. */
const OK_COLOUR = '#4ade80',
  WARN_COLOUR = '#fb923c',
  BAD_COLOUR = '#f87171'

/** The surface's declarations, shared by the panel and the details window (`details/style.ts`):
 *  its colour, its edge and its shadow. */
export const SURFACE =
  'background:var(--surface);border:var(--surface-edge);box-shadow:var(--surface-shadow)'

/**
 * The folded panel — the header alone — as its host dresses it: the custom properties a page sets
 * on any parent of the canvas, which the panel inherits, each standing for the instruments' own
 * where it is not set, so a page that sets none sees the panel as before. `--t3s-folded-surface`,
 * `-border`, `-shadow`, `-radius`, `-text`, `-text-shadow`, `-rule` (the thin rule between its
 * groups), `-ok`, `-warn` and `-bad` (the dot's and the rate's verdicts), and `-blur` (a
 * `backdrop-filter`, none by default: a blur has the compositor filter the view under the header on
 * every image, the host's choice to pay). A value its declaration refuses leaves it at its initial
 * value, as CSS does with any custom property. Open, the panel keeps its one surface.
 */
const FOLDED = `.t3s[data-compact]{width:auto;background:var(--t3s-folded-surface,var(--surface));
  border:var(--t3s-folded-border,var(--surface-edge));box-shadow:var(--t3s-folded-shadow,var(--surface-shadow));
  border-radius:var(--t3s-folded-radius,var(--surface-r));color:var(--t3s-folded-text,var(--text));
  text-shadow:var(--t3s-folded-text-shadow,var(--text-shadow));backdrop-filter:var(--t3s-folded-blur,none);
  --ok:var(--t3s-folded-ok,${OK_COLOUR});--warn:var(--t3s-folded-warn,${WARN_COLOUR});--bad:var(--t3s-folded-bad,${BAD_COLOUR})}`

/**
 * The panel's stylesheet: inline, so the panel needs no file, font or framework of the page. The
 * instruments' one design system is declared once on the frame, the parent of the panel and of the
 * details window: the verdicts' and the series' colours, one accent for every selected, pressed,
 * expanded or focused control (the site's quality page's blue; the GPU's colour stays its
 * series'), one row height, one control height, edge, radius and fill, and the label column's
 * width (`--label-w`, set at build: `labelColumn`). A row's value keeps the width its buttons and
 * words need, the label gives way; a select fills what the value column has and asks none of its
 * own (`width:0`), so its longest choice never pushes its label out. The header is one line:
 * folded, the images a second and the image's time, the CPU and GPU times, then the clock, each
 * group set apart by a thin rule; open, the CPU and GPU times are the rows under it, and the clock
 * takes their place at its end.
 */
export const STYLE = `
.t3s-frame{position:absolute;inset:0;container-type:size;pointer-events:none;
  --ok:${OK_COLOUR};--warn:${WARN_COLOUR};--bad:${BAD_COLOUR};--gpu:${GPU_COLOUR};--cpu:${CPU_COLOUR};${SURFACE_TOKENS};
  --accent:#3b82f6;--accent-soft:rgba(59,130,246,.3);--row-h:1.85em;--ctl-h:1.5em;--ctl-r:.42em;
  --ctl-line:rgba(255,255,255,.2);--ctl-hover:rgba(255,255,255,.42);--ctl-fill:rgba(255,255,255,.04)}
.t3s{position:absolute;z-index:5;pointer-events:auto;box-sizing:border-box;
  --w1:clamp(15rem,26cqw,24rem);width:var(--w1);max-width:calc(100% - 1.5rem);max-height:calc(100% - 1.5rem);
  min-width:min-content;display:flex;flex-direction:column;
  font:500 clamp(9px,calc(0.38cqw + 6.6px),12px)/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  color:var(--text);${SURFACE};border-radius:var(--surface-r);font-variant-numeric:tabular-nums;user-select:none;
  text-shadow:var(--text-shadow)}
.t3s[data-empty]{display:none}
.t3s[data-corner=bottom-left]{left:.75rem;bottom:.75rem}
.t3s[data-corner=top-left]{left:.75rem;top:.75rem}
.t3s[data-corner=bottom-right]{right:.75rem;bottom:.75rem}
.t3s[data-corner=top-right]{right:.75rem;top:.75rem}
${FOLDED}
.t3s[data-compact] .t3s-body,.t3s[data-compact] .t3s-tags{display:none}
.t3s[data-compact] .t3s-head{max-width:none}
.t3s[data-dragging]{opacity:.85;cursor:grabbing}
.t3s-head{display:flex;align-items:baseline;gap:.55em;padding:.45em .7em;cursor:pointer;
  white-space:nowrap;touch-action:none;outline:none;max-width:var(--w1);box-sizing:border-box}
.t3s-head:focus-visible{box-shadow:inset 0 0 0 2px var(--accent);border-radius:inherit}
.t3s-dot{width:.55em;height:.55em;border-radius:50%;background:currentColor;align-self:center;flex:none}
.t3s-big{font-size:1.25em;font-weight:700;min-width:2.2ch;text-align:end}
.t3s-u{opacity:.6;font-size:.85em}
.t3s-tags{flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis}
.t3s-tag{font-size:.8em;opacity:.7;font-style:italic}
.t3s-tag:not(:empty)~.t3s-tag:not(:empty){margin-inline-start:.55em}
.t3s-cg{opacity:.75;font-size:.9em}
.t3s-cg b{font-weight:600}
.t3s-clock{opacity:.75;font-size:.85em;margin-inline-start:auto}
.t3s:not([data-compact]) .t3s-cg{display:none}
.t3s[data-compact] .t3s-cg,.t3s[data-compact] .t3s-clock{margin-inline-start:.3em;
  padding-inline-start:.85em;border-inline-start:1px solid var(--t3s-folded-rule,rgba(255,255,255,.16))}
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
.t3s-sum,.t3s-group{margin-top:.3em;padding-bottom:.3em;border-bottom:1px solid rgba(255,255,255,.07)}
.t3s-line{display:grid;grid-template-columns:minmax(0,var(--label-w,max-content)) minmax(min-content,1fr);
  column-gap:1em;align-items:center;min-height:var(--row-h)}
.t3s-line[hidden]{display:none}
.t3s-line>span:first-child{opacity:.82;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.t3s-line>span:last-child{text-align:end;white-space:nowrap;min-width:0}
.t3s-line.t3s-faint>span:first-child,.t3s-none{opacity:.4}
.t3s-field>span:last-child{display:flex;justify-content:flex-end;align-items:center;gap:.3em}
.t3s-field>span:last-child>[hidden]{display:none}
.t3s-systems>summary{display:flex;align-items:center;min-height:var(--row-h);cursor:pointer;opacity:.82}
.t3s-systems>summary::-webkit-details-marker{display:none}
.t3s-systems>summary::before{content:'';flex:none;margin-inline-end:.5em;border-style:solid;
  border-width:.3em 0 .3em .45em;border-color:transparent transparent transparent currentColor;transition:transform .15s}
.t3s-systems[open]>summary::before{transform:rotate(90deg)}
.t3s-cost{order:-1;min-width:4.5em;text-align:end;font-variant-numeric:tabular-nums;opacity:.82}
.t3s-ctl,.t3s-switch{all:unset;box-sizing:border-box;cursor:pointer;flex:none;height:var(--ctl-h)}
.t3s-ctl{display:inline-flex;align-items:center;justify-content:center;gap:.4em;padding:0 .65em;white-space:nowrap;
  color:var(--text);background:var(--ctl-fill);border:1px solid var(--ctl-line);border-radius:var(--ctl-r)}
.t3s-ctl:hover{border-color:var(--ctl-hover)}
.t3s-ctl:is([aria-pressed=true],[aria-expanded=true],[aria-selected=true]){color:#fff;background:var(--accent);
  border-color:var(--accent)}
.t3s-frame :is(button,select):focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.t3s-sel{flex:1 1 0;width:0;justify-content:flex-start;min-width:0;max-width:100%;padding-inline-end:1.7em;
  overflow:hidden;text-overflow:ellipsis;background:var(--ctl-fill) no-repeat right .6em center/.6em
  url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 8 5'%3E%3Cpath d='M0 0h8L4 5z' fill='%23cbd5e1'/%3E%3C/svg%3E")}
.t3s-sel option,.t3s-sel optgroup{color:var(--text);background:#0f1218}
.t3s-sel option:disabled{color:#6b7280}
.t3s-switch{position:relative;width:3em;border-radius:calc(var(--ctl-h) / 2);background:rgba(255,255,255,.14);
  border:1px solid var(--ctl-line);transition:background .12s}
.t3s-switch::before{content:'';position:absolute;top:50%;left:.2em;width:calc(var(--ctl-h) - .55em);
  height:calc(var(--ctl-h) - .55em);border-radius:50%;background:var(--text);transform:translateY(-50%);transition:transform .12s}
.t3s-switch[aria-pressed=true]{background:var(--accent);border-color:var(--accent)}
.t3s-switch[aria-pressed=true]::before{transform:translate(calc(3em - var(--ctl-h) + .1em),-50%)}
.t3s-state{white-space:normal}
.t3s-open{display:flex;width:100%;margin-top:.5em;font-weight:700}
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
