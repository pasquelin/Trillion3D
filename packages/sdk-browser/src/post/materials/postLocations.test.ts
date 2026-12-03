// The places of the post-process materials drawn where their image is made: an image written at
// another size than the one read (in the place of the tone mapper), the copy back into the target a
// later pass reads, and what the frame asks of each place.
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Blendables } from '../../../../sdk-core/src/world/effect/blendables.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  displayBlendablesDrawn,
  encodeDisplayBlendables,
  noteToneSource,
} from '../../frame/render/encodeBlendables.ts'
import {
  encodeSsrInputBlendables,
  encodeTranslucencyBlendables,
} from '../../frame/render/encodeLocations.ts'
import { POST_VIEW } from './postLayout.ts'
import { writePostView } from './postParams.ts'
import { createPostMaterials, type PostCall } from './postMaterials.ts'
import { copyBack } from './postCopy.ts'
import { usablePostProgram } from './postProgram.ts'
import { adoptLitImage, type LitImage } from '../../lighting/reflections/litImage.ts'

const tick = () => new Promise((resolve) => setTimeout(resolve, 20))

test('the frame uniform names the size of the image written where it is not the one read', () => {
  const out = new Float32Array(POST_VIEW.words)
  const frame = { projection: new Float64Array(16), perspective: true, custom: [1, 1] as const }
  const image = [2, 2, 4, 4] as const
  writePostView(out, { ...frame, image, scene: image, output: [8, 6] }, [1, 1])
  assert.deepEqual(Array.from(out.slice(POST_VIEW.custom + 2, POST_VIEW.custom + 4)), [8, 6])
  writePostView(out, { ...frame, image, scene: image }, [1, 1])
  assert.deepEqual(Array.from(out.slice(POST_VIEW.custom + 2, POST_VIEW.custom + 4)), [0, 0])
})

test('a chain written at the display’s size reads the input first, then the image the one before wrote', async () => {
  const { device, passes, textures, writes } = fakeDevice()
  const materials = createPostMaterials(device)
  const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT
  const view = (format: GPUTextureFormat) =>
    device.createTexture({ size: [4, 4], format, usage }).createView()
  const chain = new Blendables()
  const [first, second] = [material.postProcess(), material.postProcess()]
  chain.add(first)
  chain.add(second)
  const input = view('rgba16float')
  const call = {
    encoder: device.createCommandEncoder(),
    location: 'replacingTonemapper',
    chain: chain.chainAt('sceneColorAfterTonemapping'),
    input,
    format: 'rgba8unorm',
    frame: {
      projection: new Float64Array(16),
      perspective: true,
      image: [2, 2, 4, 4],
      scene: [2, 2, 4, 4],
      custom: [1, 1],
      output: [8, 6],
    },
    lit: input,
    depth: view('depth32float'),
    markedDepth: undefined,
    customStencil: undefined,
    stencilAllocated: false,
    clocks: { time: 0, realTime: 0 },
    preExposure: 1,
    allowStencil: true,
    allowBlend: true,
  } as PostCall
  assert.equal(materials.apply(call, chain.entries), input, 'nothing drawn while it compiles')
  await tick()
  const drawn = materials.apply(call, chain.entries)
  assert.notEqual(drawn, input)
  const made = passes.slice(-2)
  assert.equal(made.length, 2)
  for (const pass of made)
    assert.deepEqual(
      pass.commands.find(([name]) => name === 'setViewport')?.[1].slice(2, 4),
      [8, 6],
    )
  // Both targets of the chain are the display's size; the second reads what the first wrote, as an
  // image of that size, its uniform naming no other.
  const targets = textures.filter((t) => t.format === 'rgba8unorm')
  assert.ok(targets.length >= 1 && targets.every((t) => t.width === 8 && t.height === 6))
  const groupOf = (pass: (typeof made)[number]) =>
    pass.commands.find(([name]) => name === 'setBindGroup')![1][1] as GPUBindGroupDescriptor
  const entries = [...groupOf(made[1]).entries]
  assert.equal(entries[2].resource, made[0].colors[0]!.view, 'the second reads the first')
  const viewBuffer = (entries[0].resource as GPUBufferBinding).buffer
  // The uniform as its writes left it, each the words that changed since the one before.
  const held = new Uint32Array(POST_VIEW.words)
  for (const write of writes.filter((w) => w.buffer === viewBuffer))
    held.set(write.data as Uint32Array, write.offset / 4)
  const words = new Float32Array(held.buffer)
  assert.deepEqual(Array.from(words.slice(POST_VIEW.image, POST_VIEW.image + 4)), [8, 6, 8, 6])
  assert.deepEqual(Array.from(words.slice(POST_VIEW.custom + 2, POST_VIEW.custom + 4)), [0, 0])
})

