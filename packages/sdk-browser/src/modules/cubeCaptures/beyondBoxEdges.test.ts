// The read of a box capture that saw through an opening (`cubeCapturesAt`, `compositeWgsl.ts`) at its edges: the example's two rooms,
// whose boxes overlap under the arch; a wall on the box's face seen at a grazing angle; the sky and a far hill through a window; a second
// capture looking again for the next one in its own reach.
import test from 'node:test'
import assert from 'node:assert/strict'
import { box, near, far, unit, close, fadeAt, read, type Vec } from './beyondBox.fixture.ts'
import { minOf } from '../../../../math/src/sequence/lists.ts'
import { resolveCubeCapture } from '../../../../sdk-core/src/scene/cubeCapture/contracts.ts'

test('the example’s two rooms, whose boxes overlap under the arch: the far room’s painting comes from the far capture alone', () => {
  // The example box-projected-reflections: rooms 7 m wide, 4 m high, 8 m long either side of the arch's wall at z = 0; each box
  // reaches 0.6 m under the floor and is faded over 0.6 m; the far one ends 15 cm past the arch, the near one 90 cm into the far
  // room; each captured from its room's middle, 2 m up.
  const W = 7,
    H = 4,
    L = 8,
    UNDER = 0.6
  const roomBox = (id: string, from: number, to: number, middle: number) => {
    const centre = [0, (H - UNDER) / 2, (from + to) / 2]
    return resolveCubeCapture({
      id,
      shape: 'box',
      boxTransitionDistance: 0.6,
      captureOffset: [0, H / 2 - centre[1], middle - centre[2]],
      matrix: [W / 2, 0, 0, 0, 0, (H + UNDER) / 2, 0, 0, 0, 0, (to - from) / 2, 0, ...centre, 1],
    })
  }
  const hallNear = roomBox('near', -0.9, L, L / 2)
  const hallFar = roomBox('far', -L, 0.15, -L / 2)
  // A floor point of the near room, its ray up through the arch to the painting's middle on the far end wall, (0, 2, -8).
  const at = [0, 0, 3]
  const ray = unit([0, 2, -11])
  // What the near capture saw, from its point (0, 2, 4): the far end wall, through the arch.
  const nearSaw = (direction: Vec) => (-L - 4) / unit(direction)[2]
  const { specular, reads } = read([hallNear, hallFar], nearSaw, { at, ray })
  assert.ok(!reads.some((r) => r.texture === 'cube' && r.layer === 0), 'the near cube is not taken')
  const farRead = reads.find((r) => r.texture === 'cube' && r.layer === 1)
  assert.ok(farRead, 'the far cube is read')
  // From the far capture's point (0, 2, -4) to where the ray leaves the far box, the painting at (0, 2, -8).
  close(unit(farRead.direction), [0, 0, -1], 'along the far box’s own exit')
  close(specular, [0, 1, 0, 0], 'the far room’s colour, nothing let through')
})

test('a wall lying on the box’s face, seen at a grazing angle, is kept though its nearest texel lies past it', () => {
  // A corridor two metres wide and twenty long, its wall on its box's face at x = 1, a second corridor's box beside it, no opening
  // between. From the corridor's capture point, the wall's distance at a texel of the cube of 128 texels a side (its face across z).
  const corridor = box('near', [0, 1.5, 0], [1, 1.5, 10])
  const beside = box('far', [2, 1.5, 0], [1, 1.5, 10])
  const span = 2 / 128
  const wall = (u: number, w: number) => Math.hypot(u, w, 1) / u
  const centres = (u: number) => {
    const k = Math.floor((u + 1) / span - 0.5)
    return [-1 + (k + 0.5) * span, -1 + (k + 1.5) * span]
  }
  const texels = (d: Vec) => {
    const [u, w] = [d[0] / d[2], d[1] / d[2]]
    return { us: centres(u), ws: centres(w), u, w }
  }
  const nearestTexel = (d: Vec) => {
    const { us, ws, u, w } = texels(d)
    const pick = (cs: number[], x: number) =>
      Math.abs(x - cs[0]) < Math.abs(x - cs[1]) ? cs[0] : cs[1]
    return wall(pick(us, u), pick(ws, w))
  }
  const footprint = (d: Vec) => {
    const { us, ws } = texels(d)
    return [wall(us[0], ws[1]), wall(us[1], ws[1]), wall(us[1], ws[0]), wall(us[0], ws[0])]
  }
  const at = [0.45, 0, 0]
  const ray = unit([0.06, 0.08, 1])
  // The exit, on the wall 84° off its normal: the nearest texel lies past it by more than the margin, the footprint holds the wall.
  const exit = [1, (0.55 / 0.06) * 0.08 - 1.5, 0.55 / 0.06]
  assert.ok(nearestTexel(exit) > Math.hypot(...exit) * 1.07, 'the nearest texel past the wall')
  assert.ok(minOf(footprint(exit)) <= Math.hypot(...exit), 'the footprint on the wall')
  const { specular } = read([corridor, beside], nearestTexel, { at, ray, footprint })
  close(specular, [1, 0, 0, 0], 'the corridor’s own wall, no patch of the next corridor')
})

