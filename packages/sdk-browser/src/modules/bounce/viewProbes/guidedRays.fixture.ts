// What the guided rays of one probe give its texels on the CPU (`guidedWgsl.ts`, `compositeWgsl.ts`, run in JavaScript by `shaderRun`):
// the words the strata draw over the inclusive sums of a probability map, and the composite's reading of them — the light each ray adds,
// held to the most a ray adds, and the texels that count as gathered. For `guidedRays.test.ts` and `guidedReuse.test.ts`.
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { raysShader } from './importanceWgsl.ts'
import { compositeShader } from './compositeWgsl.ts'

const SIDE = 8
export const RAYS = SIDE * SIDE
/** The least probability traced (`viewProbeMinPdfToTrace`): a texel under it is the merges', none of the guided rays'. */
const MIN_PDF = 0.005

type Guided = {
  spGuidedRay: (lane: number, count: number, xi: number) => number
  spPackRay: (coord: number[], level: number) => number
  spRayCoord: (word: number) => number[]
  spRayLevel: (word: number) => number
  spRayWeight: (word: number) => number
  spRayNone: (word: number) => boolean
  spRayAsked: (word: number) => boolean
}
type Place = { coord: number[]; mip: number; guided: number; adds: boolean; asked: boolean }
type Composite = {
  spRayLight: (radiance: number[], share: number, guided: number) => number[]
  spRayPlace: (word: number, t: number[]) => Place
}
/** The importance's probability of each texel: a bright patch, a dim floor, a few under the least probability, a row no pixel asks. */
export const PDF = Array.from({ length: RAYS }, (_, t) => {
  const x = t % SIDE,
    y = Math.floor(t / SIDE)
  if (y === 7) return -1
  if (x === 0 && y < 3) return 0.001
  return x >= 5 && y <= 2 ? 3 + x : 0.02 + 0.01 * y
})
/** A known radiance by texel. */
export const LIGHT = Array.from({ length: RAYS }, (_, t) => 0.25 + ((t * 37) % 11) / 4)
/** Whether texel `t` is one the guided rays draw: asked by a pixel, at the least probability at least. */
export const asked = (pdf: readonly number[], t: number) => pdf[t]! >= MIN_PDF

/** The inclusive sums the shipped scan leaves (`spGuidedScan`), its lanes in turn from one barrier to the next, each sum kept in single
 *  precision as the workgroup's memory keeps it: added in a tree, two neighbours' sums do not part by exactly their texel's. */
function sumsOf(pdf: readonly number[]) {
  const guidedSums = new Proxy([] as number[][], {
    set: (sums, lane, sum: number[]) => Reflect.set(sums, lane, sum.map(Math.fround)),
  })
  const { spGuidedScan } = shaderRun<{ spGuidedScan: (lane: number, pdf: number) => Generator }>(
    raysShader(SIDE, SIDE, [4, 4], undefined, true),
    ['spGuidedScan'],
    {
      sp: { weights: [0, 0, MIN_PDF, 0] },
      guidedSums,
      workgroupBarrier: function* () {
        yield
      },
    },
  )
  let lanes = pdf.map((p, lane) => spGuidedScan(lane, p))
  while (lanes.length) lanes = lanes.filter((lane) => !lane.next().done)
  return [...guidedSums]
}

/** The guided rays of a probe of probabilities `pdf`, read by a composite that holds a ray to `maxRay`. */
export function guidedProbe(pdf: readonly number[], maxRay: number) {
  const g = shaderRun<Guided>(
    raysShader(SIDE, SIDE, [4, 4], undefined, true),
    [
      'spGuidedRay',
      'spPackRay',
      'spRayCoord',
      'spRayLevel',
      'spRayWeight',
      'spRayNone',
      'spRayAsked',
    ],
    { sp: { weights: [0, 0, MIN_PDF, maxRay] }, guidedSums: sumsOf(pdf) },
  )
  const c = shaderRun<Composite>(
    compositeShader(SIDE, SIDE, [4, 4], false, true),
    ['spRayLight', 'spRayPlace'],
    {
      spMaxRay: () => maxRay,
      spFlag: () => true,
    },
  )
  /** One image of `count` rays at the strata's offset `xi`, the light along texel `t` `radiance(t)`, as the composite places them
   *  (`spRayPlace`): the light each texel gathers, whether it counts as gathered (a ray fell in it, or its lane's word says it is asked),
   *  each ray's added light. */
  const image = (count: number, xi: number, radiance: (t: number) => number) => {
    const value = new Array<number>(RAYS).fill(0)
    const landed = new Array<boolean>(RAYS).fill(false)
    const added: number[] = []
    for (let lane = 0; lane < RAYS; lane++) {
      const word = g.spGuidedRay(lane, count, xi)
      const place = c.spRayPlace(word, [lane % SIDE, Math.floor(lane / SIDE)])
      if (place.asked) landed[lane] = true
      if (!place.adds) continue
      const top = place.mip === SIDE
      const coord = place.coord.map((k) => (top ? k : k >> 1))
      const t = coord[1]! * SIDE + coord[0]!
      const r = radiance(t)
      const light = c.spRayLight([r, r, r], (SIDE / place.mip) ** 2, place.guided)[0]!
      value[t]! += light
      landed[t] = true
      added.push(light)
    }
    return { value, landed, added }
  }
  return { ...g, ...c, image }
}
