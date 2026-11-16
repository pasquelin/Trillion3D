// What a ghost proof walks in each colour bounce chart (`bounceWalks.ts`), with no GPU, in a
// headless world: its mover stands in its scene, its camera at its rest; its motions are pure
// functions of time that move and all end on one pose; placed at a pose, its mover — a node, or the
// green lamp and its aim — stands where the pose says, its first box round it; its mark makes its
// hue a grey and gives it back; its hue shows at rest off the mover's box. The page's drive is
// `drive.test.ts`'s, the chart's isolation `isolation.test.ts`'s.
import test from 'node:test'
import assert from 'node:assert/strict'
import { isGhost, type ChartBox, type ChartPaint, type Vec3 } from './chart.ts'
import { colourOf, COLOUR_BOUNCES, dressed } from './charts.fixture.ts'

/** The hue `paint` carries along `signature`, linear. */
const hueOf = ({ r, g, b }: ChartPaint, signature: Vec3) =>
  r * signature[0] + g * signature[1] + b * signature[2]

/** Whether two boxes share a point. */
const meet = (a: ChartBox, b: ChartBox) =>
  [0, 1, 2].every((k) => Math.abs(a.centre[k]! - b.centre[k]!) <= a.half[k]! + b.half[k]!)

// Mutants: a chart's walk placing the mover by its node at its pose's point (`move` left out), red
// on every chart — each sunk to the floor its pose names, the lamp's aim left behind —; the walk's
// mark greying nothing (`paintMark` setting the colour whatever `shown`), red on every chart; the
// room's chart walked by the lamps' walk (`walk: LAMP_WALK`), red on its hue.
test('each colour bounce chart walks its own mover, its motions ending on one pose, its mark its hue', async (t) => {
  for (const chart of COLOUR_BOUNCES) {
    const { id } = chart
    const { world, dressed: walk } = await dressed(t, chart)
    assert.ok(isGhost(walk) && walk.isolates, `${id}: a ghost walk`)
    const { motions, place, boxes, mover, signature, isolates } = walk
    assert.ok(mover.parent === world.scene, `${id}: its mover in its scene`)
    const ends = Object.values(motions).map((motion) => {
      assert.deepEqual(motion.at(0.3), motion.at(0.3), `${id}: one pose at a time`)
      assert.notDeepEqual(motion.at(0), motion.at(motion.seconds), `${id}: it moves`)
      return motion.at(motion.seconds)
    })
    for (const end of ends) assert.deepEqual(end, ends[0], `${id}: one rest`)
    const start = motions.object!.at(0)
    const rest = ends[0]!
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
    const paint = colourOf(mover)
    assert.ok(hueOf(paint, signature) > 0.3, `${id}: its hue`)
    isolates.mark(false)
    assert.ok(Math.abs(hueOf(paint, signature)) < 1e-9, `${id}: its grey carries none`)
    isolates.mark(true)
    assert.ok(hueOf(paint, signature) > 0.3, `${id}: its hue again`)
    assert.ok(walk.showsAt?.length, `${id}: where its hue shows`)
    for (const shows of walk.showsAt!)
      assert.ok(!meet(shows, boxes(rest)[0]!), `${id}: its hue shows off the mover`)
  }
})
