import { HALF_PI } from '../../../../math/src/constants.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { box, cone, cylinder, plane } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { torus } from '../../../../sdk-core/src/world/geometry/round.ts'
import type { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { ColorInput } from '../../../../sdk-core/src/world/math/color.ts'
import type { TransformHandle, TransformMode } from './transformMath.ts'

/** The colours of a transform control's handles: each axis's, the centre's, and the handle's
 *  under the pointer or being dragged. */
export interface TransformColours {
  x?: ColorInput
  y?: ColorInput
  z?: ColorInput
  /** The centre cube that scales on every axis. */
  center?: ColorInput
  /** The handle under the pointer, or being dragged. */
  active?: ColorInput
}

/** How the handles look (`TransformControlsOptions`). */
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
  colors?: TransformColours
}

/** The axis colours of the `helper.axes` marks, and the plane handles' in the colour of the axis
 *  they face; the centre is white, the active handle yellow. */
const COLOURS = { x: 0xff0000, y: 0x00ff00, z: 0x0000ff, xyz: 0xffffff, active: 0xffff00 }
/** Every handle, each wearing its own material. */
const HANDLES = ['x', 'y', 'z', 'yz', 'xz', 'xy', 'xyz'] as const
/** The turn that lays a part built along `+y` (arrows, shafts) or around `+z` (rings) on each
 *  axis, as Euler angles. */
const ALONG = { x: [0, 0, -HALF_PI], y: [0, 0, 0], z: [HALF_PI, 0, 0] } as const
const AROUND = { x: [0, HALF_PI, 0], y: [HALF_PI, 0, 0], z: [0, 0, 0] } as const
/** Proportions of the handles, in units of the gizmo's own size — its screen size is set by the
 *  control (`transform.ts`): a shaft's radius, a tip's length, a plane square's side, each times
 *  the share of it the style asks (`thickness`, `tipScale`, `squareScale`), and a tip's radius and a
 *  cube's side the shares of the tip asked (`tipWidth`, `cubeScale`; `handleLook`). */
const SHAFT = 0.04,
  TIP = 0.2,
  SQUARE = 0.25

/** What a part of the handles is to the control: the handle it drags, its mode, and the axis it
 *  lies `along` (an arrow, a shaft, a scale cube) or `faces` (a ring, a plane square) — none for
 *  the centre. */
export interface TransformPart {
  mesh: Mesh
  handle: TransformHandle
  mode: TransformMode
  axis?: 'x' | 'y' | 'z'
  lies?: 'along' | 'faces'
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
  const xyz = c.center ?? COLOURS.xyz
  return { x, y, z, yz: x, xz: y, xy: z, xyz, active: c.active ?? COLOURS.active }
}

/**
 * The handles of a transform control (`helper`-like meshes no scene holds), unit size, one group per mode: arrows and plane squares to
 * move, rings to turn, shafts ending in cubes and a centre cube to scale, as thick, with tips,
 * cubes and squares as large and in the colours `style` asks (`INVALID_TRANSFORM_HANDLES` for a
 * share that is none). Every part is a mesh of the `geometry` family in an unlit material, which
 * the control draws as guides of the foreground (`Guides.add`), over the whole image, and picks on
 * its own (`transformPick.ts`). Each axis owns ONE material, shared by all its parts: writing its
 * colour — the highlight of a hovered or dragged axis — repaints one entry in place.
 */
export function buildTransformHandles(style: TransformStyle = {}) {
  const root = new Group()
  const colours = coloursOf(style)
  const look = handleLook(style)
  const materials = Object.fromEntries(
    HANDLES.map((h) => [h, new Material('meshBasic', { color: colours[h], side: 'double' })]),
  ) as Record<TransformHandle, Material>
  const parts: TransformPart[] = []
  const groups = { translate: new Group(), rotate: new Group(), scale: new Group() }
  const part: PartMaker = (at, shape, place, turn = [0, 0, 0]) => {
    const mesh = new Mesh(shape, materials[at.handle])
    mesh.position.set(place[0], place[1], place[2])
    mesh.rotation.set(turn[0], turn[1], turn[2])
    parts.push({ ...at, mesh })
    groups[at.mode].add(mesh)
  }
  for (const axis of ['x', 'y', 'z'] as const) axisParts(part, axis, look)
  const centre = look.cube * 1.5
  part({ handle: 'xyz', mode: 'scale' }, box(centre, centre, centre), [0, 0, 0])
  for (const group of Object.values(groups)) root.add(group)
  return { root, groups, parts, materials, colours }
}

/** Makes one part of the handles, in its handle's material: its handle, mode and axis, shape,
 *  place and turn. */
type PartMaker = (
  at: Omit<TransformPart, 'mesh'>,
  shape: Geometry,
  place: readonly number[],
  turn?: readonly number[],
) => void

/** The look `style` asks, each size or flag refused by name when it is none (`handleShare`,
 *  `handleFlag`): the shapes every axis wears, built once and placed and turned per axis — one
 *  shaft for both arms when as long —, and the parts it adds. A tip or a cube as long as the arm
 *  would leave its shaft no length. */
function handleLook(style: TransformStyle) {
  const radius = SHAFT * handleShare('thickness', style.thickness)
  const tip = TIP * handleShare('tipScale', style.tipScale, 1 / TIP)
  const cube = tip * handleShare('cubeScale', style.cubeScale, 1 / tip)
  const side = SQUARE * handleShare('squareScale', style.squareScale)
  const shaft = (end: number) => cylinder(radius, radius, 1 - end, 8)
  const arrowShaft = shaft(tip)
  return {
    tip,
    cube,
    side,
    // A plane square in scale mode stands clear of the centre cube, which would hide it.
    scaleSquareAt: Math.max(side, cube * 0.75 + side / 2),
    arrowShaft,
    scaleShaft: cube === tip ? arrowShaft : shaft(cube),
    cone: cone((tip / 2) * handleShare('tipWidth', style.tipWidth), tip, 12),
    box: box(cube, cube, cube),
    ring: torus(1, radius, 6, 48),
    square: plane(side, side),
    bothSides: handleFlag('bothSides', style.bothSides),
    scalePlanes: handleFlag('scalePlanes', style.scalePlanes),
  }
}

/** The parts of `axis`: its arms — on its negative side too if asked —, its ring, and the plane
 *  square facing it, in scale mode too if asked. */
function axisParts(part: PartMaker, axis: 'x' | 'y' | 'z', look: ReturnType<typeof handleLook>) {
  const along = (distance: number) => ['x', 'y', 'z'].map((c) => (c === axis ? distance : 0))
  const on = (mode: TransformMode) => ({ handle: axis, mode, axis, lies: 'along' as const })
  const [a, b, c] = ALONG[axis]
  // An arrow and a scale arm, each a shaft from the centre to where its end begins; on the
  // negative side, turned a half turn about the part's own z first.
  const arms = (sign: 1 | -1) => {
    const turn = sign > 0 ? ALONG[axis] : [a, b, c + Math.PI]
    part(on('translate'), look.arrowShaft, along((sign * (1 - look.tip)) / 2), turn)
    part(on('translate'), look.cone, along(sign * (1 - look.tip / 2)), turn)
    part(on('scale'), look.scaleShaft, along((sign * (1 - look.cube)) / 2), turn)
    part(on('scale'), look.box, along(sign * (1 - look.cube / 2)))
  }
  arms(1)
  const ring = { handle: axis, mode: 'rotate', axis, lies: 'faces' } as const
  part(ring, look.ring, [0, 0, 0], AROUND[axis])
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
