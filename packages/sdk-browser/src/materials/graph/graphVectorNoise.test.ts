// The vector noise node of the material graph (`graphNoise.test.ts`): Unreal's VectorNoise, a cell's
// random colour and the Voronoi cell's point, run here as the shaders run them (`shaderRun`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { COLOR_SAMPLE_WGSL } from '../virtual/wgsl.ts'
import { shaderRun } from '../texture/shaderRun.fixture.ts'
import { compileGraph } from './compile.ts'
import { body, type Graph } from './graphBody.fixture.ts'
import { NOISE_WGSL, VECTOR_NOISE_WGSL } from './noiseWgsl.ts'

type V3 = [number, number, number]

/** The cell hash the shaders call (`rand3dPcg16`), in 32-bit words: the runner's arithmetic is a
 *  double's, whose sums a hash's words outgrow. */
function rand3dPcg16(p: readonly number[]) {
  const v = p.map((c) => (Math.imul(c >>> 0, 1664525) + 1013904223) >>> 0)
  for (let round = 0; round < 2; round++)
    for (let k = 0; k < 3; k++) v[k] = (v[k]! + Math.imul(v[(k + 1) % 3]!, v[(k + 2) % 3]!)) >>> 0
  return v.map((word) => word >>> 16)
}

const run = shaderRun<{
  mgVectorVoronoi(v: V3, quality: number, tiling: boolean, repeat: number): number[]
  mgVectorCellnoise(v: V3, tiling: boolean, repeat: number): number[]
  mgNoiseVoronoi(v: V3, quality: number, tiling: boolean, repeat: number): number
  mgNoiseJitter(cell: V3, quality: number): number[]
}>(
  // The vector noise beside the noise: the two share their lattice (`NOISE_LATTICE_WGSL`) once.
  wgslModule(VECTOR_NOISE_WGSL, NOISE_WGSL),
  ['mgVectorVoronoi', 'mgVectorCellnoise', 'mgNoiseVoronoi', 'mgNoiseJitter'],
  {
    rand3dPcg16,
  },
)

/** The cells the reference searches at `quality` (`VoronoiNoise3D_ALU`), in its order — the x offset
 *  outermost, z innermost —, each as its lattice point (the position's lattice, or the one half a
 *  cell over: `shift`) and the hash's cell: the 27 about the half-cell lattice at 3, else the 8
 *  corners — each followed by its half-cell lattice's, its hash 467 over, at 2 —, and 24 along the
 *  axes at 4. */
function searched(v: V3, quality: number) {
  const cells: { cell: V3; shift: number; hash: number; o: readonly number[] }[] = []
  const add = (o: readonly number[], shift = 0, hash = 0) =>
    cells.push({ cell: v.map((c, i) => Math.floor(c + shift) + o[i]!) as V3, shift, hash, o })
  const each = (xs: number[], ys: number[], zs: number[], visit: (o: number[]) => void) => {
    for (const x of xs) for (const y of ys) for (const z of zs) visit([x, y, z])
  }
  if (quality === 3) each([-1, 0, 1], [-1, 0, 1], [-1, 0, 1], (o) => add(o, 0.5))
  else
    each([0, 1], [0, 1], [0, 1], (o) => {
      add(o)
      if (quality === 2) add(o, 0.5, 467)
    })
  if (quality >= 4)
    each([-1, 2], [0, 1], [0, 1], ([x, y, z]) => {
      add([x!, y!, z!])
      add([y!, z!, x!])
      add([z!, x!, y!])
    })
  return cells
}

/** The point the reference finds for `v` at `quality`, and its distance: the nearest of the
 *  searched cells' points, found one by one, the later of two at one distance. */
function nearest(v: V3, quality: number) {
  let best = { point: [] as number[], distance: Infinity, o: [] as readonly number[] }
  for (const { cell, shift, hash, o } of searched(v, quality)) {
    const jitter = run.mgNoiseJitter(cell.map((c) => c + hash) as V3, quality)
    const point = cell.map((c, i) => c + jitter[i]!)
    const distance = Math.hypot(...point.map((c, i) => c - v[i]! - shift))
    if (distance <= best.distance) best = { point, distance, o }
  }
  return best
}

const compileFor = (g: Graph) =>
  compileGraph(g, { sample: COLOR_SAMPLE_WGSL, derivatives: 'neighbours' })

/** Positions spread over a few cells, each away from its cell's sides by a tenth of a cell. */
const POSITIONS: V3[] = Array.from({ length: 40 }, (_, i) => {
  const at = (k: number) =>
    Math.floor(((i * 7 + k * 13) % 23) / 3) + 0.1 + (((i * k + 5) % 9) / 9) * 0.8
  return [at(1), at(2) - 2, at(3) + 1]
})

