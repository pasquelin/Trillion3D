// One path played in the loaded page (`driver.ts`): the page's settings put back as it loaded and a
// `set` path's given (`settings.ts`), the panel's windows cleared, the page's control pressed or the view turned, the path read for its length, the window
// holding its end awaited; then its numbers (`numbers.ts`), the panel's JSON as its button saves it,
// the quality the world drew at as the path began and ended (`quality.ts`), the settings it played
// with, and its pictures when asked (the panel's own series, sent to the play's server and unpacked beside the report).
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from 'playwright'
import { pathNumbers, type KeptWindow } from './numbers.ts'
import type { KeptWhy } from './loading.ts'
import { TURN_SECONDS, type PathStep, type PicturesAsked } from './options.ts'
import { controlLabel, EDGE_PX, turnStrokes } from './pageFacts.ts'
import * as inPage from './pageSide.ts'
import { qualitySaid } from './quality.ts'
import { giveSettings, playedWith, settingsNow, settingsToGive, type Setting } from './settings.ts'

/** How long the window holding a path's end may take to land, and how often it is looked for:
 *  the panel reads its windows once a second, an image waits for its GPU samples. */
const LANDING_MS = 4000
const LANDING_POLL_MS = 100
/** A path read while the view moves: looked at every panel tick; refused when the view has not
 *  moved this long after the press, or still moves past the longest path read. */
const MOVING_POLL_MS = 250
const MOVING_START_MS = 5000
const MOVING_MOST_MS = 300_000
/** How long a path's settings, once given, are let take hold before it is read: a new regime
 *  compiles its programs and moves the automatic resolution for a few seconds. */
const SETTLED_MS = 4000

/** What a path needs of the play: the page and its words, the drag of a full turn in canvas
 *  heights, where its files go, the page's settings as it loaded (`settingsNow`, read once a load),
 *  and its wait, which throws once the play is stopped. */
export interface PathContext {
  page: Page
  id: string
  words: unknown
  turnHeights: number | null
  files: string
  uploads: string
  start: readonly Setting[]
  wait(ms: number): Promise<void>
}

/** Where a path was played: its pass (`null`, a pass of pictures), the view shown (`null`: the
 *  page's own), and the pictures asked. */
interface PathAt {
  pass: number | null
  view: string | null
  pictures: PicturesAsked | null
}

/** A turn of the view in `TURN_SECONDS`: a drag of `heights` canvas heights leftwards from the
 *  right edge, in strokes that stay on the canvas (`turnStrokes`), each move on its time. */
async function turn({ page, wait }: PathContext, heights: number) {
  const box = await page.evaluate(inPage.viewBox, EDGE_PX)
  if (!box || box.pressY === null)
    throw new Error('SITE_PLAY_TURN: no point of the canvas takes a press at its right edge')
  const y = box.pressY
  const strokes = turnStrokes(heights * box.height, box)
  const total = strokes.reduce((sum, { moves }) => sum + moves, 0)
  const began = performance.now()
  let done = 0
  await page.evaluate(inPage.refusePointerLock, true)
  try {
    for (const { from, to, moves } of strokes) {
      await page.mouse.move(from, y)
      await page.mouse.down()
      for (let move = 1; move <= moves; move++) {
        done += 1
        await wait(began + (done * TURN_SECONDS * 1000) / total - performance.now())
        await page.mouse.move(from + ((to - from) * move) / moves, y)
      }
      await page.mouse.up()
    }
  } finally {
    await page.evaluate(inPage.refusePointerLock, false)
  }
}

/** Reads a path while the view moves (`lastMoved`): from its press (`began`) to a window of the
 *  main view whose images none moved, after one that did; the world's time of its last moved image.
 */
async function whileMoving({ page, wait }: PathContext, began: number, name: string) {
  let last: number | null = null
  for (;;) {
    await wait(MOVING_POLL_MS)
    const moved = await page.evaluate(inPage.lastMoved)
    if (moved !== null && moved >= 0) last = moved
    else if (moved !== null && last !== null) return last
    const since = performance.now() - began
    if (last === null && since > MOVING_START_MS)
      throw new Error(`SITE_PLAY_PATH: ${name}: the view did not move: give the path seconds`)
    if (since > MOVING_MOST_MS)
      throw new Error(`SITE_PLAY_PATH: ${name}: the view still moves past ${MOVING_MOST_MS} ms`)
  }
}

/** Waits for the window holding the path's end; whether it landed within `LANDING_MS`. */
async function landing({ page, wait }: PathContext) {
  for (let waited = 0; waited < LANDING_MS; waited += LANDING_POLL_MS) {
    if (await page.evaluate(inPage.pathLanded)) return true
    await wait(LANDING_POLL_MS)
  }
  return false
}

