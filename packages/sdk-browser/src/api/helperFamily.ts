import { TAU } from '../../../math/src/constants.ts'
import { cone } from '../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../sdk-core/src/world/material/material.ts'
import { Group, Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import { Box3 } from '../../../sdk-core/src/world/math/box3.ts'
import { Quaternion } from '../../../sdk-core/src/world/math/quaternion.ts'
import { drawnZoom, perspectiveSlope } from '../../../math/src/projection/camera.ts'
import { Vector3 } from '../../../sdk-core/src/world/math/vector3.ts'
import type { ColorInput } from '../../../sdk-core/src/world/math/color.ts'
import type { Plane } from '../../../sdk-core/src/world/math/volumes.ts'
import type { Camera } from '../../../sdk-core/src/world/camera/camera.ts'
import type { Light } from '../../../sdk-core/src/world/light/light.ts'
import { markedFamily, markFollowing } from '../session/world/helperMark.ts'
import { circlePoint } from '../../../math/src/vector/vector.ts'
import { circle, lines } from './helperLines.ts'
import type { LoadedModel } from '../session/world/models/loadedModel.ts'
import { Matrix4 } from '../../../sdk-core/src/world/math/matrix4.ts'
import { families } from '../session/host/families.ts'
import type {
  Ragdoll,
  RagdollGuides,
  RagdollHelperColours,
} from '../physics/ragdoll/ragdollTypes.ts'
import type { RagdollLit } from '../physics/ragdoll/ragdollHelper.ts'
import { appendAll } from '../../../math/src/sequence/lists.ts'

/** The four sides of the square of half-width `h` in the `xy` plane. */
// prettier-ignore
const square = (h: number) =>
  [-h, -h, 0, h, -h, 0, h, -h, 0, h, h, 0, h, h, 0, -h, h, 0, -h, h, 0, -h, -h, 0]

/** The twelve edges of the box `[min, max]`. */
function boxEdges(min: Vector3, max: Vector3) {
  const c = (i: number) => [i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z]
  const pairs = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7]
  return pairs.flatMap(c)
}

/** A group of marks that follows `target`'s pose when the page calls `update()`; a guide drawn
 *  from it (`world.guides.add`) follows `target` by itself (`poseSourceOf`), while the group
 *  added to the scene still waits for `update()`. */
function following(target: Object3D, marks: Object3D[]) {
  const group = Object.assign(new Group(), {
    update() {
      target.updateWorldMatrix(true, false)
      target.matrixWorld.decompose(group.position, group.quaternion, group.scale)
    },
  })
  for (const mark of marks) group.add(mark)
  group.update()
  markFollowing(group, target)
  return group
}

/** Below this length a bone draws no segment: its node stands on its parent's. */
const SHORTEST = 1e-9
const AXIS = { x: 0, y: 0, z: 1 }

/** The bones of `model` between each node of its file and its parent's, as segments of one unit
 *  along z sharing the geometry and material of the first (`lines`): what `skeletonLines` poses.
 *  A node at the top of the file has no parent's to start from (`bone(-1)`, none). */
function boneMarks(model: LoadedModel, color: ColorInput) {
  let unit: Mesh | undefined
  const mark = () =>
    unit
      ? new Mesh(unit.geometry, unit.material, 'lineSegments')
      : (unit = lines([0, 0, 0, 0, 0, 1], color))
  return model.skeleton.bones.flatMap(({ index, parent }) => {
    const [from, to] = [model.bone(parent), model.bone(index)]
    return from && to ? [{ from, to, mark: mark() }] : []
  })
}

/**
 * A line from each node of a loaded model's file to its parent's — its skeleton, as Unreal's
 * persona shows it —, posed where the model's own nodes stand (`model.bone`), so a clip, a page or
 * the physics moving them moves the lines at the next `update()`. The group follows the model's
 * world as any following helper does (`following`): on the same call, and by itself once drawn as
 * a guide; a node a partition's cells place has no line.
 */
