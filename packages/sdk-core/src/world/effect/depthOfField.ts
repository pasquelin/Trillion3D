import { definePassStores, EffectPass } from './chain.ts'
import { FIELD_KINDS } from '../fields/fieldTables.ts'
import {
  depthOfFieldIdle,
  resolveDepthOfField,
  resolveMatteBox,
  type DepthOfFieldOptions,
  type MatteBoxFlag,
  type ResolvedDepthOfField,
  type ResolvedMatteBoxFlag,
} from '../../contracts/depthOfFieldOptions.ts'

export type {
  DepthOfFieldOptions,
  MatteBoxFlag,
  ResolvedDepthOfField,
  ResolvedMatteBoxFlag,
} from '../../contracts/depthOfFieldOptions.ts'

/**
 * What a lens does to a scene that is not all at the distance it is focused on: each pixel's depth
 * gives it a circle of confusion from the lens (its aperture, the focus, the camera's field of view
 * on a sensor of `sensorWidth`), and the image is blurred by those circles, the foreground and the
 * background each as a layer, in the shape of the diaphragm's blades (`../../contracts/depthOfFieldOptions.ts`
 * says each setting and its default; how the blur is drawn — its quality above all — is the world's
 * settings', `../../contracts/depthOfFieldRules.ts`). It runs on the lit image at the size it is drawn,
 * before the temporal pass resolves it — the pass stabilises its own setup in time — and so before the
 * motion blur, wherever it is added, and is OFF until `focusDistance` (or `depthBlurRadius`) is above 0:
 * the engine passes it by then, drawing and allocating nothing for it.
 */
