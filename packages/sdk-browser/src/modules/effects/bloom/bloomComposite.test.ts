// Two blooms composited into one image each blend by a look of their own (`bloomComposite.ts`): the
// look is a queue write, which every draw of one encoder reads as the last write left it, so one
// look for every bloom made the first glow composite by the second bloom's keep and dirt. The looks
// of blooms the chain no longer holds go with them. On the kit device, each draw's group read for
// the look it binds, and that look's words as the writes left them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyRetired } from '../../../gpu/core/frameRetire.ts'
import { HDR_FORMAT } from '../../../scene/targetFormats.ts'
import type { FusedBlend } from '../webgpuKinds.ts'
import { createBloomComposite } from './bloomComposite.ts'
import { createBloomPrograms } from './bloomPrograms.ts'
import { BLOOM_LOOK_BYTES, COMPOSITE_BINDINGS } from './bloomWgsl.ts'

/** The look buffer a composite's group binds (`COMPOSITE_BINDINGS.look`). */
function lookOf(group: unknown) {
  const { entries } = group as GPUBindGroupDescriptor
  const entry = [...entries].find(({ binding }) => binding === COMPOSITE_BINDINGS.look)!
  return (entry.resource as GPUBufferBinding).buffer
}

/** The words `buffer` holds now, as floats. */
function wordsOf(buffer: GPUBuffer) {
  const { data } = buffer as unknown as { data: Uint8Array }
  return Array.from(new Float32Array(data.buffer, data.byteOffset, BLOOM_LOOK_BYTES / 4))
}

/** Two blooms composited one after the other into one encoder: the first's glow kept by a tint,
 *  the second's with a dirt mask; the looks the two draws bind, in order. */
async function twoBlooms() {
  const gpu = fakeDevice()
  const composite = createBloomComposite(gpu.device, await createBloomPrograms(gpu.device))
  const view = () =>
    gpu.device
      .createTexture({
        size: { width: 8, height: 8 },
        format: HDR_FORMAT,
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
      })
      .createView()
  const tinted: FusedBlend = {
    glow: view(),
    keeps: true,
    keep: [0.5, 0.25, 0.125],
    mask: undefined,
    factor: [0, 0, 0],
  }
  const dirty: FusedBlend = {
    glow: view(),
    keeps: false,
    keep: [1, 1, 1],
    mask: view(),
    factor: [2, 3, 4],
  }
  const encoder = gpu.device.createCommandEncoder(),
    between = view()
  composite.draw(encoder, view(), tinted, between, 0)
  composite.draw(encoder, between, dirty, view(), 1)
  const looks = gpu.draws.slice(-2).map(({ groups }) => lookOf(groups[0]))
  return { gpu, composite, looks }
}

test('two blooms composited into one image each blend by their own keep and dirt', async () => {
  const { looks } = await twoBlooms()
  const [first, second] = looks
  assert.notEqual(first, second, 'a look each')
  assert.deepEqual(
    wordsOf(first),
    [0.5, 0.25, 0.125, 1, 0, 0, 0, 0],
    'the first: its tint, no dirt',
  )
  assert.deepEqual(wordsOf(second), [0, 0, 0, 0, 2, 3, 4, 1], 'the second: its dirt, all kept')
})

test('a chain that holds fewer blooms retires the looks of those it dropped; the release, all', async () => {
  const { gpu, composite, looks } = await twoBlooms()
  const [first, second] = looks
  const gone = (look: GPUBuffer) => gpu.destroyed.includes(look as never)
  composite.keep(1)
  destroyRetired(gpu.device)
  assert.deepEqual([gone(first), gone(second)], [false, true], 'the second bloom’s look alone')
  composite.release()
  destroyRetired(gpu.device)
  assert.ok(gone(first), 'the release retires the first')
})
