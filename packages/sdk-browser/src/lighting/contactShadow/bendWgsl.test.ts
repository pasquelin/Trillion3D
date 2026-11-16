// The wavefront contact shadow's kernel (`bendWgsl.ts`), its functions run as shipped on the CPU (`shaderRun`), in the order the
// kernel runs them between its barriers: the waves write every pixel of the rectangle a light reaches (so the frame clears no layer
// first); a point of a line takes the depth under it; and the rays of a line — in the space where each ray toward the light is one
// number — meet what they go through, or pass behind within twice the thickness, by the geometry alone: one answer for a zone at every
// place of the line against the pixels (its phase), never a pattern of where the pixels fall; their reach is the light's own ray.
//
//   node --test packages/sdk-browser/src/lighting/contactShadow/bendWgsl.test.ts
//
// Mutants (not run), each red here, in packages/sdk-browser/src/lighting/contactShadow/bendWgsl.ts:
//   short waves:       sed -E -i '' 's/let end=start-\$\{BEND_WAVE\}\.0;/let end=start-32.0;/' <file>
//   no light pixel:    sed -E -i '' 's/wave\.along<2\.0\);/wave.along<0.0);/' <file>
//   no mix:            sed -E -i '' 's/return BendPoint\(select\(mix\(near,across,abs\(off\)\),near,/return BendPoint(select(near,near,/' <file>
//   edge mixed:        sed -E -i '' 's/if\(minor==before\)\{return under;\}/if(true){return under;}/' <file>
//   edge its pixel:    sed -E -i '' 's/return select\(under,near,abs\(beside-near\)>/return select(near,near,abs(beside-near)>/' <file>
//   no thickness:      sed -E -i '' 's/least=\(caster\*\(1\.0-2\.0\*bend\.tune\.x\)/least=(caster/' <file>
//   ten times thicker: sed -E -i '' 's/least=\(caster\*\(1\.0-2\.0\*bend\.tune\.x\)/least=(caster*(1.0-20.0*bend.tune.x)/' <file>
//   no piercing:       sed -E -i '' 's/if\(hasPrev&&!jump&&before<most\)\{least=min\(least,before\);\}//' <file>
//   no reach:          sed -E -i '' 's/let end=min\(first\+\$\{BEND_WAVE - 1\}u,last\);/let end=first+${BEND_WAVE - 1}u;/' <file>
//   reach unweighed:   sed -E -i '' 's/let w=wP\+share\*\(bend\.tune\.z-wP\*bend\.source\.w\);/let w=wP+share*bend.tune.z;/' <file>
import test from 'node:test'
import assert from 'node:assert/strict'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { BEND_WAVE, bendDispatchList } from './bendDispatches.ts'
import { BEND_WGSL } from './bendWgsl.ts'

type Vec = number[]
type Point = { surface: number; pixel: number }
type Kernel = {
  bendWave: (group: Vec, lane: number) => { xy: Vec }
  bendLightPixelOf: (wave: object) => Vec
  bendPointAt: (xy: Vec, xMajor: boolean) => Point
  bendHold: (slot: number, point: Point) => void
  bendBound: (
    slot: number,
    prev: number,
    hasPrev: boolean,
    along: number,
    direction: number,
    xy: Vec,
    stride: Vec,
    xMajor: boolean,
  ) => void
  bendMeet: (lane: number, chunk: number, ray: number, last: number) => number
  bendReach: (xy: Vec, z: number, along: number) => number
}
const NAMES = ['bendWave', 'bendPointAt', 'bendHold', 'bendBound', 'bendMeet', 'bendReach']

/** The entries a workgroup holds: two wavefronts. */
const HELD = 2 * BEND_WAVE
/** The thickness (`contactShadowSurfaceThickness`, its default): a ray meets what it passes behind by less than twice it, 1 %. */
const THICKNESS = 0.005
/** The lines below run away from a sun's point (behind the eye: `light.w` −1, marched in direction 1, its depth 0); entry j of a line
 *  is `ALONG + j` pixels from that point, along the line's major axis. */
const ALONG = 1000
/** A scale of the scenes' ray constants: a ground's, its depth over its distance to the light's point. */
const G = 1e-4

/** The kernel's functions over the scene `depth` (a pixel's depth by its column and row), its held entries the arrays returned. */
function kernel(depth: (x: number, y: number) => number, bend: object = {}) {
  const held = {
    bendSurface: new Array<number>(HELD).fill(0),
    bendPixel: new Array<number>(HELD).fill(0),
    bendFrom: new Array<number>(HELD).fill(0),
    bendTo: new Array<number>(HELD).fill(0),
  }
  const functions = shaderRun<Kernel>(BEND_WGSL, NAMES, {
    bend: {
      light: [-ALONG, 0, 0, -1],
      wave: [0, 0, 4096, 4096],
      tune: [THICKNESS, 0, 0, 0],
      ...bend,
    },
    bendDepthAt: (p: Vec) => depth(p[0]!, p[1]!),
    ...held,
  })
  return { ...functions, ...held }
}

