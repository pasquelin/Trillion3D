import {
  contextReader,
  flagSetting as flag,
  integerSetting as integer,
  numberSetting as number,
  rulesOf,
  type SettingOptions,
} from './settingRules.ts'
import { clamp } from '../../../math/src/scalar/reals.ts'

/**
 * The run-time settings of the per-pixel sorted translucency (`packages/sdk-browser/src/blend/oit/`, its passes `packages/sdk-browser/src/modules/sortedTranslucency/`): the translucent layers that blend
 * `normal` or `additive` do not blend in the order they are drawn but are collected, each fragment with its light, its transmittance and its
 * depth, in a short list a pixel holds, and composed front to back once the pass has drawn them all, so that two layers that cross are
 * ordered right at every pixel, not by object. Run-time settings, as `./settingRules.ts` says: no compiler job names them, so no manifest
 * carries them; each is read again at each image but the first.
 *
 * - `sortedTranslucentPixels` (off): the project switch that makes the programs of the translucent layers able to collect; read at each image too:
 *   written after the open, the programs are built again with the stage or without it, off the frame, the layers drawn blended meanwhile and
 *   sorted once the programs, the combination and the buffers have landed; turned off, the layers are blended at once and the buffers given
 *   back. A device whose fragment stage binds fewer than ten storage buffers, or too few sampled textures for the collect's depth beside the
 *   blends' own (WebGPU's sixteen, unless the translucent object shadows fold it into their table), keeps the layers blended in the order they
 *   are drawn, and says so once;
 * - `sortedTranslucentPixelsEnabled` (on): the run-time switch, read each image, that sorts the layers of the programs `sortedTranslucentPixels` made;
 * - `oitPassType` (3, from 0 to 3): the passes sorted, the bits of 1 the standard translucency, 2 the separate translucency; every layer
 *   of the engine is drawn apart from the lit image (the separate translucency), so the bit 2 decides and the bit 1 changes nothing;
 * - `oitMaxSampleCount` (4, from 1 to 16): the fragments a pixel keeps, rounded down to a square (4 stays 4, 8 keeps 4, 16 stays 16);
 * - `oitMethod` (1, 0 or 1): the name the debug text gives the method, 0 the k-buffer, 1 the multi-layer alpha blending; the fragments are
 *   kept in depth order and those past the room merged into the last one whichever it is, the multi-layer one always running;
 * - `oitTransmittanceThreshold` (0.05, from 0 to 1): a fragment behind the last one stored, whose merged transmittance is under it in
 *   every channel, adds nothing;
 * - `oitDebug` (0, from 0 to 3): the figures of the pixel under the cursor, written over the image: 1 for the standard translucency (the
 *   engine has none), 2 for the separate one;
 * - `oitDebugCursorX`, `oitDebugCursorY` (-1): the pixel of the figures, from the image's top left; a value under 1 or on the last row or
 *   column writes the figures of no pixel, as a cursor out of the view does.
 * The settings that take a number are held to their ranges where they are read.
 *
 * The sorted translucency module (`world.modules`, `sortedTranslucency`, on by default) is a switch over `sortedTranslucentPixels`, never in its
 * place: off, no layer is sorted whatever the settings say — the image is the one `sortedTranslucentPixels: false` draws, the programs built without
 * the stage that collects —, and every setting stays as written; on, they decide. Its passes' code is fetched by the first image whose
 * programs collect, never by a page that leaves `sortedTranslucentPixels` off.
 */
export const ORDER_INDEPENDENT_TRANSLUCENCY_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The project switch that lets the translucent layers of blending normal or additive be
     *  collected per pixel and composed front to back, so that layers that cross are ordered right
     *  at every pixel; written while the world runs, the layers are drawn blended until what it
     *  asks is ready, then sorted; false by default. @defaultValue false */
    sortedTranslucentPixels: flag('sortedTranslucentPixels', false),
    /** The run-time switch, read each image, of the sorting the programs sortedTranslucentPixels
     *  made allow; true by default. @defaultValue true */
    sortedTranslucentPixelsEnabled: flag('sortedTranslucentPixelsEnabled', true),
    /** The passes sorted, as bits: 1 the standard translucency, 2 the separate translucency; 3 by
     *  default. Takes a whole number from 0 to 3. @defaultValue 3 */
    oitPassType: integer('oitPassType', 3, [0, 3]),
    /** The fragments a pixel keeps, from 1 to 16, rounded down to a square (4 by default): 8 keeps
     *  4, 16 keeps 16. Takes a whole number from 1 to 16. @defaultValue 4 */
    oitMaxSampleCount: integer('oitMaxSampleCount', 4, [1, 16]),
    /** The name the debug text gives the method, 1 by default the multi-layer alpha blending, 0 the
     *  k-buffer. Takes a whole number from 0 to 1. @defaultValue 1 */
    oitMethod: integer('oitMethod', 1, [0, 1]),
    /** From 0 to 1, 0.05 by default: a fragment behind the last one stored, whose merged
     *  transmittance is under it in every channel, adds nothing. Takes a number from 0 to 1.
     *  @defaultValue 0.05 */
    oitTransmittanceThreshold: number('oitTransmittanceThreshold', 0.05, [0, 1]),
    /** The figures of the pixel under oitDebugCursorX and oitDebugCursorY (method, samples, each
     *  fragment depth, colour and transmittance) written over the image: 0 off, 1 the standard
     *  translucency (the engine has none), 2 the separate translucency; 0 by default. Takes a whole
     *  number from 0 to 3. @defaultValue 0 */
    oitDebug: integer('oitDebug', 0, [0, 3]),
    /** The column of the pixel oitDebug writes the figures of, from the left of the image; -1, the
     *  default, none. Takes a whole number from -1 to 65535. @defaultValue -1 */
    oitDebugCursorX: integer('oitDebugCursorX', -1, [-1, 65535]),
    /** The row of the pixel oitDebug writes the figures of, from the top of the image; -1, the
     *  default, none. Takes a whole number from -1 to 65535. @defaultValue -1 */
    oitDebugCursorY: integer('oitDebugCursorY', -1, [-1, 65535]),
  }))()

/** The field of one setting of the sorted translucency. */
export type OrderIndependentTranslucencyField = keyof typeof ORDER_INDEPENDENT_TRANSLUCENCY_RULES
/** The sorted translucency's settings as a host writes them, by their fields: each its value, or nothing for its default. */
export type OrderIndependentTranslucencyOptions = SettingOptions<
  typeof ORDER_INDEPENDENT_TRANSLUCENCY_RULES
>

/** Each frame's reading of one setting of the sorted translucency from a runtime's context. */
export const readOrderIndependentTranslucencySetting = /* @__PURE__ */ contextReader(
  ORDER_INDEPENDENT_TRANSLUCENCY_RULES,
)

/** The bit of the standard translucency in `oitPassType`, and the bit of the separate one. */
export const OIT_PASS_MAIN = 1
export const OIT_PASS_SPLIT = 2

/** The samples a pixel keeps for a `oitMaxSampleCount` asked: rounded down to a square, so that they tile a square of texels (the side is `Math.sqrt` of it). */
export const oitSampleCount = (asked: number) => {
  const side = Math.floor(Math.sqrt(clamp(Math.trunc(asked), 1, 16)))
  return side * side
}
