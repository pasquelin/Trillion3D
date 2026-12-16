// The pushers a frame gathers (`pusherList.ts`) and the page's own (`pushersApi.ts`): refusals by
// name, a node's velocity from where it stood over the world's seconds, a destroyed node let go,
// the character in hand where no physics runs, the physics' list after the page's, and the part of
// a sphere that meets the blades.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import { createRestingBody } from '../../../../camera/controls/restingBody.ts'
import {
  createPusherList,
  footprintRadius,
  gatherPushers,
  pushersMovedSince,
  type PusherSources,
} from './pusherList.ts'
import { createMeadowPushers, MAX_PUSHER_RADIUS, MAX_PUSHER_SPEED } from './pushersApi.ts'
import { MAX_PUSHERS } from './pushWgsl.ts'

const sources = (more: Partial<PusherSources> = {}): PusherSources => ({
  pages: [],
  bodiesNear: null,
  character: null,
  groundAt: null,
  groundTop: Infinity,
  reachUp: 0.6,
  ...more,
})
const row = (list: ReturnType<typeof createPusherList>, k: number) =>
  Array.from(list.floats.subarray(k * 6, k * 6 + 6))

test('a pusher is refused by name: a radius not above 0, past the most, or no number; a node destroyed', () => {
  const pushers = createMeadowPushers(),
    node = new Group()
  for (const radius of [0, -1, NaN, Infinity, MAX_PUSHER_RADIUS + 0.01, '1'])
    assert.throws(
      () => pushers.add(node, { radius } as never),
      { code: 'INVALID_GRASS' },
      `${radius}`,
    )
  assert.throws(() => pushers.add(node, undefined as never), { code: 'INVALID_GRASS' })
  assert.throws(() => pushers.add({} as never, { radius: 1 }), { code: 'INVALID_GRASS' })
  const gone = new Group()
  gone.destroy()
  assert.throws(() => pushers.add(gone, { radius: 1 }), { code: 'INVALID_GRASS' })
  assert.equal(pushers.count, 0)
  pushers.add(node, { radius: MAX_PUSHER_RADIUS })
  pushers.add(node, { radius: 0.5 })
  assert.equal(pushers.count, 1, 'a node added again takes its new radius')
  assert.equal(pushers.remove(node), true)
  assert.equal(pushers.remove(node), false)
})

test("a page's node pushes at its velocity over the world's seconds, none paused, let go destroyed", () => {
  const pushers = createMeadowPushers(),
    node = new Group(),
    list = createPusherList()
  pushers.add(node, { radius: 0.5 })
  node.position.set(1, 0.2, 2)
  const at = sources({ pages: [pushers] })
  assert.equal(gatherPushers(list, [0, 0, 0], 1, { seconds: 0.1 }, at), 1)
  assert.deepEqual(row(list, 0).slice(3), [0.5, 0, 0], 'no velocity at its first frame')
  node.position.set(1.3, 0.2, 1.9)
  gatherPushers(list, [0, 0, 0], 2, { seconds: 0.1 }, at)
  const [x, , z, , vx, vz] = row(list, 0)
  assert.ok(Math.abs(x - 1.3) < 1e-6 && Math.abs(z - 1.9) < 1e-6)
  assert.ok(Math.abs(vx - 3) < 1e-4 && Math.abs(vz + 1) < 1e-4, `${vx}, ${vz}`)
  node.position.set(2, 0.2, 2)
  gatherPushers(list, [0, 0, 0], 3, { seconds: 0 }, at)
  assert.deepEqual(row(list, 0).slice(4), [0, 0], 'paused: no velocity')
  // Far past the field: not listed, but followed.
  node.position.set(100, 0, 0)
  assert.equal(gatherPushers(list, [0, 0, 0], 4, { seconds: 0.1 }, at), 0)
  node.destroy()
  assert.equal(gatherPushers(list, [0, 0, 0], 5, { seconds: 0.1 }, at), 0)
  assert.equal(pushers.count, 0, 'a destroyed node let go')
})

test("the character in hand with no physics pushes where it stands: its capsule's lower sphere", () => {
  // `kind = 'character'` with the world's physics off: the resting body, standing where it was put.
  const body = createRestingBody()
  body.place(3, 1, -2)
  const character = { feet: body.feet, velocity: body.velocity, settings: { capsuleRadius: 0.34 } }
  const list = createPusherList()
  assert.equal(gatherPushers(list, [0, 0, 0], 1, { seconds: 1 / 60 }, sources({ character })), 1)
  const [x, y, z, r, vx, vz] = row(list, 0)
  assert.deepEqual([x, z, vx, vz], [3, -2, 0, 0])
  assert.ok(Math.abs(y - 1.34) < 1e-6 && Math.abs(r - 0.34) < 1e-6)
  // With the physics running, its own list holds the character (`bodiesNear`): not twice.
  const bodiesNear = (_eye: ArrayLike<number>, _r: number, _out: Float32Array, at: number) => at
  assert.equal(
    gatherPushers(list, [0, 0, 0], 1, { seconds: 1 / 60 }, sources({ character, bodiesNear })),
    0,
  )
})

