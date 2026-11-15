/**
 * A GHOST CHART'S CONTACT SHEET ON ITS PAGE (#1598, the `contactSheet` button): the chosen motion
 * played once from its start at the chosen speed and rate, each image the engine shows taken as it
 * goes on the canvas (`ShownCapture`), and the images that matter — the last eight of the motion, the
 * stop, the ones after it while the page holds the stop, within the sheet's cap — laid as the proofs'
 * sheets are (`sheet.ts`), the live image alone, the mover outlined where it is and round all it
 * swept. In memory and on screen only: an overlay over the view, which a click closes; the picture
 * reaches the disk only through its own Save button, a download. Closing lets every picture go — the
 * overlay and its canvas removed, the canvas emptied, the saved picture's address revoked once its
 * download began —; nothing of it is kept at module level. Without the engine's `shown`, the overlay
 * says so and plays nothing.
 */
import type { ChartBox, ChartMotion, ChartPose, ChartWorld, ShownCapture } from './chart.ts'
import { cover, type Screen } from './screen.ts'
import {
  BEFORE,
  composeSheet,
  cropOf,
  cropped,
  sheetFit,
  type Rect,
  type Sheet,
  type Tile,
} from './sheet.ts'

/** The steps a second the swept screen is sampled at, to crop round it before any image. */
const SAMPLES = 120

/** What the page's player hands the button: its motion as played, its restart, the time its
 *  motion started at (null before its first frame), how long it holds the stop, the camera's
 *  field, the chart's boxes. */
interface SheetAsk {
  motion: ChartMotion
  restart(): void
  started(): number | null
  hold: number
  fov: number
  boxes(pose: ChartPose): readonly ChartBox[]
}

/** An overlay over the page holding `content`, which a click closes (`close`, then `closed`). */
function overlay(content: HTMLElement, closed: () => void) {
  const veil = document.createElement('div')
  veil.style.cssText =
    'position:fixed;inset:0;z-index:2147483647;overflow:auto;background:rgba(0,0,0,0.85);color:#fff;font:14px sans-serif;padding:16px'
  veil.append(content)
  const close = () => (veil.remove(), closed())
  veil.addEventListener('click', close)
  document.body.append(veil)
  return close
}

/** The swept boxes of `ask`'s motion on `screen`: all of them (the crop), the mover's (its line). */
function swept(screen: Screen, { motion, boxes }: SheetAsk) {
  const all = new Uint8Array(screen.width * screen.height),
    mover = new Uint8Array(all.length)
  for (let k = 0; k <= Math.ceil(motion.seconds * SAMPLES); k++) {
    const pose = motion.at(k / SAMPLES)
    const seen = boxes(pose)
    cover(screen, pose, seen, all)
    cover(screen, pose, seen.slice(0, 1), mover)
  }
  return { all, mover }
}

/** An image a play keeps: its time from the motion's start, its crop, top row first. */
interface Taken {
  t: number
  live: Uint8Array
}

/** The tiles of the images a play kept, `before` its stop and from it on (`after`), the mover's
 *  place at each one's time (`Tile.now`) drawn into one mask of the screen, cropped. */
function tilesOf(
  ask: SheetAsk,
  screen: Screen,
  crop: Rect,
  before: readonly Taken[],
  after: readonly Taken[],
) {
  const mask = new Uint8Array(screen.width * screen.height)
  const tile = ({ t, live }: Taken, place: number): Tile => {
    const pose = ask.motion.at(t)
    cover(screen, pose, ask.boxes(pose).slice(0, 1), mask.fill(0))
    const now = cropped(mask, screen.width, crop, 1)
    return { place, marked: false, live, reference: null, now }
  }
  return [
    ...before.map((taken, k) => tile(taken, k - before.length)),
    ...after.map((taken, k) => tile(taken, k)),
  ]
}

/** A canvas painted with `sheet`, which it keeps nothing of. */
function canvasOf({ width, height, rgba }: Sheet) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas
    .getContext('2d')!
    .putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer), width, height), 0, 0)
  return canvas
}

/** `canvas` over the page with its Save button, a download; closing empties it. Its own function,
 *  so that the overlay's listeners hold the canvas alone, nothing of the play nor of the world. */
function showCanvas(canvas: HTMLCanvasElement) {
  const save = document.createElement('button')
  save.textContent = 'Save as PNG'
  save.addEventListener('click', (event) => {
    event.stopPropagation()
    canvas.toBlob((blob) => {
      if (!blob) return
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = 'contact-sheet.png'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href))
    }, 'image/png')
  })
  const box = document.createElement('div')
  box.append(save, document.createElement('br'), canvas)
  overlay(box, () => (canvas.width = canvas.height = 0))
}

/** The `contactSheet` button's work on a page: `world` its engine draws, `shown` its call. */
export async function showContactSheet(
  world: ChartWorld,
  shown: ShownCapture | undefined,
  ask: SheetAsk,
) {
  if (!shown) {
    const words = document.createElement('p')
    words.textContent =
      'This engine does not hand its images as they are shown (capture.shown): no contact sheet. Click to close.'
    overlay(words, () => {})
    return
  }
  ask.restart()
  let screen: Screen | null = null,
    crop: Rect | null = null,
    was: Uint8Array | null = null,
    most = 0
  const before: Taken[] = [],
    after: Taken[] = []
  await shown(world, ({ time, width, height, pixels }) => {
    const start = ask.started()
    if (start === null || time < start) return true
    const t = time - start
    if (!screen) {
      screen = { width, height, fov: ask.fov }
      const sweep = swept(screen, ask)
      crop = cropOf(sweep.all, width, height)
      was = cropped(sweep.mover, width, crop, 1)
      most = sheetFit(crop, 1).most
    }
    // The image's crop alone while the play goes: the mover's mask is drawn for the kept ones
    // after it (`tilesOf`), never a mask of the screen an image.
    const taken = { t, live: cropped(pixels, width, crop!, 4, true) }
    if (t < ask.motion.seconds) {
      before.push(taken)
      if (before.length > BEFORE) before.shift()
      return true
    }
    after.push(taken)
    return t < ask.motion.seconds + ask.hold && before.length + after.length < most
  })
  showCanvas(canvasOf(composeSheet(crop!, tilesOf(ask, screen!, crop!, before, after), 1, was!)))
}
