import { HALF_PI } from '../../../../math/src/constants.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { box, cone, cylinder, plane } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { torus } from '../../../../sdk-core/src/world/geometry/round.ts'
import { polyhedron } from '../../../../sdk-core/src/world/geometry/polyhedron.ts'
import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { ColorInput } from '../../../../sdk-core/src/world/math/color.ts'
import type { TransformHandle, TransformMode } from './transformMath.ts'

/** The colours of a transform control's handles: each axis's, the centre's, the outer ring's, and
 *  the handle's under the pointer or being dragged. */
export interface TransformColours {
  x?: ColorInput
  y?: ColorInput
  z?: ColorInput
  /** The centre: the cube that scales on every axis, the octahedron that moves on the view's plane
   *  (`centerMove`), the ring of the free turn (`screenRings`). */
  center?: ColorInput
  /** The outer ring that turns about the view's axis (`screenRings`); Unreal's screen axis colour
   *  by default. */
  screen?: ColorInput
  /** The handle under the pointer, or being dragged. */
  active?: ColorInput
}

/** How the handles look and are taken (`TransformControlsOptions`). */
export interface TransformStyle {
  /** The shafts' and rings' thickness, as a share of the default. @defaultValue 1 */
  thickness?: number
  /** The arrows' tips and the scale cubes, the centre one included, as a share of the default;
   *  a shaft ends where its tip begins. @defaultValue 1 */
  tipScale?: number
  /** The plane squares, side and distance from the centre, as a share of the default.
   *  @defaultValue 1 */
  squareScale?: number
  /** The arrows' tips' radius alone, as a share of the one `tipScale` gives. @defaultValue 1 */
  tipWidth?: number
  /** The scale cubes alone, the centre one included, as a share of the ones `tipScale` gives;
   *  a scale shaft ends where its cube begins, so a cube is shorter than the arm. @defaultValue 1 */
  cubeScale?: number
  /** Each axis's arms on its negative side too — an arrow to move, a shaft and cube to scale —, as
   *  three.js draws them; Unreal's widget draws the positive side alone. @defaultValue false */
  bothSides?: boolean
  /** Plane squares in scale mode too, scaling along their two axes, as three.js draws them.
   *  @defaultValue false */
  scalePlanes?: boolean
  /** The plane squares' opacity, above 0 and at most 1: below 1 they are blended over what is
   *  behind them — three.js draws them at 0.5 —, opaque again while lit. @defaultValue 1 */
  planeOpacity?: number
  /** The centre's opacity — the scale cube, the octahedron (`centerMove`), the free turn's ring
   *  (`screenRings`) —, as `planeOpacity`: three.js draws them at 0.25. @defaultValue 1 */
  centerOpacity?: number
  /** The shafts drawn as lines this many CSS pixels wide, as thin at every size and distance —
   *  thinner than a shaft of `thickness` can be drawn whole —, taken within `pickTolerance` all the
   *  same; cylinders `thickness` thick when unset. @defaultValue undefined */
  stemWidth?: number
  /** Two rings facing the camera in rotate mode, as three.js draws them: one as large as the axis
   *  rings that turns freely (`xyz`, Unreal's arcball), and one half as large again that turns about
   *  the view's axis (`screen`). @defaultValue false */
  screenRings?: boolean
  /** Each axis ring drawn as its half nearer the camera, turned toward it as the view moves, as
   *  three.js draws them — whole while the view looks down its axis, as Unreal draws it in an
   *  orthographic view. Whole rings otherwise. @defaultValue false */
  halfRings?: boolean
  /** An octahedron at the centre in translate mode that moves the object on the plane facing the
   *  view, as three.js draws it, as large as a tip is long. @defaultValue false */
  centerMove?: boolean
  /** How far from a handle the pointer still takes it, in CSS pixels, as Unreal reads its hit
   *  proxies over five pixels around the pointer: a handle under the pointer first, else the
   *  nearest one within this distance; 0 takes one under the pointer alone. @defaultValue 5 */
  pickTolerance?: number
  colors?: TransformColours
}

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
/** Proportions of the handles, in units of the gizmo's own size — its screen size is set by the
 *  control (`transform.ts`): a shaft's radius, a tip's length, a plane square's side, each times
 *  the share of it the style asks (`thickness`, `tipScale`, `squareScale`), and a tip's radius and a
 *  cube's side the shares of the tip asked (`tipWidth`, `cubeScale`; `handleLook`). The rings of
 *  the screen as three.js sizes them: the free turn's as large as an axis ring, the outer one half
 *  as large again. */
