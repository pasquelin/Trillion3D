// The play of one example page in the system's Chrome (`sitePlay.ts`): ONE visible tab at the
// display asked, the page opened once with `?workbench` (the stats panel's instruments), waited for
// until the panel reads, warmed up; then each pass plays every path in that one load (a reload
// between passes only when asked), then one pass of pictures a view asked. A device lost, a crash,
// the time bound passed or any refusal stops the play at once with what it read: never a reload.
// The tab is parked on the server's blank page before Chrome closes.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Browser, Page } from 'playwright'
import { onFreshPage } from '../harness/chrome.ts'
import { watchCaches } from './cacheWatch.ts'
import { pageAddress, type SitePlayOptions } from './options.ts'
import { keptWhy } from './loading.ts'
import * as inPage from './pageSide.ts'
import { playPath, type PathContext, type PathRead } from './path.ts'
import { BLANK_PATH } from './server.ts'
import { settingsNow } from './settings.ts'

/** How often the page side looks for a new time window of the panel, ms. */
const WINDOW_POLL_MS = 20
/** How long a loaded page may take to show a reading panel, and how often it is asked, ms. */
const READY_MS = 180_000
const READY_POLL_MS = 250
/** A view chosen: written back by the panel's next ticks, its programs compiled meanwhile. */
const VIEW_SETTLE_MS = 2000
/** What the console says when the device is lost (`frame/io/lost.ts`: the code, or the engine's
 *  error line). */
const LOSS = /WEBGPU_LOST|WebGPU device lost/
/** The console lines kept for the report, at most. */
const CONSOLE_KEPT = 100

/** The play stopped (`makeStopper`): its reason is the message. */
class Stopped extends Error {}

/** The play's stop: `stop(reason)`, once; `wait(ms)`, cut short and thrown `Stopped` once stopped;
 *  `check()` throws it at once. */
function makeStopper() {
  const abort = new AbortController()
  let reason: string | null = null
  const check = () => {
    if (reason !== null) throw new Stopped(reason)
  }
  return {
    stop(why: string) {
      reason ??= why
      abort.abort()
    },
    check,
    async wait(ms: number) {
      check()
      if (ms > 0) await sleep(ms, undefined, { signal: abort.signal }).catch(() => {})
      check()
    },
  }
}
type Stopper = ReturnType<typeof makeStopper>

/** What a play gives back: the page's address, Chrome's name and version, each path read in its order, why
 *  it stopped early (`null`: it played to its end), the page's console errors and warnings. */
export interface PlayResult {
  url: string
  chrome: string | null
  reads: PathRead[]
  stopped: string | null
  console: string[]
}

/** Hears the page and its browser before it loads: a device lost, a crash, Chrome gone or a cache
 *  the page cannot read (`watchCaches`) stops the play; errors and warnings are kept
 *  (`CONSOLE_KEPT`). */
function watch(page: Page, browser: Browser, name: string, { stop }: Stopper, result: PlayResult) {
  result.chrome = name
  const keep = (line: string) => {
    if (result.console.length < CONSOLE_KEPT) result.console.push(line)
  }
  const lost = (text: string) => {
    if (LOSS.test(text)) stop(`WEBGPU_LOST: ${text}`)
  }
  page.on('console', (message) => {
    const text = message.text()
    lost(text)
    if (message.type() === 'error' || message.type() === 'warning')
      keep(`${message.type()}: ${text}`)
  })
  page.on('pageerror', (error) => {
    lost(String(error))
    keep(`page error: ${String(error)}`)
  })
  watchCaches(page, stop)
  page.on('crash', () => stop('SITE_PLAY_CRASH: the page crashed'))
  browser.on('disconnected', () => stop('SITE_PLAY_CLOSED: Chrome went away'))
}

/** Waits until the panel reads (`panelNotReady`), `READY_MS` at most: refused then with why. */
async function ready(page: Page, { wait }: Stopper) {
  let why: string | null = null
  for (let waited = 0; waited < READY_MS; waited += READY_POLL_MS) {
    why = await page.evaluate(inPage.panelNotReady)
    if (why === null) return
    await wait(READY_POLL_MS)
  }
  throw new Error(`SITE_PLAY_NOT_READY: after ${READY_MS / 1000} s, ${why}`)
}

/** Refuses, as `panelViews` read the panel, a view list missing, or a `mode` it does not offer
 *  or the engine does not draw here. */
function checkView(panel: Awaited<ReturnType<typeof inPage.panelViews>>, mode: string) {
  if (!panel) throw new Error('SITE_PLAY_VIEW: the stats panel shows no view list')
  const asked = panel.views.find(({ value }) => value === mode)
  const offered = panel.views.map(({ value }) => value).join(', ')
  if (!asked) throw new Error(`SITE_PLAY_VIEW: no view ${mode}; the panel offers ${offered}`)
  if (asked.disabled) throw new Error(`SITE_PLAY_VIEW: ${mode} is not drawn here: ${asked.label}`)
}

