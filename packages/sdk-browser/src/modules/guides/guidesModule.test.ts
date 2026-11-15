// The guides are a module, on by default, the transform controls a part of it: a world that says
// nothing draws its guides as it always did. Off, its guides are declarations — held as made, none
// drawn, picked, followed nor asked a frame for, their code never fetched, the guide pass given back
// after the image that may name it —, drawn again as they stand when it starts. The part
// `transform` off lets the controls' bodies go — their handles off the image and the pointer, their
// code never asked — and the other guides draw on; back on, each control is made again as it stood.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { Light } from '../../../../sdk-core/src/world/light/light.ts'
import { helper } from '../../api/helperFamily.ts'
import { GUIDES_MODULE } from '../../../../sdk-core/src/modules/guides/descriptor.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { frameFamilies } from '../../session/frameFamilies.ts'
import { families } from '../../session/host/families.ts'
import { recordedRaycast } from '../../session/world/raycast.fixture.ts'
import { askGuidePass, releaseGuidePass } from '../../frame/render/encodeGuides.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { reportsIn } from '../../diagnostic/events/thrown.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { canvasOf } from '../../session/world/engineWorld.fixture.ts'
import { createWorld } from '../../session/world/world.ts'
import { anyGuideShown, createGuideSet, type GuideSet } from './guideSet.ts'
import { createGuidesLife } from './guidesLife.ts'
import * as guideCode from './guideCode.ts'
import { rig } from './transform/transform.fixture.ts'
import { createTransformControls } from './transform/transform.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { fixtureSurface } from '../../camera/controls/controls.fixture.ts'

// The packing a pass and a pick read is the guides' code, a family on demand: loaded as a frame
// that shows a guide loads it. What each test counts is what is asked of it.
await families.guides.load()

type Gpu = Parameters<typeof releaseGuidePass>[0]

/** A world's modules over `guides`, the life of the guides giving back `gpu`'s pass: whether each
 *  release found one. */
function modulesOver(t: TestContext, guides: GuideSet, gpu: Gpu = {} as Gpu) {
  const released: boolean[] = []
  const life = createGuidesLife(guides, () => void released.push(releaseGuidePass(gpu)))
  const modules = createWorldModules({ canvas: {} as never, changed: () => {}, guides: life })
  t.after(() => modules.dispose())
  return { page: modules.page, released }
}

/** Guides that count the frames they ask, under a world's modules. */
function worldOf(t: TestContext) {
  const asked = { frames: 0 }
  const guides = createGuideSet(() => asked.frames++)
  return { guides, asked, ...modulesOver(t, guides) }
}

/** What a frame asks of the guides' code: the families it waits for, the pass's fetch, a pick's. */
function asksOf(t: TestContext) {
  const get = t.mock.method(families.guides, 'get', () => guideCode as never)
  const held = t.mock.method(families.guides, 'held', () => guideCode as never)
  const load = t.mock.method(families.guides, 'load', async () => guideCode as never)
  return () => get.mock.callCount() + held.mock.callCount() + load.mock.callCount()
}

/** A runtime whose session draws `guides` on `gpu`. */
const runtimeOf = (guides: GuideSet, gpu: object = {}) =>
  ({ gpu, run: {}, context: { guides } }) as unknown as WebgpuPagesRuntime

const segment = [0, 0, -10, 1, 0, -10]
/** A press on the x arrow of handles at the origin, seen from ten units ahead (`rig`). */
const onArrow = { pointerId: 1, button: 0, clientX: 243, clientY: 200 }

test('the guides module is on by default, the transform controls its one part', () => {
  const { name, enabledByDefault, requires, parts } = GUIDES_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['guides', true, [], ['transform']])
})

test('no word: the guides draw, ask their frames and their code as they always did', (t) => {
  const { guides, asked, page, released } = worldOf(t)
  assert.deepEqual([page.state('guides').enabled, page.state('guides').by], [true, 'default'])
  const asks = asksOf(t)
  guides.lines({ positions: segment })
  assert.equal(asked.frames, 1, 'a guide drawn asks its frame')
  assert.deepEqual(frameFamilies({ guides }), ['guides'])
  const rt = runtimeOf(guides)
  askGuidePass(rt, fakeDevice().device)
  assert.ok(rt.gpu.guides, 'the pass made')
  assert.equal(asks(), 1, 'its code asked once')
  assert.deepEqual([guides.visibleInstances(), released], [1, []])
})