const near = (a: readonly number[], b: readonly number[], tolerance = 1e-5) =>
  a.every((x, i) => Math.abs(x - b[i]!) <= tolerance)

test('a vector noise calls its function with its properties as literals, and brings its block only where it is called', () => {
  assert.match(
    body((g) => g.vectorNoise({ noiseFunction: 'voronoi', quality: 3, tiling: true, tileSize: 8 })),
    /let v1:vec4f=mgVectorVoronoi\(v0,3i,true,8\.0+\);/,
  )
  assert.match(
    body((g) => g.vectorNoise()),
    /let v1:vec3f=mgVectorCellnoise\(v0,false,300\.0+\);/,
  )
  const cells = material.graph('surface')
  cells.output('baseColor', cells.vectorNoise())
  const plain = material.graph('surface')
  plain.output('baseColor', plain.noise())
  assert.match(wgslModule(compileFor(cells).wgsl), /fn mgVectorCellnoise\(/)
  assert.doesNotMatch(wgslModule(compileFor(plain).wgsl), /mgVector/)
  const bad = material.graph('surface')
  bad.output('baseColor', bad.addNode('vectorNoise', { noiseFunction: 'curl' }))
  assert.throws(() => compileFor(bad), /vectorNoise has no function 'curl'/)
})

test('the Voronoi point is the one the distance noise finds, and every position of its cell finds it', () => {
  for (const quality of [1, 2, 3, 4])
    for (const v of POSITIONS) {
      const [x, y, z, distance] = run.mgVectorVoronoi(v, quality, false, 512)
      const seed: V3 = [x!, y!, z!]
      // One search: the distance noise is the distance to the point found, from -1 to 1.
      assert.ok(
        Math.abs(run.mgNoiseVoronoi(v, quality, false, 512) - (distance! * 2 - 1)) < 1e-5,
        `quality ${quality} at ${v}`,
      )
      // The point and its distance are those of the nearest of the cells the reference searches.
      const found = nearest(v, quality)
      assert.ok(near([...seed, distance!], [...found.point, found.distance]), `${quality}: ${v}`)
      // A step towards the point keeps the position in its Voronoi cell: the same point, nearer.
      // At quality 3 the point is given in the lattice half a cell over, as the reference gives it.
      if (quality === 2) continue
      const at = quality === 3 ? seed.map((c) => c - 0.5) : seed
      const towards = v.map((c, i) => c + (at[i]! - c) * (0.02 / distance!)) as V3
      const again = run.mgVectorVoronoi(towards, quality, false, 512)
      assert.ok(near(again.slice(0, 3), seed), `the cell of ${v} keeps its point`)
      assert.ok(again[3]! < distance!)
    }
})

test('the point is searched along the three axes at quality 4, as the reference searches it', () => {
  const along = [0, 0, 0]
  for (let i = 0; i < 600; i++) {
    const v: V3 = [((i * 0.618034) % 7) + 0.05, ((i * 0.414214) % 5) - 2, ((i * 0.732051) % 6) + 1]
    const found = nearest(v, 4)
    const axis = found.o.findIndex((c) => c === -1 || c === 2)
    if (axis < 0) continue
    along[axis]!++
    const [x, y, z, distance] = run.mgVectorVoronoi(v, 4, false, 512)
    assert.ok(near([x!, y!, z!, distance!], [...found.point, found.distance]), `${v}`)
  }
  assert.ok(
    along.every((count) => count > 0),
    `found along each axis: ${along}`,
  )
})

/** A run whose cells' hashes push every cell's point half a cell away from the position at (0.5,
 *  0.5, 0) of its lattice, but the cells `tied` names, whose hash it gives. */
const tiedRun = (tied: Readonly<Record<string, number[]>>) =>
  shaderRun<{ mgVectorVoronoi(v: V3, q: number, t: boolean, r: number): number[] }>(
    wgslModule(VECTOR_NOISE_WGSL),
    ['mgVectorVoronoi'],
    {
      rand3dPcg16: ([x, y, z]: number[]) =>
        tied[`${x},${y},${z}`] ?? [x! > 0 ? 65535 : 0, y! > 0 ? 65535 : 0, z! > 0 ? 65535 : 0],
    },
  )

test('of two points at one distance the later the reference searches is kept, at each quality', () => {
  // The cells x+1 and y+1 mirrored about the position: they tie, and the reference, its x offset
  // outermost, searches y+1 first and keeps x+1 — at quality 4 among the corners of the position's
  // cell, at 3 among the 27 cells half a cell over.
  const corners = tiedRun({ '1,0,0': [0, 65535, 0], '0,1,0': [65535, 0, 65535] })
  const [, , z4] = corners.mgVectorVoronoi([0.5, 0.5, 0], 4, false, 512)
  assert.equal(z4, -0.5, 'the point of the cell x+1, its jitter (-0.5, 0.5, -0.5)')
  const [x3, y3] = corners.mgVectorVoronoi([0, 0, -0.5], 3, false, 512)
  assert.ok(x3! > 0.5 && y3! < 0.5, `the point of the cell x+1: ${x3}, ${y3}`)
  // At quality 4 the cells x-1 and x+2, along the axis, tie a cell and a half away: the reference
  // searches x-1 first and keeps x+2.
  const axis = tiedRun({ '-1,0,0': [65535, 65535, 0], '2,0,0': [0, 65535, 65535] })
  assert.deepEqual(axis.mgVectorVoronoi([0.5, 0.5, 0], 4, false, 512).slice(0, 3), [1.5, 0.5, 0.5])
})

test('a cell noise is the hash of its cell, 0 to 1 a channel, one colour a cell, repeated with the tiling', () => {
  const colours = POSITIONS.map((v) => run.mgVectorCellnoise(v, false, 300))
  for (const [i, v] of POSITIONS.entries()) {
    const corner = v.map(Math.floor) as V3
    assert.deepEqual(
      colours[i],
      rand3dPcg16(corner).map((word) => word / 65535),
    )
    assert.deepEqual(run.mgVectorCellnoise(corner, false, 300), colours[i])
  }
  const cells = new Set(POSITIONS.map((v) => v.map(Math.floor).join()))
  assert.equal(new Set(colours.map((c) => c.join())).size, cells.size, 'a colour a cell')
  assert.deepEqual(
    run.mgVectorCellnoise([1.5, 2.5, 3.5], true, 8),
    run.mgVectorCellnoise([9.5, -5.5, 11.5], true, 8),
  )
})

test('a Voronoi cell keeps its point, and the colour a cell noise gives it, across a face of the lattice', () => {
  let crossed = 0
  for (const quality of [1, 4])
    for (const v of POSITIONS) {
      const seed = run.mgVectorVoronoi(v, quality, false, 512).slice(0, 3)
      // The segment from the position to its cell's point lies in the cell: where it crosses a
      // face of the lattice, both sides find the same point — summed from another lattice point,
      // as the reference sums it, to its last bits —, which a cell noise colours alike.
      const axis = [0, 1, 2].find((i) => Math.floor(v[i]!) !== Math.floor(seed[i]!))
      if (axis === undefined) continue
      const face = Math.max(Math.floor(v[axis]!), Math.floor(seed[axis]!))
      const t = (face - v[axis]!) / (seed[axis]! - v[axis]!)
      for (const side of [t - 1e-4, t + 1e-4]) {
        const at = v.map((c, i) => c + (seed[i]! - c) * side) as V3
        const found = run.mgVectorVoronoi(at, quality, false, 512).slice(0, 3)
        assert.ok(near(found, seed, 1e-12), `${found} is ${seed}`)
        assert.deepEqual(
          run.mgVectorCellnoise(found as V3, false, 300),
          run.mgVectorCellnoise(seed as V3, false, 300),
        )
      }
      crossed++
    }
  assert.ok(crossed > 10, `${crossed} faces crossed`)
})

test('the noise’s Voronoi is the same bit for bit: a minimum takes its cells in any order', () => {
  const noise = shaderRun<{ mgNoise(...args: unknown[]): number }>(
    wgslModule(NOISE_WGSL),
    ['mgNoise'],
    { rand3dPcg16 },
  )
  const bits = new Float64Array(1),
    words = new Uint32Array(bits.buffer)
  let hash = 0x811c9dc5
  for (let kind = 0; kind < 6; kind++)
    for (const quality of [1, 2, 3, 4])
      for (let i = 0; i < 24; i++) {
        const v = [((i * 0.618034) % 7) - 2.95, ((i * 0.414214) % 5) - 2, ((i * 0.732051) % 6) + 1]
        const [turbulence, tiling] = [i % 2 === 0, i % 3 === 0]
        bits[0] = noise.mgNoise(v, 1.7, quality, kind, turbulence, 3, -1, 1, 2, 0.01, tiling, 8)
        for (const word of words) hash = Math.imul(hash ^ word, 0x01000193) >>> 0
      }
  // The digest of every function at each quality, the search taken in the order it took before it
  // followed the reference's: the same at qualities 1, 2 and 4 — quality 3's, its cells numbered by
  // an integer division this runner took as a double's then, is proven above against the reference.
  assert.equal(hash.toString(16), 'acdca392')
})
