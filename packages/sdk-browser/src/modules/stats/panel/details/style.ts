import { CPU_COLOUR, GPU_COLOUR, SURFACE, SURFACE_COLOUR } from '../style.ts'

/** The details window's stylesheet, beside the panel's (`../style.ts`): a window beside the panel
 *  (its edges set by `../place.ts`), its tabs down its left side, its body scrolling on its own;
 *  tables of one row height that fill its width, zebra rows, a tree's guides, the frame's diagram
 *  and the history's chart, which fills its pane's height. A label or a value is never cut: a long
 *  one wraps within its cell; a column's header stays on one line, its column as wide as it. */
export const DETAILS_STYLE = `
.t3x{--ok:#4ade80;--warn:#fb923c;--bad:#f87171;--gpu:${GPU_COLOUR};--cpu:${CPU_COLOUR};
  position:absolute;inset:.75rem;z-index:6;pointer-events:auto;box-sizing:border-box;display:flex;
  flex-direction:column;min-width:0;min-height:0;
  font:500 clamp(10px,calc(0.42cqw + 6.8px),13px)/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  color:#e5e7eb;${SURFACE};border-radius:.7em;font-variant-numeric:tabular-nums;user-select:none}
.t3x[hidden]{display:none}
.t3x-head{display:flex;align-items:center;gap:.6em;padding:.45em .5em .45em .9em;
  border-bottom:1px solid rgba(255,255,255,.08)}
.t3x-head>b{flex:1;font-weight:700;letter-spacing:.02em}
.t3x-close{all:unset;cursor:pointer;width:1.6em;height:1.6em;line-height:1.6em;text-align:center;
  border-radius:.35em;font-size:1.15em;color:#cbd5e1}
.t3x-close:hover{background:rgba(255,255,255,.1)}
.t3x-close:focus-visible,.t3x-tab:focus-visible,.t3x button:focus-visible{outline:1px solid var(--gpu)}
.t3x-main{display:flex;flex:1;min-height:0}
.t3x-tabs{display:flex;flex-direction:column;gap:.1em;padding:.5em .35em;min-width:8.5em;
  border-inline-end:1px solid rgba(255,255,255,.08);overflow-y:auto}
.t3x-tab{all:unset;box-sizing:border-box;cursor:pointer;padding:.3em .7em;border-radius:.35em;
  color:#94a3b8;font-weight:600;border-inline-start:2px solid transparent}
.t3x-tab[hidden]{display:none}
.t3x-tab:hover{color:#e5e7eb;background:rgba(255,255,255,.05)}
.t3x-tab[aria-selected=true]{color:#e5e7eb;background:rgba(96,165,250,.14);border-inline-start-color:var(--gpu)}
.t3x-body{flex:1;min-width:0;overflow:auto;padding:.6em 1em 1em}
.t3x-pane[hidden]{display:none}
.t3x-fill:not([hidden]){display:flex;flex-direction:column;height:100%;min-height:20em}
.t3x-sh{display:flex;gap:.8em;align-items:baseline;padding:.1em 0 .4em;font-weight:700;color:#cbd5e1}
.t3x-note{font-weight:400;font-style:italic;opacity:.65}
.t3x-rows .t3s-row:nth-child(even){background:rgba(255,255,255,.035)}
.t3x-said{margin:.1em 0 .8em;line-height:1.5;color:#cbd5e1}
.t3x-bar{display:grid;grid-template-columns:3.5em minmax(0,1fr);align-items:center;gap:.6em;margin:.35em 0}
.t3x-bar>span{opacity:.75;font-weight:700;text-align:end}
.t3x-track{position:relative;height:2.2em;background:rgba(255,255,255,.04);border-radius:.3em}
.t3x-segs{display:flex;height:100%;overflow:hidden;border-radius:.3em}
.t3x-seg{all:unset;box-sizing:border-box;cursor:pointer;flex:none;height:100%;overflow:hidden;
  white-space:nowrap;text-overflow:clip;font-size:.8em;line-height:2.75em;padding:0 .3em;color:#0b0f16;
  font-weight:700;border-inline-end:1px solid rgba(13,16,22,.6)}
.t3x-seg:hover{filter:brightness(1.2)}
.t3x-rest{background:repeating-linear-gradient(45deg,rgba(255,255,255,.12) 0 4px,rgba(255,255,255,.05) 4px 8px);
  color:#cbd5e1;font-weight:500}
.t3x-budget{position:absolute;top:-.3em;bottom:-.3em;width:0;border-inline-start:1px dashed rgba(255,255,255,.7);z-index:1}
.t3x-legend{display:flex;flex-wrap:wrap;gap:.3em .9em;margin:.9em 0 0;padding-inline-start:4.1em}
.t3x-group{flex-basis:100%;font-weight:700;opacity:.8;margin-top:.3em}
.t3x-group:first-child{margin-top:0}
.t3x-item{all:unset;cursor:pointer;font-size:.9em}
.t3x-item::before{content:'';display:inline-block;width:.8em;height:.8em;border-radius:.15em;
  margin-inline-end:.4em;vertical-align:-.05em;background:var(--swatch,#64748b)}
.t3x-item:hover{color:#fff}
.t3x-dim,.t3x-item.t3x-dim{opacity:.4}
.t3x-table{display:grid;grid-template-columns:minmax(14em,1fr) repeat(4,minmax(5.2em,max-content)) minmax(6.5em,max-content)}
.t3x-th{display:contents}
.t3x-th>*{all:unset;box-sizing:border-box;cursor:pointer;padding:.25em .5em;font-weight:700;color:#94a3b8;white-space:nowrap;
  border-bottom:1px solid rgba(255,255,255,.12);position:sticky;top:-.6em;background:${SURFACE_COLOUR};
  -webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);z-index:1}
.t3x-th>:not(:first-child){text-align:end}
.t3x-th>span{cursor:default}
.t3x-th>[aria-sort=ascending]::after{content:' \\25B4'}
.t3x-th>[aria-sort=descending]::after{content:' \\25BE'}
.t3x-row{display:contents}
.t3x-row>*{padding:.12em .5em;white-space:nowrap}
.t3x-row>.t3x-name{white-space:normal;overflow-wrap:anywhere}
.t3x-row>:not(:first-child){text-align:end}
.t3x-z>*{background:rgba(255,255,255,.035)}
.t3x-name{position:relative;padding-inline-start:calc(1.2em + var(--depth,0) * 1.3em)!important}
.t3x-name::before{content:'';position:absolute;top:0;bottom:0;inset-inline-start:calc(.55em + (var(--depth,0) - 1) * 1.3em);
  border-inline-start:1px solid rgba(255,255,255,.18);display:var(--guide,none)}
.t3x-fold>.t3x-name{cursor:pointer}
.t3x-fold>.t3x-name::after{content:'\\25B8';position:absolute;inset-inline-start:calc(.2em + var(--depth,0) * 1.3em);
  opacity:.6}
.t3x-open>.t3x-name::after{content:'\\25BE'}
.t3x-rem>.t3x-name{font-style:italic}
.t3x-row.t3x-dim>*{opacity:.4}
.t3x-picked>*{background:rgba(96,165,250,.22)!important}
.t3x-trend{display:block;width:6em;height:1.1em;margin-inline-start:auto}
.t3x-chart{display:block;width:100%;flex:1 1 0;min-height:12em;margin:.3em 0;cursor:crosshair;
  background:rgba(255,255,255,.03);border-radius:.3em}
.t3x-read{min-height:1.45em;color:#cbd5e1}
.t3x-long{display:block;width:100%;height:2.4em;margin:.3em 0;cursor:crosshair}
.t3x-form{max-width:30em;margin-bottom:.5em}
.t3x .t3s-legend{display:flex;gap:.9em;font-size:.85em;opacity:.8;flex-wrap:wrap}
.t3x .t3s-legend i{display:inline-block;width:.9em;height:2px;vertical-align:middle;margin-inline-end:.35em}
.t3x .t3s-keys i{height:.6em}
.t3x-pane .t3s-row{font-size:.95em;grid-template-columns:minmax(min(16em,40%),1fr) minmax(0,auto) auto 2.1em}
.t3x-pane .t3s-row>span{white-space:normal;overflow:visible;overflow-wrap:anywhere}
.t3x-pane .t3s-txt>span:nth-child(2){max-width:none;text-align:start}
`
