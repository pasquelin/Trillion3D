// The decode of the copies (`createGpuDecode`, `copies`) is swapped in once their family arrived
// (`askVisibleStages`, `GpuDecode.compiled`): asked before the session's first image, which waits
// for it, as for every program known ahead; started after it, no frame held — the plain decode
// draws the copies meanwhile, without their random number and fade (`decodeOf`) —, a page's read
// waiting for it, its landing drawing the view again. The plain decode, the one draw path, is asked
// as it is made, whenever: nothing draws the cut in its stead.
import test from 'node:test'
import assert from 'node:assert/strict'
import { families } from '../../session/host/families.ts'
import { askVisibleStages } from '../../frame/render/visibleTables.ts'
import { armed } from '../../frame/loop/framePipelines.fixture.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
} from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { decodeOf } from '../passes/binning.ts'
import { RASTER_PASS_MAIN } from '../raster/contract.ts'
import { createGpuDecode } from './decode.ts'

test('after the first image the copies’ variant is swapped in: no frame held, the plain decode draws the copies meanwhile, its landing draws the view again', async () => {
  const { rt, device, land } = armed()
  // The session's visible stages, made and landed before the copies' family arrived.
  askVisibleStages(rt, device)
  await land()
  noteFirstImage(device)
  await families.modelCopies.load()
  Object.assign(rt.vis, { drawsCopies: true, placementGpu: { fades: {} } })
  askVisibleStages(rt, device)
  const variant = rt.vis.gpuCopyDecode!
  assert.equal(variant.ready, false, 'compiling')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  assert.ok(swapsSettled(device), 'a page’s read waits for it')
  assert.equal(decodeOf(rt), rt.vis.gpuDecode, 'the plain decode draws the copies meanwhile')
  const drawn = rt.run.gate.revisions.resources
  await land()
  assert.ok(rt.run.gate.revisions.resources > drawn, 'its landing draws the view again')
  assert.equal(decodeOf(rt), variant, 'landed: the copies decoded with their own')
})

test('before the first image the copies’ variant is asked: the image waits for it, as for every program known ahead', async () => {
  const { rt, device, land } = armed()
  const variant = createGpuDecode(device, true)
  assert.equal(pipelinesCompiling(device), false, 'made: nothing asked')
  assert.equal(variant.compiled(rt.run.gate, CAUSE.programLanded), false)
  assert.equal(pipelinesCompiling(device), true, 'the image waits for it')
  await land()
  assert.equal(variant.compiled(rt.run.gate, CAUSE.programLanded), true)
  assert.equal(pipelinesCompiling(device), false)
})

test("a later decode of the device — the casters', the imprints' — binds the session's stages: made after the first image, it is compiled at once and holds no frame", async () => {
  const { rt, device, land } = armed()
  askVisibleStages(rt, device)
  await land()
  noteFirstImage(device)
  const later = createGpuDecode(device)
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  assert.equal(later.ready, true, "compiled with the session's")
  assert.equal(later.chain(RASTER_PASS_MAIN), rt.vis.gpuDecode!.chain(RASTER_PASS_MAIN))
})

test('the plain decode, the one draw path, is asked as it is made, after the first image too: nothing draws the cut in its stead', () => {
  const { device } = armed()
  noteFirstImage(device)
  createGpuDecode(device)
  assert.equal(pipelinesCompiling(device), true, 'the frames wait for it')
})