test('off: no guide drawn, picked nor asked, its code never fetched; the guides kept as made', async (t) => {
  const { guides, asked, page, released } = worldOf(t)
  const line = guides.lines({ positions: segment })
  const revision = guides.revisionFor()
  page.set('guides', false)
  assert.deepEqual([asked.frames, released], [2, [false]], 'the image after drawn without them')
  assert.ok(guides.revisionFor() > revision, 'a view held on its image draws it again')
  const asks = asksOf(t)
  const rt = runtimeOf(guides)
  askGuidePass(rt, fakeDevice().device)
  assert.equal(rt.gpu.guides, undefined, 'no pass')
  assert.deepEqual([frameFamilies({ guides }), guides.visibleInstances()], [[], 0])
  const { raycast } = recordedRaycast({ guides })
  assert.equal(await raycast({ x: 200, y: 200 }, { guides: true }), null, 'none met')
  assert.equal(anyGuideShown(guides), false)
  // Declarations while off: held and counted, no frame asked, no image moved.
  const held = guides.revisionFor()
  guides.points({ positions: [0, 1, -10] })
  line.setVisible(false).setVisible(true)
  assert.deepEqual([guides.vertexCount, asked.frames, guides.revisionFor()], [4, 2, held])
  assert.equal(asks(), 0, 'nothing asked of the code')
  page.set('guides', true)
  assert.equal(asked.frames, 3, 'back on: a frame asked')
  assert.ok(guides.revisionFor() > held, 'the held image drawn again')
  assert.deepEqual([guides.visibleInstances(), frameFamilies({ guides })], [2, ['guides']])
})

test('off, a guide that follows a node stands still; back on, it follows again', (t) => {
  const { guides, page } = worldOf(t)
  const bulb = new Light('PointLight')
  guides.add(helper.pointLight(bulb, 0.5))
  page.set('guides', false)
  const revision = guides.revision
  bulb.position.set(1, 2, 3)
  guides.follow()
  assert.equal(guides.revision, revision, 'not followed while off')
  page.set('guides', true)
  const started = guides.revision
  guides.follow()
  assert.equal(guides.revision, started + 1, 'followed where the node stands now')
})

test('a pick under way when the module stops meets no guide once the code comes', async (t) => {
  const { guides, page } = worldOf(t)
  guides.lines({ positions: segment })
  let land = () => {}
  t.mock.method(families.guides, 'get', () => undefined)
  t.mock.method(families.guides, 'load', () => new Promise((done) => (land = () => done(guideCode))))
  const { raycast } = recordedRaycast({ guides })
  const met = raycast({ x: 220, y: 200 }, { guides: true, linePixels: 5 })
  page.set('guides', false)
  land()
  assert.equal(await met, null, 'stopped while it came: none met')
})

test('the stop gives the guide pass back after the image that may name it; the start draws the same', async (t) => {
  const gpu = fakeDevice()
  const encoder = gpu.device.createCommandEncoder()
  const guides = createGuideSet()
  const held = { device: gpu.device } as Gpu
  const { page, released } = modulesOver(t, guides, held)
  const rt = runtimeOf(guides, held)
  guides.lines({ positions: segment })
  /** The pass made, its programs landed, an image drawn: its buffers and the instances drawn. */
  const drawn = async () => {
    askGuidePass(rt, gpu.device)
    await pipelinesSettled(gpu.device)
    const before = gpu.buffers.length
    const view = { viewProjection: Float64Array.from({ length: 16 }, (_, i) => +(i % 5 === 0)) }
    rt.gpu.guides!.encode(encoder, guides, {} as never, {} as never, view, [8, 4], 1, [0, 0])
    return { made: gpu.buffers.slice(before), instances: gpu.draws.at(-1)!.instanceCount }
  }
  const first = await drawn()
  assert.ok(first.made.length > 0)
  const packed = guides.pack()
  page.set('guides', false)
  assert.equal(rt.gpu.guides, undefined, 'the pass given back')
  assert.deepEqual(released, [true])
  assert.ok(!first.made.some((made) => gpu.destroyed.includes(made as never)), 'not under an open image')
  destroyRetired(gpu.device)
  assert.ok(first.made.every((made) => gpu.destroyed.includes(made as never)), 'gone once it is submitted')
  page.set('guides', true)
  const again = await drawn()
  assert.deepEqual([again.made.length, again.instances], [first.made.length, first.instances])
  assert.notEqual(guides.pack(), packed, 'its packing let go at the stop, made again')
})

test('the part transform off: the controls neither drawn, taken nor fetched; the other guides as ever', (t) => {
  const { surface, gizmo, guides } = rig({ x: 0, y: 0, z: 0 })
  const { page } = modulesOver(t, guides)
  page.set('guides', { transform: false })
  const asked = t.mock.method(families.transformControls, 'get')
  const box = object.mesh(geometry.box(1, 1, 1))
  gizmo.attach(box)
  assert.equal(gizmo.object, box, 'set')
  assert.equal(gizmo.handles.children.length, 0, 'not built')
  guides.lines({ positions: segment })
  assert.deepEqual([guides.vertexCount, guides.visibleInstances()], [2, 1], 'the page’s line')
  surface.fire('pointerdown', onArrow)
  surface.fire('pointerup', onArrow)
  assert.equal(gizmo.dragging, false, 'no handle under the pointer')
  assert.equal(asked.mock.callCount(), 0, 'their code never asked')
  page.set('guides', { transform: true })
  assert.ok(gizmo.handles.children.length > 0 && guides.vertexCount > 2, 'built and drawn again')
  surface.fire('pointerdown', onArrow)
  assert.equal(gizmo.dragging, true, 'and taken')
  surface.fire('pointerup', onArrow)
})

