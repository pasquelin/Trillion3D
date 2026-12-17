// The light a blade takes under its canopy (`bladeOcclusion`, `bladeShade`): the leaves above a
// point of a blade hide the sky from it as Beer's law says, by the variety's leaf area its uniform
// carries (`leafArea`) times the layer's weight at its root (the share the seeding keeps at a
// density scale of 1), within a floor and full light; a blade laid by a step lies in the open, so
// the push lifts that shade by how far it lies, its tilt in quarter turns. The shader run on the
// processor answers as its twin.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BLADE_CANOPY_SLOPES,
  BLADE_LEAF_SHAPE,
  BLADE_NORMAL_FAR,
  BLADE_OCCLUSION_FLOOR,
  BLADE_OCCLUSION_K,
  bladeLobeWgsl,
} from './bladeWgsl.ts'
import {
  bladeAcross,
  bladeCanopyRoughness,
  bladeLeafArea,
  bladeLobe,
  bladeOcclusion,
  bladeRoughness,
  bladeShade,
} from './blade.ts'
import { close, drawOf, runner, variety } from './bladeWgsl.fixture.ts'
import { canopyNormal, canopyNormalWgsl } from '../../../../materials/surface/canopy.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { F32_SCOPE } from '../../../../materials/texture/shaderRunF32.fixture.ts'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { clamp, mix } from '../../../../../../math/src/scalar/reals.ts'
import { length3 } from '../../../../../../math/src/vector/vector.ts'

const near = (a: number, b: number, tolerance: number, what: string) =>
  assert.ok(Math.abs(a - b) <= tolerance, `${what}: ${a} against ${b}`)
/** A dense tall sward, its root deep enough to reach the floor. */
const DENSE = variety({ density: 400000 }, { height: [0.4, 0.8], width: [0.006, 0.012] })

test("the uniform carries the variety's leaf area: blades a square metre × height × root width × shape", () => {
  const blades = variety({ density: 4000 }, { height: [0.2, 0.6], width: [0.004, 0.008] })
  const expected = 40 * 0.4 * 0.006 * BLADE_LEAF_SHAPE
  near(bladeLeafArea(blades), expected, 1e-12, 'leaf area')
  near(drawOf(blades).leafArea, expected, 1e-7, 'in the uniform')
  // Twice the blades, twice the leaves.
  const twice = variety({ density: 8000 }, { height: [0.2, 0.6], width: [0.004, 0.008] })
  near(drawOf(twice).leafArea, 2 * expected, 1e-7, 'twice as dense')
  assert.equal(BLADE_LEAF_SHAPE, 0.55)
  assert.equal(BLADE_OCCLUSION_K, 0.5)
})

test("the canopy's shade: Beer's law down the blade, full light at its tip, a floor at its root", () => {
  const sparse = drawOf(variety({}, {})),
    dense = drawOf(DENSE)
  for (const draw of [sparse, dense]) {
    const law = (t: number) =>
      clamp(Math.exp(-0.5 * draw.leafArea * (1 - t)), BLADE_OCCLUSION_FLOOR, 1)
    for (const t of [0, 0.4, 1]) near(bladeOcclusion(draw, t), law(t), 1e-12, `at t ${t}`)
    near(bladeOcclusion(draw, 1), 1, 0, 'the tip in the open')
    assert.ok(bladeOcclusion(draw, 0) <= bladeOcclusion(draw, 0.4), 'darker down the blade')
  }
  assert.ok(bladeOcclusion(sparse, 0) < bladeOcclusion(sparse, 0.4), 'strictly, off the floor')
  // Defaults: 25 blades a m², 0.425 m tall, 6.5 mm wide — a sparse canopy, its root hardly hidden.
  near(sparse.leafArea, 25 * 0.425 * 0.0065 * 0.55, 1e-7, 'the default leaf area')
  near(bladeOcclusion(sparse, 0), Math.exp(-0.5 * sparse.leafArea), 1e-7, 'default root')
  near(bladeOcclusion(sparse, 0.4), Math.exp(-0.3 * sparse.leafArea), 1e-7, 'default 0.4')
  // A dense tall sward: the root reaches the floor, never black.
  assert.equal(bladeOcclusion(dense, 0), BLADE_OCCLUSION_FLOOR)
  assert.ok(bladeOcclusion(dense, 0.4) >= BLADE_OCCLUSION_FLOOR)
  // A denser sward shades more at every height but its tip.
  for (const t of [0, 0.4, 0.9]) assert.ok(bladeOcclusion(dense, t) < bladeOcclusion(sparse, t))
})

