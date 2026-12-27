// What stands in clear water or before it keeps its outline (#1774). The water tells the temporal pass where it read its bed, off the
// texel's centre; the colour of a rock, a pontoon or a pane was sampled at the centre. Moved with the bed, the kernel took the edge of the
// rock half a rendered pixel aside, the more or the less along it. So the bed is held at its centre beside what is no water and wherever a
// layer over it begins (`placeHoldWgsl.ts`), whatever the layer does to the scene: covers it, adds to it, multiplies it, takes from it. On
// each of the four sides, against the edge itself and against the program of a scene without water. Mutant: nothing held, red for each.
// Under ripples the bed's history slides, and carried the edge of a layer that stands: it follows the water's surface there.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { taaJitter, upscalePhases } from './jitter.ts'
import { taaResolveShader } from './resolveWgsl.ts'
import { SAMPLE_PLACE_WGSL } from './samplePlaceWgsl.ts'
import { heldTexels } from './placeHold.fixture.ts'
import { type HistoryFrame, runImages, texture } from './stillView.fixture.ts'

const { withPlace } = shaderRun<{ withPlace: (N: number[], place: number[]) => number[] }>(
  wgslProgram('', [SAMPLE_PLACE_WGSL]),
  ['withPlace'],
  {},
)
/** The update of an image whose layers act on the display (`tinted`) or none, of a scene without such water and with it. */
const programs = (tinted: boolean) =>
  [false, true].map((placed) => taaResolveShader(tinted, undefined, { placed })) as [string, string]
const [PLAIN, TINTED] = [programs(false), programs(true)]
/** The render's side, the history's pixels a render pixel, the texels of the copy a texel of the water spans, and the light of the bed. */
const SIDE = 14
const RATIO = 2
const BENT = 0.913
const BED = 0.2
type Texel = readonly number[]
/** What covers a part of the image: the light it shows there, and, where it is a layer over the water, what it left in the targets of the
 *  layers (`translucency`, `modulation`), the light it shows then the bed seen through it, or what it multiplies the display by (`tint`). */
const COVERS: Record<
  string,
  { front: number; translucency?: Texel; modulation?: Texel; tint?: number }
> = {
  'a rock in the water': { front: 0.65 },
  'a pane before it': { front: 0.45 + 0.4 * BED, translucency: [0.45, 0.45, 0.45, 0.4] },
  'a layer that adds light': { front: 0.45 + BED, translucency: [0.45, 0.45, 0.45, 1] },
  'a layer that multiplies': { front: 0.1 * BED, modulation: [0.1, 0.1, 0.1, 0] },
  'a layer that takes light away': { front: 0.05 * BED, modulation: [0.05, 0.05, 0.05, 0] },
  'a coloured glass': {
    front: 0.02 + 0.1 * BED,
    translucency: [0.02, 0.02, 0.02, 1],
    modulation: [0.1, 0.8, 0.8, 0],
  },
  'a layer that multiplies the display': { front: BED, tint: 0.2 },
}
type Cover = (typeof COVERS)[string]
const levelOf = (v: number) => 255 * Math.max(v, 0) ** (1 / 2.2)

type Side = 'left' | 'right' | 'top' | 'bottom'

/** How far, levels, the outline of `cover` standing on the `side` of `edge` lies from its true coverage, on the mean, drawn by `program`:
 *  a rock, whose texels draw no water, or a layer over the water, which draws under it; `held` false, no texel held at its centre;
 *  `slides`, how far the bed's history slides under ripples, render pixels, whether it `stays` where a layer begins, or follows the
 *  `surface` everywhere, as it does without the bed's own motion. */
