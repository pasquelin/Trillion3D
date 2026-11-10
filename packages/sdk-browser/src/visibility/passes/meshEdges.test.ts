// The mesh edges: the wireframe view draws the edges of what the image shows over a see-through
// background, the page's edges lie over any view, both in one pass over the clusters the cut
// submitted, after the composition; nothing exists, is compiled or binned apart while neither is
// asked.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { encodeMeshEdges, writeMeshEdgesView } from './meshEdges.ts'
import { MESH_EDGES_UNIFORM_FLOATS, VIS_EDGES_FRAGMENT, visEdgesShader } from './meshEdgesWgsl.ts'
import { meshEdgesOf, seeThrough, setWebgpuMeshEdges, writeBinOptions } from './binning.ts'
import { drawFinalImage, settledRt } from '../../frame/loop/hold.fixture.ts'
import { holdWebgpuFrame, keepWebgpuFrame } from '../../frame/loop/hold.ts'
import { selectionClip } from './selectionMask.ts'
import { uniformBlock } from '../../gpu/core/uniformBlock.ts'
import { resolveMeshEdges } from '../../session/world/meshEdgesOption.ts'
import { MESH_EDGES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { encodeXray } from './xray.ts'
import { linearToSrgb } from '../../../../math/src/color/color.ts'

// The x-ray's pipeline writes three channels: the flags WebGPU names them by.
;(globalThis as { GPUColorWrite?: object }).GPUColorWrite ??= { RED: 1, GREEN: 2, BLUE: 4 }

const displayView = { display: true } as unknown as GPUTextureView,
  depthView = { depth: true } as unknown as GPUTextureView

/** A runtime of the pass's reads, in `diagnostic` with `meshEdges`, its bins recording what they
 *  were told, no slot drawn. */
function runtime(diagnostic: string, meshEdges: ReturnType<typeof resolveMeshEdges> = null) {
  const bins: unknown[] = []
  const rt = {
    gpu: { displayView, depthView, hdrView: {}, targetSize: [640, 360], displaySize: [1280, 720] },
    vis: {
      visBindGroupLayout: { vis: true },
      gpuBins: { indirectBuffer: {}, write: (options: unknown) => bins.push(options) },
      drawLayerSlots: 0,
      presentClasses: { counts: new Map(), keys: [], moved: false, revision: 0 },
    },
    run: { diagnostic, meshEdges, depthDrawn: true, gpuDrawCalls: 0 },
    views: { active: { overrides: { post: true } } },
    setup: {},
    context: {},
  } as unknown as WebgpuPagesRuntime
  return { rt, bins }
}

test('the wireframe view draws each surface’s colour, opaque; the page’s edges hold over any view; none otherwise', () => {
  assert.deepEqual(meshEdgesOf(runtime('wireframe').rt), { color: null, opacity: 1 })
  assert.equal(meshEdgesOf(runtime('beauty').rt), null)
  assert.equal(meshEdgesOf(runtime('xray').rt), null, 'the x-ray draws its own edges')
  const white = resolveMeshEdges({ color: 0xffffff, opacity: 0.5 })
  assert.equal(meshEdgesOf(runtime('beauty', white).rt), white)
  assert.equal(meshEdgesOf(runtime('wireframe', white).rt), white, 'the page’s over the view’s')
})

test('the edges’ images bin the software raster’s rows to the slots they walk; others do not', () => {
  const told = (diagnostic: string, edges = false) => {
    const { rt, bins } = runtime(diagnostic, resolveMeshEdges(edges))
    writeBinOptions(rt)
    return bins
  }
  assert.deepEqual(told('beauty'), [{ softwareSlots: false }], 'off: nothing more binned')
  assert.deepEqual(told('beauty', true), [{ softwareSlots: true }])
  assert.deepEqual(told('wireframe'), [{ softwareSlots: true }])
  assert.deepEqual(told('xray'), [{ softwareSlots: true }])
  assert.equal(seeThrough(runtime('wireframe').rt), true, 'the wireframe’s background')
  assert.equal(
    seeThrough(runtime('beauty', resolveMeshEdges(true)).rt),
    false,
    'edges over the lit image',
  )
})

test('the edges’ colour, opacity and placement reach the uniform where its struct reads them', () => {
  const { device } = fakeDevice()
  const held = {
    block: uniformBlock(device, 'edges', MESH_EDGES_UNIFORM_FLOATS * 4),
    rect: new Float64Array(4),
  }
  const jitter = [0.25, -0.5],
    scene = [640, 360],
    display = [1280, 720]
  writeMeshEdgesView(
    held,
    resolveMeshEdges({ color: [0.5, 0, 1], opacity: 0.25 })!,
    jitter,
    scene,
    display,
  )
  const { f, u } = held.block.words
  const clip = selectionClip(new Float32Array(4), jitter, scene, display, [0, 0, 1280, 720])
  assert.deepEqual([...f.subarray(0, 4)], [...clip], 'the jitter taken off, onto the whole display')
  assert.deepEqual([...f.subarray(4, 10)], [0.25, -0.5, 640, 360, 0.5, 0.5])
  assert.equal(u[10], 0, 'its own colour, not the surface’s')
  assert.deepEqual(
    [...f.subarray(12, 16)],
    [Math.fround(linearToSrgb(0.5)), 0, 1, 0.25],
    'as the display shows it, its opacity',
  )
  writeMeshEdgesView(held, resolveMeshEdges(true)!, jitter, scene, display)
  assert.equal(u[10], 1, 'each surface’s colour')
  assert.equal(f[15], 1)
  const struct = /struct MeshEdgesView\{([^}]*)\}/.exec(visEdgesShader())![1]
  assert.equal(
    struct,
    'clip:vec4f,jitter:vec2f,scene:vec2f,sceneScale:vec2f,surface:u32,pad:u32,colour:vec4f,',
    'the words above, in that order',
  )
})

