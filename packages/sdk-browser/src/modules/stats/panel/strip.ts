import type { StatsStripImage } from '../../../../../sdk-core/src/modules/stats/report.ts'
import { FRAME_VERDICTS } from '../../../diagnostic/why/names.ts'
import { make, makeKeys } from './dom.ts'
import type { PanelWords } from './panelWords.ts'
import { SPARK } from './spark.ts'
import {
  CAUSED_COLOUR,
  FORCED_COLOUR,
  HATCH,
  NONE_COLOURS,
  NONE_SWATCH,
  VERDICT_COLOURS,
} from './style.ts'

/** The columns of one slot: the span between two points of the sparkline. */
const SLOT = 16
/** The strip's canvas, in pixels: one slot between each two points of the sparkline, its marks
 *  three rows tall. */
const STRIP_WIDTH = (SPARK - 1) * SLOT,
  STRIP_HEIGHT = 12
const MARK = 3
/** The images one slot keeps at most, the newest: a quarter of a second at 240 Hz. */
const SLOT_IMAGES = 64

/** The colour of a run of `images`' cells by `colour`, one rectangle a run of neighbours of one
 *  colour (`null` paints none), from column `x`, `cell` columns an image, `top` and `tall` its
 *  rows. */
function paintRuns(
  pen: CanvasRenderingContext2D,
  images: readonly StatsStripImage[],
  colour: (image: StatsStripImage) => string | null,
  [x, cell]: readonly [number, number],
  top: number,
  tall: number,
) {
  for (let from = 0, k = 1; k <= images.length; k++) {
    const shade = colour(images[from])
    if (k < images.length && colour(images[k]) === shade) continue
    if (shade) {
      pen.fillStyle = shade
      pen.fillRect(x + from * cell, top, (k - from) * cell, tall)
    }
    from = k
  }
}

/** A slot no new image reached (`strip.none`), from column `x`: its ground, then its hatch. */
function paintNone(pen: CanvasRenderingContext2D, x: number) {
  const [ground, stripe] = NONE_COLOURS
  pen.save()
  pen.fillStyle = ground
  pen.fillRect(x, 0, SLOT, STRIP_HEIGHT)
  pen.beginPath()
  pen.rect(x, 0, SLOT, STRIP_HEIGHT)
  pen.clip()
  pen.strokeStyle = stripe
  pen.beginPath()
  for (let k = 0; k < SLOT + STRIP_HEIGHT; k += HATCH) {
    pen.moveTo(x + k, 0)
    pen.lineTo(x + k - STRIP_HEIGHT, STRIP_HEIGHT)
  }
  pen.stroke()
  pen.restore()
}

const verdictOf = ({ verdict }: StatsStripImage) => VERDICT_COLOURS[verdict] ?? '#ffffff'
const forcedOf = ({ because }: StatsStripImage) => (because === 'forced' ? FORCED_COLOUR : null)
const causedOf = ({ causes }: StatsStripImage) => (causes.length ? CAUSED_COLOUR : null)

/** The images of `strip` (the main view's last, oldest first) after `last`, the image the read
 *  before ended on; all of them when `last` is gone (the window started again since that read, so
 *  each is newer) or there was none, the newest `SLOT_IMAGES` at most. */
function imagesAfter(strip: readonly StatsStripImage[], last: StatsStripImage | null) {
  const at = last ? strip.lastIndexOf(last) : -1
  return strip.slice(Math.max(at + 1, strip.length - SLOT_IMAGES))
}

/**
 * The strip of the main view's images on `canvas`, on the sparkline's time axis: one slot for
 * each of its points (`SPARK`), pushed with it, holding the images drawn or held since the point
 * before; the slot of a point spans the canvas from the point before to it, so an image's cell
 * stands under the point of its quarter second. Each cell takes its verdict's colour, a top mark
 * when the still pose's measurement forced it, a foot mark when it names a cause. A slot whose read
 * brought no new image is hatched (`paintNone`); one no read filled (`null`: before the panel read
 * the instrument, or while it does not) stays empty, and so does the slot of the first read after
 * one: its images may span the slots before, so it only marks where the next starts. Returns `push`
 * (a report's strip, `null` none), `draw` (on `canvas`, or on another of the same pixels: the
 * details window's long strip draws the same images), and `imageAt` the image under a pointer.
 */
