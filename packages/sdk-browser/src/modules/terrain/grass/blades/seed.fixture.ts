// What the seeding's tests sow with (`seed.test.ts` and its siblings): a variety of blades, a view, the
// hills' ground read as the twin reads it, the seeding's values, every leaf of every ring.
import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkedGrass, type CheckedBlades } from '../grassOptions.ts'
import type { TerrainLayer } from '../../layers.ts'
import { ensureGroundClipmap, followEye } from './groundClipmap.ts'
import { clipmapDevice, hillsTerrain } from './groundClipmap.fixture.ts'
import {
  GROUND_CLIPMAP_LEVELS,
  GROUND_CLIPMAP_SIDE as SIDE,
  GROUND_RANGE_SIDE,
  groundAt,
} from './groundClipmapWgsl.ts'
import {
  bladeKey,
  bladeLeaf,
  bladeLevelSeed,
  bladeSeedOf,
  bladeSeedValues,
  forEachRingCell,
  type BladeSeed,
  type BladeSeedValues,
  type GroundRead,
} from './seed.ts'
import { BLADE_TILE } from './seedWgsl.ts'

const LAYERS: TerrainLayer[] = [{ name: 'rock' }, { name: 'grass' }]

/** A variety of blades checked as the page would write it, `blades` and the rest its fields. */
export function variety(
  fields: Record<string, unknown> = {},
  blades: Record<string, unknown> = {},
) {
  const grass = checkedGrass(
    { layer: 'grass', varieties: [{ blades, ...fields } as never] },
    LAYERS,
  )
  return grass.blades[0] as CheckedBlades
}

/** A view from `eye` (the terrain's local metres) looking along `look`, `focal` pixels at a unit
 *  depth, `width` × `height` pixels (400 × 300 by default), reverse-Z with an infinite far plane. */
export function view(
  eye: [number, number, number],
  look: [number, number, number] = [1, -0.3, 0.2],
  focal = 200,
  { lift = 1.7, pyramid = false, albedo = false, width = 400, height = 300 } = {},
) {
  const length = Math.hypot(...look)
  const f = look.map((v) => v / length) as [number, number, number]
  const r = [f[2], 0, -f[0]].map((v, _, a) => v / Math.hypot(...a)) as [number, number, number]
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]]
  const near = 0.1,
    sx = (2 * focal) / width,
    sy = (2 * focal) / height
  // Column-major: clip.x = sx·(r·p), clip.y = sy·(u·p), clip.z = near, clip.w = f·p.
  const m = new Array<number>(16).fill(0)
  for (let c = 0; c < 3; c++) {
    m[4 * c] = sx * r[c]!
    m[4 * c + 1] = sy * u[c]!
    m[4 * c + 3] = f[c]!
  }
  m[14] = near
  return { eye, lift, localToClip: m, forward: f, focal, near, width, height, pyramid, albedo }
}

/** The hills terrain's grass layer as a clipmap about `(x, z)`, read as the twin reads it, its
 *  heights times `steep` (its hills rise hundreds of metres across the terrain), the rock its
 *  height layer where `mown`. */
export function groundNear(x: number, z: number, steep = 1, mown = false): GroundRead {
  const kit = clipmapDevice(),
    data = hillsTerrain(1.5, 8)
  for (let s = 0; s < data.heights.length; s++) data.heights[s] *= steep
  const clip = ensureGroundClipmap(kit.device, data, 1, {}, mown ? 0 : null)
  followEye(clip, x, z)
  kit.take(clip)
  return {
    texels: kit.texels,
    origins: clip.origins,
    grid: data.grid,
  }
}

export const SEED = bladeSeedOf('meadow', 0)

/** The seeding's values for `blades` seen from `eye`. */
export function valuesAt(
  blades: CheckedBlades,
  eye: [number, number, number],
  options: Parameters<typeof view>[3] = {},
  look?: [number, number, number],
  focal?: number,
) {
  return bladeSeedValues(blades, 1, SEED, view(eye, look, focal, options), [-10, 20])!
}

