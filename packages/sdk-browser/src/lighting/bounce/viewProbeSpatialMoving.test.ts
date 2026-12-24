// The spatial filter of a probe that moves (`spatialWgsl.ts`): over a hundredth of its rays moving, it takes its neighbours whatever
// their hits' angle, eight more of them, but on its own surface alone (`spSameSurface`). Weighed by their depth alone, a moving car's
// rear face took the light of the road under its rear bumper — at the face's depth, in the car's shadow, its rays toward the eye meeting
// the underbody. A probe under that hundredth, disoccluded or not, and one with backface diffuse light weigh their neighbours as before.

import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { spatialFilterShader } from '../../modules/bounce/kit.fixture.ts'

/** The filter's program over a probe octahedron of 4 × 4 texels. */
const SIDE = 4
const program = spatialFilterShader(SIDE, [4, 2])

/** A probe as the kernels read it (`SpProbe`). */
type Probe = {
  P: number[]
  depth: number
  N: number[]
  speed: number
  foliage: boolean
  hair: boolean
}
const probe = (P: number[], N: number[], depth = 45, foliage = false): Probe => ({
  P,
  depth,
  N,
  speed: 0,
  foliage,
  hair: false,
})

/** A 5 × 5 grid of tiles round the probe of tile (2, 2), 45 m away on a car's rear face (its normal toward the eye, +z): the face's
 *  probes beside it (light 0.5) and two tiles off (light 1); the road under the rear bumper below it, its points in the face's plane at
 *  the face's depth, in the car's shadow (light 0, normal up); the sky above (no lit surface). Every texel received a ray. */
const FACE = [0, 0, 1]
const ROAD = [0, 1, 0]
const scene = (own: Probe) => {
  const at = new Map<string, { probe: Probe; light: number }>()
  const put = (x: number, y: number, p: Probe, light: number) =>
    at.set(`${x},${y}`, { probe: p, light })
  for (let x = 0; x < 5; x++) {
    put(x, 0, probe([0, 3, -45], FACE, -1), 0)
    put(x, 1, probe([0, 3, -45], FACE, -1), 0)
    put(x, 3, probe([(x - 2) * 1.5, 0, -45], ROAD), 0)
    put(x, 4, probe([(x - 2) * 1.5, 0, -45], ROAD), 0)
  }
  put(0, 2, probe([-3, 1, -45], FACE), 1)
  put(1, 2, probe([-1.5, 1, -45], FACE), 0.5)
  put(2, 2, own, 0.5)
  put(3, 2, probe([1.5, 1, -45], FACE), 0.5)
  put(4, 2, probe([3, 1, -45], FACE), 1)
  return at
}

/** The offsets of the neighbours the shipped filter reads, in its order (`SP_NEIGHBOUR_OFFSETS`). */
const OFFSETS_DECLARED = /SP_NEIGHBOUR_OFFSETS:[^=]+=array<vec2i,12>\(([^;]*)\);/
const PAIR = /vec2i\((-?\d+),(-?\d+)\)/g
const declared = OFFSETS_DECLARED.exec(program)![1]!
const OFFSETS = [...declared.matchAll(PAIR)].map((m) => [Number(m[1]), Number(m[2])])

/** The light the filter writes at the texel (0, 0) of the probe of tile (2, 2), which `own` is, its share of moving rays `moving` and
 *  its disocclusion flag `disoccluded`. */
