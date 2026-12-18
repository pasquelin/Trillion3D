// A world the edge test of the filtered read (`traceFilteredWgsl.ts`, `pagedShadowPcfEdge`) is proved on, run from the
// shipped WGSL: a sun's two clipmap levels and a spot's map at its mip 2, a page table over a few pages of
// each — at a map's last edge, one page in a coarser one's place, one mapped to none —, the pool's slices 0 and 1
// over the pages mapped (a surface, occluders, holes, edges, and dynamic casters slice 0 alone holds), and the edge
// bounds the shipped selection and build make of them, frame by frame: the sun's pages', none of the spot's.
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import { mulberry32, type Random } from '../../../../../../math/src/sequence/random.ts'
import { f32Bits } from '../../../../../../math/src/float/bits.ts'
import { maxOf, minOf } from '../../../../../../math/src/sequence/lists.ts'
import { pagedShadowLayout } from '../layout.ts'
import { pagedShadowPoolPageKernels } from '../../../../modules/shadows/kit.fixture.ts'
import { IDENTITY_MATRIX4 } from '../../../../../../math/src/matrix/matrix4.ts'

export const LAYOUT = pagedShadowLayout({
  coverMode: 'suns',
  fullMapCapacity: 127,
  sunMapCapacity: 35,
})
const KERNELS = pagedShadowPoolPageKernels(LAYOUT)
const K = wgslConstants(KERNELS.edgeBuild.code)
const PAGE = K.PAGED_SHADOW_PAGE_TEXELS
const PAGED_SHADOW = {
  poolPages: LAYOUT.poolPages,
  poolRowShift: LAYOUT.poolRowShift,
  poolRowMask: LAYOUT.poolRowMask,
}

/** The maps: the sun's levels 0 and 1, the local light's map; its finest mip, and the pages each holds by mip. */
export const SUN = 0,
  LOCAL = 2
const IDENTITY = Array.from(IDENTITY_MATRIX4)
/** A depth unit a hundredth of a unit of the light view's distance (`traceFiltered.test.ts`). */
const record = (finestMip: number, lightKind: number) => ({
  shiftedToMapUv: new Mat(IDENTITY),
  planesToMapUv: new Mat(IDENTITY),
  lightViewToClip: new Mat(IDENTITY.map((v, i) => (i === 10 ? -0.01 : v))),
  finestMip,
  tableOrigin: 0,
  cornerSteps: [0, 0],
  lightKind,
})
const RECORDS = [
  record(0, K.LIGHT_KIND_DIRECTIONAL),
  record(0, K.LIGHT_KIND_DIRECTIONAL),
  record(2, K.LIGHT_KIND_SPOT),
]
type Key = readonly [map: number, mip: number, x: number, y: number]
const square = (map: number, mip: number, xs: number[], ys: number[]) =>
  xs.flatMap((x) => ys.map((y): Key => [map, mip, x, y]))
/** The pages mapped, a pool page each; then the entries in a coarser one's place, and the pages they hold. */
const MAPPED: Key[] = [
  ...square(SUN, 0, [125, 126, 127], [20, 21, 22]).filter(([, , x, y]) => x < 127 || y === 21),
  ...square(SUN + 1, 0, [62, 63], [10, 11]),
  ...square(LOCAL, 2, [29, 30, 31], [8, 9]).filter(([, , x, y]) => x < 31 || y === 8),
  [LOCAL, 3, 15, 4],
]
/** Level 0's page (127, 20) falls back to level 1's (63, 10), the local map's mip-2 page (31, 9) to its mip-3
 *  page (15, 4), each one level coarser; level 0's (127, 22) is mapped to none. */
const FALLBACKS: [Key, Key][] = [
  [
    [SUN, 0, 127, 20],
    [SUN + 1, 0, 63, 10],
  ],
  [
    [LOCAL, 2, 31, 9],
    [LOCAL, 3, 15, 4],
  ],
]
const name = (key: Key) => key.join(':')
const physical = (index: number) => [
  index & PAGED_SHADOW.poolRowMask,
  index >> PAGED_SHADOW.poolRowShift,
]
const entry = (index: number, coarser = 0) => {
  const [x, y] = physical(index)
  const bits = coarser
    ? coarser << K.PAGED_SHADOW_ENTRY_COARSER_SHIFT
    : K.PAGED_SHADOW_ENTRY_DRAWABLE_BIT
  return (K.PAGED_SHADOW_ENTRY_MAPPED_BIT | bits | (y! << 10) | x!) >>> 0
}
const TABLE = new Map(MAPPED.map((key, i) => [name(key), entry(i)]))
for (const [key, coarser] of FALLBACKS)
  TABLE.set(
    name(key),
    entry(
      MAPPED.findIndex((k) => name(k) === name(coarser)),
      1,
    ),
  )

