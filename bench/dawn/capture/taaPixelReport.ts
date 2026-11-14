// The TAA pixel's reads as the run says them (`taaPixel.ts`, #1598), the pure part: the words the
// history update's and the shading rejection's notes wrote (`taaPixelText.ts`) decoded, and the
// lines — where the pixel falls, the view's words as the shaders saw them, the rejection of its grid
// texel (whether it stands still and measures against the colour history at its sample points, the
// layers over it, the flicker, the measure, the lift), then the update (the rejection it reads, the
// word, the motion it follows, the history read, the weights, the reach, the box and the clamp, the
// blend). Held by its test.
import { length2 } from '../../../packages/math/src/vector/vector.ts'
import { REPROJECT_BITS } from '../../../packages/sdk-browser/src/post/taa/reprojectWgsl.ts'
import { REJECTION_BITS } from '../../../packages/sdk-browser/src/post/taa/rejectionBits.ts'
import { f32 } from './vanProbesReport.ts'
import { R, U, UPDATE_WORDS } from './taaPixelText.ts'

const xy = (word: number) => [word & 0xffff, word >>> 16]
const n = (v: number, digits = 3) => (Number.isFinite(v) ? v.toFixed(digits) : String(v))
const yes = (on: boolean, said: string, not: string) => (on ? said : not)

/** The view's words from `at`: params, layers, rates, the grid's step, the field, the jitter. */
function viewOf(words: Uint32Array, at: number) {
  const v = (k: number) => f32(words[at + k])
  return {
    params: [0, 1, 2, 3].map(v),
    layers: [4, 5, 6, 7].map(v),
    rates: [v(8), v(9)],
    step: v(10),
    field: v(11),
    jitter: [v(12), v(13)],
  }
}

/** The names of a reprojection word's bits. */
export const wordBits = (word: number) =>
  Object.entries(REPROJECT_BITS).flatMap(([name, bit]) => ((word & bit) !== 0 ? [name] : []))

/** The update's words, none where its entry ran no pixel. */
export function updateOf(words: Uint32Array) {
  const u = (k: number) => words[k]
  const f = (k: number) => f32(words[k])
  const b = (k: number) => words[k] !== 0
  if (!u(U.ran)) return null
  return {
    hp: xy(u(U.hp)),
    at: xy(u(U.at)),
    dilatedAt: xy(u(U.dilatedAt)),
    rejection: {
      lowFrequency: f(U.lowFrequency),
      clampLift: f(U.clampLift),
      validityDrop: f(U.validityDrop),
    },
    resurrectedBit: (u(U.bits) & REJECTION_BITS.resurrected) !== 0,
    word: u(U.word),
    restarted: b(U.restarted),
    animated: b(U.animated),
    motion: [f(U.motion), f(U.motion + 1)],
    upscale: f(U.upscale),
    past: {
      offScreen: b(U.offScreen),
      resurrected: b(U.resurrected),
      disoccluded: b(U.disoccluded),
      restarts: b(U.restarts),
      read: b(U.pastRead),
      speed: f(U.speed),
      held: f(U.held),
      luma: f(U.pastLuma),
    },
    weights: {
      hysteresis: f(U.hysteresis),
      minRejection: f(U.minRejection),
      coarse: f(U.coarseCurrent),
      held: f(U.heldWeight),
      refining: f(U.refining),
      kernelLerp: f(U.kernelLerp),
      current: f(U.currentWeight),
      reach: f(U.reach),
      previous: f(U.prevWeight),
      previousClamped: f(U.prevWeightClamped),
    },
    box: {
      filtered: f(U.filtered),
      lo: f(U.lo),
      hi: f(U.hi),
      clamped: f(U.clamped),
      blended: f(U.blended),
    },
    stable: f(U.stable),
    validity: f(U.validity),
    color: f(U.color),
    view: viewOf(words, U.view),
  }
}
export type UpdateRead = NonNullable<ReturnType<typeof updateOf>>

