// The light a blade sends the eye under a low sun (`bladeRoughness`, `bladeLobe`, `bladeCanopyRoughness`):
// a blade laid flat is matte, its roughness widening as it lies; a far blade mixed toward the ground
// keeps its faces' spread, and the cover sends the light of the far blades it lays, never a mirror's.
// The shader run on the processor answers as its twin.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BLADE_CANOPY_SLOPES, BLADE_NORMAL_FAR, bladeLobeWgsl } from './bladeWgsl.ts'
import { bladeAcross, bladeCanopyRoughness, bladeLobe, bladeRoughness } from './blade.ts'
import { close, drawOf, runner, variety } from './bladeWgsl.fixture.ts'
import { canopyNormal } from '../../../../materials/surface/canopy.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { F32_SCOPE } from '../../../../materials/texture/shaderRunF32.fixture.ts'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { clamp } from '../../../../../../math/src/scalar/reals.ts'
import { length3 } from '../../../../../../math/src/vector/vector.ts'
import { near, eyeAt, UP } from './bladeOcclusion.fixture.ts'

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