/** What a tile of 4×4 texels holds in the static layer: the receivers' surface, an occluder over it, nothing drawn, an
 *  edge between the two, the surface within a few lifts, a flat caster at the surface's depth at the tile's middle; and
 *  in the dynamic one, which slice 0 alone holds: nothing, an occluder over the surface, or one over some texels. */
const STILL = ['surface', 'occluder', 'hole', 'edge', 'near', 'flat', 'flat'] as const
const MOVING = ['none', 'none', 'none', 'none', 'caster', 'part'] as const
const OCCLUDER = 0.01
/** The kinds of tile a world draws from, in each layer (`STILL`, `MOVING` unless told). */
type Kinds = {
  still?: readonly (typeof STILL)[number][]
  moving?: readonly (typeof MOVING)[number][]
}

/** A kind of `kinds` a 16×16 texels, a tile in five of another: tiles alike, as a scene's are, and edges between them. */
function tileKinds<T>(kinds: readonly T[], random: Random) {
  const kind = () => kinds[Math.floor(random() * kinds.length)]!
  const blocks = Array.from({ length: (PAGE / 16) ** 2 }, kind)
  return Array.from({ length: (PAGE / 4) ** 2 }, (_, t) =>
    random() < 0.2 ? kind() : blocks[((t >> 7) << 3) + ((t & 31) >> 2)]!,
  )
}

/** A world of the receivers' plane of `slope` (depth over UV) through 0.5 at the origin, its content drawn by `random`
 *  among the tiles `kinds` lets it draw. */
