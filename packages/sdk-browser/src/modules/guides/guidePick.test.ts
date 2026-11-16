// The guides' own pick: what a pointer takes of the guides as its view draws them — under it first,
// the nearest along the ray; else the nearest within a few pixels, as Unreal reads its hit proxies
// around the pointer —, on the CPU. What `world.raycast` meets with `guides`, and the transform
// control with its handles.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { createGuideSet, guideOf, type Guides } from './guideSet.ts'
import { pickGuides, type GuidePickAsk } from './guidePick.ts'
import type { PickView } from './guidePickView.ts'

/** A 400 px square view through `camera`, ten units in front of the origin, and the guides it
 *  draws: `at(x, y)` is what the pointer there takes, 5 px around it unless `ask` says otherwise. */
function scene(camera = new Camera('perspective', { fov: 50 })) {
  camera.position.set(0, 0, 10)
  const guides = createGuideSet()
  const view: PickView = { camera, aspect: 1, width: 400, height: 400, x: 0, y: 0 }
  const at = (x: number, y: number, ask: Partial<GuidePickAsk> = {}) => {
    Object.assign(view, { x, y })
    const ray = view.camera.rayThrough(x / 200 - 1, 1 - y / 200, 1, new Ray())
    return pickGuides(guides, ray, view, { tolerance: 5, far: Infinity, ...ask })
  }
  return { guides, view, at }
}

/** A bone drawn as a guide: a line `width` CSS pixels wide from (-1, y, 0) to (1, y, 0), in the
 *  foreground — on the 50° view, 43 px a unit, from x = 157 to 243 px at y = 200 px for y = 0. */
const bone = (guides: Guides, y = 0, width = 2) =>
  guides.lines({ positions: [-1, y, 0, 1, y, 0], width, foreground: true })

/** A mesh of line segments at `positions`, two ends each. */
const segments = (positions: number[]) => {
  const shape = new Geometry()
  shape.setAttribute('position', new BufferAttribute(Float32Array.from(positions), 3))
  return new Mesh(shape, new Material('line'), 'lineSegments')
}

test('a bone drawn as a line is taken under the pointer, within the tolerance of its drawn edge, not past it', () => {
  const { guides, at } = scene()
  const line = bone(guides)
  const under = at(220, 201, { tolerance: 0 })
  assert.equal(under?.entry.handle, line, 'within half its width, with no tolerance')
  assert.equal(under?.index, 0)
  const [x, y, z] = under!.point
  assert.ok(Math.abs(x! - 20 / 42.89) < 1e-3 && y === 0 && z === 0, 'its point nearest the ray')
  assert.equal(at(220, 201.5, { tolerance: 0 }), null, 'past half its width')
  assert.equal(at(220, 206)?.entry.handle, line, 'five pixels past its edge: at the tolerance')
  assert.equal(at(220, 206.01), null, 'just past it')
  // A wide line: its box is read as wide as the line is drawn before its segments are.
  const wide = scene()
  const thick = bone(wide.guides, 0, 10)
  assert.equal(
    wide.at(220, 209)?.entry.handle,
    thick,
    'four pixels past its edge, nine off its axis',
  )
})

test('of guides under the pointer the nearest along the ray is taken, whatever their order', () => {
  const { guides, at } = scene()
  const boxes = [-1, 1, -2].map((z) => {
    const box = object.mesh(geometry.box(1, 1, 0.1))
    box.position.set(0, 0, z)
    return guides.add(box, { faces: true })
  })
  const met = at(200, 200)
  assert.equal(met?.entry.handle, boxes[1], 'the nearest, added between the two others')
  assert.ok(Math.abs(met!.distance - 8.95) < 1e-9, `${met?.distance}: on its front face`)
  assert.ok(Math.abs(met!.point[2]! - 1.05) < 1e-9)
  // A line in front of a face is taken as wide as it is drawn, the face past it.
  const lined = scene()
  const line = lined.guides.lines({ positions: [-1, 0, 1, 1, 0, 1], width: 4 })
  const wall = lined.guides.add(object.mesh(geometry.box(2, 2, 0.1)), { faces: true })
  assert.equal(lined.at(230, 201)?.entry.handle, line, 'within half its width, in front')
  assert.equal(lined.at(230, 204)?.entry.handle, wall, 'past it: the wall behind')
})

