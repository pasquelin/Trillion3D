// The WebGPU guide pass: free while no guide is shown, drawn over the display target with the
// unjittered camera — outside temporal accumulation — tested against the opaque depth it never
// writes, and a held frame refused once the page changed its guides.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createGuideSet } from './guideSet.ts'
import { createWebgpuGuidePass } from './guidePass.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { holdWebgpuFrame, keepWebgpuFrame } from '../../frame/loop/hold.ts'
import { unsettledMask } from '../../frame/loop/unsettled.ts'
import { drawFinalImage, settledRt } from '../../frame/loop/hold.fixture.ts'
import { GUIDE_UNIFORM_FLOATS, writeGuideView } from './guideShaders.ts'
import {
  askGuidePass,
  encodeWebgpuGuides,
  guidesMoved,
  guidesShown,
} from '../../frame/render/encodeGuides.ts'
import { families } from '../../session/host/families.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  pipelinesSettled,
  swapsSettled,
  type LandingGate,
} from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'

/** A gate no landing is heard by: these images are drawn before the session's first. */
const NO_GATE: LandingGate = { resourcesChanged() {} }

// The guides' code, which a frame that draws them waits for (`familyUse.ts`), arrived.
await families.guides.load()

/** The kit's device, and an encoder of its own. */
function recorder() {
  const gpu = fakeDevice()
  return { ...gpu, encoder: gpu.device.createCommandEncoder() }
}

const unjittered = Float64Array.from({ length: 16 }, (_, i) => (i % 5 === 0 ? 1 : 0)),
  jittered = Float64Array.from(unjittered, (v, i) => (i === 8 ? 0.25 : v))
const color = { color: true } as unknown as GPUTextureView,
  depth = { depth: true } as unknown as GPUTextureView,
  hdr = { hdr: true } as unknown as GPUTextureView

test('a world that holds no guide makes no pass; a hidden one has it compiled before it shows, no frame held, and it encodes nothing', async () => {
  const { device, encoder, renderPipelines, buffers, writes, passDescriptors } = recorder()
  const guides = createGuideSet()
  const rt = { context: { guides }, gpu: {}, run: {} } as never as Parameters<
    typeof askGuidePass
  >[0]
  askGuidePass(rt, device)
  assert.equal(rt.gpu.guides, undefined, 'none held: no pass, no pipeline')
  for (const made of [renderPipelines, buffers, writes, passDescriptors])
    assert.equal(made.length, 0)
  guides.lines({ positions: [0, 0, 0, 1, 0, 0] }).setVisible(false)
  askGuidePass(rt, device)
  const pass = rt.gpu.guides!
  assert.ok(pass, 'a guide held, hidden: the pass is made')
  assert.equal(pipelinesCompiling(device), false, 'its pipeline started, no frame waiting for it')
  await pipelinesSettled(device)
  assert.equal(renderPipelines.length, 1, 'its pipeline compiled before a guide is shown')
  assert.equal(
    pass.encode(encoder, guides, color, depth, { viewProjection: unjittered }, [8, 4], 1, [0, 0]),
    false,
  )
  for (const made of [buffers, writes, passDescriptors]) assert.equal(made.length, 0)
})