test('off, the pass makes, compiles and encodes nothing; on, one pass over the display colour after the composition', async () => {
  const { device, renderPipelines, passDescriptors, bindGroupLayouts } = fakeDevice()
  const encoder = device.createCommandEncoder()
  assert.equal(encodeMeshEdges(runtime('beauty').rt, device, encoder), false)
  assert.equal(encodeMeshEdges(runtime('xray').rt, device, encoder), false)
  assert.deepEqual(
    [renderPipelines.length, passDescriptors.length, bindGroupLayouts.length],
    [0, 0, 0],
  )
  const { rt } = runtime('wireframe')
  assert.equal(encodeMeshEdges(rt, device, encoder), false, 'compiling: the frames wait for it')
  await pipelinesSettled(device)
  assert.equal(encodeMeshEdges(rt, device, encoder), true)
  const [pipeline] = renderPipelines
  assert.equal(pipeline.label, MESH_EDGES_PASS)
  assert.equal(pipeline.fragment!.entryPoint, VIS_EDGES_FRAGMENT)
  assert.equal(
    pipeline.depthStencil,
    undefined,
    'the scene’s depth read in the shader, none written',
  )
  const [target] = [...pipeline.fragment!.targets]
  assert.equal(target?.format, 'rgba8unorm', 'the display colour')
  assert.equal(target?.blend?.color.srcFactor, 'src-alpha', 'its coverage blended over the image')
  assert.equal(pipeline.primitive?.cullMode, 'none', 'both faces')
  const [pass] = passDescriptors as GPURenderPassDescriptor[]
  const [attachment] = [...pass.colorAttachments]
  assert.deepEqual([attachment?.view, attachment?.loadOp], [displayView, 'load'])
  // Neither a capture of the lit image nor an image that drew no visibility draws them.
  const capture = runtime('wireframe').rt
  ;(capture.views.active as { overrides: { post: boolean } }).overrides.post = false
  const undrawn = runtime('wireframe').rt
  undrawn.run.depthDrawn = false
  for (const left of [capture, undrawn]) {
    encodeMeshEdges(left, device, encoder)
    await pipelinesSettled(device)
    assert.equal(encodeMeshEdges(left, device, encoder), false)
  }
  assert.equal(passDescriptors.length, 1)
  assert.equal(renderPipelines.length, 1, 'nothing made for them')
})

test('the page’s edges written on a held image draw it again, its history kept', () => {
  const rt = settledRt()
  Object.assign(rt.run, { meshEdges: null })
  for (let i = 0; i < 2; i++) {
    rt.run.frame++
    keepWebgpuFrame(rt)
  }
  const device = {} as GPUDevice
  drawFinalImage(rt, device)
  assert.equal(holdWebgpuFrame(rt, device), true, 'none asked: held')
  const edges = resolveMeshEdges(true)
  setWebgpuMeshEdges(rt, edges)
  assert.equal(rt.run.meshEdges, edges)
  assert.equal(holdWebgpuFrame(rt, device), false, 'the next image draws them')
  drawFinalImage(rt, device)
  setWebgpuMeshEdges(rt, edges)
  assert.equal(holdWebgpuFrame(rt, device), true, 'the same edges again: held')
})

test('edges written again with the same colour and opacity hold the image; another value moves the scene in place, never reshapes it', (t) => {
  const rt = settledRt()
  Object.assign(rt.run, { meshEdges: null })
  for (let i = 0; i < 2; i++) {
    rt.run.frame++
    keepWebgpuFrame(rt)
  }
  const device = {} as GPUDevice
  drawFinalImage(rt, device)
  const reshaped = t.mock.method(rt.run.gate, 'sceneChanged'),
    moved = t.mock.method(rt.run.gate, 'movedInPlace')
  const write = (edges: Parameters<typeof resolveMeshEdges>[0]) => {
    setWebgpuMeshEdges(rt, resolveMeshEdges(edges))
    const held = holdWebgpuFrame(rt, device)
    if (!held) drawFinalImage(rt, device)
    return held
  }
  assert.equal(write({ color: 0xff0000, opacity: 0.5 }), false, 'edges asked: drawn')
  assert.equal(write({ color: 0xff0000, opacity: 0.5 }), true, 'a new object of the same values')
  assert.equal(write({ color: 0xff0000, opacity: 0.25 }), false, 'another opacity')
  assert.equal(write({ color: 0x00ff00, opacity: 0.25 }), false, 'another colour')
  assert.equal(write({ opacity: 0.25 }), false, 'each surface’s own colour')
  assert.equal(write({ color: null, opacity: 0.25 }), true)
  assert.equal(write(false), false, 'none')
  assert.equal(write(null), true)
  assert.equal(reshaped.mock.callCount(), 0, 'no slider tick walks the scene again')
  assert.equal(moved.mock.callCount(), 5)
})

test('the wireframe view keeps the x-ray’s own pass out', async () => {
  const drawn = async (diagnostic: string) => {
    const { device, passDescriptors } = fakeDevice()
    const encoder = device.createCommandEncoder()
    const { rt } = runtime(diagnostic)
    encodeXray(rt, device, encoder)
    await pipelinesSettled(device)
    encodeXray(rt, device, encoder)
    return passDescriptors.length
  }
  assert.equal(await drawn('xray'), 1)
  assert.equal(await drawn('wireframe'), 0)
})