function skeletonLines(model: LoadedModel, color: ColorInput = 0x00ffff) {
  const bones = boneMarks(model, color)
  const inverse = new Matrix4()
  const [a, b, along] = [new Vector3(), new Vector3(), new Vector3()]
  const turn = new Quaternion()
  const local = (node: Object3D, out: Vector3) =>
    out.setFromMatrixPosition(node.matrixWorld).applyMatrix4(inverse)
  const group = following(
    model,
    bones.map(({ mark }) => mark),
  )
  const follow = group.update
  group.update = () => {
    // The model's nodes brought to their worlds: each bone's ends are read there.
    model.updateWorldMatrix(true, true)
    follow()
    inverse.copy(model.matrixWorld).invert()
    for (const { from, to, mark } of bones) {
      along.subVectors(local(to, b), local(from, a))
      const length = along.length()
      // Each value written only where it changed: a still pose writes nothing.
      const shown = length > SHORTEST
      if (mark.visible !== shown) mark.visible = shown
      if (!shown) continue
      const { position: at, quaternion, scale } = mark
      if (at.x !== a.x || at.y !== a.y || at.z !== a.z) at.copy(a)
      turn.setFromUnitVectors(AXIS, along.divideScalar(length))
      if (!quaternion.equals(turn)) quaternion.copy(turn)
      if (scale.x !== 1 || scale.y !== 1 || scale.z !== length) scale.set(1, 1, length)
    }
  }
  group.update()
  return group
}

/** The `helper` family: the marks a scene is worked on with, built from lines and meshes. A world
 *  draws them like any object; a pick (`world.raycast`) and a saved scene skip them. */
