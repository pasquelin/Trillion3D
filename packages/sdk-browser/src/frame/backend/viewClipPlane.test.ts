// A view's clip plane under the project switch (`cutClipPlane`): read once when the session opens,
// it picks every program's text, and the fog starts at the plane, its slot of the light buffer
// written as the plane changes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { camera } from './testScenes.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { clippingFor } from '../../gpu/core/clipDistances.ts'
import { buildBlendPipelines } from '../prepare/visibilitySteps.ts'
import { drawnQuad } from './drawnQuad.fixture.ts'
import { renderWebgpuPages } from '../render/render.ts'
import { flushWebgpuPages } from '../render/flush.ts'
import { LIGHT_BUFFER_AT } from './state/lightBufferLayout.ts'
import { FOG_VIEW_FLOATS, FOG_VIEW_SLOT } from '../../lighting/fog/viewSlots.ts'
import { familyWriters } from '../../api/familyWriters.ts'

/** A lit quad under a height fog alone — no volume, no cubemap: nothing else writes the fog's view
 *  block —, its camera, and the planes each write of the block carried. */
async function foggedQuad(options: Parameters<typeof drawnQuad>[0] = {}) {
  const { rt, gpu } = await drawnQuad(options)
  rt.lights.store.setView('lit')
  rt.lights.store.setEnvironment({ exposure: 1, fog: { baseDensity: 0.01 } })
  const planes = () =>
    gpu.writes
      .filter((write) => write.offset === LIGHT_BUFFER_AT.fogView)
      .map(({ data }) => new Float32Array(data.buffer, data.byteOffset, FOG_VIEW_FLOATS))
      .map((block) => Array.from(block.slice(FOG_VIEW_SLOT.clipPlane * 4).slice(0, 4)))
  const cam = camera()
  const draw = async () => {
    for (let i = 0; i < 3; i++) {
      renderWebgpuPages(rt, cam)
      await flushWebgpuPages(rt)
    }
  }
  return { rt, cam, planes, draw }
}

test('the fog starts at the view’s clip plane where the project switch is on: its slot of the light buffer is written once it changes, nothing for a view without one', async () => {
  const { rt, cam, planes, draw } = await foggedQuad({ cutClipPlane: true })
  assert.equal(rt.setup.clipping !== undefined, true, 'the switch was read when the session opened')
  await draw()
  assert.deepEqual(planes(), [], 'no plane: the light buffer is not written')
  cam.clipPlane = { base: [0, 0, 5], normal: [0, 0, 1] }
  // The plane the shaders keep `dot(xyz, p) + w` at least 0 of, its offset taken to the eye,
  // written once.
  await draw()
  const atEye = Math.fround(-5 + rt.run.gate.cam.eye[2])
  assert.deepEqual(planes(), [[0, 0, 1, atEye]])
  await draw()
  assert.equal(planes().length, 1, 'not again while it holds')
  // Taken away: zeros are written, once, the buffer then as it was made.
  cam.clipPlane = null
  await draw()
  assert.deepEqual(planes(), [
    [0, 0, 1, atEye],
    [0, 0, 0, 0],
  ])
})

test('without the project switch a view’s plane reaches nothing, the fog’s slot included; the switch written later is refused by name', async () => {
  const { rt, cam, planes, draw } = await foggedQuad()
  cam.clipPlane = { base: [0, 0, 5], normal: [0, 0, 1] }
  await draw()
  assert.deepEqual(planes(), [], 'the plane is ignored')
  // Decided when the world opened (`atOpen`): the session's setter refuses the write by name, once, the value left as it was.
  const warnings: string[] = [],
    warn = console.warn
  console.warn = (text: string) => void warnings.push(text)
  try {
    const writers = familyWriters(rt.context, () => {}) as {
      setCut(field: string, value: unknown): void
    }
    writers.setCut('cutClipPlane', true)
    writers.setCut('cutClipPlane', true)
  } finally {
    console.warn = warn
  }
  assert.deepEqual(warnings, [
    '[trillion3d] cutClipPlane: decided when the world opens; the write is refused, the value stays false',
  ])
  assert.equal(rt.context.cutClipPlane, undefined, 'the value left as it was')
  await draw()
  assert.deepEqual(planes(), [])
  assert.equal(rt.setup.clipping, undefined)
})

test('the project switch picks every program’s text once, when the session opens: none of the raster’s plane code without it, the blends’ and the cut’s either way', async () => {
  const texts = async (options: Parameters<typeof drawnQuad>[0]) => {
    const { rt, gpu } = await drawnQuad(options)
    const modules = [
      ...gpu.renderPipelines.map(({ vertex }) => vertex.module),
      ...gpu.computePipelines.map(({ compute }) => compute.module),
    ] as unknown as { code: string }[]
    return { rt, code: modules.map(({ code }) => code).join('\n') }
  }
  const [off, on] = [await texts({}), await texts({ cutClipPlane: true })]
  assert.equal(off.rt.setup.clipping, undefined)
  // The blends a session makes later are made with the same decision (`blendContext`).
  const blends = async (options: Parameters<typeof drawnQuad>[0]) => {
    const { rt, gpu } = await drawnQuad(options)
    const before = gpu.renderPipelines.length
    const items = [{ transmissive: false, surface: { blending: 'normal' } }] as never
    await buildBlendPipelines(rt, gpu.device, items)
    return gpu.renderPipelines
      .slice(before)
      .map(({ vertex }) => (vertex.module as unknown as { code: string }).code)
  }
  const [blendOff, blendOn] = [await blends({}), await blends({ cutClipPlane: true })]
  // The blends cut at a view's plane whatever the switch, the device's way (`planeProgramsClipping`): a planar mirror's
  // view writes its plane, any other a zero one that keeps all — one text for every view.
  assert.ok(blendOff.length > 0 && blendOff.some((code) => code.includes('blendClipped')))
  assert.ok(blendOn.length > 0 && blendOn.some((code) => code.includes('blendClipped')))
  // The kit's device has no `clip-distances`: each fragment leaves the pixel behind the plane.
  assert.equal(on.rt.setup.clipping, 'pixel')
  // The session's raster holds none of the plane's code without the switch (a mirror's own set is made apart:
  // `clippedRaster.ts`); the blends hold theirs in every world (above).
  for (const code of ['planeDistance(uni.clipPlane,world.xyz)', 'in.clip<0.0'])
    assert.ok(!off.code.includes(code), `${code} is not in a raster program without the switch`)
  for (const code of ['planeDistance(uni.clipPlane', 'fn clipPlaneOn()', 'in.clip<0.0'])
    assert.ok(on.code.includes(code), `${code} is in a program with it`)
  // The cut culls by a view's plane either way (`clipPlaneWgsl.ts`): a planar mirror's view leaves out what lies under it.
  assert.ok(off.code.includes('fn clipPlaneOn()'), 'the cut’s cull without the switch')
  // Read once: even the context written behind the setters' back, which refuse it (above), changes nothing.
  Object.assign(off.rt.context, { cutClipPlane: true })
  assert.equal(off.rt.setup.clipping, undefined)
  // The way follows the device: the hardware's where it has `clip-distances`, none without the switch.
  const granted = fakeDevice({ features: ['clip-distances'] }).device
  assert.equal(clippingFor({ cutClipPlane: true, gpuDevice: granted }), 'distance')
  assert.equal(clippingFor({ cutClipPlane: false, gpuDevice: granted }), undefined)
  assert.equal(clippingFor({ cutClipPlane: true }), undefined, 'no device, no programs')
})
