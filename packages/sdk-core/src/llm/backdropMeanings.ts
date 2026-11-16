import type { BACKDROP_RULES } from '../modules/sky/engine.ts'

/**
 *  Its picture is the part's `map`, a texture: none, the part shows nothing. */
export const BACKDROP_MEANINGS: Readonly<Record<keyof typeof BACKDROP_RULES, string>> = {
  intensity:
    "Factor on the picture's light, in the image and in the sky light it gives (the Sky Picture's Intensity).",
  rotation:
    'Degrees the picture is turned about the up axis, counter-clockwise seen from above; the sky light turns with it.',
  visible:
    'Whether the picture is drawn and lights the sky light; off, it stays on the device and the light takes its own sky.',
}
