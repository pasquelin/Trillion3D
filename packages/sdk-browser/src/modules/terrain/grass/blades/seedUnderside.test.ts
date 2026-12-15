// The blades cleared under the objects over them, in the seeding: a blade whose tip an object comes
// lower than is sown nowhere — neither placed for the image nor, through the same test, for the
// shadows —, a tile the first pass drops for it holds none the second would keep, a high table
// keeps the grass under it; the shader answers as its twin.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import { checkedGrass, type CheckedBlades } from '../grassOptions.ts'
import { ensureGroundClipmap, followEye } from './groundClipmap.ts'
import { clipmapDevice, hillsTerrain } from './groundClipmap.fixture.ts'
import {
  GROUND_CLIPMAP_SIDE as SIDE,
  groundAt,
  groundBlockRange,
  groundClipmapBindings,
  groundRangesBinding,
} from './groundClipmapWgsl.ts'
import { ensureUndersideMap, followUnderside } from './underside.ts'
import { boxShape, eyeAt, IDENTITY, terrainOf, undersideDevice } from './underside.fixture.ts'
import {
  edgeOf,
  UNDERSIDE_BLOCK_SIDE as R,
  UNDERSIDE_LEVELS,
  UNDERSIDE_SIDE,
  UNDERSIDE_TEXEL,
  undersideBindings,
} from './undersideWgsl.ts'
import {
  BLADE_TILE,
  BLADE_SEED_WGSL,
  BLADE_UNDERSIDE,
  bladeClearedWgsl,
  bladeSeedWgsl,
  bladeTileShownWgsl,
} from './seedWgsl.ts'
import {
  bladeCleared,
  bladeLeaf,
  bladeSeed,
  bladeSeedOf,
  bladeSeedValues,
  bladeTileShown,
  forEachRingCell,
  type BladeSeed,
  type BladeSeedValues,
  type GroundRead,
  type UndersideRead,
} from './seed.ts'

const EYE = [80, 90] as const

/** A variety of blades of the default fields but its fade. */
const blades = checkedGrass(
  {
    layer: 'grass',
    varieties: [{ blades: {}, endCullDistance: 40, startCullDistance: 30 } as never],
  },
  [{ name: 'rock' }, { name: 'grass' }],
).blades[0] as CheckedBlades

/** The hills' grass about the eye, gently sloped — their heights times `steep` —, as the twins
 *  read it. */
