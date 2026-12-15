// The levels the blades cast into and what they tell the shadow maps (`shadowLevels.ts`): every
// level up to the one holding the shadow's distance, none for a variety that casts none or past it;
// the wind moves the levels whose texels its sway spans, never past a third of the distance; still
// air moves none and stales nothing; the wind's motion never stales the static layer, a change of
// the blades does, once; a variety gone stales its pages once.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BLADE_SHADOW_NO_LEVEL,
  bladeShadowLast,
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
  assert.equal(bladeShadowLast(true, 30, 1), 11)
  assert.equal(bladeShadowLast(true, 30, 0.5), 10)
  assert.equal(bladeShadowLast(false, 30, 1), BLADE_SHADOW_NO_LEVEL)
  assert.equal(bladeShadowLast(true, 0, 1), BLADE_SHADOW_NO_LEVEL)
  assert.equal(bladeShadowLast(true, 30, 0), BLADE_SHADOW_NO_LEVEL)
  // A page of a level past the last takes no blade in either layer, a variety casting none takes
  // none anywhere.
  const last = bladeShadowLast(true, 30, 1)
  for (let level = last + 1; level < 23; level++)
    for (const slice of [0, 1])
      for (const uncached of [false, true])
        assert.equal(bladeShadowPose(slice, level, last, last, uncached), BLADE_SHADOW_NONE)
  for (let level = 0; level < 23; level++)
    assert.equal(
      bladeShadowPose(0, level, -1, bladeShadowLast(false, 30, 1), true),
      BLADE_SHADOW_NONE,
    )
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

const IMAGE = (eye: number[], key: number[]) => ({ eye, low: -2, high: 5, reach: 0.61, key })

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
    const half = bladeShadowWindBox(plan)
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
  assert.equal(changes.boxes[0]!.hi[0], 5 + 2 * shadowLevelRadius(8) + 0.61)
  assert.ok(changes.boxes[0]!.hi[0]! < 5 + bladeShadowReach(11, 0.61) / 4)
  changes.boxes.length = 0
  // The wind fell: the same levels, back to the static layer, once.
  followBladeShadows(follow, still, IMAGE([5, 1, 5], [7, 9]), changes)
  followBladeShadows(follow, still, IMAGE([5, 1, 5], [7, 9]), changes)
  assert.equal(changes.boxes.length, 1)
  assert.equal(changes.boxes[0]!.hi[0], 5 + 2 * shadowLevelRadius(8) + 0.61)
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
  forgetBladeShadows(follow, [1, 0, 1], -1, 3, changes)
  assert.equal(changes.boxes.length, 1)
  assert.equal(changes.boxes[0]!.moving, false)
  forgetBladeShadows(follow, [1, 0, 1], -1, 3, changes)
  assert.equal(changes.boxes.length, 1, 'nothing more')
  // Followed again, it is told whole.
  followBladeShadows(follow, { last: 10, windLevel: 8 }, IMAGE([0, 0, 0], [1]), changes)
  assert.equal(changes.boxes.length, 3)
})

test('following allocates nothing image after image', () => {
  // The corners told are kept, as the maps' list keeps what it reads: none made for the call.
  const told: ArrayLike<number>[] = []
  const follow = createBladeShadowFollow(4),
    changes = {
      worldChanged: (lo: ArrayLike<number>, hi: ArrayLike<number>) =>
        void ((told[0] = lo), (told[1] = hi)),
    },
    plan = { last: 11, windLevel: 10 },
    image = { eye: [0, 0, 0], low: 0, high: 1, reach: 0.6, key: [1, 2, 3, 4] }
  followBladeShadows(follow, plan, image, changes)
  const before = process.memoryUsage().heapUsed
  for (let k = 0; k < 100000; k++) {
    image.eye[0] = k * 0.01
    followBladeShadows(follow, plan, image, changes)
  }
  const grown = process.memoryUsage().heapUsed - before
  assert.ok(grown < 2e6, `${grown} bytes`)
  assert.equal(told[0], follow.lo)
})