const SHAFT = 0.04,
  TIP = 0.2,
  SQUARE = 0.25,
  SCREEN = 1.5
/** The pick tolerance by default, CSS pixels: Unreal's hit proxy size (`FViewport::HitProxySize`). */
const PICK_TOLERANCE = 5
/** The octahedron's corners and faces, as `polyhedron` reads them. */
const OCTAHEDRON = {
  corners: [1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1],
  faces: [0, 2, 4, 0, 4, 3, 0, 3, 5, 0, 5, 2, 1, 2, 5, 1, 5, 3, 1, 3, 4, 1, 4, 2],
}

/** How a part turns with the view, if it does (`transform.ts`): `'camera'` faces it (a ring of the
 *  screen), `'half'` turns its half ring toward it about its axis, `'whole'` is the whole ring
 *  drawn in that half's stead while the view looks down its axis. */
export type TransformFacing = 'camera' | 'half' | 'whole'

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

/** `value`, the share `name` asks — of the default, or of the canvas height for the size —, 1 when
 *  unset: a finite number above 0 and below `below`, `INVALID_TRANSFORM_HANDLES` else. */
export function handleShare(name: string, value: number | undefined, below = Infinity) {
  if (value === undefined) return 1
  if (value > 0 && value < below && Number.isFinite(value)) return value
  const bound = below < Infinity ? ` and below ${Number(below.toPrecision(6))}` : ''
  throw new EngineError(
    'INVALID_TRANSFORM_HANDLES',
    `The handles' ${name} is a share above 0${bound}`,
    {
      [name]: value,
    },
  )
}

/** An opacity `name` asks, 1 unset: above 0 and at most 1, `INVALID_TRANSFORM_HANDLES` else. */
function handleOpacity(name: string, value: number | undefined) {
  if (value === undefined) return 1
  if (value > 0 && value <= 1) return value
  throw new EngineError('INVALID_TRANSFORM_HANDLES', `The handles' ${name} is above 0, 1 at most`, {
    [name]: value,
  })
}

/** A distance in CSS pixels `name` asks, `fallback` unset: finite and 0 or more,
 *  `INVALID_TRANSFORM_HANDLES` else. */
function handlePixels(name: string, value: number | undefined, fallback: number) {
  if (value === undefined) return fallback
  if (value >= 0 && Number.isFinite(value)) return value
  throw new EngineError('INVALID_TRANSFORM_HANDLES', `The handles' ${name} is 0 pixels or more`, {
    [name]: value,
  })
}

/** Whether `name` asks its parts, false when unset: true or false, `INVALID_TRANSFORM_HANDLES`
 *  else. */
