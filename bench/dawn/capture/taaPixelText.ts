// A display pixel's temporal anti-aliasing read from its own programs (`taaPixel.ts`, #1598), the text
// part: the history update's program and the shading rejection's, as the engine made them for the
// image, run again for one pixel — the update's entry for the history pixel the display pixel lies
// on, one lane; the rejection's for the one tile whose inner texels hold the grid texel that pixel
// reads —, a note written where each `// @cut` line of their entries stands (every value the
// engine computed there, from its own text), and the entry stopped at its last cut before any store
// of its own (`dither`, `edge`): no texture of the engine is written. Pure: held by its test.

/** The instrument's group in both programs: after the program's own one. */
export const OWN_GROUP = 1
/** The words of the update's notes and of the rejection's, in one buffer, the rejection's after the update's. */
export const UPDATE_WORDS = 64
export const REJECT_WORDS = 56

/** What both programs are given: the ask — the display pixel and the canvas it is of —, the words, and where the pixel falls: the
 *  history pixel (`taaHistoryPixel`), the render texel (`taaRenderTexel`, the update's `at`). */
const ASK_WGSL = `struct TaaAsk{pixel:vec4u}
@group(${OWN_GROUP}) @binding(0) var<uniform> taaAsk:TaaAsk;
@group(${OWN_GROUP}) @binding(1) var<storage,read_write> taaOut:array<u32>;
fn taaU(i:u32,v:u32){taaOut[i]=v;}
fn taaF(i:u32,v:f32){taaOut[i]=bitcast<u32>(v);}
fn taaB(i:u32,v:bool){taaOut[i]=select(0u,1u,v);}
fn taaP(i:u32,v:vec2i){taaOut[i]=u32(v.x)|(u32(v.y)<<16u);}
fn taaLuma(c:vec3f)->f32{return dot(c,vec3f(0.2126,0.7152,0.0722));}
fn taaHistoryPixel()->vec2i{return vec2i((vec2f(taaAsk.pixel.xy)+0.5)*view.viewport.xy/vec2f(taaAsk.pixel.zw));}
fn taaRenderTexel()->vec2i{
 let uv=(vec2f(taaHistoryPixel())+0.5)*view.viewport.zw;
 return clamp(vec2i(uv*view.render.xy+vec2f(view.jitter.x,-view.jitter.y)),vec2i(0),vec2i(view.render.xy)-vec2i(1));
}`

/** The view's words both read as the shader sees them, from `at` on: params, layers, rates, the grid's step, the field, the jitter. */
const viewNote = (at: number) =>
  [0, 1, 2, 3]
    .map((k) => `taaF(${at + k}u,view.params[${k}]);taaF(${at + 4 + k}u,view.layers[${k}]);`)
    .join('') +
  `taaF(${at + 8}u,view.rates.x);taaF(${at + 9}u,view.rates.y);taaF(${at + 10}u,view.shadingStep.x);` +
  `taaF(${at + 11}u,view.fraction.w);taaF(${at + 12}u,view.jitter.x);taaF(${at + 13}u,view.jitter.y);`

/** The update's notes, by its cut: the slots `taaPixelReport.ts` reads (`U`). */
export const U = {
  hp: 0,
  at: 1,
  dilatedAt: 2,
  field: 3,
  lowFrequency: 4,
  clampLift: 5,
  validityDrop: 6,
  bits: 7,
  word: 8,
  restarted: 9,
  animated: 10,
  motion: 11,
  upscale: 13,
  antiAliased: 14,
  offScreen: 16,
  resurrected: 17,
  disoccluded: 18,
  restarts: 19,
  pastRead: 20,
  speed: 21,
  held: 22,
  pastLuma: 23,
  hysteresis: 24,
  minRejection: 25,
  coarseCurrent: 26,
  heldWeight: 27,
  refining: 28,
  kernelLerp: 29,
  currentWeight: 30,
  reach: 31,
  prevWeight: 32,
  filtered: 33,
  lo: 34,
  hi: 35,
  clamped: 36,
  blended: 37,
  stable: 38,
  prevWeightClamped: 39,
  validity: 40,
  color: 41,
  view: 42,
  ran: 56,
} as const
const UPDATE_NOTES: Record<string, string> = {
  head: `taaP(${U.hp}u,hp);taaP(${U.at}u,at);`,
  field: `taaP(${U.dilatedAt}u,dilatedAt);taaB(${U.field}u,field);`,
  analysis:
    `taaF(${U.lowFrequency}u,f32(lowFrequency));taaF(${U.clampLift}u,f32(clampLift));taaF(${U.validityDrop}u,f32(validityDrop));` +
    `taaU(${U.bits}u,bits);taaU(${U.word}u,word);taaB(${U.restarted}u,isRestarted(word));taaB(${U.animated}u,isAnimated(word));` +
    `{let m=pixelVelocity(vector);taaF(${U.motion}u,m.x);taaF(${U.motion + 1}u,m.y);}taaF(${U.upscale}u,f32(upscale));` +
    `taaU(${U.antiAliased}u,antiAliased.x);taaU(${U.antiAliased + 1}u,antiAliased.y);`,
  past:
    `taaB(${U.offScreen}u,offScreen);taaB(${U.resurrected}u,resurrected);taaB(${U.disoccluded}u,disoccluded);taaB(${U.restarts}u,restarts);` +
    `taaB(${U.pastRead}u,pastRead);taaF(${U.speed}u,f32(speed));taaF(${U.held}u,f32(past.tag.r));taaF(${U.pastLuma}u,taaLuma(vec3f(past.color.rgb)));`,
  weights:
    `taaF(${U.hysteresis}u,f32(hysteresis));taaF(${U.minRejection}u,f32(minRejection));taaF(${U.coarseCurrent}u,f32(coarseCurrent));` +
    `taaF(${U.heldWeight}u,f32(held));taaF(${U.refining}u,f32(refining));taaF(${U.kernelLerp}u,f32(kernelLerp));` +
    `taaF(${U.currentWeight}u,f32(currentWeight));taaF(${U.reach}u,f32(reach));taaF(${U.prevWeight}u,f32(prevWeight));`,
  kernel: `taaF(${U.filtered}u,taaLuma(vec3f(filtered.rgb)));taaF(${U.lo}u,taaLuma(vec3f(lo.rgb)));taaF(${U.hi}u,taaLuma(vec3f(hi.rgb)));`,
  clamp:
    `taaF(${U.clamped}u,taaLuma(vec3f(clamped.rgb)));taaF(${U.blended}u,taaLuma(vec3f(blended.rgb)));taaF(${U.stable}u,f32(stable));` +
    `taaF(${U.prevWeightClamped}u,f32(prevWeight));taaF(${U.validity}u,f32(validity));`,
  dither: `taaF(${U.color}u,taaLuma(vec3f(color.rgb)));${viewNote(U.view)}taaU(${U.ran}u,1u);`,
}