test('guides draw over the display target, depth read and never written', async () => {
  const { device, encoder, renderPipelines, buffers, bindGroups, passDescriptors, draws } =
    recorder()
  const guides = createGuideSet(),
    pass = createWebgpuGuidePass(device, NO_GATE)
  assert.equal(
    pipelinesCompiling(device),
    false,
    'its pipeline compiles off the frame from now, no frame held',
  )
  await pipelinesSettled(device)
  guides.lines({ positions: [0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 0] })
  assert.equal(
    pass.encode(encoder, guides, color, depth, { viewProjection: unjittered }, [8, 4], 1, [0, 0]),
    true,
  )
  const [pipeline] = renderPipelines
  assert.equal(pipeline.depthStencil, undefined, 'no depth attachment: nothing can write it')
  assert.equal([...pipeline.fragment!.targets][0]?.format, 'rgba8unorm', 'the display target')
  const [descriptor] = passDescriptors as GPURenderPassDescriptor[]
  const [attachment] = [...descriptor.colorAttachments]
  assert.equal(attachment?.view, color)
  assert.equal(attachment?.loadOp, 'load', 'over the composed image')
  assert.equal(descriptor.depthStencilAttachment, undefined)
  const [group] = bindGroups
  assert.equal([...group.entries][1]?.resource, depth, 'the scene depth, read in the shader')
  assert.deepEqual([draws[0].vertexCount, draws[0].instanceCount], [6, 2], 'one quad per segment')
  pass.encode(encoder, guides, color, depth, { viewProjection: unjittered }, [8, 4], 1, [0, 0])
  assert.equal(renderPipelines.length, 1, 'built once')
  assert.equal(buffers.length, 2, 'uniform and instances, uploaded once')
  assert.equal(bindGroups.length, 1, 'the same depth view keeps its group')
  const resized = { depth: 'resized' } as unknown as GPUTextureView
  pass.encode(encoder, guides, color, resized, { viewProjection: unjittered }, [8, 4], 1, [0, 0])
  const again = bindGroups[1]
  assert.equal([...again.entries][1]?.resource, resized, 'a resized depth is bound anew')
})

test("a guide shown after the session's first image holds no frame while its program compiles: the image drawn without it, a page's read waiting for it, its landing drawing the view again", async () => {
  const { device, encoder } = recorder()
  noteFirstImage(device)
  const told: number[] = []
  const gate: LandingGate = { resourcesChanged: (cause) => void told.push(cause) }
  const guides = createGuideSet(),
    pass = createWebgpuGuidePass(device, gate)
  guides.lines({ positions: [0, 0, 0, 1, 0, 0] })
  pass.askShown()
  const encode = () =>
    pass.encode(encoder, guides, color, depth, { viewProjection: unjittered }, [8, 4], 1, [0, 0])
  assert.equal(encode(), false, 'compiling: the image drawn without the guides')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  const read = swapsSettled(device)
  assert.ok(read, "a page's read waits for it")
  await read
  assert.deepEqual(told, [CAUSE.programLanded], 'its landing draws the view again, once')
  assert.equal(encode(), true, 'drawn with it')
  assert.equal(told.length, 1, 'a compiled program is only read')
})

test('the foreground draws over everything after the scene’s guides, in a depth of its own', async () => {
  const { device, encoder, renderPipelines, passDescriptors, draws, textures, destroyed } =
    recorder()
  const guides = createGuideSet(),
    pass = createWebgpuGuidePass(device, NO_GATE)
  const front = object.mesh(geometry.box(1, 1, 1))
  guides.lines({ positions: [0, 0, 0, 1, 0, 0] })
  guides.add(front, { faces: true, foreground: true })
  const encode = () =>
    pass.encode(encoder, guides, color, depth, { viewProjection: unjittered }, [8, 4], 1, [0, 0])
  // Its programs are asked at the first image that shows one, the frames waiting for them.
  assert.equal(encode(), false, 'compiling: nothing yet')
  await pipelinesSettled(device)
  assert.equal(encode(), true)
  const [scene, foreground] = passDescriptors as GPURenderPassDescriptor[]
  assert.equal(scene.depthStencilAttachment, undefined, 'the scene’s guides write no depth')
  const own = foreground.depthStencilAttachment!
  assert.equal(own.depthLoadOp, 'clear', 'the foreground’s depth, its own, cleared')
  const made = textures.at(-1)!
  assert.deepEqual([made.width, made.height], [8, 4], 'at the display’s size')
  const fronts = renderPipelines.filter((p) => p.depthStencil)
  assert.ok(
    fronts.every((p) => p.fragment!.entryPoint === 'foregroundMain'),
    'no scene test',
  )
  // Twelve triangles of the box, after the scene's segment.
  assert.deepEqual(
    draws.map((d) => [d.vertexCount, d.instanceCount]),
    [
      [6, 1],
      [36, 1],
    ],
  )
  guides.clear()
  guides.lines({ positions: [0, 0, 0, 1, 0, 0] })
  encode()
  destroyRetired(device)
  assert.ok(destroyed.includes(made), 'no foreground shown: its depth goes')
})