function ground(steep = 0.02): GroundRead {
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
function values(g: GroundRead, underside: boolean): BladeSeedValues {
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
function objects(g: GroundRead): UndersideRead {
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
function sown(uni: BladeSeedValues, g: GroundRead, under: UndersideRead) {
  const all: { s: BladeSeed; cleared: boolean }[] = []
  for (let k = 0; k < uni.rings; k++)
    forEachRingCell(uni, k, (x, z) => {
      const s = bladeSeed(uni, g, x, z, k)
      if (s.kept) all.push({ s, cleared: bladeCleared(uni, under, s) })
    })
  return all
}

const inside = (s: BladeSeed, x0: number, x1: number) =>
  s.root[0] > x0 && s.root[0] < x1 && s.root[2] > 86 && s.root[2] < 94

test('a blade under a slab is cleared, one under a high table or beside them kept; none without the undersides bound', () => {
  const g = ground(),
    under = objects(g)
  const on = values(g, true)
  assert.ok((on.flags & BLADE_UNDERSIDE) !== 0)
  const all = sown(on, g, under)
  const slab = all.filter(({ s }) => inside(s, 82.05, 93.95)),
    table = all.filter(({ s }) => inside(s, 95.05, 100.95)),
    beside = all.filter(({ s }) => s.root[0] < 81.95 || s.root[2] < 81.95 || s.root[2] > 98.05)
  assert.ok(slab.length > 50 && table.length > 50 && beside.length > 50)
  assert.ok(
    slab.every(({ cleared }) => cleared),
    'under the slab',
  )
  assert.ok(
    table.every(({ cleared }) => !cleared),
    'under the table',
  )
  assert.ok(
    beside.every(({ cleared }) => !cleared),
    'beside them',
  )
  const off = values(g, false)
  assert.ok(sown(off, g, under).every(({ cleared }) => !cleared))
})

test('a tile the first pass drops under an object holds no blade the second would keep', () => {
  const g = ground(),
    under = objects(g),
    uni = values(g, true),
    none = () => false
  let dropped = 0
  for (let k = 0; k < uni.rings; k++) {
    const [ox, oz] = uni.ringOrigin[k]!
    for (let j = 0; j < uni.tileSide ** 2; j++) {
      const fx = ox + (j % uni.tileSide) * BLADE_TILE,
        fz = oz + Math.floor(j / uni.tileSide) * BLADE_TILE
      if (
        !bladeTileShown(uni, g, k, fx, fz, none) ||
        bladeTileShown(uni, g, k, fx, fz, none, under)
      )
        continue
      dropped++
      for (let c = 0; c < BLADE_TILE * BLADE_TILE; c++) {
        const x = fx + (c % BLADE_TILE),
          z = fz + Math.floor(c / BLADE_TILE)
        if (!bladeLeaf(uni, x, z, k)) continue
        const s = bladeSeed(uni, g, x, z, k)
        if (s.kept) assert.equal(bladeCleared(uni, under, s), true, `tile ${j} of ring ${k}`)
      }
    }
  }
  assert.ok(dropped > 0, 'the slab drops tiles whole')
})

/** The seeding's shader run on the processor over `g`, the undersides `under` and the values
 *  `uni`. */
function seedRun(g: GroundRead, under: UndersideRead, uni: BladeSeedValues) {
  const R2 = UNDERSIDE_SIDE
  const load = (texture: string, c: number[], layer: number) => {
    if (texture === 'ranges') return [...groundBlockRange(g.texels, c[0]!, c[1]!, layer), 0, 1]
    if (texture === 'uHeights')
      return [under.texels.heights[(layer * R2 + c[1]!) * R2 + c[0]!], 0, 0, 1]
    if (texture === 'uEdges')
      return [edgeOf(under.texels.edges[(layer * R2 + c[1]!) * R2 + c[0]!]!), 0, 0, 1]
    if (texture === 'uBlocks')
      return [under.texels.blocks[(layer * R + c[1]!) * R + c[0]!], 0, 0, 1]
    const at = (layer * SIDE + c[1]!) * SIDE + c[0]!
    return texture === 'heights'
      ? [g.texels.heights[at], 0, 0, 1]
      : [...g.texels.words.subarray(4 * at, 4 * at + 4)].map((b) => b / 255)
  }
  const origin = (o: ArrayLike<number>, n: number) =>
    Array.from({ length: n }, (_, l) => [o[2 * l], o[2 * l + 1], 0, 0])
  const { quad, samplesX, samplesZ } = g.grid
  return shaderRun<{
    bladeSeed(c: number[], k: number): BladeSeed
    bladeCleared(s: BladeSeed): boolean
    bladeTileShown(k: number, first: number[]): boolean
  }>(
    wgslModule(
      groundClipmapBindings(0, 1),
      groundRangesBinding(0, 4),
      undersideBindings(0, 12),
      bladeSeedWgsl,
      bladeClearedWgsl,
      bladeTileShownWgsl,
    ),
    ['bladeSeed', 'bladeCleared', 'bladeTileShown'],
    {
      uni: { ...uni, localToClip: new Mat(uni.localToClip) },
      groundBlock: {
        origin: origin(g.origins, 5),
        quad: [quad, (samplesX - 1) * quad, (samplesZ - 1) * quad, 0],
      },
      groundHeights: 'heights',
      groundWords: 'words',
      groundRanges: 'ranges',
      undersideBlock: {
        origin: origin(under.origins, UNDERSIDE_LEVELS),
        texel: [UNDERSIDE_TEXEL, under.rise, 0, 0],
      },
      undersideHeights: 'uHeights',
      undersideEdges: 'uEdges',
      undersideBlocks: 'uBlocks',
      textureLoad: load,
      hiddenByPyramid: () => false,
    },
  )
}

test('the shader clears as its twin: blades and tiles', () => {
  const g = ground(),
    under = objects(g),
    uni = values(g, true)
  const run = seedRun(g, under, uni)
  let cleared = 0
  for (let k = 0; k < uni.rings; k++) {
    let n = 0
    forEachRingCell(uni, k, (x, z) => {
      if (n++ % 7) return
      const s = bladeSeed(uni, g, x, z, k)
      if (!s.kept) return
      const twin = bladeCleared(uni, under, s)
      assert.equal(run.bladeCleared(run.bladeSeed([x, z], k)), twin, `${x}, ${z} of ${k}`)
      if (twin) cleared++
    })
    const [ox, oz] = uni.ringOrigin[k]!
    for (let j = 0; j < uni.tileSide ** 2; j += 2) {
      const first = [
        ox + (j % uni.tileSide) * BLADE_TILE,
        oz + Math.floor(j / uni.tileSide) * BLADE_TILE,
      ]
      assert.equal(
        run.bladeTileShown(k, first),
        bladeTileShown(uni, g, k, first[0]!, first[1]!, () => false, under),
      )
    }
  }
  assert.ok(cleared > 20, `${cleared} cleared`)
})

test('on a terrain stretched up, a blade is cleared by where its tip stands in the world, not by its height read in local metres', () => {
  // Twice as tall as wide: a local metre up is two of the world's; a blade's height is told in the
  // least scale's metres, the world's here.
  const world = Float64Array.from(IDENTITY)
  world[5] = 2
  const kit = undersideDevice()
  const map = ensureUndersideMap(kit.device, {}, {}, true)
  // A table whose top's underside stands 0.4 m up in the world, 0.2 local.
  const shapes = [boxShape([-1, 0.4, -1], [1, 0.5, 1])]
  followUnderside(map, eyeAt(0, 0), { revision: 1, shapes }, terrainOf(world), 1, Infinity)
  kit.take(map)
  const under: UndersideRead = { texels: kit.texels, origins: map.origins, rise: map.blockRise[0] }
  const uni = { flags: BLADE_UNDERSIDE } as BladeSeedValues
  const blade = (height: number) => ({ root: [0, 0, 0], height }) as unknown as BladeSeed
  assert.equal(bladeCleared(uni, under, blade(0.3)), false, 'a 0.3 m blade stands under it')
  assert.equal(bladeCleared(uni, under, blade(0.5)), true, 'a 0.5 m one comes through')
})

test('the seeding that reads the undersides is valid WGSL (naga, where installed)', (t) => {
  const naga = spawnSync('naga', ['--version'])
  if (naga.error) return t.skip('naga is not installed')
  const dir = mkdtempSync(join(tmpdir(), 'undersides-'))
  try {
    const file = join(dir, 'seed.wgsl')
    writeFileSync(file, BLADE_SEED_WGSL)
    const run = spawnSync('naga', [file], { encoding: 'utf8' })
    assert.equal(run.status, 0, run.stderr)
  } finally {
    rmSync(dir, { recursive: true })
  }
})

// Pass A boxes a tile up to its tallest blade's tip as pass B places it: the blade's height times
// the terrain's rise. On a terrain stretched up, a frustum whose floor lies over every tip keeps no
// tile, though it lies under the tips' height read in local metres.
test("on a terrain stretched up, the first pass boxes a tile to its blades' tips as they stand", () => {
  const g = ground(0),
    uni = values(g, true),
    h = uni.bladeHeight[1],
    none = () => false
  // One plane: the world over three quarters of the tallest blade above the flat ground.
  const floor = 0.75 * h - uni.eye[1]
  uni.planes = [
    [0, 1, 0, -floor],
    ...Array.from({ length: 5 }, () => [0, 0, 0, 0]),
  ] as typeof uni.planes
  const shown = (rise: number) => {
    const read = { ...objects(g), rise }
    const run = seedRun(g, read, uni)
    let count = 0
    for (let k = 0; k < uni.rings; k++) {
      const [ox, oz] = uni.ringOrigin[k]!
      for (let j = 0; j < uni.tileSide ** 2; j += 3) {
        const first = [
          ox + (j % uni.tileSide) * BLADE_TILE,
          oz + Math.floor(j / uni.tileSide) * BLADE_TILE,
        ]
        const twin = bladeTileShown(uni, g, k, first[0]!, first[1]!, none, read)
        assert.equal(run.bladeTileShown(k, first), twin, `tile ${j} of ring ${k}`)
        if (twin) count++
      }
    }
    return count
  }
  const whole = shown(1),
    half = shown(0.5)
  assert.ok(whole > 0, 'not stretched: tips reach over the floor')
  assert.equal(half, 0, `stretched twice up: ${half} tiles of ${whole} still reach it`)
})
