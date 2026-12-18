// What the tests of the shared box cull (`boxCull*.test.ts`) run a text over: stand-in page
// tables — page offsets, page marks and receiver covers hashed from their address, allocated rects
// (a few pages, or a whole level), the coarse-page thresholds and a log of what the text hands
// them —, one set a case, read through one scope so that a text compiles once a test; and the
// boxes' lights.
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import { builtins } from '../../../../materials/texture/shaderRunBuiltins.fixture.ts'
import { wgslConstants } from '../../../../materials/texture/shaderRule.fixture.ts'
import { PAGED_SHADOW_CONSTANTS_WGSL } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { castInvalidationWgsl } from './castInvalidationWgsl.ts'
import { pagedShadowRenderCullWgsl } from '../render/renderCullWgsl.ts'
import {
  MORE_BUILTINS,
  inputs,
  withArrays,
} from '../../../../lighting/shadows/pagedShadow/bitsDigest.fixture.ts'
import { hash } from '../pageWorld.fixture.ts'
import { pagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { TAU } from '../../../../../../math/src/constants.ts'
import { crossVector3 } from '../../../../../../math/src/vector/vector.ts'
import { spliceAll } from '../../../../../../math/src/sequence/lists.ts'

export type Draw = ReturnType<typeof inputs>
const LAYOUT = pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 63 })
/** The two shipped modules the shared box cull is compiled into: the invalidation's without the pyramid
 *  it tests pages against, whose golden holds the pages the boxes touch. */
export const INVALIDATION = castInvalidationWgsl(
    pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 63, occlusion: false }),
  ),
  RENDER = pagedShadowRenderCullWgsl(LAYOUT)
type Fn = (...args: unknown[]) => unknown
type Offset = { tableXY: number[] }

/** Case `seed`'s tables, drawn from `d`: page marks sparse by a drawn mask, thresholds in the
 *  pixel radii a box gets (now and then an edge). */
export function tables(seed: number, d: Draw) {
  const mask = d.pick([1, 3, 9, 15, 0xffffffff])
  const word = (...w: number[]) => hash(seed, ...w) & hash(seed + 1, ...w) & mask
  const offset = (id: number, level: number, page: number[]) => ({
    tableXY: [(page[0] + 3 * level + id) >>> 0, (page[1] + 5 * level) >>> 0],
  })
  const writes: unknown[][] = []
  const bound = (_: unknown, i: number) => {
    const x = d.int(0, 120),
      y = d.int(0, 120),
      last = (128 >> (i % 8)) - 1
    return d.bool() ? [0, 0, last, last] : [x, y, x + d.int(-1, 6), y + d.int(-1, 6)]
  }
  const radius = () => (d.int(0, 7) ? Math.fround(2 ** (d.random() * 16 - 2)) : d.f())
  // The fine-caster thresholds `pagedShadowIsFineCaster` reads (`pagedShadow.detailPixels*`), the casters asked in the
  // coarse pages (`pagedShadow.includeInCoarsePages`).
  const thresholds = ['Static', 'DynamicClusters'].map((k) => [k, radius()])
  return {
    writes,
    pagedShadow: {
      ...Object.fromEntries(thresholds.map(([k, v]) => [`detailPixels${k}`, v])),
      includeInCoarsePages: 1,
    },
    bounds: Array.from({ length: d.int(0, 3) * 8 }, bound),
    pagedShadowTableEntryOf: (h: { id: number }, level: number, page: number[]) =>
      offset(h.id, level, page),
    pagedShadowTableLevelOrigin: (h: { id: number }, level: number) => ({ id: h.id, level }),
    pagedShadowTableEntryAt: (o: { id: number }, level: number, page: number[]) =>
      offset(o.id, level, page),
    pagedShadowPageMarkWord: (o: Offset) => word(...o.tableXY, 9),
    pagedShadowGatherPageMarks: (t: number[], m: number) =>
      [0, 1, 2, 3].map((i) => word(...t, m, i)),
    pagedShadowGatherCover: (t: number[], m: number) =>
      [0, 1, 2, 3].map((i) => hash(seed, 7, ...t, m, i) & 0xffff),
    pagedShadowHandleIsValid: (h: { id: number }) => h.id !== 0xffffffff,
    pagedShadowMarkStale: (o: Offset, flags: number) => void writes.push([...o.tableXY, flags]),
  }
}
type Tables = ReturnType<typeof tables>

