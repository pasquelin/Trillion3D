// The levels the blades cast into (`shadowLevels.ts`): every level up to the one holding the shadow's
// distance, none for a variety that casts none or past it; the wind moves the levels whose texels its
// sway spans, never past a third of the distance; the levels a map reads under its resolution bias;
// a low sun's cylinder; the boxes told about each sun's clipmaps' origin.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BLADE_SHADOW_NO_LEVEL,
  bladeShadowBiasOf,
  bladeShadowLast,
  bladeShadowLevels,
  bladeShadowLightBox,
  bladeShadowWindLevel,
  bladeSway,
  shadowLevelOf,
  shadowLevelRadius,
  shadowLevelTexel,
} from './shadowLevels.ts'
import { bladeShadowPose } from './shadow.ts'
import { BLADE_SHADOW_NONE } from './shadowWgsl.ts'
import { overhead, EVERYWHERE } from './shadowLevels.fixture.ts'

test("a level's radius and texel: 2^(l+1) cm, four radii over its texels; a distance's level", () => {
  assert.equal(shadowLevelRadius(10), 20.48)
  assert.equal(shadowLevelTexel(11), (4 * 40.96) / 16384)
  assert.equal(shadowLevelOf(30), 11)
  assert.equal(shadowLevelOf(10), 9)
  assert.equal(shadowLevelOf(0), BLADE_SHADOW_NO_LEVEL)
  // A pixel at a level's distance reads that level: its ring between half its radius and it.
  for (let l = 3; l < 16; l++) assert.equal(shadowLevelOf(shadowLevelRadius(l) * 0.75), l)
})

test('the blades cast up to the level holding their distance; none cast none, none past it', () => {
  assert.equal(bladeShadowLast(true, 30), 11)
  assert.equal(bladeShadowLast(true, 15), 10)
  assert.equal(bladeShadowLast(false, 30), BLADE_SHADOW_NO_LEVEL)
  assert.equal(bladeShadowLast(true, 0), BLADE_SHADOW_NO_LEVEL)
  // A page of a level past the last takes no blade in either layer, a variety casting none takes
  // none anywhere.
  const last = bladeShadowLast(true, 30)
  for (let level = last + 1; level < 23; level++)
    for (const slice of [0, 1])
      for (const uncached of [false, true])
        assert.equal(bladeShadowPose(slice, level, last, last, uncached), BLADE_SHADOW_NONE)
  for (let level = 0; level < 23; level++)
    assert.equal(bladeShadowPose(0, level, -1, bladeShadowLast(false, 30), true), BLADE_SHADOW_NONE)
})

test('the wind moves the levels its sway spans, past the bias, never past a third of the distance', () => {
  assert.equal(bladeSway({ speed: 0, gustStrength: 1 }, 0.6, 0.5), 0)
  const calm = bladeSway({ speed: 1, gustStrength: 0.2 }, 0.6, 0.5),
    gale = bladeSway({ speed: 15, gustStrength: 1 }, 0.6, 0.5)
  assert.ok(calm > 0 && gale > calm, `${calm} ${gale}`)
  assert.ok(
    bladeSway({ speed: 4, gustStrength: 0.5 }, 0.6, 1) <
      bladeSway({ speed: 4, gustStrength: 0.5 }, 0.6, 0),
  )
  // Still air and no push: nothing moves.
  assert.equal(bladeShadowWindLevel(11, 0, false, 30, 3), BLADE_SHADOW_NO_LEVEL)
  // A sway of a centimetre: the first level whose texel spans it is 11, three finer the first still.
  assert.equal(shadowLevelTexel(11), 0.01)
  assert.equal(bladeShadowWindLevel(11, 0.01, false, 30, 3), 8)
  // A breeze of 4 m/s sways a tall blade about 11 cm: held to the third of the distance.
  const breeze = bladeSway({ speed: 4, gustStrength: 0.5 }, 0.6, 0.5)
  assert.ok(breeze > 0.08 && breeze < 0.15, `${breeze}`)
  assert.equal(bladeShadowWindLevel(11, breeze, false, 30, 3), 10)
  // A larger bias leaves more levels still.
  assert.ok(
    bladeShadowWindLevel(11, 0.01, false, 30, 5) < bladeShadowWindLevel(11, 0.01, false, 30, 3),
  )
  // A gale moves out to a third of the distance at most: 10 m, level 9 and finer.
  assert.equal(bladeShadowWindLevel(11, gale, false, 30, 0), 10)
  // A push moves out to it whatever the wind.
  assert.equal(bladeShadowWindLevel(11, 0, true, 30, 3), 10)
  // None casting, none moving.
  assert.equal(bladeShadowWindLevel(-1, gale, true, 30, 3), BLADE_SHADOW_NO_LEVEL)
})

