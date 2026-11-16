import {
  contextReader,
  flagSetting as flag,
  integerSetting as integer,
  positiveSetting as positive,
  rulesOf,
  type SettingOptions,
  type SettingValues,
} from './settingRules.ts'
import { floorPow2 } from '../../../math/src/scalar/integers.ts'

/**
 * THE CUBE CAPTURES' SETTINGS: how the captures of the scene (`../scene/cubeCapture/contracts.ts`) are made
 * and read. Run-time settings, as `./settingRules.ts` says; the quality levels write none of them, and each default is the
 * reference's.
 *
 * - `cubeCaptures` (on): the captures light the surfaces; off, none is made nor read;
 * - `cubeCaptureResolution` (128, a power of two from 16 to 1024, the nearest below is taken): the side of every capture's cube;
 * - `cubeCaptureSupersample` (1, from 1 to 8): the scene is drawn at this many times the cube's side, then reduced;
 * - `cubeCaptureNearPlane` (0.05 m): the nearest distance the capture draws;
 * - `cubeCaptureLightPatterns` (off): the lights' functions show in the captures;
 * - `cubeCaptureDiffuse` (off): the cubes' four smallest mips hold the diffuse light of the capture, and the surfaces
 *   take their diffuse light from the captures where they reach, in place of the sky light's;
 * - `cubeCaptureDiffuseReference` (on): that diffuse light is the exhaustive convolution of the cube; off, it is
 *   evaluated from nine harmonics summed from the cube.
 *
 * The cube captures module (`world.modules`, `cubeCaptures`, on by default) is a switch over
 * `cubeCaptures`, never in its place: off, no capture is made whatever the settings say — the image
 * is the one `cubeCaptures: false` draws —, and every setting stays as written; on, they decide.
 */
export const CUBE_CAPTURE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the cube captures of the scene light the surfaces (true, the default): each
     *  captures the scene from its place into a cube, read by the rough reflections that neither
     *  the screen nor the scene answer, under the sky light. @defaultValue true */
    cubeCaptures: flag('cubeCaptures', true),
    /** The side in texels of every capture's cube, 128 by default, from 16 to 1024; the power of
     *  two at or below it is taken. Takes a whole number from 16 to 1024. @defaultValue 128 */
    cubeCaptureResolution: integer('cubeCaptureResolution', 128, [16, 1024]),
    /** How many times the cube's side the scene is drawn at for each face before it is reduced (1
     *  by default, from 1 to 8). Takes a whole number from 1 to 8. @defaultValue 1 */
    cubeCaptureSupersample: integer('cubeCaptureSupersample', 1, [1, 8]),
    /** The nearest distance, in metres, the scene is drawn from the capture (0.05 by default).
     *  Takes a finite number above 0. @defaultValue 0.05 */
    cubeCaptureNearPlane: positive('cubeCaptureNearPlane', 0.05),
    /** Whether the lights' functions show in the captures (false, the default). @defaultValue
     *  false */
    cubeCaptureLightPatterns: flag('cubeCaptureLightPatterns', false),
    /** Whether the four smallest mips of a capture's cube hold its diffuse light and the surfaces
     *  take their diffuse light from the captures where they reach, in place of the sky light's
     *  (false, the default). @defaultValue false */
    cubeCaptureDiffuse: flag('cubeCaptureDiffuse', false),
    /** With cubeCaptureDiffuse, whether the diffuse light is the exhaustive convolution of
     *  the cube (true, the default) or is evaluated from nine harmonics summed from the cube.
     *  @defaultValue true */
    cubeCaptureDiffuseReference: flag('cubeCaptureDiffuseReference', true),
  }))()

/** The field of one cube capture setting. */
export type CubeCaptureField = keyof typeof CUBE_CAPTURE_RULES
/** The cube capture settings as a host writes them: each its value, or nothing for its default. */
export type CubeCaptureOptions = SettingOptions<typeof CUBE_CAPTURE_RULES>
/** The cube capture settings, every field set. */
export type CubeCaptureSettings = SettingValues<typeof CUBE_CAPTURE_RULES>

/** The side of a capture's cube: the setting held to the power of two at or below it. */
export const cubeCaptureSide = (
  settings: Pick<CubeCaptureSettings, 'cubeCaptureResolution'>,
) => floorPow2(settings.cubeCaptureResolution)

/** One cube capture setting of a runtime's context, its default where the context holds
 *  none: read through the context's one reading of the family (`contextReader`), never by name
 *  among every family's settings. */
export const readCubeCaptureSetting = /* @__PURE__ */ contextReader(CUBE_CAPTURE_RULES)

/** The cube capture settings of a runtime's context: every field, its default where the context holds none. */
export const readCubeCaptureSettings = (runtime: {
  readonly context: CubeCaptureOptions
}): CubeCaptureSettings =>
  Object.fromEntries(
    Object.keys(CUBE_CAPTURE_RULES).map((field) => [
      field,
      readCubeCaptureSetting(runtime, field as CubeCaptureField),
    ]),
  ) as CubeCaptureSettings
