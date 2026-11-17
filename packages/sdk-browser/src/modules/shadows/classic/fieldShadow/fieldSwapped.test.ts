// The classic field shadow's stages swapped in: the cascade's trace and upsample (`stagesOf`) and the
// water's (`forwardFieldSun`), started at their making. The session's first image waits for them;
// after it no frame does — the image and the water drawn without the cascade until they land —, a
// page's read waits for them and their landing draws the view again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { gatedDevice } from '../../../../lighting/deferred/gatedDevice.fixture.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
  type LandingGate,
} from '../../../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { stagesOf } from './fieldShadow.ts'
import { createPreparedField, fieldViewOf, kitOf } from './fieldShadowKit.ts'
import { forwardFieldSun } from './fieldShadowWater.ts'

/** The limits the kit's layouts need of the fake device. */
const LIMITS = { limits: { maxStorageBuffersPerShaderStage: 16 } }

/** A runtime whose run holds a frame gate that keeps what it is told, its forward sun the second of
 *  a run of two (`forwardFieldSun`). */
function runtime() {
  const told: number[] = []
  const gate: LandingGate = { resourcesChanged: (cause) => void told.push(cause) }
  const rt = {
    gpu: {},
    run: { frame: 5, gate },
    lights: {
      pagedShadow: { plan: { projected: [{ id: 'moon' }, { id: 'sun' }] } },
      store: { forwardDirectionalSlot: 3, slotOf: (id: string) => (id === 'sun' ? 3 : 1) },
    },
    diag: { engineDiagnostic() {} },
  } as unknown as WebgpuPagesRuntime
  return { rt, told }
}

test("the cascade's stages made after the session's first image hold no frame: no cascade until they land, a page's read waiting for them and their landing drawing the view again", async () => {
  const { device, land } = gatedDevice(LIMITS)
  const { rt, told } = runtime()
  noteFirstImage(device)
  const kit = kitOf(device)
  // Was: asked at their making and read by `get`, the frames held on them.
  assert.equal(stagesOf(kit, device, rt), false, 'compiling: drawn without the cascade')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
  assert.ok(swapsSettled(device), "a page's read waits for them")
  await land()
  assert.equal(stagesOf(kit, device, rt), true, 'landed: the cascade is traced')
  assert.ok(told.length > 0, 'their landing draws the view again')
  assert.ok(
    told.every((cause) => cause === CAUSE.programLanded),
    'told as programs landed',
  )
  assert.equal(swapsSettled(device), undefined, 'nothing left for a read to wait for')
})

test("the session's first image waits for the cascade's stages", async () => {
  const { device, land } = gatedDevice(LIMITS)
  const { rt, told } = runtime()
  const kit = kitOf(device)
  assert.equal(stagesOf(kit, device, rt), false)
  assert.equal(pipelinesCompiling(device), true, 'the first image is built with the cascade')
  await land()
  assert.equal(stagesOf(kit, device, rt), true)
  assert.equal(told.length, 0, 'no image drew without them: nothing to draw again')
})

test("the water's stages made after the session's first image hold no frame: the water drawn without the cascade until they land", async () => {
  const { device, land } = gatedDevice(LIMITS)
  const { rt, told } = runtime()
  const prepared = (fieldViewOf(rt.gpu, device).prepared = createPreparedField())
  prepared.frame = 5
  prepared.count = 2
  prepared.suns[0]!.layer = 0
  prepared.suns[1]!.layer = 1
  noteFirstImage(device)
  assert.equal(forwardFieldSun(rt, device), undefined, 'compiling: no cascade on the water')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
  assert.ok(swapsSettled(device), "a page's read waits for them")
  await land()
  assert.ok(forwardFieldSun(rt, device), 'landed: the water takes the cascade')
  assert.ok(told.length > 0, 'their landing draws the view again')
})