/** The seeding's values for `blades` seen from 1.7 m over `ground` at `(x, z)`, looking a little
 *  down, `focal` 600, the terrain's ground from the lowest of its texels to the highest. */
export function valuesOver(
  ground: GroundRead,
  blades: CheckedBlades,
  x: number,
  z: number,
  options: Parameters<typeof view>[3] = {},
) {
  const under = groundAt(ground.texels, ground.origins, ground.grid, x, z).height
  const range: [number, number] = [
    ground.texels.heights.reduce((a, b) => Math.min(a, b)),
    ground.texels.heights.reduce((a, b) => Math.max(a, b)),
  ]
  return bladeSeedValues(
    blades,
    1,
    SEED,
    view([x, under + 1.7, z], [1, -0.2, 0.3], 600, options),
    range,
  )!
}

/** Every leaf of every ring, the near ones too, as the passes walk them. */
export function leaves(uni: BladeSeedValues) {
  const all: [number, number, number][] = []
  for (let k = -uni.fine; k < uni.rings; k++) forEachRingCell(uni, k, (x, z) => all.push([x, z, k]))
  return all
}

/** Each blade of ring `k`'s tile from `(fx, fz)` the seeding keeps on `ground`. */
export function* tileKept(
  uni: BladeSeedValues,
  ground: GroundRead,
  k: number,
  fx: number,
  fz: number,
) {
  for (let c = 0; c < BLADE_TILE * BLADE_TILE; c++) {
    const x = fx + (c % BLADE_TILE),
      z = fz + Math.floor(c / BLADE_TILE)
    if (!bladeLeaf(uni, x, z, k)) continue
    const s = bladeLevelSeed(uni, ground, x, z, k)
    if (s.kept) yield s
  }
}

/** Every kept blade of the rings from `uni`, by its cell and the level it is its own at
 *  (`bladeKey`). */
export function keptBlades(
  uni: BladeSeedValues,
  ground: GroundRead,
  within?: (s: BladeSeed) => boolean,
) {
  const kept = new Map<string, BladeSeed>()
  for (const [x, z, k] of leaves(uni)) {
    const s = bladeLevelSeed(uni, ground, x, z, k)
    if (s.kept && (!within || within(s))) kept.set(bladeKey(uni, x, z, k), s)
  }
  return kept
}

/** A flat ground the layer weighs 1 on everywhere, about `(x, z)`, its height layer weighing
 *  `tall` 255ths. */
export function meadowAround(x: number, z: number, tall = 255): GroundRead {
  const texels = GROUND_CLIPMAP_LEVELS * SIDE * SIDE,
    words = new Uint8Array(4 * texels)
  for (let t = 0; t < texels; t++) words.set([255, 0, 255, tall], 4 * t)
  return {
    texels: {
      heights: new Float32Array(texels),
      words,
      ranges: new Float32Array(2 * GROUND_CLIPMAP_LEVELS * GROUND_RANGE_SIDE ** 2),
    },
    origins: Array.from(
      { length: 2 * GROUND_CLIPMAP_LEVELS },
      (_, i) => Math.floor((i & 1 ? z : x) / 2 ** (i >> 1)) - SIDE / 2,
    ),
    grid: { quad: 1, samplesX: 100_001, samplesZ: 100_001 },
  }
}

/** Asserts each program, by its name, is valid WGSL to naga; the test skipped where naga is not
 *  installed. */
export function assertNagaValid(t: TestContext, programs: Record<string, string>) {
  if (spawnSync('naga', ['--version']).error) return t.skip('naga is not installed')
  const dir = mkdtempSync(join(tmpdir(), 'blades-naga-'))
  try {
    for (const [name, text] of Object.entries(programs)) {
      const file = join(dir, `${name}.wgsl`)
      writeFileSync(file, text)
      const run = spawnSync('naga', [file], { encoding: 'utf8' })
      assert.equal(run.status, 0, `${name}: ${run.stderr}`)
    }
  } finally {
    rmSync(dir, { recursive: true })
  }
}
