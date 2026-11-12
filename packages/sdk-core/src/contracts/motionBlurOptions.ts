import {
  atLeast,
  choiceSetting,
  flagSetting,
  integerSetting,
  numberSetting,
  resolveSettings,
  rulesOf,
  type SettingOptions,
  type SettingValues,
} from './settingRules.ts'

/**
 * The motion blur of a view: what a camera sees of a shutter that stays open while the picture
 * moves. Each pixel gathers its colour along the motion it had since the last image, the length
 * of the streak following `amount`, the speed of the image against `targetFps` and the ceiling
 * `max`; a still image, whose motion is zero, is left as it is. Every world starts with it in its
 * effect chain (`world.effects`), ahead of the bloom; removing it, an `amount` of 0 or a quality
 * of `off` turns it off.
 *
 * The pass reads the motion measured for each render texel (the temporal pass's, or, with it off,
 * the same analysis run alone). Each texel's motion, taken from the nearest surface of its
 * neighbourhood, is scaled to pixels and capped at `max`; the largest and the smallest motion of
 * each tile of 16 × 16 texels is kept, then spread to the tiles the largest one crosses; each tile
 * of 16 × 16 pixels is gathered along the motion of its tile, at half the resolution where the
 * motion is long enough (`motionBlurHalfResGather`), by a number of samples the quality names.
 * Where the surfaces of the streak move differently, the samples are weighed by their depth and
 * their own motion, so a still foreground is not smeared over the moving background behind it nor
 * the reverse.
 *
 * Two layers, as the reference has them. The pass holds what a post-process volume holds: the
 * strength, the longest streak, the frame rate it is relative to, whether the camera blurs
 * (`MotionBlurOptions`). The way it is drawn is the view's: the quality, the half-resolution
 * gather and input, the two passes, the drawn spread — run-time settings, as `./settingRules.ts`
 * says, of the world's registry (`MOTION_BLUR_RULES`), a quality preset writing the first two.
 */

/** The quality levels, `off` first, then coarsest to finest: each names how many samples a pixel
 *  gathers at most (`MOTION_BLUR_SAMPLES`). */
const MOTION_BLUR_LEVELS = ['off', 'low', 'medium', 'high', 'veryHigh'] as const
/** A quality level of the motion blur. */
type MotionBlurLevel = (typeof MOTION_BLUR_LEVELS)[number]
/** A level that draws. */
type MotionBlurRunningLevel = Exclude<MotionBlurLevel, 'off'>

/** Samples a pixel gathers at most, by level: the reference's own, 4, 8, 12 and 16. */
export const MOTION_BLUR_SAMPLES: Readonly<Record<MotionBlurRunningLevel, number>> = {
  low: 4,
  medium: 8,
  high: 12,
  veryHigh: 16,
}

/**
 * The settings of how the motion blur is drawn, by field, each with the reference's default:
 * - `motionBlurQuality` (`'veryHigh'`): the level, `'off'`, `'low'`, `'medium'`, `'high'` or
 *   `'veryHigh'` — 16 samples a pixel at most; the grain shows at the coarser levels, `low`
 *   taking 4; `'off'` draws no blur;
 * - `motionBlurHalfResGather` (off): whether a tile whose streak is longer, in pixels, than the
 *   samples a pixel takes is gathered at half the resolution of the image — the value the
 *   reference runs at by default; every tile is gathered at the full resolution;
 * - `motionBlurHalfResInput` (on): whether the samples of a streak that lie 3 pixels or more apart
 *   read the half-resolution image of the temporal pass's, the mean of the 2 × 2 pixels of its texel
 *   (the level the spacing names, `spacing / 2 − 1`, taken to the nearest), which lets the few
 *   samples cover the whole streak without gaps; an image the temporal pass did not resolve has no
 *   half-resolution image, its samples read the full one;
 * - `motionBlurSeparable` (off): whether the blur runs twice, the second pass smoothing the grain
 *   of the first and reading the full-size image alone;
 * - `motionBlurScatter` (off): whether the largest motion of each tile is always spread over the
 *   tiles it crosses by drawing it, rather than by reading the neighbours — which a streak of more
 *   than three tiles of 16 pixels (a `max` over 5 on a 1920-pixel image, or a wider image) needs
 *   anyway;
 * - `motionBlurDirections` (1), 1 or 2: the motions a tile keeps and a pixel gathers along. With
 *   2, a tile keeps a second largest motion, one more than 5 degrees from the first, and a pixel
 *   of a tile where two motions cross gathers along both, the two weighed by depth and by how
 *   well each sample's motion follows the one it is gathered along, and the gaps either leaves
 *   filled from the other; a tile with one motion is blurred as with 1. Costs one more image of
 *   ranges per tile image, a list of tiles and the passes that read them;
 * - `motionBlurScale` (1), from 0 to 50: the scale of the pass's `amount`, whatever it is;
 * - `motionBlurAmountOverride`, `motionBlurMaxOverride` (−1) and `motionBlurTargetFpsOverride` (−1,
 *   or up to 120): a value from 0 up replaces the pass's `amount` (the scale then does not apply),
 *   `max` or `targetFps`, a way to set them for the whole view, as a quality level of the page does;
 *   −1 leaves the pass's.
 */