function handleFlag(name: string, value: boolean | undefined) {
  if (value === undefined || typeof value === 'boolean') return value === true
  throw new EngineError('INVALID_TRANSFORM_HANDLES', `The handles' ${name} is true or false`, {
    [name]: value,
  })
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

/** The opacity of each handle: the plane squares' and the centre's as `style` asks, the others
 *  opaque. */
function opacitiesOf(style: TransformStyle) {
  const plane = handleOpacity('planeOpacity', style.planeOpacity),
    centre = handleOpacity('centerOpacity', style.centerOpacity)
  return Object.fromEntries(
    HANDLES.map((h) => [h, h === 'xyz' ? centre : h.length === 2 ? plane : 1]),
  ) as Record<TransformHandle, number>
}

/**
 * The handles of a transform control (`helper`-like meshes no scene holds), unit size, one group
 * per mode: arrows and plane squares to move, rings to turn, shafts ending in cubes and a centre
 * cube to scale, as thick, with tips, cubes and squares as large and in the colours `style` asks
 * (`INVALID_TRANSFORM_HANDLES` for a share that is none) — and three.js's parts where asked. Every
 * part is a mesh of the `geometry` family in an unlit material, which the control draws as guides
 * of the foreground (`Guides.add`), over the whole image, and picks on its own
 * (`transformPick.ts`); a part that turns with the view hangs from the root apart from its mode's
 * group, in `turning`, drawn and placed on its own. Each handle owns ONE material, shared by all
 * its parts: writing its colour — the highlight of a hovered or dragged handle — repaints one entry
 * in place.
 */
export function buildTransformHandles(style: TransformStyle = {}) {
  const root = new Group()
  const colours = coloursOf(style),
    opacities = opacitiesOf(style)
  const look = handleLook(style)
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
    pickTolerance: handlePixels('pickTolerance', style.pickTolerance, PICK_TOLERANCE),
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

/** The look `style` asks, each size or flag refused by name when it is none (`handleShare`,
 *  `handleFlag`): the shapes every axis wears, built once and placed and turned per axis — one
 *  shaft for both arms when as long —, and the parts it adds. A tip or a cube as long as the arm
 *  would leave its shaft no length. */
function handleLook(style: TransformStyle) {
  const radius = SHAFT * handleShare('thickness', style.thickness)
  const tip = TIP * handleShare('tipScale', style.tipScale, 1 / TIP)
  const cube = tip * handleShare('cubeScale', style.cubeScale, 1 / tip)
  const side = SQUARE * handleShare('squareScale', style.squareScale)
  const stemWidth =
    style.stemWidth === undefined ? undefined : handleShare('stemWidth', style.stemWidth)
  const shaft = (end: number) =>
    stemWidth ? stemLine(1 - end) : cylinder(radius, radius, 1 - end, 8)
  const arrowShaft = shaft(tip)
  return {
    ...{ tip, cube, side, stemWidth, arrowShaft },
    // A plane square in scale mode stands clear of the centre cube, which would hide it.
    scaleSquareAt: Math.max(side, cube * 0.75 + side / 2),
    scaleShaft: cube === tip ? arrowShaft : shaft(cube),
    cone: cone((tip / 2) * handleShare('tipWidth', style.tipWidth), tip, 12),
    box: box(cube, cube, cube),
    ring: torus(1, radius, 6, 48),
    halfRing: torus(1, radius, 6, 24, Math.PI),
    screenRing: torus(SCREEN, radius, 6, 64),
    octahedron: polyhedron(OCTAHEDRON.corners, OCTAHEDRON.faces, tip, 0),
    square: plane(side, side),
    bothSides: handleFlag('bothSides', style.bothSides),
    scalePlanes: handleFlag('scalePlanes', style.scalePlanes),
    screenRings: handleFlag('screenRings', style.screenRings),
    halfRings: handleFlag('halfRings', style.halfRings),
    centerMove: handleFlag('centerMove', style.centerMove),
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

/** The parts of `axis`: its arms — on its negative side too if asked —, its ring — or its half
 *  turned toward the camera, and the whole one for when it looks down the axis —, and the plane
 *  square facing it, in scale mode too if asked. */
function axisParts(part: PartMaker, axis: 'x' | 'y' | 'z', look: Look) {
  const along = (distance: number) => ['x', 'y', 'z'].map((c) => (c === axis ? distance : 0))
  const on = (mode: TransformMode) => ({ handle: axis, mode, axis, lies: 'along' as const })
  const [a, b, c] = ALONG[axis]
  const line = look.stemWidth !== undefined
  // An arrow and a scale arm, each a shaft from the centre to where its end begins; on the
  // negative side, turned a half turn about the part's own z first.
  const arms = (sign: 1 | -1) => {
    const turn = sign > 0 ? ALONG[axis] : [a, b, c + Math.PI]
    part(on('translate'), look.arrowShaft, along((sign * (1 - look.tip)) / 2), turn, line)
    part(on('translate'), look.cone, along(sign * (1 - look.tip / 2)), turn)
    part(on('scale'), look.scaleShaft, along((sign * (1 - look.cube)) / 2), turn, line)
    part(on('scale'), look.box, along(sign * (1 - look.cube / 2)))
  }
  arms(1)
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
  if (look.bothSides) arms(-1)
  if (look.scalePlanes) facing('scale', look.scaleSquareAt)
}
