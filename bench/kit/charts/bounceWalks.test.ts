// What a ghost proof walks in each situation of the colour bounce (`bounceWalks.ts`), with no GPU, in
// a headless world: the situation named is the one shown, its camera at its rest; its motions are
// pure functions of time that move and all end on one pose; placed at a pose, its mover — a node, or
// the green lamp and its aim — stands where the pose says, its first box round it; its mark makes
// its hue a grey and gives it back; its hue shows at rest off the mover's box; a situation the chart
// has not is refused by name. The page's drive is `drive.test.ts`'s, the chart's isolation
// `isolation.test.ts`'s.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  isGhost,
  situated,
  type ChartBox,
  type ChartMover,
  type ChartPaint,
  type Vec3,
} from './chart.ts'
import { SITUATIONS } from './bounceSituations.ts'
import { colourBounce } from './colour-bounce.ts'
import { dressed } from './charts.fixture.ts'

/** The hue `paint` carries along `signature`, linear. */
const hueOf = ({ r, g, b }: ChartPaint, signature: Vec3) =>
  r * signature[0] + g * signature[1] + b * signature[2]

/** The colour `mover` shows its hue in: its light's, or its material's. */
const paintOf = (mover: ChartMover): ChartPaint =>
  'color' in mover
    ? mover.color
    : (mover as unknown as { material: { color: ChartPaint } }).material.color

/** Whether two boxes share a point. */
const meet = (a: ChartBox, b: ChartBox) =>
  [0, 1, 2].every((k) => Math.abs(a.centre[k]! - b.centre[k]!) <= a.half[k]! + b.half[k]!)

// Mutants: a situation's walk placing the mover by its node at its pose's point (`move` left out),
// red on every situation — each sunk to the floor its pose names, the lamp's aim left behind —; the
// walk's mark greying nothing (`paintMark` setting the colour whatever `shown`), red on every
// situation.
test('each situation walks its own mover, its motions ending on one pose, its mark its hue', async (t) => {
  for (const name of SITUATIONS) {
    const { world, dressed: walk } = await dressed(t, situated(colourBounce, name))
    assert.ok(isGhost(walk) && walk.isolates, `${name}: a ghost walk`)
    const { motions, place, boxes, mover, signature, isolates } = walk
    const ends = Object.values(motions).map((motion) => {
      assert.deepEqual(motion.at(0.3), motion.at(0.3), `${name}: one pose at a time`)
      assert.notDeepEqual(motion.at(0), motion.at(motion.seconds), `${name}: it moves`)
      return motion.at(motion.seconds)
    })
    for (const end of ends) assert.deepEqual(end, ends[0], `${name}: one rest`)
    const start = motions.object!.at(0)
    const rest = ends[0]!
    // Each end of its way: its place along it, at its own height over the floor its pose names, its
    // aim with it.
    for (const pose of [start, rest]) {
      place(pose)
      const [along, floor] = pose.mover
      assert.equal(mover.position.x, along, `${name}: the mover where the pose puts it`)
      assert.ok(mover.position.y > floor, `${name}: at its own height, not on the floor`)
      if ('target' in mover) assert.equal(mover.target.position.x, along, `${name}: its aim`)
      assert.equal(boxes(pose)[0]!.centre[0], along, `${name}: its box round it`)
    }
    const { x, y, z } = world.camera.position
    assert.deepEqual([x, y, z], [...rest.eye], `${name}: the camera`)
    const paint = paintOf(mover)
    assert.ok(hueOf(paint, signature) > 0.3, `${name}: its hue`)
    isolates.mark(false)
    assert.ok(Math.abs(hueOf(paint, signature)) < 1e-9, `${name}: its grey carries none`)
    isolates.mark(true)
    assert.ok(hueOf(paint, signature) > 0.3, `${name}: its hue again`)
    assert.ok(walk.showsAt?.length, `${name}: where its hue shows`)
    for (const shows of walk.showsAt!)
      assert.ok(!meet(shows, boxes(rest)[0]!), `${name}: its hue shows off the mover`)
  }
})

test('a situation the chart has not is refused by name', async (t) => {
  await assert.rejects(
    dressed(t, situated(colourBounce, 'nowhere')),
    /colour-bounce has no situation nowhere/,
  )
})