/** The rejection's notes for the row `r` of the lane that loads the grid texel, by its cut, from `REJECT` on (`R`). */
export const R = {
  phased: 0,
  word: 1,
  restarted: 2,
  animated: 3,
  layers: 4,
  composed: 8,
  closest: 9,
  slid: 10,
  astray: 12,
  layered: 13,
  layerKnown: 14,
  astrayShare: 15,
  nearMoves: 16,
  layerMotion: 17,
  cellError: 19,
  flickerCount: 20,
  flickerMeasured: 21,
  input: 22,
  history: 23,
  guide: 24,
  blend: 26,
  clampBlend: 27,
  plain: 28,
  raw: 29,
  flickerOn: 30,
  resurrect: 31,
  historyEdge: 32,
  guideEdge: 33,
  cell: 34,
  ran: 35,
  view: 36,
  layersStand: 50,
  layersStandRead: 51,
} as const
const REJECT = UPDATE_WORDS
const r = (slot: number) => `${REJECT + slot}u`
const REJECT_NOTES: Record<string, string> = {
  load:
    `taaB(${r(R.phased)},phased[r]);taaU(${r(R.word)},word[r]);taaB(${r(R.restarted)},isRestarted(word[r]));` +
    `taaB(${r(R.animated)},isAnimated(word[r]));for(var k=0u;k<4u;k++){taaF(${r(R.layers)}+k,layers[r][k]);}` +
    `taaF(${r(R.composed)},taaLuma(composed[r]));taaP(${r(R.closest)},closest[r]);` +
    `let taaFollowed=followedVector(closest[r]);let taaSlid=taaFollowed.vector*view.viewport.xy;` +
    `taaF(${r(R.slid)},taaSlid.x);taaF(${r(R.slid + 1)},taaSlid.y);taaB(${r(R.astray)},taaFollowed.astray);` +
    `taaB(${r(R.layered)},taaFollowed.layered);let taaMotion=layerMotionAt(closest[r]);taaF(${r(R.layerKnown)},taaMotion.z);` +
    `taaF(${r(R.astrayShare)},f32(astray[r]));taaB(${r(R.nearMoves)},nearMoves[r]);` +
    `taaF(${r(R.layerMotion)},taaMotion.x);taaF(${r(R.layerMotion + 1)},taaMotion.y);`,
  flicker: `taaF(${r(R.cellError)},f32(cellError[r]));taaF(${r(R.flickerCount)},f32(flick.count[r]));taaB(${r(R.flickerMeasured)},flickerMeasured());`,
  histories:
    `taaF(${r(R.input)},taaLuma(vec3f(exposedInput[r])));taaF(${r(R.history)},taaLuma(vec3f(exposedHistory[r])));` +
    `taaF(${r(R.guide)},taaLuma(guide[r].rgb*guide[r].rgb));`,
  measure:
    `taaF(${r(R.blend)},f32(blend[r]));taaF(${r(R.clampBlend)},f32(clampBlend[r]));taaF(${r(R.plain)},f32(measured.plain[r]));` +
    `taaF(${r(R.raw)},f32(measured.raw[r]));taaB(${r(R.flickerOn)},flickerOn);`,
  resurrect: `taaB(${r(R.resurrect)},resurrect[r]);`,
  edge: `taaF(${r(R.historyEdge)},f32(historyEdge[r]));taaF(${r(R.guideEdge)},f32(guide[r].a));taaP(${r(R.cell)},pixel[r]);taaU(${r(R.ran)},1u);`,
}

