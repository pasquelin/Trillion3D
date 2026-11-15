// The guides module's part `transform`: off, a transform control is made and set all the same, its
// body neither built nor fetched — its handles off the image and the pointer — and the other guides
// draw on; its stop lets each body go, a drag under way ended and every listener told, each camera's
// own packing let go; a control the page dropped with no body is let go with it; back on, each
// control the page holds is made again as it stands.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { collectUntil } from '../../../../../sdk-core/src/runtime/collect.fixture.ts'
import { families } from '../../../session/host/families.ts'
import { reportsIn } from '../../../diagnostic/events/thrown.fixture.ts'
import { fixtureSurface } from '../../../camera/controls/controls.fixture.ts'
import { modulesOver, segment, worldOf } from '../guidesModule.fixture.ts'
import { guidesGate } from '../guideSet.ts'
import { rig } from './transform.fixture.ts'
import { createTransformControls } from './transform.ts'

// The packing the handles are read by is the guides' code, loaded as a frame that shows one loads
// it; the controls' family is loaded by the rig.
await families.guides.load()

/** A press on the x arrow of handles on an object ten units ahead (`rig`). */
const onArrow = { pointerId: 1, button: 0, clientX: 243, clientY: 200 }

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

test('a control that had a body comes back at the start, the page holding no variable of it', async (t) => {
  const { guides, page } = worldOf(t)
  const canvas = fixtureSurface(400).element as HTMLCanvasElement
  const host = { canvas, camera: new Camera('perspective'), guides, onFrame: () => () => {} }
  const made = (() => {
    const control = createTransformControls(host).attach(object.mesh(geometry.box(1, 1, 1)))
    return { handles: control.handles, control: new WeakRef(control) }
  })()
  assert.ok(made.handles.children.length > 0, 'its body built at once')
  page.set('guides', { transform: false })
  const gone = await collectUntil(() => made.control.deref() === undefined, 5)
  assert.equal(gone, false, 'held by the guides while its part is off')
  page.set('guides', { transform: true })
  assert.ok(made.handles.children.length > 0, 'its handles back on its object')
})

test('a control whose code is still on its way at the stop comes back at the start as well', async (t) => {
  const { guides, page } = worldOf(t)
  const canvas = fixtureSurface(400).element as HTMLCanvasElement
  const host = { canvas, camera: new Camera('perspective'), guides, onFrame: () => () => {} }
  const code = await families.transformControls.load()
  // The controls' code asked and not arrived: the family answers nothing until `land`.
  const absent = t.mock.method(families.transformControls, 'get', () => undefined)
  let land = (_: typeof code) => {}
  const fetched = new Promise<typeof code>((arrive) => (land = arrive))
  const loading = t.mock.method(families.transformControls, 'load', () => fetched)
  // The page keeps the handles' group alone, no variable of the control.
  const made = {
    handles: createTransformControls(host).attach(object.mesh(geometry.box(1, 1, 1))).handles,
  }
  assert.equal(made.handles.children.length, 0, 'no body yet: its code on its way')
  page.set('guides', { transform: false })
  assert.equal(guidesGate(guides)?.kept.size, 1, 'held by the guides while its part is off')
  land(code)
  await fetched
  absent.mock.restore()
  loading.mock.restore()
  page.set('guides', { transform: true })
  assert.ok(made.handles.children.length > 0, 'its handles on its object')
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