/** The line from `start` by `stride` a step, its entries held and bounded as the kernel holds and bounds them, and the step at which the
 *  ray of each lane of `lanes` meets an entry, within `last` steps (0 for none). */
function meets(
  k: ReturnType<typeof kernel>,
  start: Vec,
  stride: Vec,
  xMajor: boolean,
  lanes: number[],
  last = 64,
) {
  const at = (j: number) => [start[0]! + stride[0]! * j, start[1]! + stride[1]! * j]
  for (let j = 0; j < HELD; j++) {
    k.bendHold(j, k.bendPointAt(at(j), xMajor))
  }
  for (let j = 0; j < HELD; j++) {
    k.bendBound(j, (j + HELD - 1) % HELD, j > 0, ALONG + j, 1, at(j), stride, xMajor)
  }
  return lanes.map((lane) => k.bendMeet(lane, 0, k.bendSurface[lane]! / (ALONG + lane), last))
}

/** The lanes `a` to `b`. */
const span = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, k) => a + k)
/** The lanes of `lanes` whose ray met an entry. */
const metOf = (lanes: number[], steps: number[]) => lanes.filter((_, k) => steps[k]! > 0)
/** The places of a line across its pixels the tests try. */
const PHASES = [-0.4, -0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3, 0.4]

/** The view the waves are laid over, in pixels. */
const W = 192
const H = 128
type Pair = readonly [number, number]

/** The pixels of the rectangle `min` to `max` of the view no lane of the waves of the light of clip position `projection` writes. */
function unwritten(projection: readonly [number, number, number, number], min: Pair, max: Pair) {
  const list = bendDispatchList(projection, [W, H], min, max)
  const written = new Uint8Array(W * H)
  for (const { groups, offset } of list.dispatches) {
    const bend = { light: list.light, wave: [offset[0], offset[1], W, H] }
    const names = ['bendWave', 'bendLightPixelOf']
    const { bendWave, bendLightPixelOf } = shaderRun<Kernel>(BEND_WGSL, names, { bend })
    const write = (x: number, y: number) => {
      if (x >= 0 && y >= 0 && x < W && y < H) written[y * W + x] = 1
    }
    const lines = groups[0] * groups[1] * groups[2]
    for (let line = 0; line < lines; line++) {
      const group = [line % groups[0], Math.floor(line / groups[0]) % groups[1]]
      group.push(Math.floor(line / (groups[0] * groups[1])))
      for (let lane = 0; lane < BEND_WAVE; lane++) {
        const wave = bendWave(group, lane)
        write(Math.floor(wave.xy[0]!), Math.floor(wave.xy[1]!))
        const light = bendLightPixelOf(wave)
        write(light[0]!, light[1]!)
      }
    }
  }
  let missed = 0
  for (let y = min[1]; y <= max[1]; y++) {
    for (let x = min[0]; x <= max[0]; x++) {
      if (!written[y * W + x]) missed++
    }
  }
  return missed
}

test('the waves write every pixel of the rectangle a light reaches', () => {
  const corner: Pair = [0, 0]
  const end: Pair = [W - 1, H - 1]
  assert.equal(unwritten([0.1, -0.2, 0.5, 1], corner, end), 0, 'a lamp on the screen')
  assert.equal(unwritten([-0.4, 1.4, 0, -0.8], corner, end), 0, 'a sun behind the eye, below')
  assert.equal(unwritten([-8, 0.1, 0.5, 1], corner, end), 0, 'a lamp far to the left')
  assert.equal(unwritten([0.1, -0.2, 0.5, 1], [40, 20], [120, 90]), 0, 'a lamp’s rectangle')
})

