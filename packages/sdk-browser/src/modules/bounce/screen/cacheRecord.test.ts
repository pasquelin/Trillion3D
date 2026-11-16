// The gather of the radiance cache a screen probe's rays share (#1598, `SP_CACHE_RECORD`, `cacheReadWgsl.ts`, run in JavaScript by `shaderRun`):
// the rays' pass gathers the eight world probes round the probe's point once, on its surface's side, and keeps them in two texels; a far ray
// makes the gather again from them. What it holds is what the ray's own gather (`spCacheGatherFacing`) held — the slots, the level, the
// fractions, the places moved into the surface's plane — bit for bit, wherever the point stands, whichever way its surface faces, with holes
// in the table and slots as high as the table holds them whole; where no level covers the point, none. The far stage reads it for a probe on
// a surface where the rays' pass ran, and a leaf's ray, or any ray where it did not, gathers its own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import { maxOf } from '../../../../../math/src/sequence/lists.ts'
import type { Vec3 } from '../../../../../math/src/vector/vectorTuple.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { ATLAS_CALLS, oneLevel, simulatedAtlas } from '../../../lighting/bounce/atlas.fixture.ts'
import { TABLE_WIDTH, tableExtent } from '../../../lighting/bounce/atlas.ts'
import { bounceBindingsWgsl } from '../../../lighting/bounce/gridWgsl.ts'
import {
  spCacheRead,
  type CacheGatherScope,
} from '../../../lighting/bounce/screen/cacheReadWgsl.ts'
import { SP_CACHE_RECORD } from './cacheRecordWgsl.ts'
import { spCommon } from '../../../lighting/bounce/screen/commonWgsl.ts'
import { raysShader } from './importanceWgsl.ts'
import { traceSceneShader } from './traceSceneWgsl.ts'

/** Cells a side of the one level. */
const SIDE = 48

/** A table in which every cell of the cube from -2 to 3 holds a probe — its slot plus one the highest the table holds whole (a float under
 *  2^24) less the cell's rank —, every `holeEvery`th cell left out. */
function table(holeEvery: number) {
  const atlas = simulatedAtlas(tableExtent(4 * SIDE ** 3), () => 0)
  const wrap = (v: number) => ((v % SIDE) + SIDE) % SIDE
  let rank = 0
  for (let z = -2; z <= 3; z++)
    for (let y = -2; y <= 3; y++)
      for (let x = -2; x <= 3; x++) {
        rank++
        if (rank % holeEvery === 0) continue
        const entry = (wrap(z) * SIDE + wrap(y)) * SIDE + wrap(x)
        const texel = Math.floor(entry / 4)
        atlas.texels[Math.floor(texel / TABLE_WIDTH) * atlas.width + (texel % TABLE_WIDTH)]![
          entry % 4
        ] = 2 ** 24 - rank
      }
  return atlas
}

type Gathered = { corner: number[]; place: number[][]; alpha: number[]; levelHeld: number }
type Kit = {
  spCacheGather: (P: Vec3, lane: number, random: number) => void
  spCacheKeepFacing: (P: Vec3, N: Vec3) => void
  spCacheUnder: (P: Vec3, N: Vec3) => Vec3
  spCacheRecordWords: () => number[][]
  spCacheGatherFacing: (P: Vec3, N: Vec3, random: number) => void
  spCacheFromRecord: (words: number[][], P: Vec3, N: Vec3) => void
}

/** The cache's read in `scope` over the table `atlas`, a level covering every point where `covered`: its functions and the gather it holds. */
function cacheKit(scope: CacheGatherScope, atlas: ReturnType<typeof table>, covered: boolean) {
  const level = oneLevel(SIDE)
  const now: Gathered = {
    corner: Array<number>(8).fill(0),
    place: Array.from({ length: 8 }, () => [0, 0, 0]),
    alpha: [0, 0, 0],
    levelHeld: 0,
  }
  const names =
    scope === 'workgroup'
      ? ['spCacheGather', 'spCacheKeepFacing', 'spCacheUnder', 'spCacheRecordWords']
      : ['spCacheGatherFacing', 'spCacheFromRecord']
  const kit = shaderRun<Kit>(
    wgslModule(
      bounceBindingsWgsl(0, 0, 1),
      spCommon([4, 2]),
      spCacheRead(2, 3, 4, scope),
      SP_CACHE_RECORD,
    ),
    names,
    {
      bounce: { ...level, counts: [...level.counts.slice(0, 3), covered ? level.counts[3] : 0] },
      cellTable: atlas,
      cacheNow: now,
      textureLoad: (t: unknown, at: number[], layer: number) =>
        ATLAS_CALLS.textureLoad(t as typeof atlas, at, layer),
    },
  )
  return { kit, now }
}

/** What the rays' pass keeps for a probe at `P` on a surface of normal `N` (its workgroup's gather, its facing, its words), and what a far
 *  ray holds from them and from its own gather. */
function gathers(P: Vec3, N: Vec3, random: number, holeEvery: number, covered = true) {
  const atlas = table(holeEvery)
  const pass = cacheKit('workgroup', atlas, covered)
  const under = pass.kit.spCacheUnder(P, N)
  for (let lane = 0; lane < 8; lane++) pass.kit.spCacheGather(under, lane, random)
  pass.kit.spCacheKeepFacing(under, N)
  const words = pass.kit.spCacheRecordWords()
  const own = cacheKit('private', atlas, covered)
  own.kit.spCacheGatherFacing(P, N, random)
  const made = cacheKit('private', atlas, covered)
  made.kit.spCacheFromRecord(words, P, N)
  return { words, own: own.now, made: made.now }
}

