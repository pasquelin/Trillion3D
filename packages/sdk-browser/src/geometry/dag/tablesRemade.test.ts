// A cut asked while its tables are made again between two frames — its flags laid out anew for the
// lists' caps asked (`holdLists`), its visible list grown, its readout made for the ranks its
// readbacks asked (`queueGrowth.ts`) — runs on the tables in place, its image drawn, and no readback
// copies it, which would be read behind the remaking, on the new tables' layout. The remaking starts
// as that cut finds no readback in flight; the first cut once it is made reads back, on the new
// tables — the caps asked again meanwhile, as each image asks them, asking no second remaking
// (`holdListCaps`). No cut waits on them: a frame whose cut did not run drew no image, though it
// took its poses as drawn and began a temporal frame (#1598). On the selection's fixture over the
// kit's device, every cut an image of the device's (`FakeImage`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createGpuDagSelection } from './selection/selection.ts'
import { followNoResidency, kernelUniforms, packed } from './selection/selectionHelpers.fixture.ts'
import { dagFixture, wideCamera } from '../selection/dag.fixture.ts'
import { hostStretches } from './hostStretches.fixture.ts'
import { cutListCaps } from './lists/cutListCaps.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'

/** The copies `gpu` ran into the camera cut's readback slots (`mainReadbacks.ts`). */
const readbacksOf = (gpu: { copies: readonly { to: GPUBuffer }[] }) =>
  gpu.copies.filter(({ to }) => to.label === 'Trillion3D DAG readback slot').length

test('a cut asked while its tables are made again runs on those in place, read back by none; the first cut once they are made reads back', async () => {
  installGpuGlobals()
  const { dag, roots } = packed(dagFixture())
  const uniforms = kernelUniforms(dag, roots, wideCamera(), 0)
  const gpu = fakeDevice({ ...BACKEND, packed: dag })
  const selection = await createGpuDagSelection(gpu.device, dag, { roots: hostStretches(dag) })
  assert.ok(selection)
  followNoResidency(dag)
  /** The cuts the device ran — an image each —, and the copies into the cut's readback slots. */
  const counts = () => [gpu.images.length, readbacksOf(gpu)]
  selection.dispatch(uniforms)
  assert.ok(await selection.flush(), 'read back before')
  // Caps that hold fewer candidate clusters than the cut's pages: its flags laid out anew.
  const caps = { ...cutListCaps(), candidates: 2 }
  selection.holdLists(caps)
  const [cuts, reads] = counts()
  selection.dispatch(uniforms)
  assert.equal(selection.growing, true, 'the remaking started: no readback was in flight')
  assert.deepEqual(counts(), [cuts + 1, reads], 'cut on the tables in place, read back by none')
  // The next image asks the same caps while they are laid out: no second remaking.
  selection.holdLists(caps)
  await selection.landed()
  assert.equal(selection.growing, false, 'the tables made again')
  selection.dispatch(uniforms)
  assert.deepEqual(counts(), [cuts + 2, reads + 1], 'the first cut after reads back')
  assert.ok(await selection.flush(), 'on the new tables')
})