export const MOTION_BLUR_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The quality of the motion blur, which fixes how many samples a pixel gathers along its
     *  streak: off draws none, low 4, medium 8, high 12, veryHigh 16 (veryHigh the default). Takes
     *  one of 'off', 'low', 'medium', 'high', 'veryHigh', true or false. @defaultValue
     *  'veryHigh' */
    motionBlurQuality: choiceSetting('motionBlurQuality', 'veryHigh', MOTION_BLUR_LEVELS),
    /** Whether a tile whose streak is longer, in pixels, than the samples a pixel takes is gathered
     *  at half the resolution of the image; false by default. @defaultValue false */
    motionBlurHalfResGather: flagSetting('motionBlurHalfResGather', false),
    /** Whether the samples of a streak that lie 3 pixels or more apart read the half-resolution
     *  image of the temporal pass's, so that the few samples cover the whole streak without gaps;
     *  an image the temporal pass did not resolve has none, and its samples read the full one.
     *  @defaultValue true */
    motionBlurHalfResInput: flagSetting('motionBlurHalfResInput', true),
    /** Whether the blur runs twice, the second pass smoothing the first one's grain and reading the
     *  full-size image alone; costs one more pass. @defaultValue false */
    motionBlurSeparable: flagSetting('motionBlurSeparable', false),
    /** Whether the largest motion of each tile is always spread over the tiles it crosses by
     *  drawing it, rather than by reading the neighbours; a streak of more than three tiles of 16
     *  pixels needs it anyway. @defaultValue false */
    motionBlurScatter: flagSetting('motionBlurScatter', false),
    /** How many motions a tile keeps and a pixel gathers along, 1 or 2 (1 by default): with 2, a
     *  pixel of a tile where two different motions cross is gathered along both and the gaps of
     *  either are filled from the other; a tile with one motion is blurred as with 1. Takes a whole
     *  number from 1 to 2. @defaultValue 1 */
    motionBlurDirections: integerSetting('motionBlurDirections', 1, [1, 2]),
    /** The scale of the motion blur's strength (the pass's amount), from 0 to 50; 1 by default,
     *  which leaves it as it is. Takes a number from 0 to 50. @defaultValue 1 */
    motionBlurScale: numberSetting('motionBlurScale', 1, [0, 50]),
    /** A strength, from 0 up, that replaces the pass's amount for the whole view, the scale then
     *  not applying; -1 by default, which leaves the pass's. Takes a number of at least -1.
     *  @defaultValue -1 */
    motionBlurAmountOverride: numberSetting('motionBlurAmountOverride', -1, atLeast(-1)),
    /** A longest streak, in percent of the image's width, from 0 up, that replaces the pass's max
     *  for the whole view; -1 by default, which leaves the pass's. Takes a number of at least -1.
     *  @defaultValue -1 */
    motionBlurMaxOverride: numberSetting('motionBlurMaxOverride', -1, atLeast(-1)),
    /** A frame rate, a whole number from 0 to 120 (0 follows the rate the page runs at), that
     *  replaces the pass's targetFps for the whole view; -1 by default, which leaves the pass's.
     *  Takes a whole number from -1 to 120. @defaultValue -1 */
    motionBlurTargetFpsOverride: integerSetting('motionBlurTargetFpsOverride', -1, [-1, 120]),
  }))()
/** The field of one setting of how the motion blur is drawn. */
export type MotionBlurField = keyof typeof MOTION_BLUR_RULES
/** The settings of how the motion blur is drawn as a host writes them, by their fields: each its
 *  value, or nothing for its default. */
export type MotionBlurSettings = SettingOptions<typeof MOTION_BLUR_RULES>
/** The settings of how the motion blur is drawn as the engine reads them: every field set. */
export type MotionBlurValues = SettingValues<typeof MOTION_BLUR_RULES>

/** What each quality level below the top writes of the quality and the half-resolution gather,
 *  the reference's own scalability levels: no blur at `smooth`, the high level at `balanced` and
 *  `fine`, the half-resolution gather on at the first two; `max` writes nothing, the very high
 *  level and the full-resolution gather (`runtime/qualityLevels.ts`), which `cinematic` writes
 *  too, the reference's last row. */
export const MOTION_BLUR_PRESET_LEVELS = {
  smooth: { motionBlurQuality: 'off', motionBlurHalfResGather: true },
  balanced: { motionBlurQuality: 'high', motionBlurHalfResGather: true },
  fine: { motionBlurQuality: 'high', motionBlurHalfResGather: false },
  cinematic: { motionBlurQuality: 'veryHigh', motionBlurHalfResGather: false },
} as const

