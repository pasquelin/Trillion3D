import {
  atLeast,
  flagSetting as flag,
  integerSetting as integer,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  resolveSettingsWith,
  resolveSetting,
  rulesOf,
  vectorSetting,
  type SettingOptions,
  type SettingValues,
} from './settingRules.ts'
import { refusal } from './nameMatch.ts'

/**
 * The depth of field of a view: what a lens does to the image of a scene that is not all at the one
 * distance it is focused on. Each pixel's depth gives it a circle of confusion — the disc a point at
 * that depth spreads to on the sensor, from the lens' focal length (the camera's field of view on a
 * sensor of `sensorWidth`), its aperture (`aperture`, an f-stop) and the focus (`focusDistance`) —,
 * larger for what is nearer or farther than the focus; the image is then blurred by those discs, the
 * foreground and the background each as a layer, with the shape of the lens' diaphragm
 * (`bladeCount` blades, rounded when `aperture` is above `minAperture`). The pass is OFF until the
 * focus distance (or the depth blur radius) is above 0, as the reference's; it costs nothing then.
 *
 * The pass holds the lens and the camera's film (`DepthOfFieldOptions`) — the camera of this
 * engine has none of them, so the pass is where they are set —, in the scene's units: metres, as
 * every distance of the engine, the reference's centimetres. How the blur
 * is drawn — the quality, the rings of the gather, the scattering of the bright highlights, the
 * out-of-focus recombine — is the view's: run-time settings (`./depthOfFieldRules.ts`).
 */

/** The largest finite number: the open end of a range. */

/** The pass's scalar settings, by field, each with the reference's default and the range the
 *  reference clamps it to:
 *  - `enabled` (`true`): the pass's own switch;
 *  - `focusDistance` (0 m): the distance in focus; 0 or less is off, as the reference's, whose
 *    default is a distance that cannot be focused on;
 *  - `aperture` (f/4) and `minAperture` (f/1.2): the lens' f-stop, and the one of its widest
 *    opening, past which the diaphragm's blades show as rounded; an `aperture` at or below the
 *    widest draws circles, a widest of 0 draws straight blades;
 *  - `bladeCount` (5): blades of the diaphragm, 4 to 16;
 *  - `sensorWidth` (24.576 mm, an APS-C sensor), `squeezeFactor` (1, an anamorphic lens' ratio) and
 *    `aspectRatioScalar` (1): the sensor the field of view lies on;
 *  - `depthBlurAmount` (1 km) and `depthBlurRadius` (0): a blur that grows with distance whatever
 *    the focus — the depth at which it reaches half its radius, and its radius in pixels of a
 *    1920-pixel image; a radius above 0 turns the pass on without a focus;
 *  - `petzvalBokeh` (0), `petzvalFalloff` (1), `petzvalExclusionBoxWidth` and `…Height` (0),
 *    `petzvalExclusionRadius` (0): the swirl of a Petzval lens, which stretches the bokeh near the
 *    edge of the image — its strength and sign, how fast it grows, the box in the middle of the
 *    image it leaves alone and the box's corner radius;
 *  - `barrelRadius` (5) and `barrelLength` (0): the lens barrel that clips the bokeh at the edge of
 *    the image (cat's eye), its radius and its length in centimetres, the radius at least half the
 *    aperture and half a centimetre; a length of 0 is no barrel.
 *  The three matte box flags are `matteBox`.
 *  @unpublished petzvalExclusionBoxWidth, petzvalExclusionBoxHeight: the pass publishes them as one
 *  pair, `DepthOfField.petzvalExclusionBox`, whose rule is made of these two. */