test('of two guides within reach the nearest in pixels is taken, never the first met', () => {
  const { guides, at } = scene()
  // Two cubes a fifth of a unit wide, about 8.6 px: one at the centre, one 13 px right of it.
  const centre = object.mesh(geometry.box(0.2, 0.2, 0.2)),
    right = object.mesh(geometry.box(0.2, 0.2, 0.2))
  right.position.set(0.3, 0, 0)
  const ofRight = guides.add(right, { faces: true, foreground: true }),
    ofCentre = guides.add(centre, { faces: true, foreground: true })
  assert.equal(at(206, 200)?.entry.handle, ofCentre, 'nearer the centre one')
  assert.equal(at(207.6, 200)?.entry.handle, ofRight, 'nearer the right one')
  assert.equal(at(240, 200), null, 'neither within reach')
  assert.equal(at(206, 200, { tolerance: 0 }), null, 'with no tolerance, under the pointer alone')
})

test('a guide hidden, removed, of another view or of another world is never met', () => {
  const { guides, view, at } = scene()
  const line = bone(guides)
  line.setVisible(false)
  assert.equal(at(220, 200), null, 'hidden')
  line.setVisible(true)
  assert.equal(at(220, 200)?.entry.handle, line, 'shown again')
  const elsewhere = bone(createGuideSet())
  assert.equal(at(220, 200, { only: [elsewhere] }), null, 'another world’s, though listed')
  line.remove()
  assert.equal(at(220, 200), null, 'removed')
  // A guide drawn in the views of another camera alone, met in those views alone.
  const other = new Camera('perspective', { fov: 50 })
  const own = guides.lines({ positions: [-1, 0, 0, 1, 0, 0], width: 2, camera: other })
  assert.equal(at(220, 200), null, 'not drawn in this view')
  view.camera = other
  other.position.set(0, 0, 10)
  assert.equal(at(220, 200)?.entry.handle, own, 'drawn in its camera’s')
})

test('a guide of the foreground is taken before a nearer one of the scene, drawn over it', () => {
  const { guides, at } = scene()
  const wall = object.mesh(geometry.box(4, 4, 0.1))
  wall.position.z = 3
  const inScene = guides.add(wall, { faces: true })
  const over = bone(guides)
  const met = at(220, 200)
  assert.deepEqual([met?.entry.handle, met?.foreground], [over, true], 'the foreground’s, behind')
  over.setVisible(false)
  assert.deepEqual([at(220, 200)?.entry.handle, at(220, 200)?.foreground], [inScene, false])
})

test('a guide past the farthest asked is passed by, under the pointer or within the tolerance', () => {
  const { guides, at } = scene()
  const line = bone(guides)
  assert.equal(at(220, 200, { far: 9 }), null, 'under the pointer, ten units off')
  assert.equal(at(220, 204, { far: 9 }), null, 'within the tolerance')
  assert.equal(at(220, 204, { far: 11 })?.entry.handle, line)
})

test('a line through the near plane is met where it is drawn, from that plane on; a dot nearer, never', () => {
  const { guides, at } = scene()
  // From five units ahead of the eye to ten behind it, a unit right of the axis: drawn from
  // x = 286 px rightwards at y = 200 px, its end behind the near plane slid onto it.
  const line = guides.lines({ positions: [1, 0, 5, 1, 0, 20], width: 2, foreground: true })
  const met = at(320, 200, { tolerance: 0 })
  assert.equal(met?.entry.handle, line, 'under the pointer, on its drawn part')
  assert.ok(met!.distance > 0, `${met?.distance}: ahead of the eye`)
  assert.equal(at(320, 204)?.entry.handle, line, 'within the tolerance of its drawn edge')
  assert.equal(at(100, 200), null, 'never on the side its part behind the eye would mirror to')
  // A dot a twentieth of a unit ahead, nearer than the near plane (0.1): clipped, not drawn.
  const dot = scene()
  dot.guides.points({ positions: [0, 0, 9.95], size: 6, foreground: true })
  assert.equal(dot.at(200, 200), null)
})

