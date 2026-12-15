// The levels the blades cast into and what they tell the shadow maps (`shadowLevels.ts`): every
// level up to the one holding the shadow's distance, none for a variety that casts none or past it;
// the wind moves the levels whose texels its sway spans, never past a third of the distance; still
// air moves none and stales nothing; the wind's motion never stales the static layer, a change of
// the blades does, once; a variety gone stales its pages once.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BLADE_SHADOW_NO_LEVEL,
  bladeShadowBiasOf,
  bladeShadowLast,
  bladeShadowLevels,
  bladeShadowLightBox,
  bladeShadowStillWind,
  bladeShadowReach,
  bladeShadowWindBox,
  bladeShadowWindLevel,
  bladeSway,
  createBladeShadowFollow,
  followBladeShadows,
  forgetBladeShadows,
  shadowLevelOf,
  shadowLevelRadius,
  shadowLevelTexel,
} from './shadowLevels.ts'
import { bladeShadowPose } from './shadow.ts'
import { BLADE_SHADOW_NONE } from './shadowWgsl.ts'

/** A list of the changes told: each box and whether it holds the moving casters alone. */
function changesList() {
  const boxes: { lo: number[]; hi: number[]; moving: boolean }[] = []
  return {
    boxes,
    worldChanged(lo: ArrayLike<number>, hi: ArrayLike<number>, moving = false) {
      boxes.push({ lo: Array.from(lo), hi: Array.from(hi), moving })
    },
  }
}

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

/** A sun overhead whose clipmaps are centred on `origin`. */
const overhead = (origin: number[]) => ({
  originWorld: origin,
  lightDirection: [0, -1, 0],
  levelBias: 0,
})
const EVERYWHERE = [-1e6, -1e6, 1e6, 1e6]
const IMAGE = (origin: number[], key: number[]) => ({
  suns: [overhead(origin)],
  sunCount: 1,
  low: -2,
  high: 5,
  extent: EVERYWHERE,
  reach: 0.61,
  key,
})

test("the wind's motion never stales the static layer: the dynamic layer about the eye alone, every image", () => {
  const follow = createBladeShadowFollow(3),
    changes = changesList()
  const plan = { last: 11, windLevel: 10 }
  followBladeShadows(follow, plan, IMAGE([0, 2, 0], [1, 2, 3]), changes)
  // The first image: the static layer over the levels' reach, once, and the wind's box.
  assert.deepEqual(
    changes.boxes.map((b) => b.moving),
    [false, true],
  )
  assert.equal(changes.boxes[0]!.hi[0], bladeShadowReach(11, 0.61))
  changes.boxes.length = 0
  // The wind blowing image after image, the eye walking: the moving casters' layer alone.
  for (let image = 1; image < 30; image++) {
    followBladeShadows(follow, plan, IMAGE([image * 0.3, 2, 0], [1, 2, 3]), changes)
    assert.equal(changes.boxes.length, 1)
    assert.equal(changes.boxes[0]!.moving, true)
    const half = bladeShadowWindBox(plan) + 0.61
    assert.ok(Math.abs(changes.boxes[0]!.hi[0]! - image * 0.3 - half) < 1e-9)
    assert.ok(half < shadowLevelRadius(10), 'within the moving levels')
    changes.boxes.length = 0
  }
})

test('still air stales nothing image after image; a change of the blades stales the static layer once', () => {
  const follow = createBladeShadowFollow(2),
    changes = changesList()
  const still = { last: 11, windLevel: BLADE_SHADOW_NO_LEVEL }
  followBladeShadows(follow, still, IMAGE([5, 1, 5], [7, 8]), changes)
  assert.equal(changes.boxes.length, 1)
  changes.boxes.length = 0
  for (let image = 0; image < 20; image++)
    followBladeShadows(follow, still, IMAGE([5 + image, 1, 5], [7, 8]), changes)
  assert.equal(changes.boxes.length, 0, 'a still meadow costs nothing')
  // The density changed (a word of the key): the static layer, once.
  followBladeShadows(follow, still, IMAGE([5, 1, 5], [7, 9]), changes)
  followBladeShadows(follow, still, IMAGE([5, 1, 5], [7, 9]), changes)
  assert.deepEqual(
    changes.boxes.map((b) => b.moving),
    [false],
  )
  changes.boxes.length = 0
  // The wind rose: the levels it moves changed, the static layer drawn again once — without the
  // blades it now moves —, then the dynamic layer alone.
  const windy = { last: 11, windLevel: 9 }
  followBladeShadows(follow, windy, IMAGE([5, 1, 5], [7, 9]), changes)
  followBladeShadows(follow, windy, IMAGE([5, 1, 5], [7, 9]), changes)
  assert.deepEqual(
    changes.boxes.map((b) => b.moving),
    [false, true, true],
  )
  // Over the levels the wind moves alone, never every page the blades lie in.
  assert.equal(changes.boxes[0]!.hi[0], 5 + bladeShadowReach(8, 0.61))
  assert.ok(changes.boxes[0]!.hi[0]! < 5 + bladeShadowReach(11, 0.61) / 4)
  changes.boxes.length = 0
  // The wind fell: the same levels, back to the static layer, once.
  followBladeShadows(follow, still, IMAGE([5, 1, 5], [7, 9]), changes)
  followBladeShadows(follow, still, IMAGE([5, 1, 5], [7, 9]), changes)
  assert.equal(changes.boxes.length, 1)
  assert.equal(changes.boxes[0]!.hi[0], 5 + bladeShadowReach(8, 0.61))
  changes.boxes.length = 0
  // The cast turned off: the static layer once over the reach the shadows had, then nothing.
  const none = { last: BLADE_SHADOW_NO_LEVEL, windLevel: BLADE_SHADOW_NO_LEVEL }
  followBladeShadows(follow, none, IMAGE([5, 1, 5], [7, 9]), changes)
  followBladeShadows(follow, none, IMAGE([5, 1, 5], [7, 9]), changes)
  assert.equal(changes.boxes.length, 1)
  assert.equal(changes.boxes[0]!.hi[0], 5 + bladeShadowReach(11, 0.61))
})