export class DepthOfField extends EffectPass {
  readonly kind = 'depthOfField'
  /** @internal */ readonly fieldType = 'DepthOfField'
  readonly stage = 'before-resolve'
  private held: ResolvedDepthOfField
  constructor(options: DepthOfFieldOptions = {}) {
    super()
    this.held = resolveDepthOfField(this.checked(options))
  }
  /** Holds `fields`, each checked already — no rule reads two of them —, as a new value: the engine
   *  tells a written one by its identity (`values`). */
  private put(fields: Partial<ResolvedDepthOfField>) {
    this.held = Object.freeze({ ...this.held, ...fields })
    this.changed()
  }
  // Each field's unchecked store (`definePassStores`) but the swirl box's, held as its two numbers:
  // what a bound animation writes.
  static {
    definePassStores(
      DepthOfField.prototype,
      Object.keys(FIELD_KINDS.DepthOfField).filter((field) => field !== 'petzvalExclusionBox'),
      function (this: DepthOfField, f) {
        this.put(f)
      },
    )
  }
  /** The depth of field as the engine reads it: every setting. */
  get values(): ResolvedDepthOfField {
    return this.held
  }
  /** The volume's switch; off draws nothing. @defaultValue true */
  get enabled() {
    return this.held.enabled
  }
  set enabled(value: boolean) {
    this.put(this.written({ enabled: value }))
  }
  /** The distance in focus, in metres; 0 is off. @defaultValue 0 @unit metres */
  get focusDistance() {
    return this.held.focusDistance
  }
  set focusDistance(value: number) {
    this.put(this.written({ focusDistance: value }))
  }
  /** The lens' f-stop, 1 to 32: the larger, the more of the scene is in focus.
   *  @defaultValue 4 */
  get aperture() {
    return this.held.aperture
  }
  set aperture(value: number) {
    this.put(this.written({ aperture: value }))
  }
  /** The f-stop of the lens' widest opening, 0 to 32. @defaultValue 1.2 */
  get minAperture() {
    return this.held.minAperture
  }
  set minAperture(value: number) {
    this.put(this.written({ minAperture: value }))
  }
  /** Blades of the diaphragm, a whole number from 4 to 16. @defaultValue 5 */
  get bladeCount() {
    return this.held.bladeCount
  }
  set bladeCount(value: number) {
    this.put(this.written({ bladeCount: value }))
  }
  /** The sensor's width, in millimetres, 0.1 or more. @defaultValue 24.576 @unit millimetres */
  get sensorWidth() {
    return this.held.sensorWidth
  }
  set sensorWidth(value: number) {
    this.put(this.written({ sensorWidth: value }))
  }
  /** An anamorphic lens' squeeze factor, 0.1 to 10. @defaultValue 1 */
  get squeezeFactor() {
    return this.held.squeezeFactor
  }
  set squeezeFactor(value: number) {
    this.put(this.written({ squeezeFactor: value }))
  }
  /** A multiplier of the image's aspect ratio the sensor's is taken from, 0 or more.
   *  @defaultValue 1 */
  get aspectRatioScalar() {
    return this.held.aspectRatioScalar
  }
  set aspectRatioScalar(value: number) {
    this.put(this.written({ aspectRatioScalar: value }))
  }
  /** The depth, in kilometres, at which the depth blur reaches half its radius, 0.000001 to 100.
   *  @defaultValue 1 @unit kilometres */
  get blurByDepthAmount() {
    return this.held.blurByDepthAmount
  }
  set blurByDepthAmount(value: number) {
    this.put(this.written({ blurByDepthAmount: value }))
  }
  /** The radius of the depth blur, in pixels of a 1920-pixel image, 0 or more; above 0 it turns the
   *  pass on. @defaultValue 0 */
  get depthBlurRadius() {
    return this.held.depthBlurRadius
  }
  set depthBlurRadius(value: number) {
    this.put(this.written({ depthBlurRadius: value }))
  }
  /** The strength and sign of a Petzval lens' swirl, −10 to 10; 0 is none. @defaultValue 0 */
  get petzvalBokeh() {
    return this.held.petzvalBokeh
  }
  set petzvalBokeh(value: number) {
    this.put(this.written({ petzvalBokeh: value }))
  }
  /** How fast the swirl grows from the centre, 0 to 100. @defaultValue 1 */
  get petzvalFalloff() {
    return this.held.petzvalFalloff
  }
  set petzvalFalloff(value: number) {
    this.put(this.written({ petzvalFalloff: value }))
  }
  /** The box in the middle of the image the swirl leaves alone, its width and height as shares of
   *  the image's, each 0 to 1; a write takes both. @defaultValue [0, 0] */
  get petzvalExclusionBox(): readonly [number, number] {
    return [this.held.petzvalExclusionBoxWidth, this.held.petzvalExclusionBoxHeight]
  }
  set petzvalExclusionBox(value: readonly [number, number]) {
    const [width, height] = this.written({ petzvalExclusionBox: value }).petzvalExclusionBox
    this.put({ petzvalExclusionBoxWidth: width, petzvalExclusionBoxHeight: height })
  }
  /** The corner radius of that box, 0 to 1. @defaultValue 0 */
  get petzvalExclusionRadius() {
    return this.held.petzvalExclusionRadius
  }
  set petzvalExclusionRadius(value: number) {
    this.put(this.written({ petzvalExclusionRadius: value }))
  }
  /** The lens barrel's radius, in centimetres, 0 or more. @defaultValue 5 @unit centimetres */
  get barrelRadius() {
    return this.held.barrelRadius
  }
  set barrelRadius(value: number) {
    this.put(this.written({ barrelRadius: value }))
  }
  /** The lens barrel's length, in centimetres, 0 or more; 0 is no barrel. @defaultValue 0
   *  @unit centimetres */
  get barrelLength() {
    return this.held.barrelLength
  }
  set barrelLength(value: number) {
    this.put(this.written({ barrelLength: value }))
  }
  /** The matte box's three flags; a write takes the flags and fields it names and leaves the rest. */
  get matteBox(): readonly ResolvedMatteBoxFlag[] {
    return this.held.matteBox
  }
  set matteBox(value: readonly MatteBoxFlag[]) {
    this.put({
      matteBox: resolveMatteBox(this.held.matteBox.map((flag, at) => ({ ...flag, ...value[at] }))),
    })
  }
  /** Nothing to draw while it is switched off or has neither a focus distance nor a depth blur
   *  radius above 0: the engine passes it by. @defaultValue true */
  override get idle() {
    return depthOfFieldIdle(this.held)
  }
}