export const DEPTH_OF_FIELD_VOLUME_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The volume's switch; off draws nothing. @defaultValue true */
    enabled: flag('enabled', true),
    /** The distance in focus, in metres; 0 is off. Takes a number of at least 0. @defaultValue 0 */
    focusDistance: number('focusDistance', 0, atLeast(0)),
    /** The lens' f-stop, 1 to 32: the larger, the more of the scene is in focus. Takes a number
     *  from 1 to 32. @defaultValue 4 */
    aperture: number('aperture', 4, [1, 32]),
    /** The f-stop of the lens' widest opening, 0 to 32. Takes a number from 0 to 32. @defaultValue
     *  1.2 */
    minAperture: number('minAperture', 1.2, [0, 32]),
    /** Blades of the diaphragm, a whole number from 4 to 16. Takes a whole number from 4 to 16.
     *  @defaultValue 5 */
    bladeCount: integer('bladeCount', 5, [4, 16]),
    /** The sensor's width, in millimetres, 0.1 or more. Takes a number of at least 0.1.
     *  @defaultValue 24.576 */
    sensorWidth: number('sensorWidth', 24.576, atLeast(0.1)),
    /** An anamorphic lens' squeeze factor, 0.1 to 10. Takes a number from 0.1 to 10. @defaultValue
     *  1 */
    squeezeFactor: number('squeezeFactor', 1, [0.1, 10]),
    /** A multiplier of the image's aspect ratio the sensor's is taken from, 0 or more. Takes a
     *  finite number of at least 0. @defaultValue 1 */
    aspectRatioScalar: nonNegative('aspectRatioScalar', 1),
    /** The depth, in kilometres, at which the depth blur reaches half its radius, 0.000001 to 100.
     *  Takes a number from 0.000001 to 100. @defaultValue 1 */
    depthBlurAmount: number('depthBlurAmount', 1, [0.000001, 100]),
    /** The radius of the depth blur, in pixels of a 1920-pixel image, 0 or more; above 0 it turns
     *  the pass on. Takes a finite number of at least 0. @defaultValue 0 */
    depthBlurRadius: nonNegative('depthBlurRadius', 0),
    /** The strength and sign of a Petzval lens' swirl, −10 to 10; 0 is none. Takes a number from
     *  -10 to 10. @defaultValue 0 */
    petzvalBokeh: number('petzvalBokeh', 0, [-10, 10]),
    /** How fast the swirl grows from the centre, 0 to 100. Takes a number from 0 to 100.
     *  @defaultValue 1 */
    petzvalFalloff: number('petzvalFalloff', 1, [0, 100]),
    petzvalExclusionBoxWidth: number('petzvalExclusionBoxWidth', 0, [0, 1]),
    petzvalExclusionBoxHeight: number('petzvalExclusionBoxHeight', 0, [0, 1]),
    /** The corner radius of that box, 0 to 1. Takes a number from 0 to 1. @defaultValue 0 */
    petzvalExclusionRadius: number('petzvalExclusionRadius', 0, [0, 1]),
    /** The lens barrel's radius, in centimetres, 0 or more. Takes a finite number of at least 0.
     *  @defaultValue 5 */
    barrelRadius: nonNegative('barrelRadius', 5),
    /** The lens barrel's length, in centimetres, 0 or more; 0 is no barrel. Takes a finite number
     *  of at least 0. @defaultValue 0 */
    barrelLength: nonNegative('barrelLength', 0),
  }))()

/** The swirl's exclusion box as the pass's member writes it (`DepthOfField.petzvalExclusionBox`):
 *  `[width, height]`, each a share of the image's, its default and its range those of the box's
 *  width and height (`DEPTH_OF_FIELD_VOLUME_RULES`) — what the member and a write by name read. */
export const PETZVAL_EXCLUSION_BOX_RULE = /* @__PURE__ */ (() => {
  const { petzvalExclusionBoxWidth: width, petzvalExclusionBoxHeight: height } =
    DEPTH_OF_FIELD_VOLUME_RULES
  return {
    ...vectorSetting('petzvalExclusionBox', [width.default, height.default]),
    range: width.range,
  }
})()

/** A panel around the front of the lens barrel that occludes the bokeh: its angle with the barrel
 *  (−90 to 90 degrees), its rotation around it (0 to 360) and its length (0, none, or more, in
 *  centimetres). */