test('a variety gone stales the static layer of its pages once, then holds nothing', () => {
  const follow = createBladeShadowFollow(1),
    changes = changesList()
  followBladeShadows(follow, { last: 10, windLevel: 8 }, IMAGE([0, 0, 0], [1]), changes)
  changes.boxes.length = 0
  forgetBladeShadows(follow, IMAGE([1, 0, 1], [1]), changes)
  assert.equal(changes.boxes.length, 1)
  assert.equal(changes.boxes[0]!.moving, false)
  forgetBladeShadows(follow, IMAGE([1, 0, 1], [1]), changes)
  assert.equal(changes.boxes.length, 1, 'nothing more')
  // Followed again, it is told whole.
  followBladeShadows(follow, { last: 10, windLevel: 8 }, IMAGE([0, 0, 0], [1]), changes)
  assert.equal(changes.boxes.length, 3)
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

test("the boxes are told about each sun's clipmaps' origin, an orthographic view's target, not the eye", () => {
  const follow = createBladeShadowFollow(1),
    changes = changesList()
  // The view looks at (100, 0, 100) from far: its clipmaps are centred there.
  followBladeShadows(follow, { last: 10, windLevel: 8 }, IMAGE([100, 0, 100], [1]), changes)
  for (const box of changes.boxes) {
    assert.ok(box.lo[0]! < 100 && box.hi[0]! > 100 && box.lo[2]! < 100 && box.hi[2]! > 100)
    assert.ok(box.lo[0]! > 0, 'not about the eye at the origin')
  }
  // No sun planned: no page holds a blade, nothing told.
  changes.boxes.length = 0
  followBladeShadows(
    follow,
    { last: 10, windLevel: 8 },
    { ...IMAGE([0, 0, 0], [2]), sunCount: 0 },
    changes,
  )
  assert.equal(changes.boxes.length, 0)
})

test('the still pose leans under the wind held to its steps: a wind turned a little draws nothing again', () => {
  const out = new Float64Array(2)
  const a = bladeShadowStillWind(out, { speed: 6.1, direction: 90.5 })
  assert.ok(Math.abs(out[0]!) < 1e-9 && Math.abs(out[1]! - 6) < 1e-9)
  assert.equal(bladeShadowStillWind(out, { speed: 6.2, direction: 91 }), a)
  assert.notEqual(bladeShadowStillWind(out, { speed: 7, direction: 90 }), a)
  assert.notEqual(bladeShadowStillWind(out, { speed: 6, direction: 100 }), a)
  assert.equal(
    bladeShadowStillWind(out, { speed: 6, direction: 360 }),
    bladeShadowStillWind(out, { speed: 6, direction: 0 }),
  )
  assert.equal(bladeShadowStillWind(out, { speed: 0, direction: 45 }), 0)
  assert.deepEqual(Array.from(out), [0, 0])
})

test('a terrain moved draws again the pages over the ground it left as over the one it came to', () => {
  const follow = createBladeShadowFollow(1),
    changes = changesList()
  const at = (extent: number[], key: number) => ({ ...IMAGE([50, 0, 50], [key]), extent })
  followBladeShadows(follow, { last: 10, windLevel: -1 }, at([0, 0, 10, 10], 1), changes)
  changes.boxes.length = 0
  // Moved 90 m along x and z: its key moved, the two places apart, each its own box.
  followBladeShadows(follow, { last: 10, windLevel: -1 }, at([90, 90, 100, 100], 2), changes)
  assert.equal(changes.boxes.length, 2)
  const [left, come] = changes.boxes
  assert.ok(left!.lo[0]! <= 0 && left!.hi[0]! < 50, `the ground left: ${left!.lo}, ${left!.hi}`)
  assert.ok(come!.lo[0]! > 50 && come!.hi[0]! >= 100, `the ground come: ${come!.lo}, ${come!.hi}`)
  changes.boxes.length = 0
  // Moved 5 m: the two places meet, one box over both.
  followBladeShadows(follow, { last: 10, windLevel: -1 }, at([95, 95, 105, 105], 3), changes)
  assert.equal(changes.boxes.length, 1)
  assert.ok(changes.boxes[0]!.lo[0]! <= 90 && changes.boxes[0]!.hi[0]! >= 105)
})
