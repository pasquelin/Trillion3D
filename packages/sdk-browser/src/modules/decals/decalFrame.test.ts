// The decals in a frame, on the tests' device: each decal the view holds faded then laid over the
// surfaces' base and normal layers, in the order of its sortOrder, one outside the view never
// drawn, the emission added to the lit image once lit, and an image whose programs compile drawn
// again, and one whose graph reads the world's time while it moves since the view's last image —
// neither paused nor while a reference stands it —, which the hold itself asks: a world resumed
// after a paused image draws it again, one out of sight asks nothing; a program no decal wears let
// go, and a uniform made again let go with its group.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createSceneDecalStore } from '../../../../sdk-core/src/scene/decal/store.ts'
import { viewProj } from '../../frame/backend/helpers.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { sessionHandle } from '../../gpu/core/sessionHandle.ts'
import type { UniformBlock } from '../../gpu/core/uniformBlock.ts'
import { askDecalPrograms, decalsWaiting, encodeDecalEmission, encodeDecals } from './decalFrame.ts'
import { heldCompiles, pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { createDecalGpu } from './decalGpu.ts'
import { usableDecalProgram } from './decalProgram.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { STANDING_ASKS } from '../../diagnostic/why/names.ts'
import { clockedView } from '../../materials/graph/clocks.fixture.ts'

/** A frame of `store` on the tests' device: its runtime, its camera and its encoder's records. */
function frame(store: ReturnType<typeof createSceneDecalStore>) {
  const made = fakeDevice()
  const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
  const colours = made.device.createTexture({ size: [4, 4, 4], format: 'rgba16float', usage })
  const depth = made.device.createTexture({ size: [4, 4], format: 'depth32float', usage })
  const lit = made.device.createTexture({ size: [4, 4], format: 'rgba16float', usage })
  const rt = {
    context: { sceneDecals: store },
    gpu: {
      surfaces: { colours },
      depthView: depth.createView(),
      hdrView: lit.createView(),
      targetSize: [4, 4],
      displaySize: [4, 4],
    },
    run: { diagnostic: 'beauty', graphClocks: { time: 0, realTime: 0 }, frame: 1 },
    vis: { mapLayer: new Map() },
  } as unknown as WebgpuPagesRuntime
  const cam = { eye: new Float64Array([0, 0, 10]), viewPoint: new Float64Array([0, 0, 1, 0]) }
  // An orthographic view of [-10, 10]², looking down -z.
  viewProj.set([0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0.01, 0, 0, 0, 0.5, 1])
  return { ...made, rt, cam: cam as unknown as EngineCamera }
}

const placed = (x: number) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1]
/** The compiles of the pipelines asked land. */
const landed = () => new Promise((resolve) => setTimeout(resolve, 20))

test('the decals the view holds are faded then laid in their order, the emission added once lit', async () => {
  const store = createSceneDecalStore()
  store.add({ id: 'late', matrix: placed(1), sortOrder: 1, color: [1, 0, 0] })
  store.add({ id: 'early', matrix: placed(-1), sortOrder: 0, emissive: [2, 2, 2] })
  store.add({ id: 'away', matrix: placed(40) })
  const { device, rt, cam, draws, passes } = frame(store)
  const encode = () => {
    const encoder = device.createCommandEncoder()
    const laid = encodeDecals(rt, device, encoder, cam)
    return laid + encodeDecalEmission(rt, device, encoder)
  }
  assert.equal(encode(), 0, 'nothing drawn while the programs compile')
  assert.equal(decalsWaiting(rt), true, 'the image is drawn again')
  await landed()
  draws.length = 0
  assert.equal(encode(), 5)
  assert.equal(decalsWaiting(rt), false)
  assert.deepEqual(
    draws.map((draw) => [draw.fragment, draw.vertexCount]),
    [
      ['decalFade', 36],
      ['decalLay', 36],
      ['decalFade', 36],
      ['decalLay', 36],
      ['decalEmit', 36],
    ],
  )
  // The early decal, the first laid, is the one that emits; the one outside the view is drawn
  // nowhere.
  assert.equal(draws[0].groups[0], draws[4].groups[0])
  const surfaces = passes.at(-2)!,
    emission = passes.at(-1)!
  assert.equal(surfaces.colors.length, 2)
  assert.equal(emission.colors.length, 1)
  // A view whose resolve paints a diagnostic lays none.
  ;(rt.run as { diagnostic: string }).diagnostic = 'xray'
  assert.equal(encode(), 0)
})

