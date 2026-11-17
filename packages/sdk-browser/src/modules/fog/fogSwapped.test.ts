// The fog's programs swapped in: the volume's, made at the frame's entry that turns it on
// (`askFogVolume`, `createFogVolumeGpu`), and the fog spheres' kernels, made at the first image that
// has one (`localCullOf`, `localSkyOf`). The session's first image waits for them; after it no frame
// does — no volume built, no sphere tiled nor lit by the sky until they land —, a page's read waits
// for them and their landing draws the view again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
  type LandingGate,
} from '../../lighting/deferred/compileLedger.ts'
import { createFogStandIns } from '../../lighting/fog/read.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { createFogVolumeGpu } from './gpu.ts'
import { localCullOf } from './localCull.ts'
import { localSkyOf } from './localSky.ts'

/** A frame gate that keeps what it is told. */
const telling = () => {
  const told: number[] = []
  const gate: LandingGate = { resourcesChanged: (cause) => void told.push(cause) }
  return { told, gate }
}

/** Diagnostics that keep the refusals said. */
const said = () => {
  const failures: unknown[] = []
  const diagnosticFailure = (_: string, error: unknown) => void failures.push(error)
  return { failures, diag: { diagnosticFailure } }
}

test("the volume's programs made after the session's first image hold no frame: no volume built until they land, a page's read waiting for them and their landing drawing the view again", async () => {
  const { device, land } = gatedDevice()
  const { told, gate } = telling()
  noteFirstImage(device)
  const failed: unknown[] = []
  const none = createFogStandIns(device).read
  const volume = createFogVolumeGpu(device, (e) => failed.push(e), none, gate)
  // Was: every program asked at its making, the frames held on them.
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
  assert.equal(volume.ready, false, 'compiling: the image builds no volume')
  assert.ok(swapsSettled(device), "a page's read waits for them")
  for (let tries = 0; tries < 5 && !volume.ready; tries++) await land()
  await land()
  assert.equal(volume.ready, true, 'landed: the volume is built')
  assert.deepEqual(failed, [])
  assert.ok(told.length > 0, 'their landing draws the view again')
  assert.ok(
    told.every((cause) => cause === CAUSE.programLanded),
    'told as programs landed',
  )
  assert.equal(swapsSettled(device), undefined, 'nothing left for a read to wait for')
})

test("the session's first image waits for the volume's programs", async () => {
  const { device, land } = gatedDevice()
  const { told, gate } = telling()
  const volume = createFogVolumeGpu(device, () => {}, createFogStandIns(device).read, gate)
  assert.equal(pipelinesCompiling(device), true, 'the first image is built with the volume')
  for (let tries = 0; tries < 5 && !volume.ready; tries++) await land()
  assert.equal(pipelinesCompiling(device), false)
  assert.equal(told.length, 0, 'no image drew without them: nothing to draw again')
})

test("the fog spheres' kernels made after the session's first image hold no frame: the spheres untiled and unlit by the sky until they land, a page's read waiting for them and their landing drawing the view again", async () => {
  const { device, land } = gatedDevice()
  const { told, gate } = telling()
  const { failures, diag } = said()
  noteFirstImage(device)
  const cull = localCullOf(device, diag)
  const sky = localSkyOf(device, diag)
  // Was: asked at their making, the frames held on them.
  assert.equal(cull.ready(gate), false, 'compiling: no sphere tiled')
  // Compiling, the sky's term is written into nothing: the run returns before it reads a buffer.
  const steps = new ComputeRun().begin(device.createCommandEncoder())
  sky.encode(steps, gate, undefined as never, undefined as never)
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
  assert.ok(swapsSettled(device), "a page's read waits for them")
  for (let tries = 0; tries < 5 && !cull.ready(gate); tries++) await land()
  await land()
  assert.equal(cull.ready(gate), true, 'landed: the spheres are tiled')
  assert.deepEqual(failures, [])
  assert.deepEqual(
    told,
    [CAUSE.programLanded, CAUSE.programLanded],
    "the cull's and the sky's landing each draw the view again, once",
  )
  assert.equal(swapsSettled(device), undefined, 'nothing left for a read to wait for')
})
