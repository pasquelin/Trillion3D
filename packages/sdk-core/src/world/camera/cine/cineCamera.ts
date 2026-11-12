// A camera with a lens and a film: Unreal's `UCineCameraComponent` — its focal length, aperture
// and focus, its filmback, its lens' limits — carried by the camera, every field a property a
// sequence's number track animates. Its field of view is the film's height seen through the lens;
// its depth of field pass (`depthOfField`), when it has one, takes the lens as Unreal's
// `UpdateCameraLens` hands it to the view. Fetched with the cinematics family (`camera.cine`).
import { DEG2RAD, RAD2DEG } from '../../../../../math/src/constants.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { refusal } from '../../../contracts/nameMatch.ts'
import type { DepthOfField } from '../../effect/depthOfField.ts'
import { Camera, type CameraParameters } from '../camera.ts'
import {
  CINE_CAMERA_FIELDS,
  FOCUS_METHODS,
  type CineLensField,
  type FocusMethod,
} from './lensFields.ts'

/** What `camera.cine` accepts: the lens fields, the focus method, the pass, the near and far planes,
 *  and whether the picture keeps the film's shape (on by default, `Camera.constrainAspectRatio`). */
export type CineCameraOptions = {
  // Over the camera's own lens fields, never a `Record` of their names: each keeps its comment.
  -readonly [F in keyof Pick<CineCamera, CineLensField>]?: number
} & Pick<CameraParameters, 'near' | 'far' | 'constrainAspectRatio'> & {
    /** What the camera hands its pass; `'manual'` by default. */
    focusMethod?: FocusMethod
    /** The depth of field pass the lens drives; `null`, the default, drives none. */
    depthOfField?: DepthOfField | null
  }

const refuse = refusal('cineCamera')
const FIELDS = Object.keys(CINE_CAMERA_FIELDS) as CineLensField[]

/** `value`, refused unless a number of `field`'s range. */
function checked(field: CineLensField, value: unknown) {
  const rule: { minimum: number; maximum?: number; integer?: boolean } = CINE_CAMERA_FIELDS[field]
  if (
    typeof value !== 'number' ||
    !(value >= rule.minimum && value <= (rule.maximum ?? Infinity)) ||
    (rule.integer && !Number.isInteger(value))
  )
    return refuse(`${field} must be a number of its range, got ${String(value)}`)
  return value
}

/**
 * A perspective camera with a lens and a film (Unreal's Cine Camera). A write of any field clamps
 * the current focal length and aperture to the lens' limits and the focus to its nearest, as
 * Unreal's `RecalcDerivedData`, then sets the field of view and hands the pass its lens. A write of
 * `fov` sets the focal length that gives it. Its `aspect` is the film's shape, as Unreal's
 * `RecalcDerivedData` sets it: the crop's where it names one, else the film's width, desqueezed,
 * over its height; and the picture keeps that shape by default (`constrainAspectRatio`, on, as
 * Unreal's cine camera has it), black bars around it. Off, the picture's height is the film's: a
 * wider canvas shows more at the sides.
 */