test('the levels a map takes the blades in are read under its resolution bias, as the maps sample', () => {
  // At 1080p the screen's bias is about 2.1: 30 m reads level 13, not 11.
  assert.equal(shadowLevelOf(30, 2.1), 13)
  assert.equal(bladeShadowLast(true, 30, 2.1), 13)
  // Every receiver between the distance and twice it reads a level the blades cast into, under any
  // bias the maps may carry, and the processor's bound holds the map's own.
  for (const bias of [0, 0.5, 1.3, 2.1, 3.7]) {
    const bound = bladeShadowBiasOf([{ ...overhead([0, 0, 0]), levelBias: bias }], 1)
    const cpuLast = bladeShadowLast(true, 30, bound)
    const [last, wind] = bladeShadowLevels(30, bias, 99, cpuLast)
    assert.ok(cpuLast >= shadowLevelOf(30, bias))
    for (let d = 1; d < 30; d += 0.5) assert.ok(shadowLevelOf(d, bias) <= last, `${d} m at ${bias}`)
    assert.ok(shadowLevelOf(60, bias) > last, 'none past twice the distance')
    // The wind moves out to a third of the distance under the map's own bias.
    for (let d = 1; d < 10; d += 0.5) assert.ok(shadowLevelOf(d, bias) < wind, `${d} m`)
  }
  assert.equal(bladeShadowBiasOf([], 0), 0)
})

test("a low sun's cylinder holds every ground point its clipmaps' windows see, held to the terrain", () => {
  const out = new Float64Array(6)
  // A sun 10 degrees over the ground travelling along +x, its clipmaps about (3, 1, 4).
  const e = (10 * Math.PI) / 180
  const sun = {
    originWorld: [3, 1, 4],
    lightDirection: [Math.cos(e), -Math.sin(e), 0],
    levelBias: 0,
  }
  const radius = 6
  assert.ok(bladeShadowLightBox(out, sun, radius, -2, 5, EVERYWHERE))
  // Every ground point within the radius of the light's line through the origin lies in the box.
  const d = sun.lightDirection
  let held = 0
  for (let x = -200; x <= 200; x += 1.5)
    for (let z = -20; z <= 20; z += 0.75)
      for (const y of [-2, 0, 2.5, 5]) {
        const p = [x - 3, y - 1, z - 4]
        const t = p[0]! * d[0]! + p[1]! * d[1]! + p[2]! * d[2]!
        const off = Math.hypot(p[0]! - t * d[0]!, p[1]! - t * d[1]!, p[2]! - t * d[2]!)
        if (off > radius) continue
        held++
        assert.ok(x >= out[0]! && x <= out[3]! && z >= out[2]! && z <= out[5]!, `${x} ${z}`)
      }
  assert.ok(held > 100)
  // Stretched along the sun's way, far past the box about the origin alone.
  assert.ok(out[3]! - out[0]! > 4 * 2 * radius, `${out[0]} ${out[3]}`)
  // Held to the terrain, and none where it lies outside.
  bladeShadowLightBox(out, sun, radius, -2, 5, [0, 0, 10, 10])
  assert.ok(out[0]! >= 0 && out[3]! <= 10 && out[2]! >= 0 && out[5]! <= 10)
  assert.equal(bladeShadowLightBox(out, sun, radius, -2, 5, [500, 500, 600, 600]), false)
})
