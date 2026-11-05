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
interface TransformColours {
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
  colors?: TransformColours
}

/** The axis colours of the `helper.axes` marks, and the plane handles' in the colour of the axis
 *  they face; the centre is white, the active handle yellow. */
const COLOURS = { x: 0xff0000, y: 0x00ff00, z: 0x0000ff, xyz: 0xffffff, active: 0xffff00 }
/** The turn that lays a part built along `+y` (arrows, shafts) or around `+z` (rings) on each
 *  axis, as Euler angles. */
const ALONG = { x: [0, 0, -HALF_PI], y: [0, 0, 0], z: [HALF_PI, 0, 0] } as const
const AROUND = { x: [0, HALF_PI, 0], y: [HALF_PI, 0, 0], z: [0, 0, 0] } as const
/** Proportions of the handles, in units of the gizmo's own size — its screen size is set by the
 *  control (`transform.ts`): a shaft's radius, a tip's length, a plane square's side, each times
 *  the share of it the style asks (`thickness`, `tipScale`, `squareScale`). */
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
  throw new EngineError(
    'INVALID_TRANSFORM_HANDLES',
    `The handles' ${name} is a share above 0${below < Infinity ? ` and below ${below}` : ''}`,
    { [name]: value },
  )
}

/** The colours of `style`, the defaults where it says none. */
function coloursOf(style: TransformStyle) {
  const c = style.colors ?? {}
  return {
    x: c.x ?? COLOURS.x,
    y: c.y ?? COLOURS.y,
    z: c.z ?? COLOURS.z,
    xyz: c.center ?? COLOURS.xyz,
    active: c.active ?? COLOURS.active,
  }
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
  // A tip as long as the arrow would leave its shaft no length.
  const shaftRadius = SHAFT * handleShare('thickness', style.thickness),
    tip = TIP * handleShare('tipScale', style.tipScale, 1 / TIP),
    side = SQUARE * handleShare('squareScale', style.squareScale)
  const materials = {
    x: new Material('meshBasic', { color: colours.x, side: 'double' }),
    y: new Material('meshBasic', { color: colours.y, side: 'double' }),
    z: new Material('meshBasic', { color: colours.z, side: 'double' }),
    xyz: new Material('meshBasic', { color: colours.xyz, side: 'double' }),
  }
  const parts: TransformPart[] = []
  const groups = { translate: new Group(), rotate: new Group(), scale: new Group() }
  const part = (
    at: Omit<TransformPart, 'mesh'>,
    shape: Geometry,
    colour: keyof typeof materials,
    place: readonly number[],
    turn: readonly number[] = [0, 0, 0],
  ) => {
    const mesh = new Mesh(shape, materials[colour])
    mesh.position.set(place[0], place[1], place[2])
    mesh.rotation.set(turn[0], turn[1], turn[2])
    parts.push({ ...at, mesh })
    groups[at.mode].add(mesh)
  }
  const along = (axis: 'x' | 'y' | 'z', distance: number) =>
    ['x', 'y', 'z'].map((c) => (c === axis ? distance : 0))
  for (const axis of ['x', 'y', 'z'] as const) {
    const shaft = cylinder(shaftRadius, shaftRadius, 1 - tip, 8)
    const on = (mode: TransformMode) => ({ handle: axis, mode, axis, lies: 'along' as const })
    part(on('translate'), shaft, axis, along(axis, (1 - tip) / 2), ALONG[axis])
    part(on('translate'), cone(tip / 2, tip, 12), axis, along(axis, 1 - tip / 2), ALONG[axis])
    part(on('scale'), shaft, axis, along(axis, (1 - tip) / 2), ALONG[axis])
    part(on('scale'), box(tip, tip, tip), axis, along(axis, 1 - tip / 2))
    const ring = torus(1, shaftRadius, 6, 48)
    part({ handle: axis, mode: 'rotate', axis, lies: 'faces' }, ring, axis, [0, 0, 0], AROUND[axis])
    // The plane square facing this axis moves in the plane of the two others.
    const others = (['x', 'y', 'z'] as const).filter((c) => c !== axis)
    const centre = ['x', 'y', 'z'].map((c) => (c === axis ? 0 : side))
    const square = plane(side, side)
    const handle = others.join('') as TransformHandle
    part({ handle, mode: 'translate', axis, lies: 'faces' }, square, axis, centre, AROUND[axis])
  }
  part({ handle: 'xyz', mode: 'scale' }, box(tip * 1.5, tip * 1.5, tip * 1.5), 'xyz', [0, 0, 0])
  for (const group of Object.values(groups)) root.add(group)
  return { root, groups, parts, materials, colours }
}
