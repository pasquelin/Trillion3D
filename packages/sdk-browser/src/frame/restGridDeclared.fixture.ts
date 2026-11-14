// WHAT THE SETTINGS' PUBLIC MEANINGS DECLARE OF A STILL VIEW'S IMAGES — read from the sentence a page
// reads of each setting (`settingRuleProperties`: the meanings of `sdk-core/src/llm/`), never from
// what a play drew. A setting whose meaning says the image animates while it is on — the film
// grain, whose pattern changes from image to image — has its own rule, RA (`judgeAnimated`): while
// on, every view is drawn at every tick, past K for the term the engine declares of it alone
// (`EVERY_IMAGE_TERMS`). A setting whose meaning bounds what its image takes to settle once it is
// written — the light shapes' fade, the path tracer's samples, the classic shadows' compile — raises
// K by that bound. Any other write rests within K (R2), and a view drawn at every tick past it is
// noted undeclared. Each declaration quotes the words of the meanings it stands on: a quote a
// meaning no longer holds is a red row (`declaredRow`), the table to be read again.
import { settingRuleProperties } from '../../../sdk-core/src/llm/settingProperties.ts'
import type { EveryImageTerm } from '../diagnostic/why/names.ts'
import { TICK_RATE } from './restGrid.fixture.ts'
import type { GridRow } from './restGridRows.fixture.ts'

/** What a session's context holds of a setting, by field: as it stands, or as a write leaves it. */
export type Held = (field: string) => unknown
/** Words a setting's meaning holds: the setting, then the words. */
type Quote = readonly [field: string, words: string]

/** A term that draws every image while the settings `on` reads have it on (RA). */
interface Animated {
  term: EveryImageTerm
  on(held: Held): boolean
  says: readonly Quote[]
}

/** A write whose meaning bounds the images its image takes to settle, read from what the context
 *  holds once it is written. */
interface Settling {
  images(held: Held): number
  says: readonly Quote[]
}

const num = (held: Held, field: string) => Number(held(field))
/** The images a compile takes on the grid's device: its pipelines resolve as they are asked, landed
 *  at the next tick (`gridDevice`). */
const COMPILE_IMAGES = 1
/** Seconds of the real clock in ticks (`TICK_RATE`), a negative one read as 0 as the meanings say. */
const ticksOf = (seconds: number) => Math.ceil(Math.max(seconds, 0) * TICK_RATE)

/** The settings whose meanings say the image animates while they are on. */
const ANIMATED: readonly Animated[] = [
  {
    // The grain: drawn while its strength is above 0, the tonemapper at 4 or more and a share not 0;
    // its pattern changes from image to image, repeating after a number of images.
    term: 'finishAnimated',
    on: (held) =>
      num(held, 'filmGrainIntensity') > 0 &&
      num(held, 'tonemapperQuality') >= 4 &&
      ['Shadows', 'Midtones', 'Highlights'].some((zone) => num(held, `filmGrainIntensity${zone}`)),
    says: [
      [
        'filmGrainSequenceLength',
        "The number of images after which the film grain's pattern repeats",
      ],
      ['filmGrainIntensity', '0 by default: none'],
      ['filmGrainIntensity', 'It is read as 0 when tonemapperQuality is under 4'],
      ['filmGrainIntensityHighlights', 'All three shares at 0 draw no grain'],
    ],
  },
]

/** The writes whose meanings bound their settle, by `family.field`. */
const SETTLING: Readonly<Record<string, Settling>> = {
  // Switched on, the shapes fade in over their duration after a delay of at most the longest one;
  // switched off, they fade out over their duration, never delayed: seconds of the real clock.
  'lightShape.visualizeLightShape': {
    images: (held) =>
      ticksOf(num(held, 'visualizeLightShapeFadeDuration')) +
      (held('visualizeLightShape') ? ticksOf(num(held, 'visualizeLightShapeMaxDelay')) : 0),
    says: [
      ['visualizeLightShape', 'Switching it fades the shapes in or out'],
      ['visualizeLightShapeFadeDuration', 'Seconds the shapes take to fade in or out'],
      ['visualizeLightShapeMaxDelay', 'Seconds of the longest delay of a fade in'],
      ['visualizeLightShapeMaxDelay', 'the fade out is never delayed'],
    ],
  },
  // Switched off, the classic maps' programs compile in two steps, the second asked once the first
  // ran: the shadows' settle starts that many compiles later than another write's. Switched on, the
  // virtual maps' programs are those the world opened with.
  'shadows.shadowVirtualEnable': {
    images: (held) => (held('shadowVirtualEnable') ? 0 : 2 * COMPILE_IMAGES),
    says: [
      ['shadowVirtualEnable', 'switched off, its programs compile off the image in two steps'],
      ['shadowVirtualEnable', 'each asked once the one before ran'],
      ['shadowVirtualEnable', 'the shadows settle once both have compiled'],
    ],
  },
  // On, the samples of each image added to those before until the count, then the image that
  // finds it reached, the progress bar gone; off, nothing.
  'pathTracing.pathTracing': {
    images: (held) =>
      held('pathTracing') ? Math.max(num(held, 'pathTracingSamplesPerPixel'), 1) + 1 : 0,
    says: [
      ['pathTracing', 'keeps adding the samples of each image to those of the one before'],
      ['pathTracing', 'until pathTracingSamplesPerPixel is reached'],
      [
        'pathTracingSamplesPerPixel',
        'samples each pixel gathers before the image stops accumulating',
      ],
      ['pathTracingProgressDisplay', 'it goes away when the count is reached'],
    ],
  },
}

/** What the meanings declare of a write of `family`.`field` that leaves the context `held`: the
 *  term that then animates the image, if any (RA), and the images past K its settle is bounded by. */
export function declaredOf(family: string, field: string, held: Held) {
  return {
    animated: ANIMATED.find((entry) => entry.on(held))?.term,
    settle: SETTLING[`${family}.${field}`]?.images(held) ?? 0,
  }
}

/** The meaning a page reads of each setting, by field. */
const MEANINGS = settingRuleProperties() as Readonly<
  Record<string, { description?: string } | undefined>
>

/** The row that holds the table to the meanings: each quote of a declaration found in its
 *  setting's meaning, red with those that are not. */
export function declaredRow(): GridRow {
  const quotes = [...ANIMATED, ...Object.values(SETTLING)].flatMap(({ says }) => says)
  const unsaid = quotes.filter(([field, words]) => !MEANINGS[field]?.description?.includes(words))
  return {
    ...{ id: 'the declared images stand on the meanings', rule: 'RA, K', listed: false },
    expected: `each of the ${quotes.length} quotes of the declarations held by its setting's meaning`,
    observed: unsaid.length
      ? `not said: ${unsaid.map(([field, words]) => `${field} "${words}"`).join('; ')}`
      : `${quotes.length} held`,
    red: unsaid.length > 0,
  }
}
