import {
  atLeast,
  choiceSetting,
  numberSetting,
  rulesOf,
  vectorSetting,
} from '../../contracts/settingRules.ts'

/** The shapes a capture reaches over. */
export const CUBE_CAPTURE_SHAPES = ['sphere', 'box'] as const
/** The shape one cube capture reaches over: `'sphere'`
 *  its influence radius around it, `'box'` its box, faded over `boxTransitionDistance`. */
export type CubeCaptureShape = (typeof CUBE_CAPTURE_SHAPES)[number]

/** The settings of a cube capture, each with its default and the range a number is held to — a sphere's radius from 8 centimetres —: what
 *  `resolveCubeCapture` reads, and what the published schema says of them (`CubeCaptureSettings`). */
export const CUBE_CAPTURE_OBJECT_RULES = /* @__PURE__ */ rulesOf({
  /** What it reaches over: a `'sphere'` (the default) or a `'box'`. Takes one of 'sphere', 'box'.
   *  @defaultValue "sphere" */
  shape: choiceSetting('shape', 'sphere', CUBE_CAPTURE_SHAPES),
  /** A sphere's radius, metres, at least 0.08 (held to it); 30 by default. Takes a number of at
   *  least 0.08. @defaultValue 30 */
  influenceRadius: numberSetting('influenceRadius', 30, atLeast(0.08)),
  /** A box's transition, metres, 0 or more (held to it): the distance inside its faces over which
   *  its cube fades out; 1 by default. Takes a number of at least 0. @defaultValue 1 */
  boxTransitionDistance: numberSetting('boxTransitionDistance', 1, atLeast(0)),
  /** The factor the capture's light is multiplied by, 0 or more (held to it); 1 by default. Takes a
   *  number of at least 0. @defaultValue 1 */
  brightness: numberSetting('brightness', 1, atLeast(0)),
  /** Where the scene is captured from, relative to the capture's centre, in the world's axes,
   *  metres; the centre itself by default. Takes an array of 3 finite numbers. @defaultValue [0, 0,
   *  0] */
  captureOffset: vectorSetting('captureOffset', [0, 0, 0]),
})
