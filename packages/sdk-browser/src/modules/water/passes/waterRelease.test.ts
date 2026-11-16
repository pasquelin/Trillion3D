// What the water module's stop gives back of a session (`releaseWater`), each holding alone: a
// view's mask of the sun's distance-field shadow on the water, the shadow maps' projection's water
// mask — each retired with the image that may still name it, the release saying it held some —,
// and nothing where the session holds none of them; the passes' own programs kept, which the device
// keeps for its life whatever drops them. The masks are the shadows' code's, which only a session
// whose shadows' family arrived holds: it is loaded first. The targets and the stand-in are the
// session's test's (`../waterModule.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { destroyRetired } from '../../../gpu/core/frameRetire.ts'
import { fieldViewOf, loadShadowsCode } from '../../shadows/kit.fixture.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { releaseWater } from './waterRelease.ts'
import { waterScenePipelines } from './waterSceneStages.ts'

installGpuGlobals()
await loadShadowsCode()

/** A session on a fresh device holding nothing of the water: its main view drawn and a view beside
 *  it, no water target, no shadow maps' state; `res`, where given, the shadow maps' resources. */
function sessionOf(res?: object) {
  const gpu = fakeDevice()
  const device = gpu.device as unknown as GPUDevice
  // A view's share of the GPU group as the releases take it: its device, and the key its own
  // records are held by, made at its first ask (`viewKey`).
  const share = (): { device: GPUDevice; viewKey?: object } => ({ device })
  const main = { gpu: share() }
  const beside = { gpu: share() }
  const rt = {
    gpu: main.gpu,
    views: { main, active: main, persistent: [beside] },
    blendState: { waterTargets: undefined },
    lights: { vsm: res ? { res } : undefined },
  } as unknown as WebgpuPagesRuntime
  return { gpu, device, rt, beside }
}

/** A texture `device` made for a test, and whether it was destroyed since. */
function madeOn(session: ReturnType<typeof sessionOf>, label: string) {
  const texture = session.device.createTexture({
    label,
    size: [4, 4, 1],
    format: 'r32float',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  return { texture, destroyed: () => session.gpu.destroyed.includes(texture as never) }
}

test('a session that holds nothing of the water: its release gives back nothing', () => {
  assert.equal(releaseWater(sessionOf().rt), false)
})

test("a view's mask of the field shadow on the water, alone held: given back through the retire list", () => {
  const session = sessionOf()
  const mask = madeOn(session, 'field water mask')
  const held = fieldViewOf(session.beside.gpu, session.device)
  held.waterMask = {
    device: session.device,
    texture: mask.texture,
    view: mask.texture.createView(),
  }
  assert.equal(releaseWater(session.rt), true, 'it held one')
  assert.equal(mask.destroyed(), false, 'kept while an image may still name it')
  destroyRetired(session.device)
  assert.equal(mask.destroyed(), true, 'destroyed once retired')
  assert.equal(held.waterMask, undefined)
  assert.equal(releaseWater(session.rt), false, 'held nothing more')
})

test("the shadow maps' projection's water mask, alone held: given back through the retire list", () => {
  const res = { projection: { water: { mask: undefined as unknown, group: {} } } }
  const session = sessionOf(res)
  const mask = madeOn(session, 'projection water mask')
  res.projection.water.mask = mask.texture
  assert.equal(releaseWater(session.rt), true, 'it held one')
  destroyRetired(session.device)
  assert.equal(mask.destroyed(), true, 'destroyed once retired')
  assert.equal(res.projection.water, undefined, 'its group with it')
  assert.equal(releaseWater(session.rt), false, 'held nothing more')
})

test("the passes' own programs stay across the stop: a start draws with them at once", () => {
  const session = sessionOf()
  const programs = waterScenePipelines(session.device)
  assert.equal(releaseWater(session.rt), false, 'nothing given back: the programs are no holding')
  assert.equal(waterScenePipelines.known(session.device), programs, 'the same set kept')
})