/** Refuses, before any pass, a view the panel does not offer or the engine does not draw here:
 *  the list read once, none chosen. */
async function offered(page: Page, modes: readonly string[]) {
  const panel = await page.evaluate(inPage.panelViews, null)
  for (const mode of modes) checkView(panel, mode)
}

/** Shows `mode` through the panel's view list, as a viewer chooses it; refused when the world
 *  keeps another. */
async function showView(page: Page, mode: string, { wait }: Stopper) {
  checkView(await page.evaluate(inPage.panelViews, mode), mode)
  await wait(VIEW_SETTLE_MS)
  const shown = (await page.evaluate(inPage.panelViews, null))?.shown
  if (shown !== mode) throw new Error(`SITE_PLAY_VIEW: the world kept ${shown} for ${mode}`)
}

/** The passes in the loaded page: warm-up, every path of every pass, then the pictures' passes,
 *  each read pushed to `reads` as it ends; the view put back on the page's own image after. */
async function passes(
  page: Page,
  options: SitePlayOptions,
  [context, stopper]: readonly [PathContext, Stopper],
  { load, reads }: { load: () => Promise<void>; reads: PathRead[] },
) {
  await load()
  if (options.pictures) await offered(page, options.pictures.views)
  await stopper.wait(options.warmSeconds * 1000)
  for (let pass = 1; pass <= options.passes; pass++) {
    if (pass > 1 && options.reload) {
      await load()
      await stopper.wait(options.warmSeconds * 1000)
    }
    for (const step of options.paths)
      reads.push(await playPath(context, step, { pass, view: null, pictures: null }))
  }
  for (const view of options.pictures?.views ?? []) {
    await showView(page, view, stopper)
    for (const step of options.paths)
      reads.push(await playPath(context, step, { pass: null, view, pictures: options.pictures }))
  }
  if (options.pictures) await showView(page, 'beauty', stopper)
  stopper.check()
}

/**
 * Plays the page `options` names, served at `origin`, in a fresh system Chrome, visible, one tab
 * at `options.display` (`onFreshPage`): its words (`words`), the drag of a full turn
 * (`turnHeights`), the panel's reports written in `files` (`stopped.json`: the panel's report when
 * the play stopped early), the pictures in `uploads`. Gives back what it read, and why it stopped
 * early; within `options.timeoutSeconds`.
 */
export async function playPage(
  options: SitePlayOptions,
  { origin, ...where }: { origin: string } & Omit<PathContext, 'page' | 'id' | 'start' | 'wait'>,
): Promise<PlayResult> {
  const url = `${origin}/${pageAddress(options)}?workbench&lang=${options.lang}`
  const blank = `${origin}${BLANK_PATH}`
  const result: PlayResult = { url, chrome: null, reads: [], stopped: null, console: [] }
  const stopper = makeStopper()
  const bound = setTimeout(
    () => stopper.stop(`SITE_PLAY_TIMEOUT: past ${options.timeoutSeconds} s`),
    options.timeoutSeconds * 1000,
  )
  const run = async (page: Page) => {
    const context: PathContext = { ...where, page, id: options.page, start: [], wait: stopper.wait }
    const load = async () => {
      await page.goto(url, { waitUntil: 'load' })
      await ready(page, stopper)
      // The window `?workbench` opened is closed as a viewer closes it, and the panel read again.
      const click = (selector: string) => page.evaluate(inPage.clickEverywhere, selector)
      if (!options.details && (await click(inPage.DETAILS_CLOSE))) await ready(page, stopper)
      // The panel, folded on a first visit, is unfolded as a viewer unfolds it to choose a view.
      if (await click(inPage.FOLDED_PANEL_HEAD)) await ready(page, stopper)
      // The page runs a function's text and no name it reads, so the keeping of a why window
      // (`keptWhy`) goes in as text beside it.
      await page.evaluate(`(${inPage.keepWindows})(${WINDOW_POLL_MS}, ${keptWhy})`)
      // The page's settings as it loaded: every path starts from them (`settleSettings`).
      context.start = await page.evaluate(settingsNow)
    }
    try {
      await passes(page, options, [context, stopper], { load, reads: result.reads })
    } catch (error) {
      result.stopped = error instanceof Error ? error.message : String(error)
      // What the panel held when the play stopped, the path under way included: read, never drawn.
      const report = await page.evaluate(inPage.reportText).catch(() => null)
      if (report) writeFileSync(join(where.files, 'stopped.json'), report)
    } finally {
      await page.goto(blank, { waitUntil: 'load', timeout: 10_000 }).catch(() => {})
    }
  }
  try {
    const view = { url: blank, ...options.display }
    await onFreshPage({ headless: false }, view, run, (page, browser, name) =>
      watch(page, browser, name, stopper, result),
    )
  } finally {
    clearTimeout(bound)
  }
  return result
}