const STAND_INS = [
  ...['pagedShadowTableEntryOf', 'pagedShadowTableLevelOrigin', 'pagedShadowTableEntryAt'],
  ...[
    'pagedShadowPageMarkWord',
    'pagedShadowGatherPageMarks',
    'pagedShadowGatherCover',
    'pagedShadowHandleIsValid',
  ],
  'pagedShadowMarkStale',
] as const
const pagedShadow: Record<string, unknown> = {},
  pagedShadowMappedRects: number[][] = []
let current: Tables
const SCOPE = {
  ...wgslConstants(PAGED_SHADOW_CONSTANTS_WGSL),
  ...MORE_BUILTINS,
  pagedShadow,
  pagedShadowMappedRects,
  ...Object.fromEntries(
    STAND_INS.map((name) => [name, (...args: unknown[]) => (current[name] as Fn)(...args)]),
  ),
}
/** Logs `entry` in the tables the texts read. */
export const record = (...entry: unknown[]) => void current.writes.push(entry)
/** Makes `t` the tables the texts read, and returns it. */
export function use(t: Tables) {
  current = t
  Object.assign(pagedShadow, t.pagedShadow)
  spliceAll(pagedShadowMappedRects, 0, pagedShadowMappedRects.length, t.bounds)
  return t
}
/** The functions `names` of a WGSL text, over the tables `use` sets (and `more`). */
export const run = (source: string, names: string[], more: object = {}) =>
  shaderRun<Record<string, Fn>>(withArrays(source), names, {
    ...SCOPE,
    ...wgslConstants(source),
    ...more,
  })

/** A map's handle: one of the three maps whose allocated rects the tables may hold (`bounds`), so
 *  that a case reaches their pages. */
export const handle = (d: Draw) => ({ id: d.int(0, 2) })
/** A rect within `size` (pages or pixels), some empty or reversed, one in sixteen the
 *  invalidation's empty bounds. */
export function pageRect(d: Draw, size: number) {
  if (d.int(0, 15) === 0) return [0xffffffff, 0xffffffff, d.int(0, 9), d.int(0, 9)]
  const x = d.int(0, size),
    y = d.int(0, size)
  return [x, y, x + d.int(-2, size >> 1), y + d.int(-2, size >> 1)]
}

/** A light's view: a sun's orthographic one, or a local light's perspective one (w = view z),
 *  turned at random, and the UV matrix of its clip space; every value drawn one case in three. */
export function lightView(d: Draw, k: number) {
  if (k % 3 === 0) return { uv: d.mat(), viewToClip: d.mat(), directional: d.bool() }
  const directional = d.bool(),
    [a, b, c] = d.vec(3, () => d.random() * TAU)
  const [ca, sa, cb, sb, cc, sc] = [a, a, b, b, c, c].map((x, i) =>
    (i % 2 ? Math.sin : Math.cos)(x),
  )
  const x = [ca * cb, sa * cb, -sb],
    y = [ca * sb * sc - sa * cc, sa * sb * sc + ca * cc, cb * sc]
  const z = crossVector3([0, 0, 0], x, y)
  const at = d.vec(3, () => (d.random() - 0.5) * 8)
  const view = new Mat([...x, 0, ...y, 0, ...z, 0, ...at, 1])
  const s = directional ? 1 / d.int(4, 64) : 1 / Math.tan(d.random() + 0.3)
  const p = directional ? [-1 / 100, 0, 0.5, 1] : [0, 1, 0.05, 0]
  const viewToClip = new Mat([s, 0, 0, 0, 0, s, 0, 0, 0, 0, p[0], p[1], 0, 0, p[2], p[3]])
  const toUv = new Mat([0.5, 0, 0, 0, 0, -0.5, 0, 0, 0, 0, 1, 0, 0.5, 0.5, 0, 1])
  const uv = builtins.$b('*', builtins.$b('*', toUv, viewToClip), view) as Mat
  return {
    uv: new Mat(uv.m.map(Math.fround)),
    viewToClip: new Mat(viewToClip.m.map(Math.fround)),
    directional,
  }
}
