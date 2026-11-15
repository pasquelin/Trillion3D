import { EngineError } from '../../../../../sdk-core/src/contracts/cache.ts'
import type { ColorInput } from '../../../../../sdk-core/src/world/math/color.ts'

/** The colours of a transform control's handles: each axis's, the centre's, the outer ring's, and
 *  the handle's under the pointer or being dragged. */
export interface TransformColours {
  /** The colour of the X axis's handles. */
  x?: ColorInput
  /** The colour of the Y axis's handles. */
  y?: ColorInput
  /** The colour of the Z axis's handles. */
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
  /** Each axis's ends on its negative side too — a tip to move, a cube to scale, no shaft —, as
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
   *  same; cylinders `thickness` thick when unset. */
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

/** Proportions of the handles, in units of the gizmo's own size — its screen size is set by the
 *  control (`transform.ts`): a shaft's radius, a tip's length, a plane square's side, each times
 *  the share of it the style asks (`thickness`, `tipScale`, `squareScale`), and a tip's radius and a
 *  cube's side the shares of the tip asked (`tipWidth`, `cubeScale`). */
const SHAFT = 0.04,
  TIP = 0.2,
  SQUARE = 0.25
/** The pick tolerance by default, CSS pixels: Unreal's hit proxy size (`FViewport::HitProxySize`). */
const PICK_TOLERANCE = 5

/** A refusal of the handles' `name`, `value` given, saying what it must be. */
const refused = (name: string, value: unknown, must: string) =>
  new EngineError('INVALID_TRANSFORM_HANDLES', `The handles' ${name} is ${must}`, {
    [name]: value,
  })

/** `value`, the share `name` asks — of the default, or of the canvas height for the size —, 1 when
 *  unset: a finite number above 0 and below `below`, `INVALID_TRANSFORM_HANDLES` else. */
export function handleShare(name: string, value: number | undefined, below = Infinity) {
  if (value === undefined) return 1
  if (value > 0 && value < below && Number.isFinite(value)) return value
  const bound = below < Infinity ? ` and below ${Number(below.toPrecision(6))}` : ''
  throw refused(name, value, `a share above 0${bound}`)
}

/** An opacity `name` asks, 1 unset: above 0 and at most 1, `INVALID_TRANSFORM_HANDLES` else. */
function handleOpacity(name: string, value: number | undefined) {
  if (value === undefined) return 1
  if (value > 0 && value <= 1) return value
  throw refused(name, value, 'above 0, 1 at most')
}

/** Whether `name` asks its parts, false when unset: true or false, `INVALID_TRANSFORM_HANDLES`
 *  else. */
function handleFlag(name: string, value: boolean | undefined) {
  if (value === undefined || typeof value === 'boolean') return value === true
  throw refused(name, value, 'true or false')
}

/**
 * The look `style` asks, each size, opacity, flag and distance refused by name when it is none
 * (`INVALID_TRANSFORM_HANDLES`), at the control's making — before its handles are built, in the
 * transform control's family (`transformHandles.ts`): the opacities, the sizes of a shaft, a tip, a
 * cube and a square, the lines' width, the parts it adds and the pick tolerance. A tip or a cube as
 * long as the arm would leave its shaft no length.
 */
export function transformLook(style: TransformStyle) {
  const planeOpacity = handleOpacity('planeOpacity', style.planeOpacity),
    centreOpacity = handleOpacity('centerOpacity', style.centerOpacity)
  const radius = SHAFT * handleShare('thickness', style.thickness)
  const tip = TIP * handleShare('tipScale', style.tipScale, 1 / TIP)
  const cube = tip * handleShare('cubeScale', style.cubeScale, 1 / tip)
  const side = SQUARE * handleShare('squareScale', style.squareScale)
  const stemWidth =
    style.stemWidth === undefined ? undefined : handleShare('stemWidth', style.stemWidth)
  const tipWidth = handleShare('tipWidth', style.tipWidth)
  const flags = {
    bothSides: handleFlag('bothSides', style.bothSides),
    scalePlanes: handleFlag('scalePlanes', style.scalePlanes),
    screenRings: handleFlag('screenRings', style.screenRings),
    halfRings: handleFlag('halfRings', style.halfRings),
    centerMove: handleFlag('centerMove', style.centerMove),
  }
  const tolerance = style.pickTolerance
  if (tolerance !== undefined && !(tolerance >= 0 && Number.isFinite(tolerance)))
    throw refused('pickTolerance', tolerance, '0 pixels or more')
  return {
    ...{ planeOpacity, centreOpacity, radius, tip, cube, side, stemWidth, tipWidth, ...flags },
    /** How far from a handle the pointer still takes it, CSS pixels (`pickTolerance`). */
    pickTolerance: tolerance ?? PICK_TOLERANCE,
  }
}
export type TransformLook = ReturnType<typeof transformLook>