test('a decal whose graph reads the world’s time draws the view again while it moves, neither paused nor while a reference stands it', async () => {
  const g = material.graph('deferredDecal')
  g.output('baseColor', g.multiply(g.constant(1, 0, 0), g.time()))
  const store = createSceneDecalStore()
  store.add({ id: 'pulse', matrix: placed(0), graph: g })
  const { device, rt, cam } = frame(store)
  const view = clockedView(rt, rt.run.graphClocks)
  const image = () => view.image(() => encodeDecals(rt, device, device.createCommandEncoder(), cam))
  image()
  await landed()
  assert.equal(image(), 2, 'faded then laid')
  assert.equal(decalsWaiting(rt), false, 'the time stood since the view’s last image')
  view.step()
  assert.equal(decalsWaiting(rt), true, 'the time moved: the view is drawn again')
  assert.equal(image(), 2, 'drawn again')
  assert.equal(decalsWaiting(rt), false, 'the world is paused: nothing waits')
  view.step()
  assert.equal(decalsWaiting(rt), true, 'resumed')
  Object.assign(rt.run, { gate: { hold: { asks: STANDING_ASKS } } })
  assert.equal(decalsWaiting(rt), false, 'the world’s clock stands: nothing waits')
  assert.equal(image(), 2, 'still drawn')
  assert.equal(decalsWaiting(rt), false)
  // The view turned away from the decal: its next image reads no clock of it.
  Object.assign(rt.run, { gate: undefined })
  viewProj[12] = 50
  assert.equal(image(), 0, 'out of sight')
  view.step()
  assert.equal(decalsWaiting(rt), false, 'a decal out of sight asks nothing')
})

test('a program no decal wears any more is let go, here and on the device; one still worn is kept', async () => {
  const store = createSceneDecalStore()
  store.add({ id: 'plain', matrix: placed(-1) })
  store.add({ id: 'twin', matrix: placed(1) })
  store.add({ id: 'over', matrix: placed(3), blend: 'alphaComposite' })
  const made = frame(store)
  // Through a session's handle, as the engine draws: the device keeps the pipelines it compiled.
  const { device } = sessionHandle(made.device, '@t3d:decals')
  const { rt, cam, renderPipelines } = made
  const encode = async () => {
    encodeDecals(rt, device, device.createCommandEncoder(), cam)
    await landed()
  }
  await encode()
  const compiled = renderPipelines.length
  assert.equal(compiled, 4, 'two programs, each faded then laid')
  store.remove('twin')
  await encode()
  store.add({ id: 'twin', matrix: placed(1) })
  await encode()
  assert.equal(renderPipelines.length, compiled, 'the program another decal wears is kept')
  // Was: every program a decal ever wore stayed, its module and pipelines, on the device too.
  store.remove('over')
  await encode()
  store.add({ id: 'over', matrix: placed(3), blend: 'alphaComposite' })
  await encode()
  assert.equal(renderPipelines.length, compiled + 2, 'the one none wore was let go: compiled again')
})

test('a decal whose uniform changes size lets go of the old uniform and of its group', async () => {
  const { device, rt } = frame(createSceneDecalStore())
  const gpu = createDecalGpu(device)
  const program = usableDecalProgram({ blend: 'normal' })!
  const scene = { depth: rt.gpu.depthView!, size: [4, 4] as const }
  const [base, normal] = [0, 1].map((layer) =>
    rt.gpu.surfaces!.colours.createView({
      dimension: '2d',
      baseArrayLayer: layer,
      arrayLayerCount: 1,
    }),
  )
  const lay = (given: UniformBlock) =>
    gpu.lay(device.createCommandEncoder(), base, normal, scene, [{ program, given }])
  gpu.ready(program, ['fade', 'lay'])
  await landed()
  // The test's one hold of the old uniform, let go before the collection is awaited.
  const held: { old?: UniformBlock } = { old: gpu.given('d', program.bytes) }
  assert.equal(lay(held.old!), 2, 'drawn: its group made')
  const gone = new WeakRef(held.old!)
  const grown = gpu.given('d', program.bytes + 16)
  assert.notEqual(grown, held.old)
  delete held.old
  assert.equal(lay(grown), 2)
  // Was: the old uniform's group and its key stayed held, one set at each such edit.
  assert.ok(await collectUntil(() => gone.deref() === undefined), 'the old uniform let go')
})

test('the programs of every decal of the scene are asked at prepare, the one out of view too: the image it comes into view in holds none', async () => {
  const store = createSceneDecalStore()
  store.add({ id: 'away', matrix: placed(40), emissive: [2, 2, 2] })
  const { device, rt } = frame(store)
  const before = heldCompiles(device).length
  askDecalPrograms(rt, device)
  assert.equal(heldCompiles(device).length, before + 3, 'its fade, lay and emission, out of view')
  await pipelinesSettled(device)
  askDecalPrograms(rt, device)
  assert.equal(heldCompiles(device).length, before, 'landed, nothing more asked')
  // A decal of another program the scene gains later: asked at the entry after.
  store.add({ id: 'over', matrix: placed(41), blend: 'alphaComposite' })
  askDecalPrograms(rt, device)
  assert.equal(heldCompiles(device).length, before + 2, 'its fade and lay, the store moved')
})
