// The blocks of the light functions the surface cache evaluates apart from the atlas, on the tests'
// device: an image with a light ready writes them into a buffer of their own; one with none — the
// light functions module stopped, the lamp lost its function — gives the buffer back, and the next
// light ready makes one anew.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { SceneLight } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { destroyAllRetired } from '../../../gpu/core/frameRetire.ts'
import { STANDALONE_LIGHT_BYTES } from '../../lightFunction/entries.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import { collectUntil } from '../../../../../sdk-core/src/runtime/collect.fixture.ts'
import { createStandaloneState, readyMaterial, uploadStandalone } from './standaloneMask.ts'

const LAMP: SceneLight = {
  id: 'lamp',
  kind: 'spot',
  position: [0, 3, 0],
  direction: [0, -1, 0],
  outerConeAngle: 0.6,
  range: 10,
  color: [1, 1, 1],
  castsShadow: false,
}

test('the blocks’ buffer is given back by an image with no light ready, and made anew by the next one', () => {
  installGpuGlobals()
  const gpu = fakeDevice()
  const { device } = gpu
  const state = createStandaloneState(device)
  const rt = { lights: { store: { count: 1 } } } as unknown as WebgpuPagesRuntime
  const ready = [
    {
      light: { slot: 0, light: LAMP, material: {} },
      kernel: {},
      mapped: false,
      bytes: STANDALONE_LIGHT_BYTES + 32,
      material: new ArrayBuffer(32),
    },
  ] as unknown as Parameters<typeof uploadStandalone>[3]
  const blocks = () =>
    gpu.buffers.filter(
      (made) =>
        made.label === 'Trillion3D standalone light function blocks' &&
        !gpu.destroyed.includes(made),
    ).length
  assert.ok(uploadStandalone(state, rt, device, ready).given, 'a light ready: its blocks')
  assert.equal(blocks(), 1)
  assert.equal(uploadStandalone(state, rt, device, []).given, undefined, 'none ready: none')
  destroyAllRetired(device)
  assert.equal(blocks(), 0, 'the buffer given back')
  assert.ok(uploadStandalone(state, rt, device, ready).given, 'ready again: made anew')
  assert.equal(blocks(), 1)
})

test("a material the page keeps holds none of a runtime let go: its maps' entries go with the runtime", async () => {
  const map = { transform: [1, 0, 0, 0, 1, 0, 0, 0, 1] }
  // A plain light function that reads its map: its record names the maps' entries of each runtime.
  const lamp = {
    graph: undefined,
    emissiveMap: map,
    surface: () => ({ emissive: [1, 0.5, 0.25] }),
  } as unknown as Material
  const gone = (() => {
    const sampler = {}
    const rt = {
      vis: {
        mapLayer: new Map([[map, 0]]),
        mapsSampler: sampler,
        textures: { color: { pages: { buffer: {} }, views: [{}, {}, {}, {}] }, warm: () => true },
      },
      run: { frame: 1 },
    } as unknown as WebgpuPagesRuntime
    const ready = readyMaterial(rt, lamp, () => true, 8)
    assert.ok(ready && ready !== 'waits', 'ready: its program and its map are')
    assert.ok(
      ready.entries.some((entry) => entry.resource === sampler),
      "its entries name the runtime's sampler",
    )
    return new WeakRef(sampler)
  })()
  assert.ok(await collectUntil(() => gone.deref() === undefined), 'the sampler let go')
  assert.ok(lamp.emissiveMap, 'while the page keeps the material')
})