test('a point of a line takes the depth under it, exact on a plane, its pixel’s own across an edge', () => {
  // A plane, its depth 0.3 + 0.001 x + 0.004 y, each pixel's at its centre.
  const plane = (x: number, y: number) => 0.3 + 0.001 * x + 0.004 * y
  const k = kernel((x, y) => plane(x + 0.5, y + 0.5))
  for (const [x, y, xMajor] of [
    [10.5, 20.2, true],
    [10.5, 20.9, true],
    [33.5, 7.01, true],
    [10.2, 20.5, false],
    [10.8, 20.5, false],
  ] as const) {
    const point = k.bendPointAt([x, y], xMajor)
    assert.ok(Math.abs(point.surface - plane(x, y)) < 1e-12, `(${x}, ${y}): ${point.surface}`)
    assert.ok(Math.abs(point.pixel - plane(Math.floor(x) + 0.5, Math.floor(y) + 0.5)) < 1e-12)
  }
  // The rows above 20 nearer by a tenth, far past the edge threshold: the point keeps its pixel's depth.
  const step = kernel((_, y) => (y < 20 ? 0.33 : 0.3))
  assert.equal(step.bendPointAt([10.5, 20.2], true).surface, 0.3)
})

test('a plane under a line that crosses its rows is lit at every phase of the line', () => {
  // The ground's ray constant falls by a thousandth a step (each ray rises off it) and grows by 0.4 % of it a row across the line,
  // which climbs a tenth of a row a step: read at pixel centres, the line's own surface would stand in front of a ray just after a
  // row is crossed.
  const c = 4e-3 * G
  const ground = (x: number, y: number) => (ALONG + x) * (G * (1 - 1e-3 * x) + c * (y - 20))
  for (const phase of PHASES) {
    const steps = meets(kernel(ground), [0.5, 20.5 + phase], [1, 0.1], true, span(0, 63), 60)
    assert.deepEqual(metOf(span(0, 63), steps), [], `phase ${phase}: no ray meets its own ground`)
  }
})

test('behind a thick caster, the rays a steep line takes over its edge meet it by its depth alone, at every phase', () => {
  // A line climbing 0.8 of a column a row toward columns 56 on, a caster whose face comes nearer by 1 % a column (seen at a grazing
  // angle), its edge column at 0.98 of the ground's constant: a ray meets it where it is within 1 % behind that edge (its constant at
  // least 0.99 · 0.98) or goes through the face. On the ground, the ray of lane L is G (1 − L / 1000).
  const ground = (y: number) => G * (1 - 1e-3 * y)
  const edge = 0.98 * G
  const scene = (x: number, y: number) =>
    (ALONG + y) * (x < 56 ? ground(y) : edge + 0.01 * G * (x - 56))
  const lanes = span(12, 63)
  for (const phase of PHASES) {
    const steps = meets(kernel(scene), [0.5 + phase, 0.5], [0.8, 1], false, lanes)
    assert.deepEqual(metOf(lanes, steps), span(12, 29), `phase ${phase}: one answer, the edge's`)
  }
})

test('a caster’s edge the line crosses along its major axis is met by the depth along that edge', () => {
  // A line climbing a tenth of a row a column, onto a caster from column 70 on whose depth grows 0.4 % of it a row (along its edge):
  // where the line comes onto it at y = 27.05, a row just crossed, the caster stands at 0.94 + 0.004 · 6.55 of the constant.
  const scene = (x: number, y: number) =>
    (ALONG + x) * (x < 70 ? G * (1 - 1e-3 * x) : 0.94 * G + 0.004 * G * (y - 20))
  const atEdge = 0.94 + 0.004 * 6.55
  const lanes = span(34, 63)
  const expected = lanes.filter((lane) => 1 - 1e-3 * lane >= 0.99 * atEdge)
  const steps = meets(kernel(scene), [0.5, 20.05], [1, 0.1], true, lanes)
  assert.deepEqual(metOf(lanes, steps), expected)
  assert.deepEqual(expected, span(34, 43))
})

test('a caster as thin as the thickness, gone through, is met by every ray that goes through it', () => {
  // A caster over columns 40 to 45, entered over its edge 1.8 % in front of the ray of lane 0 and left behind it at its far side:
  // every ray is behind it by less than 1 % for a step at least.
  const scene = (x: number) =>
    (ALONG + x) * (x >= 40 && x < 46 ? 1.018 * G - 0.004 * G * (x - 40) : G * (1 - 1e-4 * x))
  const lanes = span(0, 38)
  const steps = meets(kernel(scene), [0.5, 20.5], [1, 0], true, lanes)
  assert.deepEqual(metOf(lanes, steps), lanes)
})

test('a ray that goes through a surface met steeply meets it, though behind it by more than the thickness a step on', () => {
  // The ground rising from column 40 by 1.85 % of its constant a column, one surface (under 2 % a step): every ray goes from in front
  // of it to behind it by 1.3 % to 1.8 % in one step.
  const scene = (x: number) =>
    (ALONG + x) * (x < 40 ? G * (1 - 1e-4 * x) : 0.995 * G + 0.0185 * G * (x - 40))
  const lanes = span(0, 38)
  const steps = meets(kernel(scene), [0.5, 20.5], [1, 0], true, lanes)
  assert.deepEqual(metOf(lanes, steps), lanes)
})

