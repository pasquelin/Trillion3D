// What stands in clear water or before it keeps its outline (#1774). The water tells the temporal pass where it read its bed, off the
// texel's centre; the colour of a rock, a pontoon or a pane was sampled at the centre. Moved with the bed, the kernel took the edge of the
// rock half a rendered pixel aside, the more or the less along it. So the bed is moved only where the texels around show water alone,
// and no place is told where a layer covers the water (`shownPlace`). On each of the four sides, against the edge itself and against the
// program of a scene without water. Mutant: the place taken whatever stands around, red.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { taaJitter, upscalePhases } from './jitter.ts'
import { taaResolveShader } from './resolveWgsl.ts'
import { SAMPLE_PLACE_WGSL } from './samplePlaceWgsl.ts'
import { type HistoryFrame, runImages } from './stillView.fixture.ts'

const { withPlace } = shaderRun<{ withPlace: (N: number[], place: number[]) => number[] }>(
  wgslProgram('', [SAMPLE_PLACE_WGSL]),
  ['withPlace'],
  {},
)
const PLAIN = taaResolveShader(false)
const PLACED = taaResolveShader(false, undefined, { placed: true })
/** The place taken as told, whatever stands around. */
const BLIND = PLACED.replace(/shownPlace\(at\)/, 'placeOf(textureLoad(place,at,0).xyz)')

/** The render's side, the history's pixels a render pixel, the texels of the copy a texel of the water spans, and the two lights. */
const SIDE = 14
const RATIO = 2
const BENT = 0.913
const [BED, FRONT] = [0.05, 0.5]
const levelOf = (v: number) => 255 * Math.max(v, 0) ** (1 / 2.2)

type Side = 'left' | 'right' | 'top' | 'bottom'

/** How far, levels, the outline of what stands on the `side` of `edge` lies from its true coverage, on the mean, drawn by `program`: a
 *  rock (`pane` false), whose texels draw no water, or a pane before the water, which draws under it. */
function outlineOff(program: string, side: Side, edge: number, pane: boolean) {
  const axis = side === 'left' || side === 'right' ? 0 : 1
  const after = side === 'right' || side === 'bottom'
  const phases = upscalePhases(SIDE, RATIO * SIDE)
  const jitter = new Float64Array(2)
  const covers = (at: number[]) => at[axis]! >= edge === after
  // The pixels two rendered ones about the edge, over eight along it.
  const across = Array.from({ length: 4 * RATIO }, (_, i) => Math.floor((edge - 2) * RATIO) + i)
  const pixels = across.flatMap((a) =>
    Array.from({ length: 8 }, (_, i) => (axis ? ([8 + i, a] as const) : ([a, 8 + i] as const))),
  )
  let from: HistoryFrame | undefined
  let shown: number[] = []
  for (let n = 0; n < phases; n++) {
    taaJitter(n, jitter, phases)
    const shift = [jitter[0]!, -jitter[1]!]
    const centre = (t: number[]) => [0, 1].map((i) => t[i]! + 0.5 - shift[i]!)
    // The copy's texel nearest to where the bent ray ends, and how far off the pixel the water shows it.
    const place = (t: number[]) =>
      centre(t).map((x, i) => (Math.round(BENT * x - 0.5 + shift[i]!) + 0.5 - shift[i]!) / BENT - x)
    const { colours, last } = runImages(
      {
        history: [RATIO * SIDE, RATIO * SIDE],
        render: [SIDE, SIDE],
        scene: (x, y) => {
          const v = covers([x, y]) ? FRONT : BED
          return [v, v, v, 1]
        },
        stubs: {
          place: {
            load: (t: number[]) =>
              !pane && covers(centre(t)) ? [0, 0, 0, 0] : [...withPlace([0, 1, 0], place(t)), 0],
          },
          placeLayers: {
            size: [SIDE, SIDE],
            load: (t: number[]) => [0, 0, 0, pane && covers(centre(t)) ? 0.4 : 1],
          },
        },
        words: [1, 1, 0, 0],
        colour: [BED, BED, BED, 1],
        validity: 0,
        fresh: !n,
        from,
        first: n,
        images: 1,
        pixels,
      },
      program,
    )
    from = last
    shown = colours[0]!.map((c) => c[0]!)
  }
  const off = pixels.map((p, i) => {
    const past = Math.min(1, Math.max(0, p[axis]! + 1 - edge * RATIO))
    const share = after ? past : 1 - past
    return Math.abs(levelOf(shown[i]!) - levelOf(BED + (FRONT - BED) * share))
  })
  return off.reduce((sum, v) => sum + v, 0) / off.length
}

for (const [what, pane] of Object.entries({
  'a rock in the water': false,
  'a pane before it': true,
}))
  test(`${what} keeps the outline it has without the water, on its four sides`, () => {
    assert.notEqual(BLIND, PLACED)
    const edge = 6.6
    for (const side of ['left', 'right', 'top', 'bottom'] as const) {
      const [held, plain] = [PLACED, PLAIN].map((text) => outlineOff(text, side, edge, pane))
      assert.ok(held! <= 1.1 * plain! + 0.1, `${side}: ${held} levels, ${plain} without`)
    }
    const blind = outlineOff(BLIND, 'right', edge, pane)
    assert.ok(blind > 10, `the place taken whatever stands around: ${blind} levels`)
  })
