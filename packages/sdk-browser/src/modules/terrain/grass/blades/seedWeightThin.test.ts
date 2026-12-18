// A blade thinner than a pixel (`seed.ts`): widened to one and kept with the chance of its width
// across the ray, so the coverage stays, on a terrain turned and stretched as well.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BLADE_NONE, bladeRangeWgsl } from './seedWgsl.ts'
import { mix } from '../../../../../../math/src/scalar/reals.ts'
import { bladeAcross, bladeFace, bladeFar, bladeSeenFace, bladeToEye } from './blade.ts'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import { bladeHash, bladeRange, type BladeSeed } from './seed.ts'
import { bladeUnit } from './seedTwin.ts'
import { variety, valuesAt } from './seed.fixture.ts'

/** A blade's facing turned a quarter (`BladeRecord.packed`, 64 256ths): its width square to a ray
 *  along x, its face to an eye on the x axis. */
const FACING_EYE = 64 << 8

test('a blade thinner than a pixel is widened to one and kept with the chance of its width: the coverage stays', () => {
  const uni = valuesAt(variety(), [0, 1.7, 0], {}, [1, 0, 0], 200)
  for (const wide of [0.05, 0.3, 0.7]) {
    // Blades 10 m ahead whose width spans `wide` pixels, their faces turned to the eye.
    let covered = 0
    const count = 20000
    for (let i = 0; i < count; i++) {
      const s: BladeSeed = {
        kept: true,
        root: [10, 0, ((i % 200) - 100) * 0.005],
        height: 0.4,
        width: (wide * 10) / 200,
        distance: 10,
        widen: bladeUnit(bladeHash(uni, i, 7, -9)[0]!),
        packed: FACING_EYE,
        fade: 0,
        normal: [0, 1, 0],
        weight: 1,
        lod: 0,
        card: 0,
        tuft: 0,
      }
      if (bladeRange(uni, s, () => false) !== BLADE_NONE) covered += 1
    }
    assert.ok(Math.abs(covered / count - wide) < 0.015, `${covered / count} for ${wide}`)
  }
  // A blade a pixel wide or more is always kept.
  const s: BladeSeed = {
    kept: true,
    root: [10, 0, 0],
    height: 0.4,
    width: 0.06,
    distance: 10,
    widen: 0.99,
    packed: FACING_EYE,
    fade: 0,
    normal: [0, 1, 0],
    weight: 1,
    lod: 0,
    card: 0,
    tuft: 0,
  }
  assert.equal(
    bladeRange(uni, s, () => false),
    2,
  )
})

test('a blade seen by its edge, its width across the ray under a pixel, is kept with the chance of that width: the coverage stays, and turning the camera keeps the same blades', () => {
  // An eye 10 cm over the ground: the rays along it.
  const uni = valuesAt(variety(), [0, 0.1, 0], {}, [1, 0, 0], 200)
  // Blades 10 m ahead, their facing along the ray (`packed` 0): the raster turns their width
  // toward the eye by a share of it (`bladeAcross`), the share of it seen across the ray `face`.
  const seed = (i: number, wide: number): BladeSeed => ({
    kept: true,
    root: [10, 0, ((i % 200) - 100) * 0.005],
    height: 0.4,
    width: (wide * 10) / 200,
    distance: 10,
    widen: bladeUnit(bladeHash(uni, i, 7, -9)[0]!),
    packed: 0,
    fade: 0,
    normal: [0, 1, 0],
    weight: 1,
    lod: 0,
    card: 0,
    tuft: 0,
  })
  const count = 20000
  for (const wide of [0.6, 2, 3, 3.9]) {
    let covered = 0,
      expected = 0
    for (let i = 0; i < count; i++) {
      const s = seed(i, wide)
      const toEye = [-10, -s.root[2]].map((v, _, a) => v / Math.hypot(...a))
      const level = Math.hypot(10, s.root[2]) / Math.hypot(10, 0.1, s.root[2])
      const face = bladeFace(bladeAcross(0, toEye, mix(0.2, 0.8, bladeFar(wide))), toEye, level)
      assert.ok(face < 1 && face > 0.24, `${face} of its width seen`)
      expected += Math.min(wide * face, 1)
      if (bladeRange(uni, s, () => false) !== BLADE_NONE) covered += 1
    }
    // Drawn a pixel across the ray where kept (`bladeVertex`): the coverage is the seen width's.
    assert.ok(
      Math.abs(covered - expected) / count < 0.015,
      `${covered / count} for ${expected / count}`,
    )
    // The raster turns a blade near 4 pixels wide toward the eye least (`bladeFar` near 0): seen
    // by its edge, under a pixel of it shows.
    if (wide === 3.9)
      assert.ok(covered < count, `${wide} pixels wide: some seen by their edge left out`)
  }
  // The view turned about the eye: the same blades kept, by their facing and the eye's place alone.
  const turned = valuesAt(variety(), [0, 0.1, 0], {}, [1, -0.3, 0.5], 200)
  for (let i = 0; i < 2000; i++) {
    const s = seed(i, 3.9)
    const depth = (u: typeof uni) =>
      (s.root[0] - u.eye[0]) * u.forward[0] +
      (s.root[1] - u.eye[1]) * u.forward[1] +
      (s.root[2] - u.eye[2]) * u.forward[2]
    // Its width in pixels the same in both views, the depth's change put in its width.
    const t = { ...s, width: (s.width * depth(turned)) / depth(uni) }
    assert.equal(
      bladeRange(turned, t, () => false) === BLADE_NONE,
      bladeRange(uni, s, () => false) === BLADE_NONE,
    )
  }
})