export interface MatteBoxFlag {
  /** The flag's angle with the barrel, −90 to 90 degrees; 0 where left out. */
  pitch?: number
  /** The flag's rotation around the barrel, 0 to 360 degrees; 0 where left out. */
  roll?: number
  /** The flag's length in centimetres, 0 or more; 0 (none) where left out. */
  length?: number
}
/** A matte box flag as the engine reads it. */
export interface ResolvedMatteBoxFlag {
  /** The angle with the barrel, −90 to 90 degrees. */
  readonly pitch: number
  /** The rotation around the barrel, 0 to 360 degrees. */
  readonly roll: number
  /** The length in centimetres, 0 or more. */
  readonly length: number
}
/** Panels a matte box holds. */
const MATTE_BOX_FLAGS = 3

/** What a page may pass to `effect.depthOfField`: any of the scalar settings
 *  (`DEPTH_OF_FIELD_VOLUME_RULES`) and the matte box's three flags; a field left out is the default. */
export interface DepthOfFieldOptions extends SettingOptions<typeof DEPTH_OF_FIELD_VOLUME_RULES> {
  /** The matte box's panels, in order; a panel or a field left out is the default. */
  matteBox?: readonly MatteBoxFlag[]
}
/** The depth of field as the engine reads it: every field set. */
export interface ResolvedDepthOfField extends SettingValues<typeof DEPTH_OF_FIELD_VOLUME_RULES> {
  /** The matte box's three flags, every field set; a flag with none drawn reads 0 throughout. */
  readonly matteBox: readonly ResolvedMatteBoxFlag[]
}

/** The flags a matte box holds with none drawn: the reference's default. */
const NO_FLAGS: readonly ResolvedMatteBoxFlag[] = Object.freeze(
  Array.from({ length: MATTE_BOX_FLAGS }, () => Object.freeze({ pitch: 0, roll: 0, length: 0 })),
)

/** The rules of each matte box flag's fields, their names carrying the flag's place for the refusal. */
const MATTE_BOX_RULES = Array.from({ length: MATTE_BOX_FLAGS }, (_, at) => ({
  pitch: number(`matteBox[${at}].pitch`, 0, [-90, 90]),
  roll: number(`matteBox[${at}].roll`, 0, [0, 360]),
  length: nonNegative(`matteBox[${at}].length`, 0),
}))

/** The matte box's flags an option names: a flag or a field left out is the default. */
export function resolveMatteBox(flags: readonly MatteBoxFlag[] | undefined) {
  if (flags === undefined) return NO_FLAGS
  if (!Array.isArray(flags) || flags.length > MATTE_BOX_FLAGS)
    return refusal('depthOfField')(`matteBox must list at most ${MATTE_BOX_FLAGS} flags`)
  return Object.freeze(
    MATTE_BOX_RULES.map((rules, at) => {
      const flag = flags[at] ?? {}
      return Object.freeze({
        pitch: resolveSetting(rules.pitch, flag.pitch),
        roll: resolveSetting(rules.roll, flag.roll),
        length: resolveSetting(rules.length, flag.length),
      })
    }),
  )
}

/**
 * The depth of field an option names: every field it leaves out is the default (`DEPTH_OF_FIELD_VOLUME_RULES`,
 * the reference's). The one reading of the option, whoever takes it — `effect.depthOfField`, a setter.
 * @throws TypeError naming the field and what it takes when one is out of its range.
 */
export function resolveDepthOfField(options: DepthOfFieldOptions = {}): ResolvedDepthOfField {
  return resolveSettingsWith(DEPTH_OF_FIELD_VOLUME_RULES, options, 'matteBox', resolveMatteBox)
}

/** Whether the depth of field draws nothing: it is switched off, or it has neither a focus
 *  distance nor a depth blur radius above 0 (the reference's switch on). */
export const depthOfFieldIdle = (value: ResolvedDepthOfField) =>
  !value.enabled || !(value.focusDistance > 0 || value.depthBlurRadius > 0)