// The near room alone but for another wing's box, thirty metres on along the ray: what the window
// saw — its sky at the farthest distance kept, a far hill at 500 m — keeps the near room's texel.
for (const [name, seen, what] of [
  ['a window’s sky is kept, not handed to a box the ray meets far beyond it', 65504, 'its sky'],
  [
    'what a capture saw past a few of its box’s sizes takes no box: a far hill through the window keeps its texel',
    500,
    'the hill',
  ],
] as const)
  test(name, () => {
    const wing = box('wing', [32, 32 / 3, 0], [2, 2, 2])
    const { specular } = read([near, wing], seen)
    close(specular, [1, 0, 0, 0], `the near room’s texel, ${what}`)
  })

test('a second capture seeing past its box looks again for the next one in its own reach, where the first found none', () => {
  // A small box about the point, faded, seeing a wall half a metre past its exit, short of the far room; the near room's, the far room.
  const small = box('alcove', [0, 1.5, 0], [1, 1.5, 1], 1)
  const smallReach = Math.hypot(1, 1 / 3 - 1.5)
  const smallShare = fadeAt(0.5, 1)
  const { specular } = read([small, near, far], 10, {
    others: {
      2: (d) =>
        Math.abs(Math.hypot(...d) - smallReach) < 1e-4 ? smallReach + 0.5 : Math.hypot(...d),
    },
  })
  close(
    specular,
    [0, 1 - smallShare, smallShare, 0],
    'the small box’s own texel at its share, the far room at the near room’s',
  )
})

test('a wall with no opening is kept, though the box stands back from it and a neighbour’s box lies behind it', () => {
  // Room A's box 0.4 m inside its wall at x = 2, the wall 0.2 m thick, room B's box fitted to B's side from x = 2.2; the point on A's
  // floor ten metres from the wall. A's capture sees its wall past its box by more than the margin; B's sees the wall's other face first.
  const roomA = box('near', [-3.4, 1.5, 0], [5, 1.5, 2])
  const roomB = box('far', [4.2, 1.5, 0], [2, 1.5, 2])
  const toPlane = (x: number, from: number) => (d: Vec) => (x - from) / unit(d)[0]
  const { specular } = read([roomA, roomB], toPlane(2, -3.4), {
    at: [-8, 0, 0],
    ray: unit([10, 1, 0]),
    others: { 1: toPlane(2.2, 4.2) },
  })
  close(specular, [1, 0, 0, 0], 'room A’s own wall')
})

test('a second capture with a nearer opening looks again: a box past its opening, short of the first’s, is its next', () => {
  // A small box, faded, opening at x = 3, its next the box from x = 3; the near room's box, opening at x = 1, its next the box from
  // x = 1 to 2.5, which ends short of the first opening.
  const small = box('alcove', [1.25, 0.75, 0], [1.75, 0.75, 0.3], 0.4)
  const smallShare = fadeAt(0.2, 0.4)
  const narrow = box('near', [0, 1.5, 0], [1, 1.5, 5])
  const between = box('house', [1.75, 0.75, 0], [0.75, 0.75, 0.75])
  const past = box('far', [4.5, 1.5, 0], [1.5, 1.5, 1.5])
  const { specular } = read([small, narrow, between, past], 10, { others: { 2: () => 10 } })
  close(
    specular,
    [1 - smallShare, 1, 1 - smallShare, 0],
    'the box from x = 3 at the small box’s share, the box between at the near room’s',
  )
})

test('a look that found no next capture is not made again for a capture whose reach lies within it', () => {
  // A small box, faded, about the point; the near room's box, its opening farther and what it saw nearer: no box to find, looked for once.
  const small = box('alcove', [0, 1.5, 0], [1, 1.5, 1], 0.4)
  const smallShare = fadeAt(0.2, 0.4)
  const { specular, searches } = read([small, near], 4, { others: { 2: () => 10 } })
  close(specular, [1 - smallShare, 0, smallShare, 0], 'each its own texel')
  assert.equal(searches, 1)
})
