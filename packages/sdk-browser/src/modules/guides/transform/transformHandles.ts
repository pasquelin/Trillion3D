import { HALF_PI } from '../../../../../math/src/constants.ts'
import { box, cone, cylinder, plane } from '../../../../../sdk-core/src/world/geometry/basic.ts'
import { torus } from '../../../../../sdk-core/src/world/geometry/round.ts'
import { polyhedron } from '../../../../../sdk-core/src/world/geometry/polyhedron.ts'
import { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import { BufferAttribute } from '../../../../../sdk-core/src/world/buffer/attribute.ts'
import { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import { Group } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { TransformHandle, TransformMode } from './transformMath.ts'
import { transformLook, type TransformLook, type TransformStyle } from './transformStyle.ts'

/** The axis colours of the `helper.axes` marks, and the plane handles' in the colour of the axis
 *  they face; the centre is white, the outer ring Unreal's screen axis colour, the active handle
 *  yellow. */
const COLOURS = {
  x: 0xff0000,
  y: 0x00ff00,
  z: 0x0000ff,
  xyz: 0xffffff,
  screen: 0xe3de69,
  active: 0xffff00,
}
/** Every handle, each wearing its own material. */
const HANDLES = ['x', 'y', 'z', 'yz', 'xz', 'xy', 'xyz', 'screen'] as const
/** The turn that lays a part built along `+y` (arrows, shafts) or around `+z` (rings) on each
 *  axis, as Euler angles. */
const ALONG = { x: [0, 0, -HALF_PI], y: [0, 0, 0], z: [HALF_PI, 0, 0] } as const
const AROUND = { x: [0, HALF_PI, 0], y: [HALF_PI, 0, 0], z: [0, 0, 0] } as const
/** The rings of the screen as three.js sizes them: the free turn's as large as an axis ring, the
 *  outer one half as large again, in units of the gizmo's own size (`transformStyle.ts`). */
const SCREEN = 1.5
/** The octahedron's corners and faces, as `polyhedron` reads them. */
const OCTAHEDRON = {
  corners: [1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1],
  faces: [0, 2, 4, 0, 4, 3, 0, 3, 5, 0, 5, 2, 1, 2, 5, 1, 5, 3, 1, 3, 4, 1, 4, 2],
}

/** How a part turns with the view, if it does (`transform.ts`): `'camera'` faces it (a ring of the
 *  screen), `'half'` turns its half ring toward it about its axis, `'whole'` is the whole ring
 *  drawn in that half's stead while the view looks down its axis. */
type TransformFacing = 'camera' | 'half' | 'whole'

/** What a part of the handles is to the control: the handle it drags, its mode, the axis it lies
 *  `along` (an arrow, a shaft, a scale cube) or `faces` (a ring, a plane square) — none for the
 *  centre and the rings of the screen —, and how it turns with the view (`facing`), if it does. */
export interface TransformPart {
  mesh: Mesh
  handle: TransformHandle
  mode: TransformMode
  axis?: 'x' | 'y' | 'z'
  lies?: 'along' | 'faces'
  facing?: TransformFacing
}

/** The colours of `style`, the defaults where it says none: each handle's, a plane square's the
 *  axis's it faces, and the active one's. */
function coloursOf(style: TransformStyle) {
  const c = style.colors ?? {}
  const [x, y, z] = [c.x ?? COLOURS.x, c.y ?? COLOURS.y, c.z ?? COLOURS.z]
  const xyz = c.center ?? COLOURS.xyz,
    screen = c.screen ?? COLOURS.screen
  return { x, y, z, yz: x, xz: y, xy: z, xyz, screen, active: c.active ?? COLOURS.active }
}

/** The opacity of each handle: the plane squares' and the centre's as the look asks, the others
 *  opaque. */
function opacitiesOf(look: TransformLook) {
  return Object.fromEntries(
    HANDLES.map((h) => [
      h,
      h === 'xyz' ? look.centreOpacity : h.length === 2 ? look.planeOpacity : 1,
    ]),
  ) as Record<TransformHandle, number>
}

/**
 * The handles of a transform control (`helper`-like meshes no scene holds), unit size, one group
 * per mode: arrows and plane squares to move, rings to turn, shafts ending in cubes and a centre
 * cube to scale, as thick, with tips, cubes and squares as large and in the colours `style` asks
 * (its `look`, checked: `transformLook`) — and three.js's parts where asked, on `root`. Every
 * part is a mesh of the `geometry` family in an unlit material, which the control draws as guides
 * of the foreground (`Guides.add`), over the whole image, and picks as those guides
 * (`transformPick.ts`); a part that turns with the view hangs from the root apart from its mode's
 * group, in `turning`, drawn and placed on its own. Each handle owns ONE material, shared by all
 * its parts: writing its colour — the highlight of a hovered or dragged handle — repaints one entry
 * in place.
 */
export function buildTransformHandles(
  style: TransformStyle = {},
  root = new Group(),
  checked = transformLook(style),
) {
  const colours = coloursOf(style),
    opacities = opacitiesOf(checked)
  const look = handleLook(checked)
  const materials = Object.fromEntries(
    HANDLES.map((h) => [
      h,
      new Material('meshBasic', {
        color: colours[h],
        side: 'double',
        transparent: opacities[h] < 1,
        opacity: opacities[h],
      }),
    ]),
  ) as Record<TransformHandle, Material>
  const parts: TransformPart[] = []
  const groups = { translate: new Group(), rotate: new Group(), scale: new Group() }
  const turning: TransformPart[] = []
  const part: PartMaker = (at, shape, place, turn = [0, 0, 0], line = false) => {
    const mesh = new Mesh(shape, materials[at.handle], line ? 'lineSegments' : 'triangles')
    mesh.position.set(place[0], place[1], place[2])
    mesh.rotation.set(turn[0], turn[1], turn[2])
    const made = { ...at, mesh }
    parts.push(made)
    if (at.facing) turning.push(made)
    else groups[at.mode].add(mesh)
  }
  for (const axis of ['x', 'y', 'z'] as const) axisParts(part, axis, look)
  centreParts(part, look)
  for (const group of Object.values(groups)) root.add(group)
  for (const { mesh } of turning) root.add(mesh)
  return {
    ...{ root, groups, parts, turning, materials, colours, opacities },
    /** The width of the shafts drawn as lines, CSS pixels (`stemWidth`), 1 unset. */
    stemWidth: look.stemWidth ?? 1,
    /** How far from a handle the pointer still takes it, CSS pixels (`pickTolerance`). */
    pickTolerance: checked.pickTolerance,
  }
}

/** Makes one part of the handles, in its handle's material: its handle, mode, axis and facing,
 *  shape, place and turn, and whether it is drawn as a line (`stemWidth`). */
type PartMaker = (
  at: Omit<TransformPart, 'mesh'>,
  shape: Geometry,
  place: readonly number[],
  turn?: readonly number[],
  line?: boolean,
) => void

/** A segment from `-length / 2` to `length / 2` along `+y`: a shaft drawn as a line. */
function stemLine(length: number) {
  const ends = Float32Array.of(0, -length / 2, 0, 0, length / 2, 0)
  return new Geometry().setAttribute('position', new BufferAttribute(ends, 3))
}

/** The shapes every axis wears in the look `checked` asks, built once and placed and turned per
 *  axis — one shaft for both arms when as long —, and the parts it adds. */
function handleLook(checked: TransformLook) {
  const { radius, tip, cube, side, stemWidth } = checked
  const shaft = (end: number) =>
    stemWidth ? stemLine(1 - end) : cylinder(radius, radius, 1 - end, 8)
  const arrowShaft = shaft(tip)
  return {
    ...checked,
    arrowShaft,
    // A plane square in scale mode stands clear of the centre cube, which would hide it.
    scaleSquareAt: Math.max(side, cube * 0.75 + side / 2),
    scaleShaft: cube === tip ? arrowShaft : shaft(cube),
    cone: cone((tip / 2) * checked.tipWidth, tip, 12),
    box: box(cube, cube, cube),
    ring: torus(1, radius, 6, 48),
    halfRing: torus(1, radius, 6, 24, Math.PI),
    screenRing: torus(SCREEN, radius, 6, 64),
    octahedron: polyhedron(OCTAHEDRON.corners, OCTAHEDRON.faces, tip, 0),
    square: plane(side, side),
  }
}
type Look = ReturnType<typeof handleLook>

/** The centre's parts: the scale cube, and three.js's where asked — the octahedron that moves on
 *  the view's plane, the two rings of the screen. */
function centreParts(part: PartMaker, look: Look) {
  const centre = look.cube * 1.5
  part({ handle: 'xyz', mode: 'scale' }, box(centre, centre, centre), [0, 0, 0])
  if (look.centerMove) part({ handle: 'xyz', mode: 'translate' }, look.octahedron, [0, 0, 0])
  if (!look.screenRings) return
  part({ handle: 'xyz', mode: 'rotate', facing: 'camera' }, look.ring, [0, 0, 0])
  part({ handle: 'screen', mode: 'rotate', facing: 'camera' }, look.screenRing, [0, 0, 0])
}

/** The parts of `axis`: its arms — and their ends alone on its negative side, if asked —, its
 *  ring — or its half turned toward the camera, and the whole one for when it looks down the
 *  axis —, and the plane square facing it, in scale mode too if asked. */
function axisParts(part: PartMaker, axis: 'x' | 'y' | 'z', look: Look) {
  const along = (distance: number) => ['x', 'y', 'z'].map((c) => (c === axis ? distance : 0))
  const on = (mode: TransformMode) => ({ handle: axis, mode, axis, lies: 'along' as const })
  const [a, b, c] = ALONG[axis]
  const line = look.stemWidth !== undefined
  // An arrow and a scale arm, each a shaft from the centre to where its end begins; on the
  // negative side the tip and the cube alone, as three.js draws them, the tip turned a half turn
  // about the part's own z first.
  const ends = (sign: 1 | -1, turn: readonly number[]) => {
    part(on('translate'), look.cone, along(sign * (1 - look.tip / 2)), turn)
    part(on('scale'), look.box, along(sign * (1 - look.cube / 2)))
  }
  part(on('translate'), look.arrowShaft, along((1 - look.tip) / 2), ALONG[axis], line)
  part(on('scale'), look.scaleShaft, along((1 - look.cube) / 2), ALONG[axis], line)
  ends(1, ALONG[axis])
  const ring = { handle: axis, mode: 'rotate', axis, lies: 'faces' } as const
  if (look.halfRings) {
    part({ ...ring, facing: 'half' }, look.halfRing, [0, 0, 0], AROUND[axis])
    part({ ...ring, facing: 'whole' }, look.ring, [0, 0, 0], AROUND[axis])
  } else part(ring, look.ring, [0, 0, 0], AROUND[axis])
  // The plane square facing this axis moves — and scales, if asked — in the plane of the others.
  const handle = (['x', 'y', 'z'] as const).filter((c) => c !== axis).join('') as TransformHandle
  const facing = (mode: TransformMode, at: number) => {
    const centre = ['x', 'y', 'z'].map((c) => (c === axis ? 0 : at))
    part({ handle, mode, axis, lies: 'faces' }, look.square, centre, AROUND[axis])
  }
  facing('translate', look.side)
  if (look.bothSides) ends(-1, [a, b, c + Math.PI])
  if (look.scalePlanes) facing('scale', look.scaleSquareAt)
}