/**
 * The settings of the pass (`effect.motionBlur`), by field, each with the reference's default but
 * `amount`:
 * - `amount` (0.05, where the reference opens the shutter half the frame, 0.5: a walking camera keeps its detail), from 0 to 1: the
 *   strength of the blur — the streak is this share of the motion of one `targetFps` frame; linear:
 *   1 doubles the streak, 0 removes it, and is off;
 * - `max` (5), from 0 to 100: the longest streak, in percent of the image's width, which keeps a
 *   fast turn legible; 0 is off. A streak of more than three 16-pixel tiles of a 1920-pixel image
 *   (a `max` over 5, or a wider image) is spread by drawing its tile's motion over the tiles it
 *   crosses (`motionBlurScatter`);
 * - `targetFps` (30), a whole number from 0 to 120: the frame rate the streak is relative to — the
 *   blur is the one a shutter of that frame's length gives, whatever the rate the page runs at,
 *   a higher target shortening it; the default is the blur of a frame of 1/30 s, which a page at
 *   60 frames a second sees as the shutter of a frame twice as long as its own; 0 makes it follow
 *   the rate the page runs at;
 * - `cameraMotion` (true): whether the motion of the camera blurs the image as an object's does;
 *   off, only what moves in the scene does. Every object's own motion is measured, whatever its size
 *   on the screen.
 */
export const MOTION_BLUR_PASS_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The strength of the blur, from 0 to 1; 0 is off. Takes a number from 0 to 1. @defaultValue
     *  0.05 */
    amount: numberSetting('amount', 0.05, [0, 1]),
    /** The longest streak, in percent of the image's width, from 0 to 100; 0 is off. Takes a number
     *  from 0 to 100. @defaultValue 5 */
    max: numberSetting('max', 5, [0, 100]),
    /** The frame rate the streak is relative to, a whole number from 0 to 120; 0 follows the page's
     *  own rate. Takes a whole number from 0 to 120. @defaultValue 30 */
    targetFps: integerSetting('targetFps', 30, [0, 120]),
    /** Whether the motion of the camera blurs the image. @defaultValue true */
    cameraMotion: flagSetting('cameraMotion', true),
  }))()

/** What a page may pass to `effect.motionBlur`: each setting of the pass (`MOTION_BLUR_PASS_RULES`)
 *  or none for its default. */
export type MotionBlurOptions = SettingOptions<typeof MOTION_BLUR_PASS_RULES>

/** The motion blur as the engine reads it: every field set. */
export type ResolvedMotionBlur = Readonly<SettingValues<typeof MOTION_BLUR_PASS_RULES>>

/** The amount and the longest streak under which the blur draws nothing, the reference's: a pass
 *  of either is idle. */
export const MOTION_BLUR_LEAST = 0.001

/** The strength of the blur the view draws: the pass's `amount` scaled by `motionBlurScale`, or the
 *  override where it is not negative (`motionBlurAmountOverride`). */
export const effectiveAmount = (
  blur: Pick<ResolvedMotionBlur, 'amount'>,
  values: MotionBlurValues,
) =>
  values.motionBlurAmountOverride >= 0
    ? values.motionBlurAmountOverride
    : blur.amount * values.motionBlurScale

/** The longest streak of the blur the view draws, in percent of the width: the pass's `max`, or the
 *  override where it is not negative (`motionBlurMaxOverride`). */
export const effectiveMax = (blur: Pick<ResolvedMotionBlur, 'max'>, values: MotionBlurValues) =>
  values.motionBlurMaxOverride >= 0 ? values.motionBlurMaxOverride : blur.max

/** The frame rate the streak of the blur the view draws is relative to: the pass's `targetFps`, or
 *  the override where it is not negative (`motionBlurTargetFpsOverride`). */
export const effectiveTargetFps = (
  blur: Pick<ResolvedMotionBlur, 'targetFps'>,
  values: MotionBlurValues,
) => (values.motionBlurTargetFpsOverride >= 0 ? values.motionBlurTargetFpsOverride : blur.targetFps)

/** Whether the view draws no blur of the pass `blur`: its strength or its longest streak, as the view
 *  sets them (`effectiveAmount`, `effectiveMax`), is not above the least (`MOTION_BLUR_LEAST`). */
export const motionBlurIdle = (
  blur: Pick<ResolvedMotionBlur, 'amount' | 'max'>,
  values: MotionBlurValues,
) =>
  !(effectiveAmount(blur, values) > MOTION_BLUR_LEAST) ||
  !(effectiveMax(blur, values) > MOTION_BLUR_LEAST)

/**
 * The motion blur an option names: every field it leaves out is the default
 * (`MOTION_BLUR_PASS_RULES`). The one reading of the option, whoever takes it — `effect.motionBlur`,
 * the world's own, a setter.
 * @throws TypeError naming the field and the values it takes when one is none of them.
 */
export const resolveMotionBlur = (options: MotionBlurOptions = {}): ResolvedMotionBlur =>
  Object.freeze(resolveSettings(MOTION_BLUR_PASS_RULES, options))