function outlineOff(
  program: string,
  side: Side,
  edge: number,
  cover: Cover,
  { held = true, slides = 0, stays = true, surface = false } = {},
) {
  const axis = side === 'left' || side === 'right' ? 0 : 1
  const after = side === 'right' || side === 'bottom'
  const phases = upscalePhases(SIDE, RATIO * SIDE)
  const jitter = new Float64Array(2)
  const covers = (at: number[]) => at[axis]! >= edge === after
  // The pixels two rendered ones about the edge, over eight along it; the whole way across where a history that slides may come of it.
  const near = Math.floor((edge - 2) * RATIO)
  const across = slides
    ? Array.from({ length: SIDE * RATIO }, (_, i) => i)
    : Array.from({ length: 4 * RATIO }, (_, i) => near + i)
  const pixels = across.flatMap((a) =>
    Array.from({ length: 8 }, (_, i) => (axis ? ([8 + i, a] as const) : ([a, 8 + i] as const))),
  )
  let from: HistoryFrame | undefined
  let shown: number[] = []
  const history = () => texture(RATIO * SIDE, RATIO * SIDE, () => [1, 1, 1, 1])
  let [tintPast, tintNext] = [history(), history()]
  for (let n = 0; n < phases; n++) {
    taaJitter(n, jitter, phases)
    const shift = [jitter[0]!, -jitter[1]!]
    const centre = (t: readonly number[]) => [0, 1].map((i) => t[i]! + 0.5 - shift[i]!)
    // The copy's texel nearest to where the bent ray ends, and how far off the pixel the water shows it.
    const place = (t: readonly number[]) =>
      centre(t).map((x, i) => (Math.round(BENT * x - 0.5 + shift[i]!) + 0.5 - shift[i]!) / BENT - x)
    const layered = !!(cover.translucency ?? cover.modulation ?? cover.tint)
    const lit = (at: number[]) => (covers(at) ? cover.front : BED)
    const water = (t: readonly number[]) =>
      !layered && covers(centre(t)) ? [0, 0, 0, 0] : [...withPlace([0, 1, 0], place(t)), 0]
    const over = (value: Texel | undefined, none: Texel) =>
      layered ? (t: number[]) => (covers(centre(t)) ? (value ?? none) : none) : undefined
    const tint = (t: number[]) => {
      const v = covers(centre(t)) ? (cover.tint ?? 1) : 1
      return [v, v, v, 1]
    }
    // The ripples slide the bed one way, then the other, from a pixel to the next along the edge and from an image to the next.
    const slide = (t: readonly number[]) => {
      const far = slides * Math.sin(1.3 * t[1 - axis]! + 0.9 * n)
      return axis ? [0, (-2 * far) / SIDE] : [(2 * far) / SIDE, 0]
    }
    const kept = heldTexels({
      vector: slide,
      render: [SIDE, SIDE],
      place: water,
      current: (t) => [0, 1, 2].map(() => lit(centre(t))),
      translucency: over(cover.translucency, [0, 0, 0, 1]),
      modulation: over(cover.modulation, [1, 1, 1, 0]),
      tint: cover.tint ? tint : undefined,
    })
    const { colours, last } = runImages(
      {
        history: [RATIO * SIDE, RATIO * SIDE],
        render: [SIDE, SIDE],
        scene: (x, y) => {
          const v = lit([x, y])
          return [v, v, v, 1]
        },
        told: water,
        stubs: {
          filterNow: { load: tint },
          filterHistory: tintPast,
          tintOut: tintNext,
          addNow: { load: () => [0, 0, 0, 0] },
          addHistory: history(),
          addOut: history(),
        },
        layersKept: n > 0,
        held: held ? kept.held : undefined,
        vector: (t) => (surface || (stays && kept.stays(t)) ? [0, 0] : slide(t)),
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
    shown = colours[0]!.map(
      (c, i) => levelOf(c[0]!) * (cover.tint ? tintNext.load([...pixels[i]!])[0]! : 1),
    )
    ;[tintPast, tintNext] = [tintNext, tintPast]
  }
  const off = pixels.flatMap((p, i) => {
    if (p[axis]! < near || p[axis]! >= near + 4 * RATIO) return []
    const past = Math.min(1, Math.max(0, p[axis]! + 1 - edge * RATIO))
    const share = after ? past : 1 - past
    const seen = levelOf(BED + (cover.front - BED) * share)
    return Math.abs(shown[i]! - seen * (1 + ((cover.tint ?? 1) - 1) * share))
  })
  return off.reduce((sum, v) => sum + v, 0) / off.length
}

for (const [what, cover] of Object.entries(COVERS))
  test(`${what} keeps the outline it has without the water, on its four sides`, () => {
    const edge = 6.6
    const texts = cover.tint ? TINTED : PLAIN
    for (const side of ['left', 'right', 'top', 'bottom'] as const) {
      const [plain, now] = texts.map((text) => outlineOff(text, side, edge, cover))
      assert.ok(now! <= 1.1 * plain! + 0.1, `${side}: ${now} levels, ${plain} without`)
    }
    const [plain, blind] = texts.map((text) =>
      outlineOff(text, 'right', edge, cover, { held: false }),
    )
    assert.ok(blind! > 3 * plain!, `nothing held: ${blind} levels, ${plain} without`)
  })

for (const [what, cover] of Object.entries(COVERS).slice(1))
  test(`${what} keeps its outline over a bed that ripples slide`, () => {
    const program = (cover.tint ? TINTED : PLAIN)[1]
    for (const side of ['left', 'right', 'top', 'bottom'] as const) {
      const [still, slid, carried] = [{}, { slides: 1.2 }, { slides: 1.2, stays: false }].map(
        (how) => outlineOff(program, side, 6.6, cover, how),
      )
      assert.ok(slid! <= 0.4 * carried!, `${side}: ${slid} levels, ${carried} carried with the bed`)
      assert.ok(
        carried! > 5 * still!,
        `${side}: ${carried} levels carried, ${still} on a still bed`,
      )
    }
  })

test('a layer keeps the outline a history of the surface gives it, wherever it stands and however far ripples slide the bed', () => {
  // The edge at a tile's limit and past it, slides of more than the texel read around a tile.
  const cover = COVERS['a layer that multiplies']!
  for (const side of ['left', 'right'] as const)
    for (const edge of [7.1, 8.6])
      for (const slides of [1.2, 2]) {
        const now = outlineOff(PLAIN[1], side, edge, cover, { slides })
        const follows = { slides, surface: true, held: false }
        const surface = outlineOff(PLAIN[0], side, edge, cover, follows)
        const how = `${side} of ${edge}, slid ${slides}`
        assert.ok(now <= 1.1 * surface + 0.1, `${how}: ${now} levels, ${surface} with the surface`)
      }
})