test("the page's pushers first, then the physics', MAX_PUSHERS at most", () => {
  const pushers = createMeadowPushers(),
    node = new Group()
  node.position.set(-1, 0, 0)
  pushers.add(node, { radius: 0.7 })
  const bodiesNear = (_eye: ArrayLike<number>, _r: number, out: Float32Array, at: number) => {
    const n = out.length / 6
    for (let k = at; k < n; k++) out.set([k - at, 0, 1, 0.3, 2, 0], k * 6)
    return n
  }
  const list = createPusherList()
  assert.equal(
    gatherPushers(list, [0, 0, 0], 1, { seconds: 0.1 }, sources({ pages: [pushers], bodiesNear })),
    MAX_PUSHERS,
  )
  assert.deepEqual(row(list, 0).slice(0, 4), [-1, 0, 0, 0.7].map(Math.fround))
  assert.deepEqual(row(list, 1), [0, 0, 1, 0.3, 2, 0].map(Math.fround))
})

test('a sphere meets the blades by its widest section within their layer, none above nor below', () => {
  assert.equal(footprintRadius(0.5, 0.3, 0.6), 0.5, 'its centre within the blades')
  assert.equal(footprintRadius(0.5, 0, 0.6), 0.5)
  assert.ok(Math.abs(footprintRadius(0.5, 0.9, 0.6) - 0.4) < 1e-12, 'above: 0.3 m over the tips')
  assert.ok(Math.abs(footprintRadius(0.5, -0.3, 0.6) - 0.4) < 1e-12, 'sunk 0.3 m')
  assert.equal(footprintRadius(0.5, 1.2, 0.6), 0, 'past the tips')
  // A ball flying over the meadow pushes nothing; one rolling in it does.
  const bodiesNear = (_eye: ArrayLike<number>, _r: number, out: Float32Array, at: number) => {
    out.set([1, 10, 1, 0.5, 3, 0, 2, 0.4, 2, 0.5, 3, 0], at * 6)
    return at + 2
  }
  const list = createPusherList()
  assert.equal(
    gatherPushers(list, [0, 0, 0], 1, { seconds: 0.1 }, sources({ bodiesNear, groundAt: () => 0 })),
    1,
  )
  assert.equal(row(list, 0)[0], 2)
})

test('a ball wider than the most a pusher reaches, sitting on the ground, meets the blades by its section', () => {
  // 10 m round, its centre 10 m over the ground: cut by the blades' layer, not by the most first.
  const bodiesNear = (_eye: ArrayLike<number>, _r: number, out: Float32Array, at: number) => {
    out.set([0, 10, 0, 10, 0, 0], at * 6)
    return at + 1
  }
  const list = createPusherList()
  assert.equal(
    gatherPushers(list, [0, 0, 0], 1, { seconds: 0.1 }, sources({ bodiesNear, groundAt: () => 0 })),
    1,
  )
  const section = Math.sqrt(10 * 10 - (10 - 0.6) ** 2)
  assert.ok(Math.abs(row(list, 0)[3] - section) < 1e-5, `${row(list, 0)[3]}: about ${section}`)
  // Without the ground, the whole sphere, held to the most.
  gatherPushers(list, [0, 0, 0], 2, { seconds: 0.1 }, sources({ bodiesNear }))
  assert.equal(row(list, 0)[3], MAX_PUSHER_RADIUS)
})

test("every view of a frame reads a page's node at the frame's velocity, not zero for the second", () => {
  const pushers = createMeadowPushers(),
    node = new Group(),
    views = [createPusherList(), createPusherList()]
  pushers.add(node, { radius: 0.5 })
  const at = sources({ pages: [pushers] })
  for (const list of views) gatherPushers(list, [0, 0, 0], 1, { seconds: 0.1 }, at)
  node.position.set(0.3, 0, -0.1)
  for (const list of views) gatherPushers(list, [1, 0, 0], 2, { seconds: 0.1 }, at)
  for (const list of views) {
    const [, , , , vx, vz] = row(list, 0)
    assert.ok(Math.abs(vx - 3) < 1e-4 && Math.abs(vz + 1) < 1e-4, `${vx}, ${vz}`)
  }
})