/** What a far ray reads of a gather: the slots and the level, and, where a level is held, the fractions and the places of the probes held. */
const read = (g: Gathered) => ({
  corner: g.corner,
  levelHeld: g.levelHeld,
  ...(g.levelHeld
    ? { alpha: g.alpha, place: g.place.filter((_, lane) => g.corner[lane] !== 0) }
    : {}),
})

const unit = (v: number[]): Vec3 => {
  const l = Math.hypot(...v)
  return v.map((c) => c / l) as Vec3
}

test('a far ray holds from the kept words the gather its own made, bit for bit, wherever the point stands and whichever way its surface faces', () => {
  const points: Vec3[] = [
    [0.3, 0.4, 0.2],
    [0.71, 0.05, 0.93],
    [0.5, 0.5, 0],
    [0, 0.25, 0.75],
    [1.37, -0.62, 0.01],
  ]
  const normals: Vec3[] = [
    [0, 0, 1],
    [0, 0, -1],
    [1, 0, 0],
    [0, -1, 0],
    unit([0.3, 0.5, 0.81]),
    unit([-0.7, 0.2, -0.4]),
  ]
  let facingCut = 0
  for (const P of points)
    for (const N of normals)
      for (const holeEvery of [1e9, 3, 7])
        for (const random of [0, 0.6]) {
          const { own, made } = gathers(P, N, random, holeEvery)
          const at = `P ${P}, N ${N.map((c) => c.toFixed(2))}, holes ${holeEvery}, random ${random}`
          assert.equal(own.levelHeld, 1, at)
          assert.deepStrictEqual(read(made), read(own), at)
          if (own.corner.filter((c) => c !== 0).length < 8) facingCut++
        }
  assert.ok(facingCut > 100, `the facing and the holes leave probes out: ${facingCut}`)
})

test('the words keep the slots whole up to the highest the table holds, the level held in the high byte of the last', () => {
  const { words, own } = gathers([0.3, 0.4, 0.2], [0, 0, 1], 0, 1e9)
  assert.ok(maxOf(own.corner) > 2 ** 24 - 300, `${own.corner}`)
  const flat = words.flat()
  assert.deepEqual(
    flat.map((w, lane) => (lane === 7 ? w % 2 ** 24 : w)),
    own.corner,
  )
  assert.equal(Math.floor(flat[7]! / 2 ** 24), 1)
})

test('where no level covers the point the words hold none, and the ray reads none', () => {
  const { words, own, made } = gathers([0.3, 0.4, 0.2], [0, 0, 1], 0, 1e9, false)
  assert.deepEqual(words.flat(), Array(8).fill(0))
  assert.equal(own.levelHeld, 0)
  assert.deepStrictEqual(read(made), read(own))
})

test('the far stage reads the kept words for a probe on a surface where the rays’ pass ran; a leaf’s ray and a ray with no pass gather their own', () => {
  const program = traceSceneShader(8, [4, 4], false, [], undefined, false)
  const asked: unknown[][] = []
  const record = {}
  const run = (importance: boolean, foliage: boolean) => {
    asked.length = 0
    const { spFarRay } = shaderRun<{
      spFarRay: (...args: unknown[]) => unknown
    }>(program, ['spFarRay'], {
      cacheRecord: record,
      spFlag: (bit: number) => bit === 64 || (importance && bit === 2),
      textureLoad: (t: unknown, at: number[]) => (
        asked.push(['load', t === record, ...at]),
        [at[0], at[1], 0, 0]
      ),
      spCacheFromRecord: (words: number[][], P: Vec3, N: Vec3) =>
        asked.push(['record', words, P, N]),
      spCacheGatherFacing: (P: Vec3, N: Vec3, random: number) => asked.push(['own', P, N, random]),
      spLeavingNormal: () => [0, 0, -1],
      spFarOf: () => ({ radiance: [0, 0, 0], distance: 1, stored: 1 }),
    })
    spFarRay({ P: [1, 2, 3], N: [0, 0, 1], foliage }, [0, 0, -1], 8, 0.37, [5, 6])
    return [...asked]
  }
  assert.deepEqual(run(true, false), [
    ['load', true, 10, 6],
    ['load', true, 11, 6],
    [
      'record',
      [
        [10, 6, 0, 0],
        [11, 6, 0, 0],
      ],
      [1, 2, 3],
      [0, 0, 1],
    ],
  ])
  assert.deepEqual(
    run(true, true),
    [['own', [1, 2, 3], [0, 0, -1], 0.37]],
    'a leaf’s ray, by the face it leaves',
  )
  assert.deepEqual(run(false, false), [['own', [1, 2, 3], [0, 0, -1], 0.37]], 'no rays’ pass')
})

test('the rays’ pass keeps the gather of a probe on a surface once its facing is kept, whether the light leads or not', () => {
  const rays = raysShader(8, 8, [4, 4])
  assert.match(
    rays,
    / let recorded=live&&spFlag\(SP_FLAG_CACHE\)&&!probe\.foliage;\n let cached=recorded\|\|\(live&&lit&&spFlag\(SP_FLAG_CACHE\)\);\n/,
  )
  assert.match(
    rays,
    / workgroupBarrier\(\);\n if\(recorded&&lane==0u\)\{spCacheKeepFacing\(under,probe\.N\);\}\n workgroupBarrier\(\);\n if\(recorded&&lane<2u\)\{textureStore\(cacheRecordOut,vec2u\(group\.x\*2u\+lane,group\.y\),spCacheRecordWords\(\)\[lane\]\);\}\n/,
  )
})