/** The rejection's words of the grid texel, none where no lane of its tile loaded it. */
export function rejectionOf(words: Uint32Array) {
  const at = UPDATE_WORDS
  const u = (k: number) => words[at + k]
  const f = (k: number) => f32(words[at + k])
  const b = (k: number) => words[at + k] !== 0
  if (!u(R.ran)) return null
  return {
    cell: xy(u(R.cell)),
    phased: b(R.phased),
    word: u(R.word),
    restarted: b(R.restarted),
    animated: b(R.animated),
    layers: [0, 1, 2, 3].map((k) => f(R.layers + k)),
    composed: f(R.composed),
    closest: xy(u(R.closest)),
    slid: [f(R.slid), f(R.slid + 1)],
    astray: b(R.astray),
    layered: b(R.layered),
    layerKnown: f(R.layerKnown),
    layersStand: u(R.layersStandRead) ? b(R.layersStand) : null,
    layerMotion: [f(R.layerMotion), f(R.layerMotion + 1)],
    astrayShare: f(R.astrayShare),
    nearMoves: b(R.nearMoves),
    flicker: {
      measured: b(R.flickerMeasured),
      on: b(R.flickerOn),
      error: f(R.cellError),
      count: f(R.flickerCount),
    },
    input: f(R.input),
    history: f(R.history),
    guide: f(R.guide),
    blend: f(R.blend),
    clampBlend: f(R.clampBlend),
    plain: f(R.plain),
    raw: f(R.raw),
    resurrect: b(R.resurrect),
    historyEdge: f(R.historyEdge),
    guideEdge: f(R.guideEdge),
    view: viewOf(words, at + R.view),
  }
}
export type RejectionRead = NonNullable<ReturnType<typeof rejectionOf>>

const PREFIX = '[bench] taa-pixel  '
const viewLine = (name: string, v: ReturnType<typeof viewOf>) =>
  `${PREFIX} ${name} view: params [${v.params.map((x) => n(x)).join(', ')}], layers [${v.layers.map((x) => n(x)).join(', ')}] ` +
  `(motion drawn ${v.layers[0] !== 0 ? 1 : 0}, still image ${v.layers[2] === 0 ? 1 : 0}, reach ${n(v.layers[3])}), ` +
  `rates [${v.rates.map((x) => n(x)).join(', ')}], step ${n(v.step, 0)}, field ${n(v.field, 0)}, jitter [${v.jitter.map((x) => n(x)).join(', ')}]`

/** Why a grid texel does not stand still (`standsStill`), or that it does, told from the inputs the notes read and the view's words, in
 *  the order the engine tests them; `stillSlide` its bound (`STILL_SLIDE`). The texel's own verdict is `phased`, the engine's. */
export function stillWhy(read: RejectionRead, stillSlide: number) {
  const slid = length2(read.slid[0], read.slid[1])
  const why = [
    read.view.params[0] !== 0 && 'no history (params.x)',
    read.restarted && 'restarted',
    read.animated && 'pixel animation',
    read.astray && 'a layer moves apart (astray)',
    slid >= 2 * stillSlide && `slides ${n(slid)} history pixels`,
  ].filter(Boolean) as string[]
  if (why.length) return `moves: ${why.join(', ')}`
  const [r, g, b, a] = read.layers
  if (a >= 1 && r <= 0 && g <= 0 && b <= 0) return 'stands: no layer over it'
  if (read.view.layers[2] === 0) return 'stands: a still image'
  if (read.view.layers[0] === 0) return 'moves: a layer over it, its motion not drawn this image'
  // The engine's own verdict on the layers over the quad where it tells one (`layersStandOver`), else its closest texel's.
  const stands = read.layersStand ?? read.layerKnown !== 0
  return stands
    ? 'stands: its layer drew a known motion'
    : 'moves: a layer over it of no known motion'
}