test('a ray that passes far behind a caster meets nothing', () => {
  // A caster from column 40 on, 3 % and more in front of every ray.
  const scene = (x: number) =>
    (ALONG + x) * (x < 40 ? G * (1 - 1e-4 * x) : 1.03 * G + 1e-3 * G * (x - 40))
  const lanes = span(0, 38)
  assert.deepEqual(metOf(lanes, meets(kernel(scene), [0.5, 20.5], [1, 0], true, lanes)), [])
})

test('a ray meets nothing past its reach', () => {
  // A surface rising from column 50 on, within the thickness of lane 0's ray: met 50 steps on, not by a ray that reaches 40.
  const scene = (x: number) => (ALONG + x) * (x < 50 ? G * (1 - 1e-4 * x) : 1.004 * G)
  assert.deepEqual(meets(kernel(scene), [0.5, 20.5], [1, 0], true, [0], 64), [50])
  assert.deepEqual(meets(kernel(scene), [0.5, 20.5], [1, 0], true, [0], 40), [0])
})

test('a ray reaches as far along its line as the light’s own ray projects', () => {
  // A perspective camera at the origin looking down −z (reverse depth, no far plane), 256 × 128 pixels, half its field's tangent 0.5.
  const width = 256
  const height = 128
  const f = 2
  const aspect = 2
  const near = 0.1
  const viewProjection = [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, 0, -1, 0, 0, near, 0]
  const inverse = invertMatrix4(new Float64Array(16), viewProjection)
  const clip = (p: Vec, w: number) => [(f / aspect) * p[0]!, f * p[1]!, near * w, -p[2]!]
  const pixel = (c: Vec) => [((c[0]! / c[3]! + 1) / 2) * width, ((1 - c[1]! / c[3]!) / 2) * height]
  const P = [0.3, -0.2, -4]
  const cP = clip(P, 1)
  const xy = pixel(cP)
  const z = cP[2]! / cP[3]!
  /** The steps a ray `length` metres along the unit `toward` spans: the major distance between the pixels of its two ends. */
  const spanned = (toward: Vec, length: number) => {
    const far = P.map((p, i) => p + toward[i]! * length)
    const end = pixel(clip(far, 1))
    return Math.max(Math.abs(end[0]! - xy[0]!), Math.abs(end[1]! - xy[1]!))
  }
  const reachOf = (source: Vec, record: number, light: Vec) => {
    const lightPixel = pixel(light)
    const major = Math.abs(lightPixel[0]! - xy[0]!) > Math.abs(lightPixel[1]! - xy[1]!) ? 0 : 1
    const k = kernel(Math.min, {
      wave: [0, 0, width, height],
      tune: [THICKNESS, record, light[3], 0],
      source,
      camera: [0, 0, 0, 1],
      contact: [0, 0, -1, 0.5],
      inverseViewProjection: new Mat(Array.from(inverse)),
    })
    return k.bendReach(xy, z, Math.abs(lightPixel[major]! - xy[major]!))
  }
  // A lamp: 50 cm toward it, and a tenth of the screen's height at the point's depth (the record doubled, 0.2 · 0.5 · 4 = 0.4 m).
  const Q = [-1, 1, -6]
  const toLamp = Q.map((q, i) => q - P[i]!)
  const lampLength = Math.hypot(toLamp[0]!, toLamp[1]!, toLamp[2]!)
  const toward = toLamp.map((d) => d / lampLength)
  const lamp = clip(Q, 1)
  for (const [record, metres] of [
    [-0.5, 0.5],
    [0.2, 0.4],
  ] as const) {
    const reach = reachOf([...Q, 1], record, lamp)
    assert.ok(Math.abs(reach - spanned(toward, metres)) < 1e-6, `lamp, ${metres} m: ${reach}`)
  }
  // A sun behind the eye (its direction toward +z): its point the projection of the direction, its w that of the direction.
  const sun = [0.3, 0.8, 0.52].map((d, _, all) => d / Math.hypot(...all))
  const sunClip = [(f / aspect) * sun[0]!, f * sun[1]!, 0, -sun[2]!]
  const reach = reachOf([...sun, 0], -0.5, sunClip)
  assert.ok(Math.abs(reach - spanned(sun, 0.5)) < 1e-6, `sun: ${reach}`)
  // So long that its far end passes the eye's plane: the whole line, the most it reads.
  assert.equal(reachOf([...sun, 0], -10, sunClip), 8 * BEND_WAVE)
})
