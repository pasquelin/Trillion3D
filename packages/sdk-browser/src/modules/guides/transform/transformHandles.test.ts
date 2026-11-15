// The handles' look beyond Unreal's widget (`TransformStyle`): the tips' radius and the scale
// cubes set apart from the tips' length, arms on the negative side and plane squares in scale
// mode, as three.js draws them — each dragging what its handle names.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { Vector3 } from '../../../../../sdk-core/src/world/math/vector3.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { fixtureDrag } from '../../../camera/controls/controls.fixture.ts'
import { buildTransformHandles } from './transformHandles.ts'
import type { TransformStyle } from './transformStyle.ts'
import { colourOf, extent, hover, near, radius, rig, unit } from './transform.fixture.ts'

/** The parts of handles built at `style`, by the mode and the handle they drag. */
const handles = (style: TransformStyle) => {
  const { parts } = buildTransformHandles(style)
  return (mode: string, handle: string) =>
    parts.filter((p) => p.mode === mode && p.handle === handle).map((p) => p.mesh)
}

/** A box under handles built at `style`, in `mode`, pressed at `(x, y)` and dragged by `(dx, dy)`
 *  px: its pose after, and whether the orbit heard the press instead. */
function dragged(style: TransformStyle, mode: 'translate' | 'scale', x: number, y: number) {
  return (dx: number, dy: number) => {
    const { surface, camera, gizmo } = rig({ x: 0, y: 0, z: 0 }, style)
    const box = object.mesh(geometry.box(1, 1, 1))
    gizmo.setMode(mode).attach(box)
    fixtureDrag(surface, dx, dy, { clientX: x, clientY: y })
    return { box, orbited: camera.position.x !== 0 }
  }
}

test('the tips are as wide, and the scale cubes as large, as asked apart from the tips’ length', () => {
  const look = handles({ tipWidth: 1.25, cubeScale: 0.5 })
  const [, tip] = look('translate', 'x')
  assert.ok(near(radius(tip!), 0.125), 'a quarter wider than its default 0.1')
  assert.ok(near(extent(tip!, 'y'), 0.2), 'its length kept')
  const [shaft, cube] = look('scale', 'x')
  assert.ok(near(extent(cube!, 'x'), 0.1), 'the cube half its default side')
  assert.ok(near(cube!.position.x, 0.95) && near(extent(shaft!, 'y'), 0.9), 'its shaft up to it')
  assert.ok(near(extent(look('scale', 'xyz')[0]!, 'x'), 0.15), 'the centre one too')
  // A share of the cubes `tipScale` gives, as `tipWidth` of its tips.
  const [, follows] = handles({ tipScale: 2, cubeScale: 0.5 })('scale', 'x')
  assert.ok(near(extent(follows!, 'x'), 0.2))
  for (const style of [
    { tipWidth: 0 },
    { cubeScale: Number.NaN },
    { tipScale: 4, cubeScale: 1.25 },
  ])
    assert.throws(() => buildTransformHandles(style), { code: 'INVALID_TRANSFORM_HANDLES' })
})

test('the ends on the negative side of each axis, when asked, point out and drag their axis', () => {
  const sides = (style: TransformStyle, mode: string) =>
    handles(style)(mode, 'x').map((mesh) => Math.sign(mesh.position.x))
  assert.deepEqual(sides({}, 'translate'), [1, 1], 'the positive side alone by default')
  // As three.js draws them: a shaft on the positive side alone, the tip or the cube on both.
  assert.deepEqual(sides({ bothSides: true }, 'translate'), [1, 1, -1], 'a tip each side')
  assert.deepEqual(sides({ bothSides: true }, 'scale'), [1, 1, -1], 'a cube each side')
  // Each tip points away from the centre: its apex, built at `+y`, turned onto its own side.
  const look = handles({ bothSides: true })
  for (const axis of ['x', 'y', 'z'] as const) {
    const apex = look('translate', axis)
      .slice(1)
      .map((tip) => {
        const point = new Vector3(0, 1, 0).applyQuaternion(tip.quaternion)[axis]
        return Math.round(point * Math.sign(tip.position[axis]))
      })
    assert.deepEqual(apex, [1, 1], `${axis}: outward`)
  }
  // Where the negative x shaft would stand, 43 px left of the centre: nothing to take.
  assert.ok(dragged({ bothSides: true }, 'translate', 157, 200)(40, 0).orbited, 'no shaft there')
  // The negative x tip, 90 px left of the centre, dragged 40 px right.
  const moved = dragged({ bothSides: true }, 'translate', 110, 200)(40, 0)
  assert.ok(near(moved.box.position.x, 40 * unit) && !moved.orbited, 'the box followed')
  const none = dragged({}, 'translate', 110, 200)(40, 0)
  assert.ok(none.box.position.x === 0 && none.orbited, 'none there by default: the orbit turns')
  // The negative x cube, 90 px left of the centre, dragged out: the box grows along x alone.
  const [x, y, z] = dragged({ bothSides: true }, 'scale', 110, 200)(-20, 0).box.scale.toArray()
  assert.ok(x > 1.1 && y === 1 && z === 1, `${x} ${y} ${z}`)
})

test('plane squares in scale mode, when asked, scale along their two axes alone', () => {
  assert.equal(handles({})('scale', 'xy').length, 0, 'none by default')
  // Clear of the centre cube, 0.15 to a side: its inner edge on the cube's face.
  const [square] = handles({ scalePlanes: true })('scale', 'xy')
  assert.ok(square!.position.toArray().every((at, i) => near(at, [0.275, 0.275, 0][i]!)))
  // The square facing the view, 27 px right of and above the centre, dragged out diagonally.
  const [x, y, z] = dragged({ scalePlanes: true }, 'scale', 228, 172)(20, -20).box.scale.toArray()
  assert.ok(x > 1.5 && near(x, y) && z === 1, `${x} ${y} ${z}`)
  const none = dragged({}, 'scale', 228, 172)(20, -20)
  assert.ok(none.box.scale.toArray().every((s) => s === 1) && none.orbited, 'none by default')
  // Tips and cubes 2.5 times as large: the centre cube 0.375 to a side, the square still beside.
  const [sx, sy] = dragged(
    { scalePlanes: true, tipScale: 2.5 },
    'scale',
    250,
    150,
  )(20, -20).box.scale.toArray()
  assert.ok(sx > 1.2 && near(sx, sy), `${sx} ${sy}`)
})

test('a plane square lit lights itself and the two axes it moves along, never the third', () => {
  const { surface, gizmo } = rig({ x: 0, y: 0, z: 0 })
  gizmo.attach(object.mesh(geometry.box(1, 1, 1)))
  // Translate: x shaft, x tip, square facing x, y shaft, …, z tip, square facing z.
  const parts = gizmo.handles.children[0]!.children as Mesh[]
  const shown = () => [8, 0, 3, 6].map((at) => colourOf(parts[at]!))
  hover(surface, 225, 175)
  assert.deepEqual(shown(), [0xffff00, 0xffff00, 0xffff00, 0x0000ff], 'xy, x and y lit; z not')
  hover(surface, 10, 10)
  assert.deepEqual(shown(), [0x0000ff, 0xff0000, 0x00ff00, 0x0000ff], 'each its own colour back')
})

test('a flag that is no boolean is refused by name', () => {
  for (const style of [{ bothSides: 'true' }, { scalePlanes: 1 }])
    assert.throws(() => buildTransformHandles(style as unknown as TransformStyle), {
      code: 'INVALID_TRANSFORM_HANDLES',
    })
})
