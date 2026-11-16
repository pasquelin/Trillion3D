import {
  contextReader,
  flagSetting as flag,
  integerSetting as integer,
  rulesOf,
  type SettingOptions,
} from './settingRules.ts'

/**
 * The run-time settings of the rectangle lights' source-texture atlas (`packages/sdk-browser/src/modules/rectLightPictures/`):
 * the textures the rectangle lights name (`SceneLight.sourceTexture`) are kept in one square atlas, a slot each, with a chain of
 * mip levels the lighting reads by the solid angle the light covers. Run-time settings, as `./settingRules.ts` says: no compiler
 * job names them, so no manifest carries them; each is read again at each image, and each default is the reference's.
 *
 * - `rectLightAtlasMaxResolution` (4096, from 64 to 16384): the most texels a side of the atlas; past it the textures are packed
 *   a mip level smaller until they fit;
 * - `rectLightAtlasDebug` (off): draws the atlas, its slots, the horizon lines of the packing and the free rectangles over the
 *   image (the diagnostic view `rect-light-atlas`), and reports its figures;
 * - `rectLightAtlasDebugMipLevel` (0, from 0 to 15): the mip level the debug view shows;
 * - `rectLightAtlasForceUpdate` (off): makes the atlas again at every image;
 * - `rectLightAtlasResetOnChange` (off): packs the atlas again from nothing each time a texture joins it;
 * - `rectLightAtlasClear` (off): clears the atlas each time it is made again or changed (with the reset on change);
 * - `rectLightAtlasDebugClear` (off): fills a new atlas with magenta before anything is written, to see the texels no slot covers;
 * - `rectLightAtlasFilterQuality` (0, 0 or 1): how the mip levels are filtered, 0 a box of 2 by 2 texels, 1 a Gaussian approximation;
 * - `rectLightAtlasMaxTextureRatio` (2, from 1 to 16): the most the width of a texture may exceed its height, or its height its
 *   width, before the short side is stretched to keep it;
 * - `rectLightAtlasFormat` (0, 0 or 1): 0 packs the atlas in 11, 11 and 10 bits (faster, may shift the hue; a device that cannot
 *   draw into that format keeps 16-bit floats), 1 keeps four 16-bit floats (more accurate, slower);
 * - `sampledLightsTexturedRectLights` (on): the sampled lights shade the rectangle lights that name a texture with it.
 */
export const RECT_LIGHT_ATLAS_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The most texels a side of the atlas that keeps the pictures mapped on the rectangle lights,
     *  from 64 to 16384; 4096 by default. Takes a whole number from 64 to 16384. @defaultValue
     *  4096 */
    rectLightAtlasMaxResolution: integer('rectLightAtlasMaxResolution', 4096, [64, 16384]),
    /** Whether the atlas is drawn over the image with its slots, the packing horizon and the free
     *  rectangles, and its figures reported (false, the default). @defaultValue false */
    rectLightAtlasDebug: flag('rectLightAtlasDebug', false),
    /** The mip level of the atlas the debug view shows, from 0 to 15; 0 by default. Takes a whole
     *  number from 0 to 15. @defaultValue 0 */
    rectLightAtlasDebugMipLevel: integer('rectLightAtlasDebugMipLevel', 0, [0, 15]),
    /** Whether the atlas is made again from nothing at every image (false, the default).
     *  @defaultValue false */
    rectLightAtlasForceUpdate: flag('rectLightAtlasForceUpdate', false),
    /** Whether the atlas is packed again from nothing each time a picture joins it (false, the
     *  default). @defaultValue false */
    rectLightAtlasResetOnChange: flag('rectLightAtlasResetOnChange', false),
    /** Whether the atlas is cleared each time it is made again or changed with the reset on change
     *  (false, the default). @defaultValue false */
    rectLightAtlasClear: flag('rectLightAtlasClear', false),
    /** Whether a new atlas is filled with magenta before any picture is written, to show the texels
     *  no slot covers (false, the default). @defaultValue false */
    rectLightAtlasDebugClear: flag('rectLightAtlasDebugClear', false),
    /** How the mip levels of the atlas are filtered: 0, the default, a box of 2 by 2 texels; 1, a
     *  Gaussian approximation. Takes a whole number from 0 to 1. @defaultValue 0 */
    rectLightAtlasFilterQuality: integer('rectLightAtlasFilterQuality', 0, [0, 1]),
    /** The most the width of a picture may exceed its height, or its height its width, from 1 to
     *  16; 2 by default. Takes a whole number from 1 to 16. @defaultValue 2 */
    rectLightAtlasMaxTextureRatio: integer('rectLightAtlasMaxTextureRatio', 2, [1, 16]),
    /** The texels of the atlas: 0, the default, 11, 11 and 10 bits (faster, the hue may shift; a
     *  device that cannot draw into it keeps 16-bit floats); 1, four 16-bit floats (more accurate,
     *  slower). Takes a whole number from 0 to 1. @defaultValue 0 */
    rectLightAtlasFormat: integer('rectLightAtlasFormat', 0, [0, 1]),
    /** Whether the sampled lighting shades the rectangle lights that name a picture with it (true,
     *  the default). @defaultValue true */
    sampledLightsTexturedRectLights: flag('sampledLightsTexturedRectLights', true),
  }))()

/** The field of one setting of the rectangle lights' atlas. */
export type RectLightAtlasField = keyof typeof RECT_LIGHT_ATLAS_RULES
/** The atlas's settings as a host writes them, by their fields: each its value, or nothing for its default. */
export type RectLightAtlasOptions = SettingOptions<typeof RECT_LIGHT_ATLAS_RULES>

/** Each frame's reading of one setting of the rectangle lights' atlas from a runtime's context. */
export const readRectLightAtlasSetting = /* @__PURE__ */ contextReader(RECT_LIGHT_ATLAS_RULES)