/** The rejection's lines. */
export function rejectionLines(read: RejectionRead | null, stillSlide: number): string[] {
  if (!read) return [`${PREFIX} rejection: no lane of its tile loaded the grid texel`]
  const head = `${PREFIX} rejection of grid texel (${read.cell.join(', ')}):`
  const f = read.flicker
  return [
    `${head} ${yes(read.phased, 'PHASED', 'not phased')} (${stillWhy(read, stillSlide)}); word ${read.word} [${wordBits(read.word).join(', ')}]; ` +
      `slides [${read.slid.map((x) => n(x, 5)).join(', ')}] (twice the history pixels); layers [${read.layers.map((x) => n(x)).join(', ')}], ` +
      `their motion [${read.layerMotion.map((x) => n(x)).join(', ')}] known ${n(read.layerKnown, 0)}; near mover ${yes(read.nearMoves, '1', '0')}`,
    `${head} input ${n(read.composed, 4)}; measured input ${n(read.input, 4)} against history ${n(read.history, 4)} ` +
      `(the shading history ${n(read.guide, 4)}); flicker ${yes(f.measured, 'measured', 'not measured')}${f.on ? ' and rejecting' : ''}, ` +
      `error ${n(f.error)}, count ${n(f.count)}`,
    `${head} blend ${n(read.blend)} (plain ${n(read.plain)}, raw ${n(read.raw)}), clamp blend ${n(read.clampBlend)}, ` +
      `history edge ${n(read.historyEdge)} (its own ${n(read.guideEdge)}); ${yes(read.resurrect, 'RESURRECTED', 'not resurrected')}`,
    viewLine('rejection', read.view),
  ]
}

/** The update's lines. */
export function updateLines(read: UpdateRead | null): string[] {
  if (!read) return [`${PREFIX} update: its entry ran no pixel`]
  const head = `${PREFIX} update of history pixel (${read.hp.join(', ')}), render texel (${read.at.join(', ')}):`
  const { rejection: j, past: p, weights: w, box } = read
  const moved = length2(read.motion[0], read.motion[1])
  return [
    `${head} reads rejection ${n(j.lowFrequency)}, lift ${n(j.clampLift)}, validity drop ${n(j.validityDrop)}${read.resurrectedBit ? ', resurrected' : ''}` +
      ` at (${read.dilatedAt.join(', ')}); word ${read.word} [${wordBits(read.word).join(', ')}]; follows [${read.motion.map((x) => n(x)).join(', ')}] render px (${n(moved)}), upscale ${n(read.upscale)}`,
    `${head} history ${yes(p.read, 'read', 'NOT read')}${p.offScreen ? ', off screen' : ''}${p.disoccluded ? ', disoccluded' : ''}${p.restarts ? ', RESTARTS' : ''}` +
      `${p.resurrected ? ', resurrected' : ''}: validity ${n(p.held)}, luma ${n(p.luma, 4)}, speed ${n(p.speed)}`,
    `${head} weights: image ${n(w.current, 4)} (hysteresis ${n(w.hysteresis, 4)}, coarse ${n(w.coarse, 4)}), history ${n(w.previous, 4)} → ${n(w.previousClamped, 4)} ` +
      `(rejection applied ${n(w.minRejection)}, held ${n(w.held)}, reach ${n(w.reach)}, refining ${n(w.refining)}, kernel ${n(w.kernelLerp)}); ` +
      `the image's share ${n(w.current / (w.current + w.previousClamped || 1), 4)}`,
    `${head} image ${n(box.filtered, 4)} in box [${n(box.lo, 4)}, ${n(box.hi, 4)}]; history ${n(p.luma, 4)} clamped to ${n(box.clamped, 4)}, ` +
      `lifted to ${n(box.blended, 4)}; stable ${n(read.stable)}; validity ${n(read.validity)}; wrote ${n(read.color, 4)}`,
    viewLine('update', read.view),
  ]
}
