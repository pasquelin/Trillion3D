// Every target of the front layer allows each way it is bound (#1679): the front pass draws its covering depth's companions, its
// flags, normals and lobes; the trace samples the flags, normals and lobes; the sampled lighting reads the lit layer's lobes by load
// as it reads the opaque surfaces' (`PHYSICAL_LOBES_TARGET`, a read-only storage texture); the trace's last pass and the pack of the
// suns' shadow write the traced radiance, which the blend reads by load (`FRONT_TRACED_LAYOUT`). Where the lobes were drawn and
// sampled alone, the lit layer's sampled lighting was refused them and the device was lost.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { frontLayerRig } from './frontDepth.fixture.ts'
import { PHYSICAL_LOBES_TARGET } from '../../materials/surface/physicalLobes.ts'
import { FRONT_TRACED_LAYOUT } from './frontLayer.ts'

installGpuGlobals()

/** The usage a binding of layout `entry` asks of its texture: a storage texture's, or a sampled one's. */
const asked = (entry: Pick<GPUBindGroupLayoutEntry, 'storageTexture' | 'texture'>) =>
  entry.storageTexture ? GPUTextureUsage.STORAGE_BINDING : GPUTextureUsage.TEXTURE_BINDING

test("each target of the front layer allows every binding of it, whatever the pass's outputs", () => {
  const { RENDER_ATTACHMENT, TEXTURE_BINDING } = GPUTextureUsage
  for (const outputs of [1, 2, 3] as const) {
    const { layer, bytes, front } = frontLayerRig()
    layer.begin(1, front, outputs, bytes)
    const textureOf = (view: GPUTextureView) => (view as unknown as { texture: GPUTexture }).texture
    const bindings: [string, GPUTextureView, number][] = [
      ['flags', layer.views.flags, RENDER_ATTACHMENT | TEXTURE_BINDING],
      ['normals', layer.views.normals, RENDER_ATTACHMENT | TEXTURE_BINDING],
      ['lobes', layer.views.lobes, RENDER_ATTACHMENT | TEXTURE_BINDING],
      ['lobes', layer.views.lobes, asked(PHYSICAL_LOBES_TARGET.layoutEntry())],
      ['traced', layer.views.traced, asked(FRONT_TRACED_LAYOUT)],
    ]
    for (const [name, view, usage] of bindings)
      assert.equal(textureOf(view).usage & usage, usage, `outputs ${outputs}: the ${name}`)
  }
})