test('a blade laid by a step lies in the open: the push lifts the shade by its tilt', () => {
  const draw = drawOf(DENSE)
  const occl = bladeOcclusion(draw, 0)
  near(bladeShade(draw, 0, [0, 0]), occl, 1e-12, 'upright: the canopy')
  // The push is a tilt in quarter turns (`pushBend`): a quarter turn lies flat, in the open sky.
  near(bladeShade(draw, 0, [1, 0]), 1, 1e-12, 'laid flat: the open sky')
  near(bladeShade(draw, 0, [0, -0.5]), (occl + 1) / 2, 1e-12, 'half a quarter turn: halfway')
  near(bladeShade(draw, 0, [3, 4]), 1, 1e-12, 'never past the open sky')
  // A shallow wake leans a blade a little and lifts its shade as little, whatever its depth: a
  // variety laid 0.2 over at most, its blades at the full of their wake, some 18°.
  const shallow = drawOf(
    variety({ density: 400000 }, { height: [0.4, 0.8], width: [0.006, 0.012], trampleDepth: 0.2 }),
  )
  near(bladeShade(shallow, 0, [0.2, 0]), mix(occl, 1, 0.2), 1e-12, 'a shallow wake')
  assert.ok(bladeShade(shallow, 0, [0.2, 0]) < 0.35, 'its root still in the shade')
})

test("the layer's weight at a blade's root thins its canopy", () => {
  const draw = drawOf(DENSE)
  near(bladeOcclusion(draw, 0, 1), bladeOcclusion(draw, 0), 0, 'a full weight, the variety')
  const thin = bladeOcclusion(draw, 0, 0.05)
  near(thin, Math.exp(-0.5 * draw.leafArea * 0.05), 1e-12, 'a twentieth of the leaves')
  assert.ok(thin > 0.5, `lone blades on a faint layer stand nearly in the open: ${thin}`)
  near(bladeOcclusion(draw, 0.3, 0), 1, 0, 'no layer, no canopy')
  near(bladeShade(draw, 0, [0, 0], 0.05), thin, 1e-12, 'the shade upright, thinned')
  near(bladeShade(draw, 0, [0.5, 0], 0.05), mix(thin, 1, 0.5), 1e-12, 'and lifted')
})

test('the shader and its twin shade the same: the occlusion and its lift', () => {
  for (const draw of [
    drawOf(variety({}, {})),
    drawOf(DENSE),
    drawOf(variety({ density: 60000 }, { trampleDepth: 0 })),
  ]) {
    const run = runner(draw)
    for (const t of [0, 0.2, 0.4, 0.7, 1])
      for (const weight of [1, 0.4, 0.05, 0]) {
        const occl = bladeOcclusion(draw, t, weight)
        near(run.bladeOcclusion(t, weight), occl, 1e-6, `occlusion at ${t}, ${weight}`)
        for (const push of [
          [0, 0],
          [0.3, -0.2],
          [0.9, 0],
          [2, 2],
        ])
          close(
            [run.bladeShade(t, push, weight)],
            [bladeShade(draw, t, push, weight)],
            1e-6,
            `shade at ${t}, ${weight}`,
          )
      }
  }
})

test("the defaults' sparse canopy lights the foot of the blades: the old root shade's 0.55 to 0.98, the mean 0.91 to 0.99", () => {
  const draw = drawOf(variety({}, {}))
  // The fixed root shade it replaces: 0.55 at the root, rising to none by 0.4 of the length.
  const old = (t: number) => {
    const x = clamp(t / 0.4, 0, 1)
    return 0.55 + 0.45 * x * x * (3 - 2 * x)
  }
  let before = 0,
    after = 0
  const steps = 1000
  for (let k = 0; k < steps; k++) {
    const t = (k + 0.5) / steps
    before += old(t) / steps
    after += bladeOcclusion(draw, t) / steps
  }
  near(before, 0.91, 1e-3, 'the old mean')
  // The defaults' canopy is sparse: its root far lighter than the fixed shade's, its top a hair
  // under the full light the fixed shade gave it past 0.4 — under 2 % at any height.
  for (let k = 0; k <= 10; k++) assert.ok(bladeOcclusion(draw, k / 10) >= old(k / 10) - 0.02)
  assert.ok(bladeOcclusion(draw, 0) > 0.95, 'the root')
  assert.ok(after > before && after < 1, `the new mean ${after}`)
})