export class CineCamera extends Camera {
  /** Always `true`: tells a cine camera apart from any other camera. */
  readonly isCineCamera = true as const
  /** The current focal length, in millimetres, held within the lens' limits. @defaultValue 35 */
  declare focalLength: number
  /** The current aperture, an f-stop held within the lens' limits. @defaultValue 2.8 */
  declare aperture: number
  /** The manual focus, in metres, never nearer than the lens focuses. @defaultValue 1000 */
  declare focusDistance: number
  /** The film's width, in millimetres. @defaultValue 23.76 */
  declare sensorWidth: number
  /** The film's height, in millimetres. @defaultValue 13.365 */
  declare sensorHeight: number
  /** The lens' shortest focal length, in millimetres. @defaultValue 4 */
  declare minFocalLength: number
  /** The lens' longest focal length, in millimetres. @defaultValue 1000 */
  declare maxFocalLength: number
  /** The lens' widest aperture, an f-stop: the pass's `minAperture`. @defaultValue 1.2 */
  declare minFStop: number
  /** The lens' narrowest aperture, an f-stop. @defaultValue 22 */
  declare maxFStop: number
  /** The nearest the lens focuses, in millimetres. @defaultValue 15 */
  declare minimumFocusDistance: number
  /** An anamorphic lens' squeeze, 1 to 2. @defaultValue 1 */
  declare squeezeFactor: number
  /** The diaphragm's blades, 4 to 16. @defaultValue 7 */
  declare bladeCount: number
  /** The aspect ratio the film is cropped to, 0 for none. @defaultValue 0 */
  declare cropAspectRatio: number
  /** The lens' values, behind the properties of the same names. */
  readonly #lens = {} as Record<CineLensField, number>
  #focusMethod: FocusMethod = 'manual'
  #depthOfField: DepthOfField | null = null
  constructor(options: CineCameraOptions = {}) {
    super('perspective', {
      near: options.near,
      far: options.far,
      constrainAspectRatio: options.constrainAspectRatio ?? true,
    })
    for (const field of FIELDS)
      this.#lens[field] = checked(field, options[field] ?? CINE_CAMERA_FIELDS[field].default)
    this.#focusMethod = focusMethodOf(options.focusMethod ?? 'manual')
    this.#depthOfField = options.depthOfField ?? null
    this.#apply()
  }
  /** The current lens values, as the camera holds them after its last write. */
  get lens(): Readonly<Record<CineLensField, number>> {
    return this.#lens
  }
  /** What it hands its depth of field pass. */
  get focusMethod() {
    return this.#focusMethod
  }
  set focusMethod(method: FocusMethod) {
    this.#focusMethod = focusMethodOf(method)
    this.#apply()
  }
  /** The depth of field pass the lens drives, `null` for none. */
  get depthOfField() {
    return this.#depthOfField
  }
  set depthOfField(pass: DepthOfField | null) {
    this.#depthOfField = pass
    this.#apply()
  }
  /** The film's height seen through the lens, cropped where the crop is narrower than the film. */
  get croppedSensorHeight() {
    const { sensorWidth, sensorHeight, squeezeFactor, cropAspectRatio } = this.#lens
    const desqueezed = (sensorWidth * squeezeFactor) / sensorHeight
    return cropAspectRatio > 0 && desqueezed < cropAspectRatio
      ? sensorHeight * (desqueezed / cropAspectRatio)
      : sensorHeight
  }
  /** Writes lens field `field`. */
  _setLens(field: CineLensField, value: number) {
    this.#lens[field] = checked(field, value)
    this.#apply()
  }
  /** The film's shape seen through the lens: the crop's where it names one, else the film's width,
   *  desqueezed, over its height (Unreal's `AspectRatio`). */
  get croppedAspectRatio() {
    const { sensorWidth, sensorHeight, squeezeFactor, cropAspectRatio } = this.#lens
    return cropAspectRatio > 0 ? cropAspectRatio : (sensorWidth * squeezeFactor) / sensorHeight
  }
  /** The limits held, the field of view and the shape set, the pass handed the lens. */
  #apply() {
    const lens = this.#lens
    lens.maxFocalLength = Math.max(lens.minFocalLength, lens.maxFocalLength)
    lens.maxFStop = Math.max(lens.minFStop, lens.maxFStop)
    lens.focalLength = clamp(lens.focalLength, lens.minFocalLength, lens.maxFocalLength)
    lens.aperture = clamp(lens.aperture, lens.minFStop, lens.maxFStop)
    lens.focusDistance = Math.max(lens.focusDistance, lens.minimumFocusDistance / 1000)
    const fov = 2 * Math.atan(this.croppedSensorHeight / (2 * lens.focalLength)) * RAD2DEG,
      aspect = this.croppedAspectRatio
    if (this._optics.fov !== fov || this._optics.aspect !== aspect) {
      this._optics.fov = fov
      this._optics.aspect = aspect
      this.updateProjectionMatrix()
    }
    this.#handPass()
  }
  /** The pass given what the focus method hands it, each field written only when it changes. */
  #handPass() {
    const pass = this.#depthOfField,
      lens = this.#lens
    if (!pass || this.#focusMethod === 'doNotOverride') return
    if (this.#focusMethod === 'disable') {
      if (pass.focusDistance !== 0) pass.focusDistance = 0
      return
    }
    if (pass.aperture !== lens.aperture) pass.aperture = lens.aperture
    if (pass.minAperture !== lens.minFStop) pass.minAperture = lens.minFStop
    if (pass.bladeCount !== lens.bladeCount) pass.bladeCount = lens.bladeCount
    if (pass.focusDistance !== lens.focusDistance) pass.focusDistance = lens.focusDistance
    if (pass.sensorWidth !== lens.sensorWidth) pass.sensorWidth = lens.sensorWidth
    if (pass.squeezeFactor !== lens.squeezeFactor) pass.squeezeFactor = lens.squeezeFactor
    if (pass.aspectRatioScalar !== 1) pass.aspectRatioScalar = 1
  }
  protected override blank(): this {
    return new CineCamera() as this
  }
  /** Takes `source`'s node values and optics and, from a cine camera, its lens and its pass. */
  override copy(source: Camera, recursive = true) {
    super.copy(source, recursive)
    if (!(source instanceof CineCamera)) return this
    Object.assign(this.#lens, source.#lens)
    this.#focusMethod = source.#focusMethod
    this.#depthOfField = source.#depthOfField
    this.#apply()
    return this
  }
}

/** `method`, refused unless one of `FOCUS_METHODS`. */
function focusMethodOf(method: FocusMethod) {
  if (FOCUS_METHODS.includes(method)) return method
  return refuse(`focusMethod must be one of ${FOCUS_METHODS.join(', ')}, got ${String(method)}`)
}

for (const field of FIELDS)
  Object.defineProperty(CineCamera.prototype, field, {
    get(this: CineCamera) {
      return this.lens[field]
    },
    set(this: CineCamera, value: number) {
      this._setLens(field, value)
    },
  })

// A field of view written sets the focal length that gives it on the cropped film.
Object.defineProperty(CineCamera.prototype, 'fov', {
  get(this: CineCamera) {
    return this._optics.fov
  },
  set(this: CineCamera, degrees: number) {
    const half = (degrees / 2) * DEG2RAD
    this._setLens('focalLength', this.croppedSensorHeight / 2 / Math.tan(half))
  },
})