const filtered = (own: Probe, moving: number, disoccluded: boolean) => {
  const tiles = scene(own)
  const of = (atlas: number[]) => tiles.get(`${atlas[0]},${atlas[1]}`)!
  const probeOf = (atlas: number[]) => of(atlas).probe
  let written: number[] = []
  const probeMoving = new Array<number>(25).fill(0)
  const disocclusion = new Array<number>(25).fill(0)
  probeMoving[12] = moving
  disocclusion[12] = disoccluded ? 1 : 0
  const run = shaderRun<{
    spFillPairs: (wg: number[], lane: number) => void
    spFilterTexel: (id: number[], wg: number[]) => void
  }>(program, ['spFillPairs', 'spFilterTexel'], {
    sp: {
      grid: [5, 5, 5, 0],
      spatial: [1000, (10 * Math.PI) / 180, 0, 0],
      size: [80, 80, 16, 0],
      mode: [0, 0, 0, 0],
    },
    spatialPass: [0, 0, 0, 0],
    SP_NEIGHBOUR_OFFSETS: OFFSETS,
    spPairs: [],
    probePixels: new Array<number>(25).fill(0),
    probeMoving,
    disocclusion,
    gatherIn: {},
    gatherOut: {},
    spProbeOrDead: probeOf,
    // The list of the probes on a lit surface holds each at its own place (`spListedAtlas`).
    spListed: () => true,
    spListedAtlas: (place: number[]) => place,
    spReadProbe: probeOf,
    spProbeTile: (index: number) => [index % 5, Math.floor(index / 5)],
    blueNoiseVec2: () => [0.5, 0.5],
    blueNoiseScalar: () => 0.5,
    spQuantize: (c: number[]) => c,
    // Every texel received a ray, met 100 m away.
    spHitFromCode: (code: number) => (code > 0 ? 100 : -1),
    textureLoad: (_texture: object, texel: number[]) => {
      const light = of([Math.floor(texel[0]! / SIDE), Math.floor(texel[1]! / SIDE)]).light
      return [light, light, light, 200]
    },
    textureStore: (_texture: object, _at: number[], value: number[]) => void (written = value),
  })
  // The workgroup of the texel (8, 8): its lanes make the pairs of its probes, then the texel reads them (`spatialFilter`).
  for (let lane = 0; lane < 64; lane++) run.spFillPairs([1, 1], lane)
  run.spFilterTexel([2 * SIDE, 2 * SIDE], [1, 1])
  return written[0]!
}

const OWN = probe([0, 1, -45], FACE)
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6

test('a probe that moves takes its neighbours on its own surface alone, the face two tiles off with them: never the road under the bumper at its depth', () => {
  // The face beside (0.5, twice), two tiles off (1, twice) and its own (0.5): 3.5 over 5. By depth alone the four road probes in the
  // face's plane, in the car's shadow, weighed as much: 3.5 over 9, 0.389.
  const light = filtered(OWN, 0.5, false)
  assert.ok(near(light, 3.5 / 5), `${light}`)
})

test('a probe only disoccluded weighs its four neighbours by their depth alone, as before: the road under the bumper with them', () => {
  // Its own and the face beside (0.5, three), the road below (0); the sky above gives none: 1.5 over 4.
  const light = filtered(OWN, 0, true)
  assert.ok(near(light, 1.5 / 4), `${light}`)
})

test('a moving probe with backface diffuse light keeps every neighbour its depth admits, as before', () => {
  const light = filtered(probe([0, 1, -45], FACE, 45, true), 0.5, false)
  assert.ok(near(light, 3.5 / 9), `${light}`)
})

test('the same surface: whole on the probe’s plane and normal, the plane scale of the pixels’ neighbourhoods off it, the square of one less the angle between the normals', () => {
  const { spSameSurface } = shaderRun<{ spSameSurface: (own: Probe, other: Probe) => number }>(
    program,
    ['spSameSurface'],
    {},
  )
  assert.equal(spSameSurface(OWN, probe([3, 1, -45], FACE)), 1, 'on the face')
  assert.equal(
    spSameSurface(OWN, probe([0, 0, -45], ROAD)),
    0,
    'the road in the face’s plane, a right angle off',
  )
  // A wall a metre behind the face, parallel to it: 2^(-5000 · (1 / 45)²).
  const behind = spSameSurface(OWN, probe([0, 1, -46], FACE, 46))
  assert.ok(Math.abs(behind - 2 ** (-5000 / 45 ** 2)) < 1e-6, `${behind}`)
  // A face turned by 30°: (1 − acos(cos 30°))², by the polynomial arc cosine (`fastAcos`).
  const c = Math.cos(Math.PI / 6)
  const angle = (-0.156583 * c + 0.5 * Math.PI) * Math.sqrt(1 - c)
  const turned = spSameSurface(OWN, probe([1.5, 1, -45], [0.5, 0, c]))
  assert.ok(Math.abs(turned - (1 - angle) ** 2) < 1e-5, `${turned}`)
})
