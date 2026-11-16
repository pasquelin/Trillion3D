// A mover a page drives (`drive.ts`): its way to and fro from one end, a turn at each; its run
// summed from the frame's world seconds at the speed chosen, so a new speed goes on from where the
// mover stands and the pause holds it — the mover of each colour bounce chart.
import test from 'node:test'
import assert from 'node:assert/strict'
import { controls, pressControl } from '../controls.ts'
import { toAndFro } from './drive.ts'
import { COLOUR_BOUNCES, dressed, freshPanels, STEP_MS } from './charts.fixture.ts'

test('a way to and fro starts at one end and turns at each', () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5].map((run) => toAndFro(run, 1)),
    [-1, 0, 1, 0, -1, 0],
  )
})

// Mutant: the way run read from the world's time (`time * speed`), red on the step after the new
// speed.
test('each colour bounce chart drives its mover from the frame’s seconds, at the speed chosen, and the pause stands it', async (t) => {
  freshPanels(t)
  assert.ok(COLOUR_BOUNCES.length > 0, 'colour bounce charts')
  const step = STEP_MS / 1000
  for (const chart of COLOUR_BOUNCES) {
    const { world, dressed: chartWorld } = await dressed(t, chart)
    controls(chart.controls ?? {}, chartWorld.onChange)
    const across = () => world.scene.children.map((node) => node.position.x)
    /** The steps across of the nodes one frame moves. */
    const frame = () => {
      const before = across()
      world.render()
      return across()
        .map((x, k) => x - before[k]!)
        .filter((step) => step !== 0)
    }
    pressControl('speed', 2)
    // The frame that places the mover, from its walk's rest to where its way run puts it.
    world.render()
    const moved = frame()
    assert.equal(moved.length, 1, `${chart.id}: one mover`)
    assert.ok(Math.abs(moved[0]!) <= 2 * step + 1e-9, `${chart.id}: ${moved[0]} m a step`)
    pressControl('speed', 10)
    const [onward] = frame()
    assert.ok(
      onward !== undefined && Math.abs(onward) <= 10 * step + 1e-9,
      `${chart.id}: the new speed goes on from where it stood, ${onward} m`,
    )
    pressControl('pause', true)
    assert.deepEqual(frame(), [], `${chart.id}: paused, it stands`)
  }
})