test('a materials’ image is copied back over the target it drew over, once its pipeline landed', async () => {
  const { device, passes } = fakeDevice()
  const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT
  const made = () =>
    device.createTexture({ size: [4, 4], format: 'rgba16float', usage }).createView()
  const [source, target] = [made(), made()]
  const copy = () =>
    copyBack(device, device.createCommandEncoder(), source, target, 'rgba16float', [3, 2])
  assert.equal(copy(), false)
  await tick()
  assert.equal(copy(), true)
  const pass = passes.at(-1)!
  assert.equal(pass.colors[0]?.view, target)
})

test('the display image is written where a material replaces the tone mapper, the other places guarded by their image', () => {
  const chain = new Blendables()
  const rt = {
    context: { effects: { blendables: chain } },
    gpu: { effects: {}, hdrView: {}, depthView: {}, translucency: { active: true, phase: 'idle' } },
    run: { diagnostic: 'beauty' },
    capture: { capturing: false },
  } as unknown as WebgpuPagesRuntime
  assert.equal(displayBlendablesDrawn(rt), false)
  chain.add(material.postProcess({ blendableLocation: 'replacingTonemapper' }))
  assert.equal(displayBlendablesDrawn(rt), true)
  // The translucency is not drawn this image, and no lit image is kept for the reflections: nothing
  // drawn.
  const device = {} as GPUDevice,
    encoder = {} as GPUCommandEncoder
  assert.equal(encodeTranslucencyBlendables(rt, device, encoder), 0)
  assert.equal(encodeSsrInputBlendables(rt, device, encoder), 0)
})

/** A frame on the tests' device whose chain holds `location`'s material: its runtime and
 *  records. */
function placedFrame(location: 'translucencyAfterDof' | 'ssrInput' | 'replacingTonemapper') {
  const made = fakeDevice()
  const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT
  const view = (format: GPUTextureFormat) =>
    made.device.createTexture({ size: [4, 4], format, usage }).createView()
  const chain = new Blendables()
  chain.add(material.postProcess({ blendableLocation: location }))
  const layers = {
    active: true,
    phase: 'drawn',
    colorView: view('rgba16float'),
    drawn: [3, 3],
    extent: [4, 4],
  }
  const rt = {
    context: { effects: { blendables: chain } },
    gpu: {
      postMaterials: createPostMaterials(made.device),
      hdrView: view('rgba16float'),
      depthView: view('depth32float'),
      translucency: layers,
      targetSize: [3, 3],
      allocatedSize: [4, 4],
      displaySize: [8, 6],
      // The lit image the reflections keep, the frame's HDR target held as this image's.
      reflection: { lit: { image: { view: view('rgba16float') }, fresh: true, written: false } },
      hdrTexture: {},
      deferred: {},
    },
    vis: { gpuHiz: {} },
    views: { active: { overrides: { reflections: true, lighting: true, post: true } } },
    run: {
      diagnostic: 'beauty',
      gate: { cam: { projection: new Float64Array(16), perspective: 1 } },
      graphClocks: { time: 0, realTime: 0 },
    },
    capture: { capturing: false },
  } as unknown as WebgpuPagesRuntime
  return { ...made, rt, layers }
}

/** `encode` run until its pipelines landed: what the last run returned. */
async function landed(encode: () => number) {
  for (let i = 0; i < 2; i++) {
    encode()
    await tick()
  }
  return encode()
}

test('the translucency’s materials are drawn over it and copied back into it, once its layers are drawn', async () => {
  const { device, rt, layers, passes } = placedFrame('translucencyAfterDof')
  const encode = () => encodeTranslucencyBlendables(rt, device, device.createCommandEncoder())
  assert.equal(await landed(encode), 2, 'the material, then the copy')
  const [drawn, copied] = passes.slice(-2)
  assert.equal(copied.colors[0]?.view, layers.colorView, 'copied back into the translucency')
  assert.notEqual(drawn.colors[0]?.view, layers.colorView)
  layers.phase = 'fused'
  assert.equal(encode(), 0, 'composed already: nothing drawn')
})