/**
 * Puts the page's settings at what `step` plays with (`playedWith`): their values as the page
 * loaded, a `set` path's own over them by their labels in the page's words; those the page does not
 * hold given (`giveSettings`, which refuses a value its field does not hold) and the regime let
 * take hold — its programs compiled, its resolution settled — before it is read. What the path
 * plays with, read back.
 */
export async function settleSettings(context: PathContext, step: PathStep) {
  const { page, wait } = context
  const own =
    step.kind === 'set'
      ? step.settings.map(([key, value]) => ({
          label: controlLabel(context.words, context.id, key),
          value,
        }))
      : []
  const wanted = playedWith(context.start, own)
  const changed = settingsToGive(await page.evaluate(settingsNow), wanted)
  if (changed.length) {
    const unset = await page.evaluate(giveSettings, changed)
    if (unset) throw new Error(`SITE_PLAY_PATH: ${step.name}: ${unset}`)
    await wait(SETTLED_MS)
  }
  return page.evaluate(settingsNow)
}

/** The file name of what a path at `at` writes: `pass<k>-<path>`, `pictures-<view>-<path>`. */
const stemOf = (step: PathStep, at: PathAt) =>
  at.pass === null ? `pictures-${at.view}-${step.name}` : `pass${at.pass}-${step.name}`

/** The pictures of a path, once taken and sent as `<stem>.zip`: unpacked into `<stem>/` (the PNGs
 *  and their `index.json`), the zip removed. */
async function unpack(context: PathContext, stem: string) {
  const taken = await context.page.evaluate(inPage.picturesTaken)
  if (!taken) return null
  const zip = join(context.uploads, `${stem}.zip`)
  const folder = join(context.uploads, stem)
  mkdirSync(folder, { recursive: true })
  execFileSync('unzip', ['-q', '-o', zip, '-d', folder])
  rmSync(zip)
  return { folder, count: taken.count, cut: taken.cut }
}

/**
 * Plays `step` at `at` in the loaded page: the page's settings put back as it loaded, a `set`'s own
 * over them, let take hold where any changed (`settleSettings`), the panel's windows cleared (its reset),
 * the control of a `press` pressed by its label in the page's words, a `turn`'s drag in its first
 * second, the pictures' series started with it when asked; read for the step's seconds, or while
 * the view moves; then its numbers over the images drawn from its start to its end, the seconds
 * read, the panel's report written as `<stem>.json`, the quality the report said as the path began
 * and as it ended (`PassQuality`: passes are compared only at one level), whether the window of its
 * end landed (if not, its last images are missing), and the settings it played with (`played`).
 */
export async function playPath(context: PathContext, step: PathStep, at: PathAt) {
  const { page, wait } = context
  const stem = stemOf(step, at)
  const label = step.kind === 'press' ? controlLabel(context.words, context.id, step.name) : null
  const series = at.pictures && {
    everyMs: at.pictures.everyMs,
    forMs: at.pictures.forMs,
    definition: at.pictures.definition,
    name: `${stem}.zip`,
  }
  // Given before the path's clock starts: no path plays with what an earlier one gave.
  const played = await settleSettings(context, step)
  // Read before the path's clock starts: a pass whose levels change while it plays is refused.
  const begin = qualitySaid(await page.evaluate(inPage.qualityNow))
  const began = performance.now()
  const refused = await page.evaluate(inPage.beginPath, { label, series })
  if (refused) throw new Error(`SITE_PLAY_PATH: ${step.name}: ${refused}`)
  if (step.kind === 'turn') await turn(context, context.turnHeights!)
  if (step.seconds === null) {
    await page.evaluate(inPage.endPath, await whileMoving(context, began, step.name))
  } else {
    await wait(began + step.seconds * 1000 - performance.now())
    await page.evaluate(inPage.endPath, null)
  }
  const landed = await landing(context)
  const pictures = series && (await unpack(context, stem))
  const read = await page.evaluate(inPage.pathRead)
  const report = join(context.files, `${stem}.json`)
  const text = await page.evaluate(inPage.reportText)
  writeFileSync(report, text)
  const span = { fromAtMs: read.t0 - read.startMs, toAtMs: read.t1 - read.startMs }
  return {
    ...at,
    pictures,
    path: step.name,
    seconds: (read.t1 - read.t0) / 1000,
    numbers: pathNumbers(
      read.windows as unknown as KeptWindow[],
      span,
      read.whys as unknown as KeptWhy[],
    ),
    report,
    landed,
    quality: { begin, end: qualitySaid(JSON.parse(text)) },
    played,
  }
}

export type PathRead = Awaited<ReturnType<typeof playPath>>
