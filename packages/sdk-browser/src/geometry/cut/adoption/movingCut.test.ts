import test from 'node:test'
import assert from 'node:assert/strict'
import { fixturePages, mountCutAdopter } from './adopter.fixture.ts'
import { fixtureSelection } from '../../dag/selection/selectionHelpers.fixture.ts'
import { moveRoot } from '../../dag/pack/pack.fixture.ts'
import { pageResidency } from '../../dag/readiness.fixture.ts'
import { turns } from '../../../../../../tests/kit/turns.ts'

// A loaded model moved on every frame. A move that dropped the cut in hand and
// every readback in flight would adopt no cut, leave `selectedTriangles` at 0 and the terrain
// at its coarsest level. A cut read back under a pose a placement has left since only chooses the
// clusters — the draw reads this frame's mask — so it is adopted one frame late, as a camera's is;
// it only never lets an image be held.
const FRAMES = 30

/** A resident-cut selection, all its pages resident, and an adopter wired as the engine wires it. */
async function bench() {
  const { fixture, dag, uniforms, selection } = await fixtureSelection()
  selection.updateResidency(pageResidency(new Uint32Array(dag.pageCount).fill(1)))
  const { adopter } = mountCutAdopter({
    packedPages: fixturePages(dag.pageCount),
    uniforms,
    selection: () => selection,
  })
  /** One image in the engine's order (`render.ts`): worlds sent, readback adopted, cut dispatched;
   *  the readback lands between images. */
  const frame = async (worlds: Float32Array) => {
    selection.updateWorlds(worlds)
    const adopted = adopter.adopt()
    selection.dispatch(uniforms)
    await turns(1)
    return adopted
  }
  const dispose = () => (selection.dispose(), fixture.geometry.dispose())
  return { dag, uniforms, selection, adopter, frame, dispose }
}

test('a model moved every frame has a cut adopted on every frame, counted and never held', async () => {
  const { dag, selection, adopter, frame, dispose } = await bench()
  let moving = dag.worlds.slice()
  const start = moving[12]
  for (let n = 0; n < FRAMES; n++) {
    // Steps of a quarter unit, exact in single precision, back and forth in view: every frame
    // is a real move, of the root's pose as the host holds it.
    moving = moveRoot(dag, 0, start + 0.25 * (1 + (n % 4)))
    const adopted = await frame(moving)
    if (n === 0) continue
    assert.equal(adopted, true, `frame ${n}: the last readback is adopted`)
    assert.equal(adopter.metrics.ready, true, 'the GPU metrics are ready')
    assert.ok(adopter.metrics.selectedTriangles > 0, 'and the cut selects triangles')
    assert.equal(adopter.metrics.cutHeld, false, 'no image is held on a pose that has moved')
    assert.equal(adopter.metrics.posesHeld, false)
  }
  // The model stops: the next readback is cut under the poses in place, and may hold the image.
  await frame(moving)
  assert.equal(selection.peek()?.worldRevision, selection.worldRevision)
  assert.equal(await frame(moving), true)
  assert.equal(adopter.metrics.cutHeld, true)
  assert.equal(adopter.metrics.posesHeld, true)
  dispose()
})

test('a cut read under a camera the view has left holds no image, the poses in place', async () => {
  const { dag, uniforms, adopter, frame, dispose } = await bench()
  await frame(dag.worlds)
  await frame(dag.worlds)
  assert.equal(adopter.metrics.posesHeld, true, 'the poses and the camera in place')
  // The camera steps: the readback in flight was cut under the camera before.
  uniforms.cameraWorld[0] += 0.25
  await frame(dag.worlds)
  assert.equal(adopter.metrics.posesHeld, false, 'a late cut of a camera that has moved')
  // The readback cut under the camera in place lands.
  await frame(dag.worlds)
  assert.equal(adopter.metrics.posesHeld, true)
  dispose()
})

test('poses sent again unchanged leave the cut current', async () => {
  const { dag, selection, adopter, frame, dispose } = await bench()
  await frame(dag.worlds)
  await frame(dag.worlds)
  const revision = selection.worldRevision
  for (let n = 0; n < FRAMES; n++) {
    // A host walk that moved no pose: the same worlds, every frame.
    assert.equal(await frame(dag.worlds), true)
    assert.equal(selection.worldRevision, revision, 'nothing is marked as cut under another pose')
    assert.equal(selection.peek()?.worldRevision, revision)
  }
  assert.equal(adopter.metrics.cutHeld, true, 'the same poses, the same lists: the image may hold')
  dispose()
})

test('a drain after a move cuts again under the poses in place', async () => {
  const { dag, uniforms, selection, dispose } = await bench()
  selection.dispatch(uniforms)
  assert.equal((await selection.flush())?.pageCount, 4)
  selection.updateWorlds(moveRoot(dag, 0, 1000))
  // Nothing dispatched since the move: the drain sends the last uniforms again, it never hands
  // back the cut of a pose that no longer exists.
  assert.equal((await selection.flush())?.pageCount, 0, 'the model left the view')
  assert.equal(selection.peek()?.worldRevision, selection.worldRevision)
  dispose()
})