test('on a terrain turned and stretched, a thin blade is kept by the width the raster draws across the ray, read in the world', () => {
  const uni = valuesAt(variety(), [0, 0.4, 0], {}, [1, -0.05, 0], 200)
  // The terrain turned by 0.7 rad about the up axis, stretched by 1.5 along its x and 0.8 up.
  const c = Math.cos(0.7),
    n = Math.sin(0.7)
  uni.axes = [
    [1.5 * c, 0, -1.5 * n, 0],
    [0, 0.8, 0, 0],
    [n, 0, c, 0],
  ]
  const shader = shaderRun<{ bladeRange(s: BladeSeed, inside: boolean): number }>(
    wgslModule(bladeRangeWgsl),
    ['bladeRange'],
    { uni: { ...uni, localToClip: new Mat(uni.localToClip) }, hiddenByPyramid: () => false },
  )
  let differ = 0
  for (let i = 0; i < 4000; i++) {
    const s: BladeSeed = {
      kept: true,
      root: [10, 0, ((i % 200) - 100) * 0.03],
      height: 0.4,
      width: [0.02, 0.05, 0.1, 0.15][i & 3]!,
      distance: 10,
      widen: bladeUnit(bladeHash(uni, i, 7, -9)[0]!),
      packed: (bladeHash(uni, i, 3, -9)[0]! >>> 24) << 8,
      fade: 0,
      normal: [0, 1, 0],
      weight: 1,
      lod: 0,
      card: 0,
      tuft: 0,
    }
    const depth =
      (s.root[0] - uni.eye[0]) * uni.forward[0] + (s.root[1] - uni.eye[1]) * uni.forward[1]
    const wide = (s.width * uni.focal) / depth
    const yaw = ((s.packed >>> 8) & 255) * ((2 * Math.PI) / 256)
    // The root from the eye in the world, as the raster carries it (`bladeRootOf`).
    const d = [0, 1, 2].map((k) => s.root[k]! - uni.eye[k]!)
    const rel = [0, 1, 2].map(
      (k) => uni.axes[0]![k]! * d[0]! + uni.axes[1]![k]! * d[1]! + uni.axes[2]![k]! * d[2]!,
    )
    const world = wide * bladeSeenFace(yaw, bladeToEye(rel), bladeFar(wide)),
      local = wide * bladeSeenFace(yaw, bladeToEye(d), bladeFar(wide))
    // Its chance read in the terrain's local frame would be another (`differ`): the frame matters.
    if (Math.abs(Math.min(world, 1) - Math.min(local, 1)) > 0.02) differ++
    // Kept with the chance of the width the raster covers: `max(w · f, 1)` pixels drawn.
    const range = bladeRange(uni, s, () => false)
    if (Math.abs(s.widen - world) > 1e-4) assert.equal(range !== BLADE_NONE, s.widen < world)
    assert.equal(shader.bladeRange(s, false), range)
  }
  assert.ok(differ > 50, `${differ} blades whose chance moves with the frame`)
})
