// The blades sown by the layer's weight (`seed.ts`): a chance, none in a hole, sub-pixel widening that
// keeps the coverage, the step to one triangle spread by each blade's share, and the uniform laid as
// its structure.
import test from 'node:test'
import assert from 'node:assert/strict'
import { groundAt } from './groundClipmapWgsl.ts'
import { BLADE_HEIGHT_LAYER, BLADE_NONE, BLADE_SEED, bladeRangeWgsl } from './seedWgsl.ts'
import { mix } from '../../../../../../math/src/scalar/reals.ts'
import { bladeAcross, bladeFace, bladeFar, bladeSeenFace, bladeToEye } from './blade.ts'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../../materials/texture/shaderRunMatrix.fixture.ts'
import {
  bladeCell,
  bladeHash,
  bladeLevelSeed,
  bladeRange,
  bladeSeed,
  bladeUnit,
  ringRadius,
  writeBladeSeed,
  type BladeSeed,
} from './seed.ts'
import { variety, groundNear, SEED, valuesAt, leaves, keptBlades } from './seed.fixture.ts'

test('the layer weighs as a chance: none in a hole, none outside the allowed weights, kept as the weight says', () => {
  const blades = variety({ endCullDistance: 200, startCullDistance: 200 }, { clumping: 0 })
  const ground = groundNear(96, 96)
  // Within half the first ring no blade thins: the weight alone takes them.
  // The near rings left out: their own blades are kept by their own share (`seedNear.test.ts`).
  const uni = { ...valuesAt(blades, [96, 3, 96], {}, undefined, 600), densityScale: 0.8, fine: 0 }
  const bins = Array.from({ length: 5 }, () => ({ cells: 0, kept: 0, weight: 0 }))
  for (const [x, z, k] of leaves(uni)) {
    const s = bladeSeed(uni, ground, x, z, k)
    const [bx, bz] = bladeCell(uni, x, z, k)
    const a = bladeHash(uni, bx, bz, -1)
    const px = (bx + bladeUnit(a[0]!)) * uni.cell,
      pz = (bz + bladeUnit(a[1]!)) * uni.cell
    const g = groundAt(ground.texels, ground.origins, ground.grid, px, pz)
    if (s.kept) {
      assert.ok(!g.hole, 'no blade in a hole')
      assert.ok(g.weight > 0)
    }
    if (s.distance > ringRadius(uni, 0) / 2 || g.hole || g.level < 0) continue
    const bin = bins[Math.min(4, Math.floor(g.weight * 5))]!
    bin.cells++
    bin.weight += g.weight
    if (s.kept) bin.kept++
  }
  for (const { cells, kept, weight } of bins) {
    assert.ok(cells > 1500, `${cells} cells`)
    const expected = (0.8 * weight) / cells
    assert.ok(Math.abs(kept / cells - expected) < 0.035, `kept ${kept / cells} for ${expected}`)
  }
  const ranged = variety(
    { endCullDistance: 200, startCullDistance: 200, allowedDensityRange: [0.4, 0.6] },
    { clumping: 0 },
  )
  const narrow = valuesAt(ranged, [96, 3, 96])
  for (const s of keptBlades(narrow, ground).values()) {
    const g = groundAt(ground.texels, ground.origins, ground.grid, s.root[0], s.root[2])
    assert.ok(g.weight > 0.4 && g.weight <= 0.6, `weight ${g.weight}`)
  }
})

test("a height layer's weight lowers the blades, none where it weighs nothing", () => {
  const blades = variety({ endCullDistance: 30, startCullDistance: 30 }, { heightLayer: 'rock' })
  // The rock's weight as the clipmap asked for it holds it, blended at each root.
  const ground = groundNear(96, 96, 1, true)
  const uni = valuesAt(blades, [96, 3, 96])
  assert.ok(uni.flags & BLADE_HEIGHT_LAYER)
  const plain = { ...uni, flags: uni.flags & ~BLADE_HEIGHT_LAYER }
  let lower = 0
  for (const [x, z, k] of leaves(uni).slice(0, 40000)) {
    const s = bladeLevelSeed(uni, ground, x, z, k),
      t = bladeLevelSeed(plain, ground, x, z, k)
    if (!t.kept) continue
    const w = groundAt(ground.texels, ground.origins, ground.grid, t.root[0], t.root[2])
    if (!s.kept) {
      assert.ok(w.heightWeight * t.height < 1.5 / 255, `${w.heightWeight}`)
      continue
    }
    assert.ok(Math.abs(s.height - t.height * w.heightWeight) <= 1 / 255 + 1e-9)
    if (w.heightWeight < 0.5) lower++
  }
  assert.ok(lower > 100, `${lower} lower`)
})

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

test('a blade under 3 pixels tall is one triangle, over 5 five vertices or more; between, by its own share, the shorter the more', () => {
  const uni = valuesAt(variety(), [0, 1.7, 0], {}, [1, 0, 0], 200)
  // Blades 10 m ahead, 20 pixels a metre: `tall` pixels high and wide enough to be kept.
  const at = (tall: number, lod: number): BladeSeed => ({
    kept: true,
    root: [10, 0, 0],
    height: tall / 20,
    width: 0.1,
    distance: 10,
    widen: 0,
    packed: 0,
    fade: 0,
    normal: [0, 1, 0],
    weight: 1,
    lod,
    card: 0,
    tuft: 0,
  })
  const shares = Array.from({ length: 101 }, (_, k) => k / 100)
  const ranges = (tall: number) => shares.map((lod) => bladeRange(uni, at(tall, lod), () => false))
  assert.ok(ranges(2.9).every((r) => r === 3))
  assert.ok(ranges(5.1).every((r) => r === 2))
  assert.equal(
    bladeRange(uni, at(9.9, 0.5), () => false),
    2,
  )
  assert.equal(
    bladeRange(uni, at(10.1, 0.5), () => false),
    1,
  )
  // Within the band, the share of one triangle falls as the blade grows: a blade once of one
  // triangle stays so as it shrinks.
  let before = 1
  for (const tall of [3.2, 3.6, 4, 4.4, 4.8]) {
    const share = ranges(tall).filter((r) => r === 3).length / shares.length
    assert.ok(share < before && share > 0, `${tall} pixels: ${share}`)
    assert.ok(Math.abs(share - (5 - tall) / 2) < 0.03, `${tall} pixels: ${share}`)
    before = share
  }
})

test('the uniform is laid as its structure: each member at its word', () => {
  const uni = valuesAt(variety(), [3, 2, 1])
  const words = new ArrayBuffer(4 * BLADE_SEED.words)
  writeBladeSeed(words, uni)
  const f = new Float32Array(words),
    i = new Int32Array(words),
    u = new Uint32Array(words)
  assert.deepEqual([...f.subarray(BLADE_SEED.at.eye, BLADE_SEED.at.eye + 3)], [3, 2, 1])
  assert.equal(i[BLADE_SEED.at.seed], SEED)
  assert.equal(u[BLADE_SEED.at.rings], uni.rings)
  assert.equal(f[BLADE_SEED.at.cell], Math.fround(uni.cell))
  assert.deepEqual(
    [...i.subarray(BLADE_SEED.at.ringOrigin + 4, BLADE_SEED.at.ringOrigin + 6)],
    uni.ringOrigin[1]!.slice(0, 2),
  )
  assert.deepEqual([...u.subarray(BLADE_SEED.at.ranges, BLADE_SEED.at.ranges + 4)], uni.ranges)
})
