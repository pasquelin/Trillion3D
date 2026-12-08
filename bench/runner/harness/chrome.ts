// Chrome, launched in a uniform way for the benchmark, the oracles and the Chrome proofs.
//
// A visible launch opens the system Chrome (`channel: 'chrome'`), the browser end users run, on
// the real display. A headless launch opens Playwright's Chrome for Testing (`channel:
// 'chromium'`: the full browser in Chrome's new headless mode, installed by
// `pnpm exec playwright install chromium`): the system Chrome launched headless was seen ending on
// a SIGTERM sent from outside the run about 31 s in, whatever launched it, even on a blank page
// with a fresh profile, while Chrome for Testing ran on (#1635). Playwright locates both on
// Windows, macOS, or Linux: no path is hardcoded here.
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'
import type { Browser, LaunchOptions, Page } from 'playwright'
import { isUnitTest } from '../../../scripts/check/unit-tests.ts'
import { entryPath, underNodeTest } from '../../core/entryPoint.ts'
import { CHROME_SUFFIX, isProof } from '../../dawn/proofs.ts'

/** How every refusal starts, for the tests that count them. */
export const CHROME_REFUSED = 'Chrome refused'

/**
 * Throws when Chrome would start from an import instead of a run: with no entry file (`node -e`,
 * the REPL), from a unit test entry, or under `node --test` from anything but a Chrome proof — no
 * test opens a browser, the GPU proofs run on Dawn, and only the Chrome proofs
 * open Chrome (`bench/dawn/proofs.ts --chrome`). Any other explicit script opens Chrome on purpose, wherever it
 * lives: the bench, a script, a measurer's harness in its scratch folder. `testRun` says whether
 * the process runs under `node --test`; the guard's own tests set it.
 */
export function assertBrowserEntryPoint(entry = process.argv[1], testRun = underNodeTest()) {
  const path = entryPath(entry)
  if (path && !isUnitTest(path) && (!testRun || isProof(path, CHROME_SUFFIX))) return
  throw new Error(
    `${CHROME_REFUSED}: the entry point ${entry || '(none)'} is no explicit run, is a unit test ` +
      'or runs under node --test and is no Chrome proof: no test opens a browser.',
  )
}

/** The Chrome a launch opens (the header says why): its Playwright channel and its name. */
const chromeOf = (headless: boolean) =>
  headless
    ? ({ channel: 'chromium', name: 'Chrome for Testing' } as const)
    : ({ channel: 'chrome', name: 'Chrome' } as const)

/** The Chrome `browser` is, as a record names the Chrome that drew its images: its name and its
 *  version. Chrome for Testing and the system Chrome can share a version number and still draw
 *  differently. `launch` is what opened it, headless by Playwright's default. */
export const chromeName = (browser: Pick<Browser, 'version'>, launch: LaunchOptions = {}) =>
  `${chromeOf(launch.headless ?? true).name} ${browser.version()}`

/** What `chromium.launchServer` takes: `LaunchOptions` and a server's own. */
type LaunchServerOptions = NonNullable<Parameters<typeof chromium.launchServer>[0]>

/**
 * `options` on their Chrome (headless — Playwright's default — or visible, as the header says): a
 * channel or a browser path given is overridden. A headless launch without Chrome for Testing is
 * refused, never moved to the system Chrome.
 */
function onChrome<O extends LaunchOptions | LaunchServerOptions>(options: O): O {
  const headless = options.headless ?? true
  if (headless) {
    const testing = chromium.executablePath()
    if (!existsSync(testing))
      throw new Error(
        `${CHROME_REFUSED}: Chrome for Testing, which every headless launch opens, is not ` +
          `installed at ${testing}: run pnpm exec playwright install chromium.`,
      )
  }
  return { ...options, channel: chromeOf(headless).channel, executablePath: undefined }
}

/**
 * Launches Chrome on `onChrome`'s channel. `options` are those of `chromium.launch` — `headless`,
 * `args`.
 * Playwright's own headless shell, which `chromium.launch` opens without a channel, composites a
 * WebGPU canvas it cannot read: the device is lost right after the first frame, every
 * scene with it. Refused unless a bench, script or Chrome proof run is the entry point
 * (`assertBrowserEntryPoint`).
 */
export async function launchChrome(options: LaunchOptions = {}) {
  assertBrowserEntryPoint()
  return chromium.launch(onChrome(options))
}

/**
 * Launches Chrome as `launchChrome` does, as a browser server: its process at hand — its
 * standard error, its exit code and signal —, for a proof that must say why the browser ended.
 * A page reaches it by `chromium.connect(server.wsEndpoint())`. Refused as `launchChrome` is.
 */
export async function launchChromeServer(options: LaunchServerOptions = {}) {
  assertBrowserEntryPoint()
  return chromium.launchServer(onChrome(options))
}

/**
 * `run` on the one page of a fresh Chrome (`launch`), sized `view` and loaded from `url`; the page
 * and the browser are closed after it. A large scene leaves several hundred MB in Chromium's GPU
 * process that closing the page does not release: a fresh browser per run frees it. `watch` hears
 * the page, its browser and the browser's `chromeName` before the page loads.
 */
export async function onFreshPage<T>(
  launch: LaunchOptions,
  view: { url: string; width: number; height: number; dpr: number },
  run: (page: Page) => Promise<T>,
  watch?: (page: Page, browser: Browser, name: string) => void,
): Promise<T> {
  const browser = await launchChrome(launch)
  try {
    const page = await browser.newPage({
      viewport: { width: view.width, height: view.height },
      deviceScaleFactor: view.dpr,
    })
    watch?.(page, browser, chromeName(browser, launch))
    await page.goto(view.url, { waitUntil: 'load' })
    return await run(page)
  } finally {
    await browser.close()
  }
}