test('the materials of the reflections’ input are drawn over the lit image into the one the next image keeps', async () => {
  const { device, rt, passes } = placedFrame('ssrInput')
  const gpu = rt.gpu as typeof rt.gpu & { reflection: { lit: LitImage } }
  const { lit } = gpu.reflection,
    shown = gpu.hdrView,
    kept = lit.image.view
  const encode = () => encodeSsrInputBlendables(rt, device, device.createCommandEncoder())
  assert.equal(await landed(encode), 2)
  assert.equal(passes.at(-1)!.colors[0]?.view, kept, 'copied into the reflections’ own lit image')
  assert.ok(
    passes.every(({ colors }) => colors[0]?.view !== shown),
    'the image shown left as is',
  )
  // Kept as it stands: the HDR target keeps what the image showed, which a held frame and a read
  // of the image compose again (`canvasOnly`).
  adoptLitImage(gpu)
  assert.ok(gpu.hdrView === shown && lit.image.view === kept, 'neither target traded')
  assert.deepEqual([lit.fresh, lit.written], [false, false])
  // An image the materials drew nothing over: the two targets take turns.
  lit.fresh = true
  adoptLitImage(gpu)
  assert.ok(gpu.hdrView === kept && lit.image.view === shown, 'traded')
  // A view whose reflections keep no lit image draws none.
  ;(rt.gpu as { reflection?: object }).reflection = undefined
  assert.equal(encode(), 0)
})

test('the materials in the place of the tone mapper read the composition’s image and write the display at its size', async () => {
  const { device, rt, passes, writes } = placedFrame('replacingTonemapper')
  const display = device
    .createTexture({ size: [8, 6], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT })
    .createView()
  // The image before composed another, resolved at the display's size: this one's is read.
  noteToneSource(rt, display, true)
  noteToneSource(rt, rt.gpu.hdrView!, false)
  const encode = () =>
    encodeDisplayBlendables(rt, device, device.createCommandEncoder(), display, undefined)
  assert.equal(await landed(encode), 2, 'the material, then the copy onto the display')
  const [drawn, copied] = passes.slice(-2)
  const viewport = drawn.commands.find(([name]) => name === 'setViewport')?.[1]
  assert.deepEqual(viewport?.slice(2, 4), [8, 6])
  const group = drawn.commands.find(
    ([name]) => name === 'setBindGroup',
  )![1][1] as GPUBindGroupDescriptor
  assert.equal([...group.entries][2].resource, rt.gpu.hdrView, 'it reads the linear image')
  assert.equal(copied.colors[0]?.view, display)
  // The image read is the lit one at the size drawn, in its texture's; the image written the
  // display's.
  const viewBuffer = ([...group.entries][0].resource as GPUBufferBinding).buffer
  const held = new Uint32Array(POST_VIEW.words)
  for (const write of writes.filter((w) => w.buffer === viewBuffer))
    held.set(write.data as Uint32Array, write.offset / 4)
  const words = new Float32Array(held.buffer)
  assert.deepEqual(Array.from(words.slice(POST_VIEW.image, POST_VIEW.image + 4)), [3, 3, 4, 4])
  assert.deepEqual(Array.from(words.slice(POST_VIEW.custom + 2, POST_VIEW.custom + 4)), [8, 6])
})

test('in the place of the tone mapper one material draws: the first in the chain’s order whose graph is not refused', async () => {
  const { device, rt, passes } = placedFrame('replacingTonemapper')
  /** A material in the place of the tone mapper at `priority`, its colour `emissive`. */
  type Graph = ReturnType<typeof material.graph>
  const tinted = (priority: number, emissive: (g: Graph) => ReturnType<Graph['constant']>) => {
    const graph = material.graph('postProcess')
    graph.output('emissive', emissive(graph))
    const location = 'replacingTonemapper'
    return material.postProcess({ blendableLocation: location, blendablePriority: priority, graph })
  }
  const first = tinted(-2, (g) => g.constant(0, 0, 1))
  // Ahead of the plain one the frame holds (priority 0): a later one, the first, and one refused.
  const chain = rt.context.effects!.blendables
  chain.add(tinted(-1, (g) => g.constant(1, 0, 0)))
  chain.add(first)
  chain.add(tinted(-3, (g) => g.worldPosition()))
  const display = device
    .createTexture({ size: [8, 6], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT })
    .createView()
  noteToneSource(rt, rt.gpu.hdrView!, false)
  const encode = () =>
    encodeDisplayBlendables(rt, device, device.createCommandEncoder(), display, undefined)
  assert.equal(await landed(encode), 2, 'one material, then the copy onto the display')
  const [drawn] = passes.slice(-2)
  const [, [pipeline]] = drawn.commands.find(([name]) => name === 'setPipeline')!
  const { module } = (pipeline as GPURenderPipelineDescriptor).fragment!
  const { code } = module as unknown as { code: string }
  assert.equal(code, usablePostProgram(first)!.wgsl, 'the first of the chain’s order drew')
})