const CUT = /^\s*\/\/\s*@cut\s+([\w-]+)/

/** `lines` with each cut's note written before its line, the cut `last` replaced by its note, `tail` and a return; `wrap` gives a note
 *  its statement. The notes it found no cut for are named. */
function noteCuts(
  lines: string[],
  notes: Record<string, string>,
  last: { name: string; tail: string },
  wrap: (note: string) => string,
) {
  const found = new Set<string>()
  const out = lines.map((line) => {
    const name = CUT.exec(line)?.[1]
    if (!name || !(name in notes)) return line
    found.add(name)
    const note = wrap(notes[name])
    return name === last.name ? `{${note}${last.tail}\n return;}` : `${note}\n${line}`
  })
  return { lines: out, missing: Object.keys(notes).filter((n) => !found.has(n)) }
}

/** What a rewrite gives: the program, its entry, and the notes it found no cut for (none run where the last is missing). */
export type Rewritten = { code: string; entry: string; missing: string[] }

/** The history update's program `code` run for the display pixel alone: its entry `resolve` renamed, one lane, its history pixel the
 *  display pixel's (`taaHistoryPixel`), its kernels' span empty — one lane loads no workgroup's share, so every texel is read from the
 *  scene colour's buffer, the values the span holds (`spanText`, `resolveWgsl.ts`) —, noted and stopped at `dither`. */
export function rewriteUpdate(code: string): Rewritten {
  const lines = code.split('\n')
  const at = lines.findIndex((l) => l.startsWith('fn resolve('))
  const pixel = lines.findIndex((l) => l.trimStart().startsWith('let hp=vec2i(wg.xy)'))
  const span = lines.findIndex((l) => l.trimStart().startsWith('let span=spanOf('))
  if (at < 1 || pixel < at || span < at)
    return { code, entry: '', missing: ['fn resolve(', 'let hp=', 'let span='] }
  lines[at - 1] = '@compute @workgroup_size(1)'
  lines[at] = lines[at].replace('fn resolve(', 'fn taaUpdatePixel(')
  lines[pixel] = ' let hp=taaHistoryPixel();'
  lines[span] = ' let span=TaaSpan(vec2i(1),vec2i(0));'
  const noted = noteCuts(lines, UPDATE_NOTES, { name: 'dither', tail: '' }, (n) => ` ${n}`)
  const program = `${noted.lines.join('\n')}\n${ASK_WGSL}`
  return { code: program, entry: 'taaUpdatePixel', missing: noted.missing }
}

/** The shading rejection's program `code` run for the one tile whose inner texels hold the grid texel the display pixel reads (the
 *  update's render texel over the grid's step): its entry `rejectShading` renamed, its workgroup that tile's, noted for the row of the
 *  lane that loads that texel and stopped at `edge`. */
export function rewriteRejection(code: string): Rewritten {
  const lines = code.split('\n')
  const at = lines.findIndex((l) => l.startsWith('fn rejectShading('))
  const stride = /let origin=vec2i\(wg\.xy\)\*(\d+)-vec2i\(\d+\);/.exec(code)?.[1]
  const rows = /var pixel:array<vec2i,(\d+)>;/.exec(code)?.[1]
  if (at < 0 || !stride || !rows)
    return { code, entry: '', missing: ['fn rejectShading(', 'let origin=', 'var pixel:'] }
  const header = lines[at]
    .replace('fn rejectShading(', 'fn taaRejectPixel(')
    .replace('@builtin(workgroup_id) wg:vec3u', '@builtin(workgroup_id) taaWg:vec3u')
  // The tile is the one whose inner texels hold the grid texel: its first at the stride's multiple.
  lines[at] = `${header}\n let wg=vec3u(vec2u(taaCell()/${stride}),0u);`
  const mine = (n: string) =>
    ` for(var r=0;r<${rows};r++){if(all(pixel[r]==taaCell())&&inner[r]){${n}}}`
  // The view's words once, by the tile's first lane.
  const tail = ` if(lane==0u){${viewNote(REJECT + R.view)}}`
  // The engine's verdict on the layers over the quad, where it tells it (\`layersStandOver\`).
  const stand = code.includes('fn layersStandOver(')
    ? `taaB(${r(R.layersStand)},layersStandOver(pixel[r]));taaU(${r(R.layersStandRead)},1u);`
    : ''
  const notes = { ...REJECT_NOTES, load: REJECT_NOTES.load + stand }
  const noted = noteCuts(lines, notes, { name: 'edge', tail }, mine)
  const cell = `fn taaCell()->vec2i{return taaRenderTexel()/STEP;}`
  return {
    code: `${noted.lines.join('\n')}\n${ASK_WGSL}\n${cell}`,
    entry: 'taaRejectPixel',
    missing: noted.missing,
  }
}
