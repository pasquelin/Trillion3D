// A mover a page drives (`drive.ts`): its way to and fro from one end, a turn at each; its run
// summed from the frame's world seconds at the speed chosen, so a new speed goes on from where the
// mover stands and the pause holds it — the colour bounce's mover in each of its situations.
import test from 'node:test'
import assert from 'node:assert/strict'
import { controls, pressControl } from '../controls.ts'
import { SITUATIONS } from './bounceSituations.ts'
import { colourBounce } from './colour-bounce.ts'
import { toAndFro } from './drive.ts'
import { dressed, freshPanels, STEP_MS } from './charts.fixture.ts'

test('a way to and fro starts at one end and turns at each', () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5].map((run) => toAndFro(run, 1)),
    [-1, 0, 1, 0, -1, 0],
  )
})

// Mutant: the way run read from the world's time (`time * speed`), red on the step after the new
// speed.
test('the colour bounce drives each situation’s mover from the frame’s seconds, at the speed chosen, and the pause stands it', async (t) => {
  freshPanels(t)
  const { world, dressed: chartWorld } = await dressed(t, colourBounce)
  controls(colourBounce.controls ?? {}, chartWorld.onChange)
  const across = () => world.scene.children.map((node) => node.position.x)
  /** The steps across of the nodes one frame moves. */
  const frame = () => {
    const before = across()
    world.render()
    return across()
      .map((x, k) => x - before[k]!)
      .filter((step) => step !== 0)
  }
  const step = STEP_MS / 1000
  for (const situation of SITUATIONS) {
    pressControl('situation', situation)
    pressControl('speed', 2)
    // The frame that places the mover of the situation just chosen.
    world.render()
    const moved = frame()
    assert.equal(moved.length, 1, `${situation}: one mover`)
    assert.ok(Math.abs(moved[0]!) <= 2 * step + 1e-9, `${situation}: ${moved[0]} m a step`)
    pressControl('speed', 10)
    const [onward] = frame()
    assert.ok(
      onward !== undefined && Math.abs(onward) <= 10 * step + 1e-9,
      `${situation}: the new speed goes on from where it stood, ${onward} m`,
    )
    pressControl('pause', true)
    assert.deepEqual(frame(), [], `${situation}: paused, it stands`)
    pressControl('pause', false)
  }
})