export function imageStrip(canvas: HTMLCanvasElement) {
  Object.assign(canvas, { width: STRIP_WIDTH, height: STRIP_HEIGHT })
  const slots: (readonly StatsStripImage[] | null)[] = Array.from({ length: SPARK }, () => null)
  let head = 0,
    read = false,
    last: StatsStripImage | null = null
  // The slot at `i` of the strip, the oldest at 0, as the sparkline's points.
  const slotAt = (i: number) => slots[(head + i) % SPARK]
  return {
    push(strip: readonly StatsStripImage[] | null) {
      slots[head] = strip && read ? imagesAfter(strip, last) : null
      read = strip !== null
      last = strip?.at(-1) ?? null
      head = (head + 1) % SPARK
    },
    draw(on: HTMLCanvasElement = canvas) {
      if (on.width !== STRIP_WIDTH) Object.assign(on, { width: STRIP_WIDTH, height: STRIP_HEIGHT })
      const pen = on.getContext('2d')
      if (!pen) return
      pen.clearRect(0, 0, STRIP_WIDTH, STRIP_HEIGHT)
      for (let i = 1; i < SPARK; i++) {
        const images = slotAt(i)
        if (!images) continue
        if (!images.length) {
          paintNone(pen, (i - 1) * SLOT)
          continue
        }
        const at = [(i - 1) * SLOT, SLOT / images.length] as const
        paintRuns(pen, images, verdictOf, at, 0, STRIP_HEIGHT)
        paintRuns(pen, images, forcedOf, at, 0, MARK)
        paintRuns(pen, images, causedOf, at, STRIP_HEIGHT - MARK, MARK)
      }
    },
    /** The image whose cell is under `x`, a pointer's offset across the strip shown `width`
     *  wide; `null` where none is. */
    imageAt(x: number, width: number): StatsStripImage | null {
      if (!(width > 0) || !(x > 0)) return null
      const point = Math.min((x / width) * (SPARK - 1), SPARK - 1)
      const i = Math.max(1, Math.ceil(point))
      const images = slotAt(i) ?? []
      const k = Math.floor((point - (i - 1)) * images.length)
      return images[Math.min(k, images.length - 1)] ?? null
    },
  }
}

export type ImageStrip = ReturnType<typeof imageStrip>

/** A strip's canvas of `className` and its legend: its name first, then each verdict's colour, the
 *  hatch of a slot no new image reached (`strip.none`) and the marks', each key's hint its title.
 *  The panel's strip and the details window's long one are both made here. */
export function makeStrip({ word, labelOf }: PanelWords, className: string) {
  const strip = make('canvas', className)
  strip.title = word('why.strip', 'hint')
  const key = (colour: string, id: string) => [colour, labelOf(id), word(id, 'hint')] as const
  const keys = makeKeys(
    [
      ...FRAME_VERDICTS.map((verdict) => key(VERDICT_COLOURS[verdict], `verdict.${verdict}`)),
      key(NONE_SWATCH, 'strip.none'),
      key(FORCED_COLOUR, 'why.forced'),
      key(CAUSED_COLOUR, 'why.caused'),
    ],
    't3s-keys',
  )
  const name = make('b', '', labelOf('why.strip'))
  name.title = strip.title
  keys.insertBefore(name, keys.children[0] ?? null)
  return { strip, keys }
}

/**
 * The pointer over a strip's `canvas`: the image under it (`strip.imageAt`) named in the canvas's
 * hint, its own hint again once it leaves, and handed to `point` (`null` once it leaves); nothing
 * done while it stays on one image.
 */
export function bindStripPointer(
  canvas: HTMLCanvasElement,
  strip: ImageStrip,
  { labelOf }: PanelWords,
  point: (image: StatsStripImage | null) => void,
) {
  const hint = canvas.title
  let pointed: StatsStripImage | null = null
  const at = (image: StatsStripImage | null) => {
    if (image === pointed) return
    pointed = image
    canvas.title = image
      ? [labelOf(`verdict.${image.verdict}`), image.because, image.causes.join(', ')]
          .filter(Boolean)
          .join(' · ')
      : hint
    point(image)
  }
  canvas.addEventListener('pointermove', (event) => {
    const { offsetX } = event as PointerEvent
    at(strip.imageAt(offsetX, canvas.clientWidth))
  })
  canvas.addEventListener('pointerleave', () => at(null))
}