test('a pick keeps none of the guides it walked once it answered', async () => {
  // A guide met, then removed, its set and its handle let go: nothing of the pick holds it.
  const metOnce = () => {
    const { guides, at } = scene()
    const line = bone(guides)
    assert.equal(at(220, 200)?.entry.handle, line)
    line.remove()
    return new WeakRef(guideOf(line)!)
  }
  const entry = metOnce()
  assert.ok(await collectUntil(() => entry.deref() === undefined), 'the guide walked let go of')
})

test('a hit names the mesh its piece was drawn from, and the segment, triangle or dot met', () => {
  const { guides, at } = scene()
  const pair = new Group(),
    lower = segments([-1, -1, 0, 1, -1, 0, -1, 0, 0, 1, 0, 0])
  pair.add(segments([-1, 1, 0, 1, 1, 0]), lower)
  const drawn = guides.add(pair, { foreground: true })
  const met = at(220, 200)
  assert.deepEqual([met?.entry.handle, met?.piece.node, met?.index], [drawn, lower, 1])
  const dots = guides.points({ positions: [-1, 2, 0, 0, 2, 0, 1, 2, 0], size: 6, foreground: true })
  // The dots 86 px above the centre, at y = 114 px, 43 px apart: 6 px squares.
  assert.deepEqual(
    [at(201, 116)?.entry.handle, at(201, 116)?.index],
    [dots, 1],
    'under the pointer',
  )
  assert.equal(at(248, 114)?.index, 2, 'the last, two pixels past its side')
})

test('an orthographic view reads its pixels in its own box, off its eye', () => {
  const { guides, at } = scene(
    new Camera('orthographic', { left: 0, right: 4, top: 2, bottom: -2 }),
  )
  // A cube a fifth of a unit wide at the box's centre: 20 px wide at the view's centre.
  const cube = object.mesh(geometry.box(0.2, 0.2, 0.2))
  cube.position.set(2, 0, 0)
  const drawn = guides.add(cube, { faces: true, foreground: true })
  assert.equal(at(213, 200)?.entry.handle, drawn, '3 px off its side: taken')
  assert.equal(at(220, 200), null, '10 px off')
})

test('an overscanned view reads its pixels in the picture it draws: a press beside an off-centre guide takes it', () => {
  const { guides, view, at } = scene()
  view.camera.overscan = 0.3
  // A cube a fifth of a unit wide two units right: its right side drawn at about 270 px.
  const cube = object.mesh(geometry.box(0.2, 0.2, 0.2))
  cube.position.set(2, 0, 0)
  const drawn = guides.add(cube, { faces: true, foreground: true })
  assert.equal(at(273, 200)?.entry.handle, drawn, '3 px off its side: taken')
  assert.equal(at(282, 200), null, '12 px off: not')
})

test('a guide whose box stands farther than the tolerance is passed by unread', () => {
  const { guides, at } = scene()
  // Two segments 3 and 4 units up: drawn from y = 71 px up, 129 px above the pointer.
  const far = guides.lines({ positions: [-1, 3, 0, 1, 3, 0, -1, 4, 0, 1, 4, 0], foreground: true })
  assert.equal(at(200, 200), null, 'its box read at the first pick, and kept')
  // Each end of its segments read from now on is counted.
  const piece = guideOf(far)!.pieces[0]!
  let read = 0
  piece.ends = new Proxy(piece.ends, {
    get(ends, key) {
      if (typeof key === 'string' && /^\d+$/.test(key)) read++
      return Reflect.get(ends, key)
    },
  })
  assert.equal(at(200, 200), null)
  assert.equal(read, 0, 'not one end of its segments read')
  assert.equal(at(200, 72)?.entry.handle, far, 'read where the pointer reaches it')
})