export function edgeWorld(seed: number, slope: readonly [number, number], kinds: Kinds = {}) {
  const random = mulberry32(seed)
  const [stillKinds, movingKinds] = [kinds.still ?? STILL, kinds.moving ?? MOVING]
  const surface = (u: number, v: number) => 0.5 + slope[0] * u + slope[1] * v
  /** Half a texel of the plane's climb on a map `size` texels wide: the lift the taps add. */
  const lift = (size: number) => (0.5 * (Math.abs(slope[0]) + Math.abs(slope[1]))) / size
  const pages = MAPPED.map(([, mip, kx, ky]) => {
    const size = K.PAGED_SHADOW_LEVEL0_TEXELS >> mip
    const plane = (x: number, y: number) =>
      surface((kx * PAGE + x + 0.5) / size, (ky * PAGE + y + 0.5) / size)
    return {
      still: tileKinds(stillKinds, random),
      moving: tileKinds(movingKinds, random),
      plane,
      h: lift(size),
      slices: [new Float32Array(PAGE * PAGE), new Float32Array(PAGE * PAGE)],
    }
  })
  /** The slices of the pages `redrawn`: the static layer as it is, the dynamic one over it. */
  const draw = (redrawn: (index: number) => boolean) =>
    pages.forEach((page, index) => {
      if (!redrawn(index)) return
      for (let y = 0; y < PAGE; y++)
        for (let x = 0; x < PAGE; x++) {
          const tile = (y >> 2) * (PAGE / 4) + (x >> 2)
          const plane = page.plane(x, y)
          const still = {
            surface: plane,
            occluder: plane + OCCLUDER,
            hole: 0,
            edge: (x * 7 + y * 3) % 5 < 2 ? plane + OCCLUDER : plane,
            near: plane + (((x * 13 + y * 7) % 11) / 10 - 0.5) * 6 * page.h,
            flat: page.plane((x & ~3) + 1.5, (y & ~3) + 1.5),
          }[page.still[tile]!]
          const moving = {
            none: 0,
            caster: plane + OCCLUDER,
            part: random() < 0.5 ? plane + OCCLUDER : 0,
          }[page.moving[tile]!]
          page.slices[0]![y * PAGE + x] = Math.max(still, moving)
          page.slices[1]![y * PAGE + x] = still
        }
    })
  draw(() => true)
  const bounds = new Map<number, number>()
  const word = (t: number[], slice: number) =>
    f32Bits(
      pages[(t[1]! >> 7) * (PAGED_SHADOW.poolRowMask + 1) + (t[0]! >> 7)]!.slices[slice]![
        (t[1]! & (PAGE - 1)) * PAGE + (t[0]! & (PAGE - 1))
      ]!,
    )
  const pageScope = {
    ...K,
    pagedShadow: PAGED_SHADOW,
    pagedShadowPoolLoad: word,
    pagedShadowEdgeBoundsStore: (i: number, value: number) => void bounds.set(i, value),
  }
  /** The frame's selection over the pages' words (`flags(index)`) and the build of the pages it lists. */
  const build = (flags: (index: number) => number) => {
    const clearArgs = [16, 0, 1, 0, 16, 0, 1, 0],
      listed = new Map<number, number>()
    const select = shaderRun<{ pagedShadowSelectMerges(id: number[]): void }>(
      KERNELS.selectMerges.code,
      ['pagedShadowSelectMerges'],
      {
        ...pageScope,
        pagedShadowPoolPageInfo: pages.map((_, index) => ({
          flags: flags(index),
          mapId: MAPPED[index]![0],
        })),
        pagedShadowProjectionData: RECORDS,
        pagedShadowClearArgs: clearArgs,
        pagedShadowPagesToClearStore: (slot: number, page: number) => void listed.set(slot, page),
      },
    )
    for (let k = 0; k < pages.length; k++) select.pagedShadowSelectMerges([k, 0, 0])
    const run = shaderRun<{ pagedShadowEdgeBuild(local: number[], group: number[]): void }>(
      KERNELS.edgeBuild.code,
      ['pagedShadowEdgeBuild'],
      { ...pageScope, pagedShadowPagesToClearLoad: (i: number) => listed.get(i) },
    )
    for (let page = 0; page < clearArgs[K.PAGED_SHADOW_EDGE_ARGS_WORD + 1]!; page++)
      for (let group = 0; group < 16; group++)
        for (let y = 0; y < 8; y++)
          for (let x = 0; x < 8; x++) run.pagedShadowEdgeBuild([x, y, 0], [group, page, 0])
  }
  const [W, D, S] = [
    K.PAGED_SHADOW_PAGE_WANTED,
    K.PAGED_SHADOW_META_DYNAMIC_DRAWN,
    K.PAGED_SHADOW_META_STATIC_DRAWN,
  ]
  // The first frame draws every page, both layers.
  build(() => W | D | S)
  /** A frame that moves the dynamic casters of a third of the pages: their slice 0 drawn again, their bounds rebuilt. */
  const moveCasters = () => {
    const moved = pages.map(() => random() < 1 / 3)
    pages.forEach((page, index) => {
      if (moved[index]) page.moving = tileKinds(movingKinds, random)
    })
    draw((index) => moved[index]!)
    build((index) => (moved[index] ? W | D : W))
  }
  const scope = {
    ...K,
    pagedShadow: PAGED_SHADOW,
    pagedShadowProjectionData: RECORDS,
    pagedShadowTableEntryOf: (h: { id: number }, mip: number, key: number[]) => ({
      tableXY: [h.id, mip, key[0], key[1]],
    }),
    pagedShadowTableWord: (cell: { tableXY: Key }) => TABLE.get(name(cell.tableXY)) ?? 0,
    pagedShadowPoolLoad: word,
    pagedShadowEdgeBoundsLoad: (i: number) => bounds.get(i) ?? 0,
    pagedShadowDepthGradientUv: () => slope,
  }
  return { scope, moveCasters, surface, lift }
}

/** A receiver of `world` on map `map`: near a page's border half the time, else anywhere over its pages; on the
 *  plane, lifted by a few of the taps' own lifts or by up to an occluder's height. */
export function receiverOn(world: ReturnType<typeof edgeWorld>, map: number, random: Random) {
  const mip = map === LOCAL ? 2 : 0
  const size = K.PAGED_SHADOW_LEVEL0_TEXELS >> mip
  const pages = MAPPED.filter(([m, p]) => m === map && p === mip)
  const axis = (k: 2 | 3) => {
    const keys = pages.map((key) => key[k])
    const [low, high] = [minOf(keys), maxOf(keys) + 1]
    const border = (low + 1 + Math.floor(random() * (high - low))) * PAGE
    const texel =
      random() < 0.5
        ? border - 4 + random() * 8
        : low * PAGE - 2 + random() * ((high - low) * PAGE + 4)
    return Math.min(texel, size - 0.25) / size
  }
  const [u, v] = [axis(2), axis(3)]
  const h = world.lift(size)
  const lift = random() < 0.5 ? (random() - 0.5) * 4 * h : (random() - 0.5) * 2 * OCCLUDER
  return { u, v, z: world.surface(u, v) + lift, mip }
}
