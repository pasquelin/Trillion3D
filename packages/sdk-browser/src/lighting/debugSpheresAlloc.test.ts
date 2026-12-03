// The pass of a debug sphere draw (the lightmap's samples, the translucent light volume's cells) begins
// over its kept descriptor and creates nothing (`createSpheresPass`, `beginSpheresPass`), and lets its
// views go once begun — measured as the optimiser compiles it, escape analysis off, on a process of
// its own (`heapGrowth.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { beginSpheresPass, createSpheresPass } from './debugSpheres.ts'

test('a sphere pass begins over its kept descriptor, creates nothing, and holds no view after', () => {
  const pass = createSpheresPass('spheres', 2)
  const seen: GPURenderPassDescriptor[] = []
  const begun = {} as GPURenderPassEncoder
  const encoder = {
    beginRenderPass: (descriptor: GPURenderPassDescriptor) => {
      if (!seen.length) seen.push(structuredClone(descriptor))
      return begun
    },
  } as unknown as GPUCommandEncoder
  const colours = [{ id: 'base' }, { id: 'flags' }] as unknown as GPUTextureView[]
  const depth = { id: 'depth' } as unknown as GPUTextureView
  const image = () => {
    if (beginSpheresPass(encoder, pass, colours, depth) !== begun) throw new Error()
  }
  image()
  const first = seen[0] as unknown as {
    colorAttachments: { view: { id: string } }[]
    depthStencilAttachment: { view: { id: string } }
  }
  assert.deepEqual(
    [first.colorAttachments.map(({ view }) => view.id), first.depthStencilAttachment.view.id],
    [['base', 'flags'], 'depth'],
    'the views of the image named',
  )
  assert.deepEqual(
    [pass.colorAttachments.map(({ view }) => view), pass.depthStencilAttachment.view],
    [[undefined, undefined], undefined],
    'let go once begun',
  )
  const bytes = grown(image, [image, beginSpheresPass]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes a pass`)
})
