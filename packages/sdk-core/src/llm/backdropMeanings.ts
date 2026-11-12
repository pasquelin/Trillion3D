import type { BACKDROP_RULES } from '../modules/sky/backdrop.ts'

/** What each setting of the sky module's backdrop means (`../modules/sky/backdrop.ts`): a picture of
 *  the surroundings drawn at infinity behind every surface and given to the sky light, as the
 *  reference's backdrop of a high dynamic range picture. Its picture is the part's `map`, a texture: none, the part shows nothing. */
export const BACKDROP_MEANINGS: Readonly<Record<keyof typeof BACKDROP_RULES, string>> = {
  intensity:
    "Factor on the picture's light, in the image and in the sky light it gives (the HDRI Backdrop's Intensity).",
  rotation:
    'Degrees the picture is turned about the up axis, counter-clockwise seen from above; the sky light turns with it.',
  visible:
    'Whether the picture is drawn and lights the sky light; off, it stays on the device and the light takes its own sky.',
}
