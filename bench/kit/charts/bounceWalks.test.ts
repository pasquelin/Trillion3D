// What a ghost proof walks in each colour bounce chart (`bounceWalks.ts`), with no GPU, in a
// headless world: its mover stands in its scene, its camera at its rest; placed at either end of
// its way, its mover — a node, or the green lamp and its aim — stands where the pose says, its
// first box round it; its hue shows at rest off the mover's box. Its motions, pure and ending on
// one pose, are `charts.test.ts`'s, its mark `isolation.test.ts`'s, the page's drive
// `drive.test.ts`'s.
import test from 'node:test'
import assert from 'node:assert/strict'
import { isGhost, type ChartBox } from './chart.ts'
import { ROOM_WALK } from './bounceWalks.ts'
import { colourOf, COLOUR_BOUNCES, dressed, hueOf } from './charts.fixture.ts'

/** Whether two boxes share a point. */
const meet = (a: ChartBox, b: ChartBox) =>
  [0, 1, 2].every((k) => Math.abs(a.centre[k]! - b.centre[k]!) <= a.half[k]! + b.half[k]!)

// Mutants: a chart's walk placing the mover by its node at its pose's point (`move` left out), red
// on every chart — each sunk to the floor its pose names, the lamp's aim left behind —; the room's
// chart walked by the lamps' walk (`walk: LAMP_WALK`), red on its hue.
test('each colour bounce chart walks its own mover, its hue showing off it', async (t) => {
  assert.ok(COLOUR_BOUNCES.length > 0, 'colour bounce charts')
  for (const chart of COLOUR_BOUNCES) {
    const { id } = chart
    const { world, dressed: walk } = await dressed(t, chart)
    assert.ok(isGhost(walk) && walk.isolates, `${id}: a ghost walk`)
    const { motions, place, boxes, mover, signature } = walk
    assert.ok(mover.parent === world.scene, `${id}: its mover in its scene`)
    const object = motions.object!
    const start = object.at(0)
    const rest = object.at(object.seconds)
    // Each end of its way: its place along it, at its own height over the floor its pose names, its
    // aim with it.
    for (const pose of [start, rest]) {
      place(pose)
      const [along, floor] = pose.mover
      assert.equal(mover.position.x, along, `${id}: the mover where the pose puts it`)
      assert.ok(mover.position.y > floor, `${id}: at its own height, not on the floor`)
      if ('target' in mover) assert.equal(mover.target.position.x, along, `${id}: its aim`)
      assert.equal(boxes(pose)[0]!.centre[0], along, `${id}: its box round it`)
    }
    const { x, y, z } = world.camera.position
    assert.deepEqual([x, y, z], [...rest.eye], `${id}: the camera`)
    assert.ok(hueOf(colourOf(mover), signature) > 0.3, `${id}: its hue`)
    assert.ok(walk.showsAt?.length, `${id}: where its hue shows`)
    for (const shows of walk.showsAt!)
      assert.ok(!meet(shows, boxes(rest)[0]!), `${id}: its hue shows off the mover`)
  }
})

// Mutant: the side walls filtered by the mover's centre (`side` within a metre of `x`) instead of
// its edges, red at x = -1.1: its edge, 0.3 m of half width out, is within the tint's metre of the
// red wall's face at -2.2 while its centre is not.
test('the room’s walk holds a side wall only where the mover’s edge is within the tint of it', () => {
  /** The boxes of the walk that are a face at x = `side`: a side wall's, a thin box on it. */
  const wallsAt = (x: number, side: number) =>
    ROOM_WALK.boxes(x).filter(({ centre, half }) => centre[0] === side && half[0] < 0.01)
  assert.equal(wallsAt(-1.1, -2.2).length, 1, 'the red wall, its tint reaching the mover’s edge')
  assert.equal(wallsAt(-0.85, -2.2).length, 0, 'the edge 1.15 m from the red wall: out of reach')
  assert.equal(wallsAt(0, -2.2).length, 0, 'at the middle: no red wall')
  assert.equal(wallsAt(0, 2.2).length, 0, 'at the middle: no green wall')
})
