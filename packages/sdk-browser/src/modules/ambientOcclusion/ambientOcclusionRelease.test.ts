// What the ambient occlusion gives back and keeps while its module is off: its stop gives back the
// strands' sky occlusion its code laid on every view of the session, a view parked or let go its
// own (`releaseOcclusionView`, `releaseHairSkyAo`); off, its code reads no setting, keeps no record
// of a view and gives back the one a view still held, the lighting told none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { encodeAmbientOcclusion, occlusions } from './frame.ts'
import { occlusionRuntime } from './occlusion.fixture.ts'
import { createAmbientOcclusionGate } from './world/engine.ts'

/** A view's share of the GPU group whose strands hold a sky occlusion, its give-back pushing
 *  `name` onto `given`. */
const shareOf = (given: string[], name: string) => ({
  viewKey: {},
  hair: { skyAo: { bytes: 64, dispose: () => void given.push(name) } },
})

test("the stop gives back the strands' sky occlusion of every view, which the occlusion's code alone lays; a park its own view's", async () => {
  const { passSlot } = await import('./aoCode.ts')
  const given: string[] = []
  const main = { gpu: shareOf(given, 'drawn') }
  const beside = { gpu: shareOf(given, 'beside') }
  // The main view drawn: its share is the runtime's group.
  const rt = {
    gpu: main.gpu,
    views: { active: main, main, persistent: [beside] },
  } as unknown as WebgpuPagesRuntime
  assert.equal(passSlot.release!(rt), true, 'it held some')
  assert.deepEqual(given, ['drawn', 'beside'], 'each given back once')
  assert.deepEqual([main.gpu.hair.skyAo, beside.gpu.hair.skyAo], [undefined, undefined])
  assert.equal(passSlot.release!(rt), false, 'nothing left to give back')
  const parked = shareOf(given, 'parked')
  passSlot.releaseView!(parked)
  assert.deepEqual(given, ['drawn', 'beside', 'parked'], 'a view parked gives back its own')
})

test('off, the code keeps no record of a view and gives back the one it held, the lighting told none', async () => {
  installGpuGlobals()
  const gate = createAmbientOcclusionGate()
  const run = await occlusionRuntime({ ambientOcclusionGate: gate })
  await run.encode()
  assert.ok(occlusions.get(run.rt.gpu)?.view, 'drawn: the view holds its textures')
  const deferred = run.rt.gpu.deferred!
  const tell = deferred.setAmbientOcclusion
  const told: number[][] = []
  deferred.setAmbientOcclusion = (mode: number, amount: number) => {
    told.push([mode, amount])
    tell(mode, amount)
  }
  gate.drawn = false
  encodeAmbientOcclusion(run.rt, run.h.encoder, run.camera)
  assert.equal(occlusions.get(run.rt.gpu), undefined, 'given back, no record kept')
  encodeAmbientOcclusion(run.rt, run.h.encoder, run.camera)
  assert.equal(occlusions.get(run.rt.gpu), undefined, 'none made while off')
  assert.deepEqual(told, [
    [0, 0],
    [0, 0],
  ])
  gate.drawn = true
  await run.encode()
  assert.ok(occlusions.get(run.rt.gpu)?.view, 'on again: made by the next image')
})

test("off, an image gives back the strands' sky occlusion of its view, one the stop never walked (a capture's own)", async () => {
  installGpuGlobals()
  const gate = createAmbientOcclusionGate()
  const run = await occlusionRuntime({ ambientOcclusionGate: gate })
  await run.encode()
  const given: string[] = []
  const { hair } = shareOf(given, 'capture')
  Object.assign(run.rt.gpu, { hair })
  gate.drawn = false
  encodeAmbientOcclusion(run.rt, run.h.encoder, run.camera)
  assert.deepEqual(given, ['capture'], 'given back once')
  assert.equal(hair.skyAo, undefined)
  assert.equal(occlusions.get(run.rt.gpu), undefined, 'its record with it')
  encodeAmbientOcclusion(run.rt, run.h.encoder, run.camera)
  assert.deepEqual(given, ['capture'], 'nothing left to give back')
})
