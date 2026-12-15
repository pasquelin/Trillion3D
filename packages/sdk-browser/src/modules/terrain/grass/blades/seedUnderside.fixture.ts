// What the seeding's undersides tests sow over (`seedUnderside.test.ts` and its sibling): the hills' ground
// about the eye, the seeding's values, a slab lying under the ground, each blade sown by the twin.
import { checkedGrass, type CheckedBlades } from '../grassOptions.ts'
import { ensureGroundClipmap, followEye } from './groundClipmap.ts'
import { clipmapDevice, hillsTerrain } from './groundClipmap.fixture.ts'
import { groundAt } from './groundClipmapWgsl.ts'
import { ensureUndersideMap, followUnderside } from './underside.ts'
import { boxShape, eyeAt, IDENTITY, terrainOf, undersideDevice } from './underside.fixture.ts'
import {
  bladeCleared,
  bladeLevelSeed,
  bladeSeedOf,
  bladeSeedValues,
  forEachRingCell,
  type BladeSeed,
  type BladeSeedValues,
  type GroundRead,
  type UndersideRead,
} from './seed.ts'

export const EYE = [80, 90] as const

/** A variety of blades of the default fields but its fade. */
export const blades = checkedGrass(
  {
    layer: 'grass',
    varieties: [{ blades: {}, endCullDistance: 40, startCullDistance: 30 } as never],
  },
  [{ name: 'rock' }, { name: 'grass' }],
).blades[0] as CheckedBlades

/** The hills' grass about the eye, gently sloped — their heights times `steep` —, as the twins
 *  read it. */
export function ground(steep = 0.02): GroundRead {
  const kit = clipmapDevice(),
    data = hillsTerrain(1.5, 8)
  for (let s = 0; s < data.heights.length; s++) data.heights[s] *= steep
  const clip = ensureGroundClipmap(kit.device, data, 1, {})
  followEye(clip, EYE[0], EYE[1])
  kit.take(clip)
  return { texels: kit.texels, origins: clip.origins, grid: data.grid }
}

/** The seeding's values from 1.7 m over the ground at the eye, looking a little down along +x,
 *  the undersides bound where `underside`. */
export function values(g: GroundRead, underside: boolean): BladeSeedValues {
  const h = groundAt(g.texels, g.origins, g.grid, EYE[0], EYE[1]).height
  const focal = 600,
    width = 400,
    height = 300
  const f = [1, -0.2, 0.3].map((v, _, a) => v / Math.hypot(...a)) as [number, number, number]
  const r = [f[2], 0, -f[0]].map((v, _, a) => v / Math.hypot(...a))
  const u = [r[1]! * f[2] - r[2]! * f[1], r[2]! * f[0] - r[0]! * f[2], r[0]! * f[1] - r[1]! * f[0]]
  const m = new Array<number>(16).fill(0)
  for (let c = 0; c < 3; c++) {
    m[4 * c] = ((2 * focal) / width) * r[c]!
    m[4 * c + 1] = ((2 * focal) / height) * u[c]!
    m[4 * c + 3] = f[c]!
  }
  m[14] = 0.1
  const range: [number, number] = [
    g.texels.heights.reduce((a, b) => Math.min(a, b)),
    g.texels.heights.reduce((a, b) => Math.max(a, b)),
  ]
  const view = {
    eye: [EYE[0], h + 1.7, EYE[1]] as [number, number, number],
    lift: 1.7,
    localToClip: m,
    forward: f,
    focal,
    near: 0.1,
    width,
    height,
    pyramid: false,
    albedo: false,
    underside,
  }
  return bladeSeedValues(blades, 1, bladeSeedOf('meadow', 0), view, range)!
}

/** A slab lying under the ground from (82, 82) to (94, 98), its top 5 cm over the highest ground,
 *  and a table 0.9 m over it from (95, 86) to (101, 94), as the undersides the twins read. */
export function objects(g: GroundRead): UndersideRead {
  const low = g.texels.heights.reduce((a, b) => Math.min(a, b)),
    high = g.texels.heights.reduce((a, b) => Math.max(a, b))
  const kit = undersideDevice()
  const map = ensureUndersideMap(kit.device, {}, {}, true)
  const shapes = [
    boxShape([82, low - 1, 82], [94, high + 0.05, 98]),
    boxShape([95, high + 0.9, 86], [101, high + 0.95, 94]),
  ]
  followUnderside(
    map,
    eyeAt(EYE[0], EYE[1]),
    { revision: 1, shapes },
    terrainOf(IDENTITY),
    1,
    Infinity,
  )
  kit.take(map)
  return { texels: kit.texels, origins: map.origins, rise: map.blockRise[0] }
}

/** Each blade sown by the twin, with whether it is cleared. */
export function sown(uni: BladeSeedValues, g: GroundRead, under: UndersideRead) {
  const all: { s: BladeSeed; cleared: boolean; k: number }[] = []
  for (let k = -uni.fine; k < uni.rings; k++)
    forEachRingCell(uni, k, (x, z) => {
      const s = bladeLevelSeed(uni, g, x, z, k)
      if (s.kept) all.push({ s, cleared: bladeCleared(uni, under, s), k })
    })
  return all
}

export const inside = (s: BladeSeed, x0: number, x1: number) =>
  s.root[0] > x0 && s.root[0] < x1 && s.root[2] > 86 && s.root[2] < 94