/** The light a blade sends the eye from a sun of unit radiance, in one channel of albedo `g`: the
 *  lighting's terms for a thin physical sheet of no metal (`standardLighting.ts`,
 *  `thinTransmissionWgsl.ts`) — Lambert's, a GGX lobe of `α = roughness²` with the joint Smith
 *  visibility and Schlick's reflectance from 0.04, and the transmission `thin · transmission · g`
 *  —, its normal `n`, `v` toward the eye and `l` toward the sun, unit; a sheet of no
 *  `transmission` lets none through. */
function sentLight(
  n: number[],
  v: number[],
  l: number[],
  roughness: number,
  g: number,
  transmission = 0.5,
) {
  const dot = (a: number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!
  const ggx = (a2: number, c: number) => a2 / (Math.PI * (1 - c * c + c * c * a2) ** 2)
  const half = (c: number, a: number) => Math.sqrt(c * (c - c * a * a) + a * a)
  const nl = dot(n, l),
    nv = Math.max(dot(n, v), 1e-4)
  const wrapped = clamp((0.5 - nl) / 2.25, 0, 1),
    against = clamp(-dot(v, l), 0, 1)
  let sent = wrapped * ggx(0.36, against) * transmission * g
  if (nl > 0) {
    const h0 = v.map((x, k) => x + l[k]!),
      hl = Math.hypot(...h0),
      h = h0.map((x) => x / hl)
    const a = roughness * roughness,
      a2 = a * a
    const visibility = 0.5 / (nl * half(nv, a) + nv * half(nl, a))
    const fresnel = 0.04 + 0.96 * (1 - dot(v, h)) ** 5
    sent += (g / Math.PI) * nl + ggx(a2, dot(n, h)) * visibility * fresnel * nl
  }
  return sent
}

/** The golden hour: a sun 10.9° over the ground ahead, the eye behind it
 *  looking down toward it `degrees` over the ground; the tip's green. */
const GOLDEN = (() => {
  const sun = (10.9 * Math.PI) / 180
  return { l: [0, Math.sin(sun), Math.cos(sun)], g: 0.35 }
})()
const eyeAt = (degrees: number) => {
  const e = (degrees * Math.PI) / 180
  return [0, Math.sin(e), -Math.cos(e)]
}
const UP = [0, 1, 0]
/** The way to the eye along the ground of `eyeAt`'s eye, behind the blades. */
const TOWARD = [0, 0, -1]

test('a blade laid flat under a low sun is matte: seen toward the sun, never far over a standing blade’s light', () => {
  const draw = drawOf(variety({}, {}))
  const rough = draw.roughness,
    laid = bladeRoughness(rough, 1)
  // The tip's green, the brightest a blade's colour reaches.
  const { l, g } = GOLDEN
  let mirror = 0
  for (const degrees of [5, 10, 15, 25, 40]) {
    const v = eyeAt(degrees)
    // Standing, the blade faces the eye, the sun behind it; laid, it faces the sky.
    const standing = sentLight([0, 0, -1], v, l, rough, g)
    const flat = sentLight(UP, v, l, laid, g)
    assert.ok(flat <= 1.3 * standing, `${degrees}°: laid ${flat} against standing ${standing}`)
    assert.ok(flat >= 0.5 * standing, `${degrees}°: laid, still lit, ${flat}`)
    // At the blades' own roughness the laid sheet mirrors the sun.
    mirror = Math.max(mirror, sentLight(UP, v, l, rough, g) / standing)
  }
  assert.ok(mirror > 4, `a sheet at the blades' roughness mirrors the sun: ${mirror}`)
})

test("a blade's roughness widens as it lies: its variety's upright, a laid mat's flat, the shader as its twin", () => {
  for (const r of [0.2, 0.7, 1]) {
    near(bladeRoughness(r, 0), r, 1e-12, `upright, ${r}`)
    assert.ok(bladeRoughness(r, 0.5) > r || r === 1, `half laid, rougher than ${r}`)
    assert.ok(bladeRoughness(r, 0.5) <= bladeRoughness(r, 1), `more as it lies, ${r}`)
    assert.ok(bladeRoughness(r, 1) <= 1, `1 at most, ${r}`)
  }
  for (const draw of [drawOf(variety({}, {})), drawOf(variety({}, { roughness: 0.3 }))]) {
    const run = runner(draw)
    for (const push of [
      [0, 0],
      [0.3, -0.2],
      [0.9, 0],
      [2, 2],
    ])
      close(
        [run.bladeRoughness(push)],
        [bladeRoughness(draw.roughness, Math.min(Math.hypot(push[0]!, push[1]!), 1))],
        1e-6,
        `roughness under ${push}`,
      )
  }
})

test("a far blade mixed toward the ground keeps its faces' spread: toward a low sun, a blade's light, not a mirror's", () => {
  const rough = drawOf(variety({}, {})).roughness
  const { l, g } = GOLDEN
  let most = 0,
    mostBefore = 0
  for (const degrees of [5, 10, 15, 25, 40]) {
    const v = eyeAt(degrees)
    // A near blade standing, facing the eye, the sun behind it: the brightest a standing blade is.
    const standing = sentLight([0, 0, -1], v, l, rough, g)
    // Far, its face any way the eye sees it, 80 % toward the ground.
    for (let yaw = -85; yaw <= 85; yaw += 5) {
      const y = (yaw * Math.PI) / 180,
        face = [Math.sin(y), 0, -Math.cos(y)]
      const lobe = bladeLobe(face, UP, TOWARD, BLADE_NORMAL_FAR, 0, rough)
      const n = lobe.slice(0, 3)
      most = Math.max(most, sentLight(n, v, l, lobe[3]!, g) / standing)
      // Before: the mixed normal at the blades' own roughness.
      mostBefore = Math.max(mostBefore, sentLight(n, v, l, rough, g) / standing)
    }
  }
  assert.ok(most <= 1.55, `far, at most ${most} times a standing blade's light`)
  assert.ok(mostBefore > 3.5, `at the blades' roughness, a mirror: ${mostBefore}`)
})

test("the ground cover's roughness is the far canopy's: under a low sun, a meadow's sheen, not a sheet's", () => {
  const rough = drawOf(variety({}, {})).roughness
  const canopy = bladeCanopyRoughness(rough)
  near(canopy, Math.min((rough ** 4 + BLADE_CANOPY_SLOPES) ** 0.25, 1), 1e-12, 'the canopy lobe')
  near(BLADE_CANOPY_SLOPES, 0.5, 1e-12, 'the far blades averaged: 2 (1 − 0.8) / 0.8')
  const { l, g } = GOLDEN
  let most = 0,
    mostBefore = 0
  for (const degrees of [5, 10, 15, 25, 40]) {
    const v = eyeAt(degrees)
    const standing = sentLight([0, 0, -1], v, l, rough, g)
    most = Math.max(most, sentLight(UP, v, l, canopy, g) / standing)
    mostBefore = Math.max(mostBefore, sentLight(UP, v, l, rough, g) / standing)
  }
  assert.ok(most <= 1.6, `the cover, at most ${most} times a standing blade's light`)
  assert.ok(mostBefore > 5, `at the blades' roughness, a mirror: ${mostBefore}`)
})

test("a blade's lobe: near, its face and roughness as they were; fading, the cover's; the shader as its twin", () => {
  for (const r of [0.2, 0.7, 1]) {
    const face = [0.6, 0, -0.8]
    const lobe = bladeLobe(face, UP, TOWARD, 0, 0, r)
    close(lobe, [...face, r], 1e-12, `near, ${r}`)
    near(bladeLobe(face, UP, TOWARD, 1, 1, r)[3]!, bladeCanopyRoughness(r), 1e-12, `faded, ${r}`)
    // The face and the ground at right angles: the spread most at an even mix.
    for (const blend of [0.2, 0.5, BLADE_NORMAL_FAR]) {
      const a = bladeLobe(face, UP, TOWARD, blend, 0, r)[3]!
      assert.ok((a > r || r === 1) && a <= 1, `rougher mixed, ${r} at ${blend}: ${a}`)
      assert.ok(
        a <= bladeLobe(face, UP, TOWARD, 0.5, 0, r)[3]!,
        `most at an even mix, ${r} at ${blend}`,
      )
    }
  }
  for (const draw of [drawOf(variety({}, {})), drawOf(variety({}, { roughness: 0.3 }))]) {
    const run = runner(draw)
    for (const [face, ground, toward, blend, fade, rough] of [
      [[0, 0, -1], UP, TOWARD, 0, 0, 0.3],
      [[1, 0, 0], UP, TOWARD, 0.8, 0, 0.7],
      [[0.6, 0, -0.8], [0.1, 0.99, 0], [0.6, 0, -0.8], 0.4, 0.3, 0.5],
      [[0, -1, 0], UP, [0, 0, 0], 0.5, 0, 0.7],
      [[0, 0, -1], UP, [0.8, 0, -0.6], 0, 1, 0.2],
      [[1, 0, 0], UP, TOWARD, 0.8, 0.6, 0.7],
    ] as [number[], number[], number[], number, number, number][])
      close(
        run.bladeLobe(face, ground, toward, blend, fade, rough),
        bladeLobe(face, ground, toward, blend, fade, rough),
        1e-5,
        `lobe of ${face} at ${blend}, ${fade}`,
      )
  }
})

test("a near blade's lobe is a number at any roughness, its unit face's length a hair over one, the shader as its twin", () => {
  // A unit face whose length rounds one bit over 1: `2 (1 − ℓ) / ℓ` a hair under 0, which a
  // roughness under ~0.022 in binary32 (0 in doubles) left under the square roots, a NaN.
  const face = [0.5706433530327609, 0.41717613410538124, -0.7073402553032148]
  assert.ok(length3(face[0]!, face[1]!, face[2]!) > 1, 'the face is a hair over one')
  for (const rough of [0, 0.01, 0.02]) {
    const lobe = bladeLobe(face, UP, TOWARD, 0, 0, rough)
    assert.ok(Number.isFinite(lobe[3]!), `the twin at ${rough}: ${lobe[3]}`)
    near(lobe[3]!, rough, 1e-12, `near, its own roughness ${rough}`)
  }
  // The shader as the GPU rounds it (`F32_SCOPE`), on a binary32 unit face a bit over one there.
  const run = shaderRun<{
    bladeLobe(f: number[], g: number[], t: number[], b: number, d: number, r: number): number[]
  }>(wgslModule(bladeLobeWgsl), ['bladeLobe'], F32_SCOPE)
  const single = [0.8644422292709351, 0.15024541318416595, 0.47975626587867737]
  for (const rough of [0, 0.01, 0.02]) {
    const shaded = run.bladeLobe(single, UP, TOWARD, 0, 0, rough)
    assert.ok(Number.isFinite(shaded[3]!), `the shader at ${rough}: ${shaded[3]}`)
    close(shaded, bladeLobe(single, UP, TOWARD, 0, 0, rough), 1e-6, `as its twin at ${rough}`)
  }
})

/** The mean light a patch of far blades sends the eye from the sun `l`, the eye `v` (unit, on the
 *  side of −z): blades of every yaw, their width turned square to the ray as a far blade's is
 *  (`bladeAcross` at the turn of a blade under a pixel wide, 0.8), their face the side the eye
 *  sees, 80 % toward the ground (`bladeLobe`), their colour `g`, their transmission the
 *  variety's. */
function farBladesLight(v: number[], l: number[], rough: number, g: number) {
  const steps = 720
  let sum = 0
  for (let k = 0; k < steps; k++) {
    const across = bladeAcross(
      ((k + 0.5) / steps) * 2 * Math.PI,
      [v[0]!, v[2]!].map((x) => x / Math.hypot(v[0]!, v[2]!)),
      0.8,
    )
    let face = [across[1]!, 0, -across[0]!]
    if (face[0]! * v[0]! + face[2]! * v[2]! < 0) face = face.map((x) => -x)
    const lobe = bladeLobe(face, UP, TOWARD, BLADE_NORMAL_FAR, 0, rough)
    sum += sentLight(lobe.slice(0, 3), v, l, lobe[3]!, g)
  }
  return sum / steps
}

test('the cover sends the light of the far blades it lays, under a sun of any height from any side; a level sheet did not', () => {
  const rough = drawOf(variety({}, {})).roughness
  const canopy = bladeCanopyRoughness(rough)
  const { g } = GOLDEN
  let worst = 0
  const old: Record<string, number> = {}
  for (const sun of [10.9, 20, 30, 45, 60, 80])
    for (const [side, yaw] of [
      ['ahead', 0],
      ['aside', 90],
      ['behind', 180],
    ] as const)
      // The eye 2 m over the meadow, 10 to 40 m off, and higher.
      for (const degrees of [3, 6, 10, 30]) {
        const s = (sun * Math.PI) / 180,
          y = (yaw * Math.PI) / 180
        const l = [Math.cos(s) * Math.sin(y), Math.sin(s), Math.cos(s) * Math.cos(y)]
        const v = eyeAt(degrees)
        const blades = farBladesLight(v, l, rough, g)
        // The cover where its canopy is whole: the canopy's normal, its roughness, a thin sheet.
        const n = canopyNormal(UP, v, 1)
        const cover = sentLight(n, v, l, canopy, g)
        worst = Math.max(worst, Math.abs(cover / blades - 1))
        // Within 2 % at the golden hour and a sun 60° high; 9 % at most, the sun 20° high ahead.
        const within = sun === 10.9 || sun === 60 ? 0.02 : 0.09
        assert.ok(
          Math.abs(cover / blades - 1) < within,
          `sun ${sun}° ${side}, eye ${degrees}°: the cover ${cover} against the blades ${blades}`,
        )
        // A blade faded whole is lit as the cover it joins.
        const faded = bladeLobe(
          [1, 0, 0],
          UP,
          [v[0]!, 0, v[2]!].map((x) => x / Math.hypot(v[0]!, v[2]!)),
          0,
          1,
          rough,
        )
        close(faded, [...n, canopy], 1e-12, `faded at ${degrees}°`)
        // Before: a level sheet of the canopy's roughness, no light through it.
        const level = sentLight(UP, v, l, canopy, g, 0)
        old[`${sun} ${side} ${degrees}`] = level / blades
      }
  assert.ok(worst < 0.09, `at most ${worst} off`)
  // The level sheet mirrored a low sun ahead at two and a half to four times the blades' light,
  // took half of it with that sun behind the eye; a sun 60° high, a fifth too much ahead.
  assert.ok(old['10.9 ahead 3']! > 4, `ahead: ${old['10.9 ahead 3']}`)
  assert.ok(old['10.9 ahead 30']! > 2.5, `ahead, higher: ${old['10.9 ahead 30']}`)
  assert.ok(old['10.9 behind 3']! < 0.55, `behind: ${old['10.9 behind 3']}`)
  assert.ok(old['60 ahead 3']! > 1.15, `a high sun ahead: ${old['60 ahead 3']}`)
})

test("the canopy's normal: the ground's leaned toward the eye by its share, the shader as its twin", () => {
  const run = shaderRun<{ canopyNormal(n: number[], v: number[], share: number): number[] }>(
    wgslModule(canopyNormalWgsl),
    ['canopyNormal'],
    {},
  )
  const v = eyeAt(10)
  close(canopyNormal(UP, v, 0), UP, 1e-12, 'no canopy, the ground')
  const whole = canopyNormal(UP, v, 1)
  const mean = [0, BLADE_NORMAL_FAR, -(1 - BLADE_NORMAL_FAR)]
  close(
    whole,
    mean.map((x) => x / Math.hypot(...mean)),
    1e-12,
    'the far blades’ mean',
  )
  // Straight down, no way to the eye along the ground: the ground's normal.
  close(canopyNormal(UP, [0, 1, 0], 1), UP, 1e-12, 'seen from above')
  for (const [n, eye, share] of [
    [UP, v, 0.5],
    [[0.1, 0.99, 0].map((x) => x / Math.hypot(0.1, 0.99)), eyeAt(3), 1],
    [UP, [0.6, 0.48, -0.64], 0.3],
    [UP, [0, 1, 0], 0.7],
  ] as [number[], number[], number][])
    close(run.canopyNormal(n, eye, share), canopyNormal(n, eye, share), 1e-6, `at ${share}`)
})