test('outgrown instances live until the frame is submitted: the image encoded names them', async () => {
  const { device, encoder, buffers, destroyed } = recorder()
  const guides = createGuideSet(),
    pass = createWebgpuGuidePass(device, NO_GATE)
  await pipelinesSettled(device)
  const draw = () =>
    pass.encode(encoder, guides, color, depth, { viewProjection: unjittered }, [8, 4], 1, [0, 0])
  guides.lines({ positions: [0, 0, 0, 1, 0, 0] })
  draw()
  const first = buffers.at(-1)!
  guides.lines({ positions: Array.from({ length: 60 }, (_, i) => i % 7) })
  draw()
  assert.notEqual(buffers.at(-1), first, 'grown to hold the new segments')
  assert.ok(!destroyed.includes(first), 'not destroyed while the image may still draw from it')
  destroyRetired(device)
  assert.ok(destroyed.includes(first), 'destroyed after the frame is submitted')
})

test('the pass draws with the camera, not the jittered matrix of temporal accumulation', async () => {
  const { device, encoder, writes, passDescriptors } = recorder()
  const guides = createGuideSet()
  const rt = {
    context: { guides },
    gpu: {
      displayView: color,
      depthView: depth,
      hdrView: hdr,
      displaySize: [8, 4],
      targetSize: [8, 4],
      guides: undefined,
      guideRevision: 0,
      temporal: {
        frame: {
          active: true,
          viewProjection: jittered,
          jitter: [0.25, -0.125],
          jitterGrid: [8, 4],
        },
      },
    },
    run: { gpuDrawCalls: 0 },
    setup: { pixelRatio: () => 2 },
    views: { active: {} },
  } as never as Parameters<typeof guidesShown>[0]
  guides.points({ positions: [0, 0, -2] })
  assert.equal(guidesMoved(rt), true, 'a change the last image did not draw')
  assert.equal(guidesShown(rt), true)
  assert.equal(guidesMoved(rt), false, 'the image about to be encoded draws it')
  askGuidePass(rt, device)
  await pipelinesSettled(device)
  encodeWebgpuGuides(rt, encoder, { viewProjection: unjittered } as never)
  const view = writes.find(({ data }) => data.length === GUIDE_UNIFORM_FLOATS)!
  assert.deepEqual(
    [...view.data.slice(16, 20)],
    [8, 4, 0.25, -0.125],
    'the viewport: the display, and the jitter in the target’s pixels',
  )
  const expected = writeGuideView(
    new Float32Array(GUIDE_UNIFORM_FLOATS),
    unjittered,
    [0, 0, 0],
    8,
    4,
    2,
    [0.25, -0.125],
  )
  assert.deepEqual(
    [...view.data],
    [...expected],
    "with the jitter of the depth, at the host's pixel ratio",
  )
  const [descriptor] = passDescriptors as GPURenderPassDescriptor[]
  assert.notEqual([...descriptor.colorAttachments][0]?.view, hdr, 'never the image history reads')
  assert.equal(rt.run.gpuDrawCalls, 1)
})

test('a session without guides reads nothing and holds as before', () => {
  const rt = { context: {}, gpu: { guideRevision: 0 } } as never as Parameters<
    typeof guidesShown
  >[0]
  assert.equal(guidesShown(rt), false)
  assert.equal(guidesMoved(rt), false)
})

test('a guide changed on a held image releases it, and leaves the accumulation still', () => {
  const rt = settledRt()
  const guides = createGuideSet()
  rt.context.guides = guides
  for (let i = 0; i < 2; i++) {
    rt.run.frame++
    keepWebgpuFrame(rt)
  }
  const device = {} as GPUDevice
  drawFinalImage(rt, device)
  assert.equal(holdWebgpuFrame(rt, device), true, 'no guide yet: the image is held')
  guides.lines({ positions: [0, 0, 0, 1, 0, 0] })
  assert.equal(unsettledMask(rt), 0, 'a guide moves nothing temporal accumulation reads')
  assert.equal(holdWebgpuFrame(rt, device), false, 'the next image draws the guide')
  guidesShown(rt as never)
  drawFinalImage(rt, device)
  assert.equal(holdWebgpuFrame(rt, device), true, 'drawn once, held again')
})