test('the stop lets every packing go, a camera’s own included', (t) => {
  const { gizmo, guides, camera } = rig({ x: 0, y: 0, z: 0 })
  const { page } = modulesOver(t, guides)
  gizmo.attach(object.mesh(geometry.box(1, 1, 1)))
  /** What the handles' packing holds, read now: made anew where it was let go. */
  const held = () => {
    const packing = guides.pack(true, camera)
    return packing.data.length + packing.faces.length
  }
  assert.ok(held() > 0, 'the handles packed for their camera')
  page.set('guides', false)
  assert.equal(held(), 0, 'nothing of before held')
})

test('a control the page dropped with no body is let go; one it holds gets its body at the part’s start', async (t) => {
  const { guides, page } = worldOf(t)
  page.set('guides', { transform: false })
  const canvas = fixtureSurface(400).element as HTMLCanvasElement
  const host = { canvas, camera: new Camera('perspective'), guides, onFrame: () => () => {} }
  const kept = createTransformControls(host).attach(object.mesh(geometry.box(1, 1, 1)))
  const dropped = (() =>
    new WeakRef(createTransformControls(host).attach(object.mesh(geometry.box(1, 1, 1)))))()
  assert.ok(await collectUntil(() => dropped.deref() === undefined), 'let go, as before the module')
  const asked = t.mock.method(families.transformControls, 'get')
  page.set('guides', { transform: true })
  assert.equal(asked.mock.callCount(), 1, 'a body for the control held alone')
  assert.ok(kept.handles.children.length > 0, 'built on its object')
})

test('a stop under a drag ends it, a listener’s throw said and the next told; the start brings the control back as it stood', (t) => {
  const { surface, gizmo, guides } = rig({ x: 0, y: 0, z: 0 })
  const { page } = modulesOver(t, guides)
  gizmo.attach(object.mesh(geometry.box(1, 1, 1))).setSpace('local')
  const built = [gizmo.handles.children.length, guides.vertexCount, surface.listeners()]
  const ended: string[] = []
  gizmo.addEventListener('dragEnd', () => {
    ended.push('dragEnd')
    throw new Error('the page’s listener')
  })
  gizmo.addEventListener('dragEnd', () => void ended.push('orbit given back'))
  surface.fire('pointerdown', onArrow)
  assert.equal(gizmo.dragging, true)
  const reports = reportsIn(t)
  page.set('guides', false)
  assert.deepEqual(ended, ['dragEnd', 'orbit given back'], 'every listener told')
  assert.deepEqual([reports.reported.length, gizmo.dragging], [1, false])
  assert.equal(surface.captured.size, 0, 'the pointer let go')
  assert.deepEqual([gizmo.handles.children.length, guides.vertexCount], [0, 0], 'nothing held')
  assert.ok(surface.listeners() < built[2]!, 'its listeners off the canvas')
  page.set('guides', true)
  assert.equal(gizmo.space, 'local')
  assert.deepEqual(
    [gizmo.handles.children.length, guides.vertexCount, surface.listeners()],
    built,
    'made again as it stood',
  )
})

test('a stop under a drag ends it with the handles where they stood, their group not yet emptied', (t) => {
  const { surface, camera, gizmo, guides } = rig({ x: 3, y: 0, z: 0 })
  const { page } = modulesOver(t, guides)
  const box = object.mesh(geometry.box(1, 1, 1))
  box.position.x = 3
  gizmo.attach(box)
  const anchors: number[] = []
  gizmo.addEventListener('dragEnd', () => void anchors.push(guides.pack(true, camera).anchor[0]!))
  surface.fire('pointerdown', onArrow)
  assert.equal(gizmo.dragging, true)
  page.set('guides', false)
  assert.deepEqual(anchors, [3], 'drawn on the object as the drag ends')
})

test('a world that holds no guide: its stop and its start ask no frame and give nothing back', (t) => {
  const { asked, page, released } = worldOf(t)
  page.set('guides', false)
  page.set('guides', true)
  assert.deepEqual([asked.frames, released], [0, [false]])
})

test("a world's own guides are its guides module's: switched off, it shows none of them", (t) => {
  t.mock.method(console, 'warn', () => {})
  t.mock.method(console, 'error', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const gpu = fakeDevice(BACKEND)
  const world = createWorld(canvasOf(gpu.device), { interactive: false, device: gpu.device })
  t.after(() => world.dispose())
  world.guides.lines({ positions: segment })
  world.modules.set('guides', false)
  assert.equal(anyGuideShown(world.guides), false)
  world.modules.set('guides', true)
  assert.equal(anyGuideShown(world.guides), true)
})
