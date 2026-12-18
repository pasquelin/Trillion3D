// What the blades tell the shadow maps (`shadowLevels.ts`): still air moves none and stales nothing; the
// wind's motion never stales the static layer, a change of the blades does, once; a variety gone
// stales its pages once; a still pose under the wind; a terrain moved.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BLADE_SHADOW_NO_LEVEL,
  bladeShadowStillWind,
  bladeShadowReach,
  bladeShadowWindBox,
  createBladeShadowFollow,
  followBladeShadows,
  forgetBladeShadows,
  shadowLevelRadius,
} from './shadowLevels.ts'
import { changesList, IMAGE } from './shadowLevels.fixture.ts'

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