test('a node read again after frames that did not read it, or that jumped past the fastest, starts still', () => {
  const pushers = createMeadowPushers(),
    node = new Group(),
    list = createPusherList()
  pushers.add(node, { radius: 0.5 })
  const at = sources({ pages: [pushers] })
  gatherPushers(list, [0, 0, 0], 1, { seconds: 0.1 }, at)
  // Frames 2 to 9 drew no meadow: where it stood at frame 1 is no frame before.
  node.position.set(2, 0, 0)
  gatherPushers(list, [0, 0, 0], 10, { seconds: 0.1 }, at)
  assert.deepEqual(row(list, 0).slice(4), [0, 0], 'not read the frame before: still')
  node.position.set(2.5, 0, 0)
  gatherPushers(list, [0, 0, 0], 11, { seconds: 0.1 }, at)
  assert.ok(Math.abs(row(list, 0)[4] - 5) < 1e-4, 'read in a row: its velocity')
  // Placed 30 m away in a sixtieth: 1800 m/s, a teleport, no band of blades laid.
  node.position.set(32.5, 0, 0)
  gatherPushers(list, [30, 0, 0], 12, { seconds: 1 / 60 }, at)
  assert.deepEqual(row(list, 0).slice(4), [0, 0], `past ${MAX_PUSHER_SPEED} m/s: still`)
})

test('adding a pusher lets go of the destroyed ones, no frame written between', () => {
  const pushers = createMeadowPushers(),
    gone = new Group()
  pushers.add(gone, { radius: 0.5 })
  gone.destroy()
  pushers.add(new Group(), { radius: 0.5 })
  assert.equal(pushers.count, 1)
})

test('a body wider than the widest pusher bends the blades over that width at most', () => {
  const bodiesNear = (_eye: ArrayLike<number>, _r: number, out: Float32Array, at: number) => {
    out.set([1, 0, 1, 14, 0, 0], at * 6)
    return at + 1
  }
  const list = createPusherList()
  assert.equal(gatherPushers(list, [0, 0, 0], 1, { seconds: 0.1 }, sources({ bodiesNear })), 1)
  assert.equal(row(list, 0)[3], MAX_PUSHER_RADIUS)
  gatherPushers(list, [0, 0, 0], 2, { seconds: 0.1 }, sources({ bodiesNear, groundAt: () => 0 }))
  assert.equal(row(list, 0)[3], MAX_PUSHER_RADIUS)
})

test('64 birds over the meadow take no place: the character on the ground pushes', () => {
  const pushers = createMeadowPushers()
  for (let k = 0; k < MAX_PUSHERS; k++) {
    const bird = new Group()
    bird.position.set((k % 8) - 4, 5, (k >> 3) - 4)
    pushers.add(bird, { radius: 0.5 })
  }
  const character = { feet: [1, 0, 1], velocity: [2, 0, 0], settings: { capsuleRadius: 0.3 } }
  // Ground bodies the physics lists after them: a ball high over the meadow, then the character.
  const bodiesNear = (_eye: ArrayLike<number>, _r: number, out: Float32Array, at: number) => {
    if ((at + 2) * 6 > out.length) return at
    out.set([0, 8, 0, 0.5, 0, 0, 1, 0.3, 1, 0.3, 2, 0], at * 6)
    return at + 2
  }
  const list = createPusherList()
  const ground = { pages: [pushers], groundAt: () => 0 }
  for (const more of [{ character }, { bodiesNear }]) {
    for (let frame = 1; frame < 4; frame++) {
      const n = gatherPushers(
        list,
        [0, 0, 0],
        frame,
        { seconds: 0.1 },
        sources({ ...ground, ...more }),
      )
      assert.equal(n, 1, 'the character alone')
      assert.deepEqual(row(list, 0), [1, 0.3, 1, 0.3, 2, 0].map(Math.fround))
    }
    assert.equal(pushersMovedSince(list, 1, [0, 0, 0], sources({ ...ground, ...more })), false)
  }
})

// A row whose sphere's bottom stands over the blades' tips on the highest ground is left out without
// asking the ground under it (`PusherSources.groundTop`): a crowd in the air costs no ground read.
// The rows kept are the very rows the ground under each keeps.
test('a body over the tallest blades on the highest ground is left out, the ground under it not read', () => {
  // Rows `x, y, z, radius, vx, vz`: high over the ground, its bottom just over the tips, then low.
  const rows = [
    [1, 9, 1, 0.5, 0, 0],
    [2, 2, 2, 0.5, 0, 0],
    [3, 0.4, 3, 0.5, 1, 0],
  ]
  const bodiesNear = (_eye: ArrayLike<number>, _r: number, out: Float32Array, at: number) => {
    for (const row of rows) out.set(row, 6 * at++)
    return at
  }
  let read = 0
  const groundAt = (x: number) => {
    read++
    return x === 3 ? 0.2 : 1
  }
  const all = createPusherList(),
    bounded = createPusherList()
  const n = gatherPushers(
    all,
    [0, 0, 0],
    1,
    { seconds: 0 },
    sources({ bodiesNear, groundAt, reachUp: 0.5 }),
  )
  assert.equal(read, 3, 'every row read with no bound')
  read = 0
  const m = gatherPushers(
    bounded,
    [0, 0, 0],
    1,
    { seconds: 0 },
    sources({ bodiesNear, groundAt, reachUp: 0.5, groundTop: 1 }),
  )
  assert.equal(read, 1, 'the low body alone asks the ground under it')
  assert.equal(m, n)
  assert.equal(n, 1)
  assert.deepEqual(Array.from(bounded.floats), Array.from(all.floats))
})