export const helper = markedFamily({
  /** Three coloured lines from the origin: x red, y green, z blue.
   *  @param size - Length of each line. */
  axes(size = 1) {
    const group = new Group()
    group.add(lines([0, 0, 0, size, 0, 0], 0xff0000), lines([0, 0, 0, 0, size, 0], 0x00ff00))
    group.add(lines([0, 0, 0, 0, 0, size], 0x0000ff))
    return group
  },
  /** A flat square grid on the ground, its centre lines in their own colour.
   *  @param size - Width of the whole grid. @param divisions - Squares along a side.
   *  @param centre - Colour of the two centre lines. @param rest - Colour of the other lines. */
  grid(size = 10, divisions = 10, centre: ColorInput = 0x444444, rest: ColorInput = 0x888888) {
    const half = size / 2,
      step = size / divisions
    const main: number[] = [],
      other: number[] = []
    for (let i = 0; i <= divisions; i++) {
      const at = -half + i * step,
        into = Math.abs(at) < step / 2 ? main : other
      into.push(-half, 0, at, half, 0, at, at, 0, -half, at, 0, half)
    }
    const group = new Group()
    group.add(lines(main, centre), lines(other, rest))
    return group
  },
  /** A round grid on the ground: spokes and rings.
   *  @param radius - Radius of the outer ring. @param sectors - Spokes. @param rings - Rings.
   *  @param color - Colour of the lines. */
  polarGrid(radius = 10, sectors = 16, rings = 8, color: ColorInput = 0x888888) {
    const out: number[] = []
    const point = [0, 0]
    for (let s = 0; s < sectors; s++) {
      const a = (s / sectors) * TAU
      const [x, z] = circlePoint(point, radius, a)
      out.push(0, 0, 0, x, 0, z)
    }
    for (let r = 1; r <= rings; r++) appendAll(out, circle((radius * r) / rings, 64))
    return lines(out, color)
  },
  /** The outline of the box around an object, or of a box itself — a shape's own
   *  `geometry.boundingBox`, to be posed with its mesh.
   *  @param target - The object or the box to outline. @param color - Colour of the lines. */
  box(target: Object3D | Box3, color: ColorInput = 0xffff00) {
    const box = (target as Box3).isBox3
      ? (target as Box3)
      : new Box3().setFromObject(target as Object3D)
    return lines(boxEdges(box.min, box.max), color)
  },
  /** A square outline lying on a plane.
   *  @param p - The plane to show. @param size - Width of the square.
   *  @param color - Colour of the lines. */
  plane(p: Plane, size = 1, color: ColorInput = 0xffff00) {
    const outline = lines(square(size / 2), color)
    outline.quaternion.setFromUnitVectors({ x: 0, y: 0, z: 1 }, p.normal)
    outline.position.copy(p.normal.clone().multiplyScalar(-p.constant))
    return outline
  },
  /** An arrow from `origin` pointing along `dir`.
   *  @param dir - Which way it points. @param origin - Where it starts.
   *  @param length - How long it is. @param color - Its colour. */
  arrow(dir: Vector3, origin = new Vector3(), length = 1, color: ColorInput = 0xffff00) {
    const head = Math.min(length * 0.2, length),
      shaft = lines([0, 0, 0, 0, length - head, 0], color)
    const tip = new Mesh(cone(head * 0.5, head, 12), new Material('meshBasic', { color }))
    tip.position.set(0, length - head / 2, 0)
    const group = new Group()
    group.add(shaft, tip)
    group.position.copy(origin)
    group.quaternion.copy(
      new Quaternion().setFromUnitVectors({ x: 0, y: 1, z: 0 }, dir.clone().normalize()),
    )
    return group
  },
  /** The outline of what a camera sees: its pyramid from near to far.
   *  @param c - The camera to outline. */
  camera(c: Camera) {
    const t = perspectiveSlope(c.fov, drawnZoom(c))
    const corners = [c.near, c.far].flatMap((d) =>
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([x, y]) => [x * d * t * c.aspect, y * d * t, -d]),
    )
    const out: number[] = []
    for (let i = 0; i < 4; i++)
      for (const [a, b] of [
        [i, (i + 1) % 4],
        [i + 4, ((i + 1) % 4) + 4],
        [i, i + 4],
      ]) {
        appendAll(out, corners[a])
        appendAll(out, corners[b])
      }
    return following(c, [lines(out, 0xffaa00)])
  },
  /** A square and a line showing where a directional light points.
   *  @param l - The light to show. @param size - Size of the square. */
  directionalLight(l: Light, size = 1) {
    return following(l, [lines([...square(size / 2), 0, 0, 0, 0, 0, -size * 2], l.color)])
  },
  /** Two circles around a point light.
   *  @param l - The light to show. @param size - Radius of the circles. */
  pointLight(l: Light, size = 1) {
    return following(l, [lines([...circle(size, 32, 'xz'), ...circle(size, 32, 'xy')], l.color)])
  },
  /** The cone a spot light shines through.
   *  @param l - The light to show. */
  spotLight(l: Light) {
    const length = l.distance || 1,
      r = Math.tan(l.outerConeAngle) * length
    const rim = circle(r, 32, 'xy').map((v, i) => (i % 3 === 2 ? -length : v))
    const out = [...rim]
    for (const [x, y] of [
      [r, 0],
      [-r, 0],
      [0, r],
      [0, -r],
    ])
      out.push(0, 0, 0, x, y, -length)
    return following(l, [lines(out, l.color)])
  },
  /** A line from each node of a loaded model's file to its parent's, following its animation at
   *  each `update()` (`skeletonLines`).
   *  @param model - The model to show. @param color - Colour of the lines. */
  skeleton: (model: LoadedModel, color?: ColorInput) => skeletonLines(model, color),
  /** A ragdoll's capsules and its joints' swing cones, as the Physics Asset editor shows them, at
   *  each `update()` where its bodies stand — a ragdoll made on any root (`ragdoll.make`), or a
   *  model's own (`skeleton.ragdoll`) where its bones stand —, picked by a ray and lit
   *  (`RagdollGuides`). Its code is the ragdoll
   *  family's: the group fills once it has arrived, showing what was selected and hovered before.
   *  @param target - The ragdoll, or the model.
   *  @param colours - Of the capsules and the cones, and of the selected and hovered one. */
  ragdoll(target: LoadedModel | Ragdoll, colours?: RagdollHelperColours): RagdollGuides {
    const lit: RagdollLit = { selected: null, hovered: null }
    const group: RagdollGuides = Object.assign(new Group(), {
      update() {},
      pick: () => null,
      select: (pick: RagdollLit['selected']) => void (lit.selected = pick),
      hover: (pick: RagdollLit['hovered']) => void (lit.hovered = pick),
    })
    void families.ragdoll
      .load()
      .then(({ fillRagdollHelper }) => fillRagdollHelper(group, target, colours, lit))
    return group
  },
  /** Two circles in a hemisphere light's sky and ground colours.
   *  @param l - The light to show. @param size - Radius of the circles. */
  hemisphereLight(l: Light, size = 1) {
    return following(l, [
      lines(circle(size, 32, 'xz'), l.color),
      lines(circle(size, 32, 'xy'), l.groundColor),
    ])
  },
})
