// The one Chrome launcher refuses a browser to an import: no entry file, a unit test, or anything
// under `node --test` but a Chrome proof — no test opens a browser. Any other explicit script opens
// it, wherever it lives, in Chrome for Testing headless and the system Chrome visible. Playwright's
// launch is replaced here, so a broken guard fails this test instead of opening Chrome.
import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { assertBrowserEntryPoint, launchChrome } from './chrome.ts'
import { CHROME_SUFFIX, listProofFiles } from '../../dawn/proofs.ts'

const at = (path: string) => join(import.meta.dirname, '../../..', path)

test('under node --test, only a Chrome proof may open Chrome', () => {
  const proof = at(listProofFiles(CHROME_SUFFIX)[0])
  assert.doesNotThrow(() => assertBrowserEntryPoint(proof, true), proof)
  for (const entry of [
    '',
    fileURLToPath(import.meta.url),
    at('bench/runner/bench.ts'),
    at('tests/gpu/placement/shear-transform.gpu.ts'),
  ])
    assert.throws(() => assertBrowserEntryPoint(entry, true), /Chrome refused/, entry)
})

test('any explicit script but a unit test may open Chrome, wherever it lives', () => {
  const runs = [at('bench/runner/bench.ts'), at('scripts/release/prove-installed-package.ts')]
  for (const run of [...runs, process.execPath])
    assert.doesNotThrow(() => assertBrowserEntryPoint(run, false), run)
  for (const entry of ['', at('scripts/check-changed.test.ts'), at('absent-script.ts')])
    assert.throws(() => assertBrowserEntryPoint(entry, false), /Chrome refused/, entry)
})

test('launchChrome from a unit test is refused before Playwright is reached', async () => {
  const launch = mock.method(chromium, 'launch', async () => {
    throw new Error('Playwright reached')
  })
  try {
    await assert.rejects(launchChrome({ headless: true }), /Chrome refused/)
    assert.equal(launch.mock.callCount(), 0)
  } finally {
    launch.mock.restore()
  }
})

/** What a harness in a scratch folder prints: `launch` stands for Playwright's, `call` is its
 *  call of `launchChrome`. Playwright's browsers live in the scratch folder: Chrome for Testing is
 *  an empty file where Playwright looks for it when `testing` says it is installed. */
function scratchHarness(launch: string, call: string, testing = true) {
  const logs = at('.worktrees/logs')
  mkdirSync(logs, { recursive: true })
  const scratch = mkdtempSync(join(logs, 'chrome-harness-'))
  const harness = join(scratch, 'harness.mts')
  const install =
    `const at = chromium.executablePath();\n` +
    `mkdirSync(dirname(at), { recursive: true });\n` +
    `writeFileSync(at, '');\n`
  writeFileSync(
    harness,
    `import { mkdirSync, writeFileSync } from 'node:fs';\n` +
      `import { dirname } from 'node:path';\n` +
      `import { chromium } from '${import.meta.resolve('playwright')}';\n` +
      `import { launchChrome } from '${import.meta.resolve('./chrome.ts')}';\n` +
      (testing ? install : '') +
      `chromium.launch = ${launch};\n` +
      `console.log(await ${call}.catch((error) => error.message));\n`,
  )
  try {
    const { NODE_TEST_CONTEXT: _runner, ...env } = process.env
    const browsers = join(scratch, 'browsers')
    return execFileSync(process.execPath, [harness], {
      env: { ...env, PLAYWRIGHT_BROWSERS_PATH: browsers },
      encoding: 'utf8',
    })
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

const CHANNEL_AND_PATH =
  'async (options) => JSON.stringify([options.channel, options.executablePath ?? null])'

test('a harness run from a scratch folder reaches Playwright, stubbed: nothing starts', () => {
  assert.equal(scratchHarness("async () => 'stubbed'", 'launchChrome()'), 'stubbed\n')
})

// The system Chrome launched headless ends on a SIGTERM from outside the run about 31 s in, on
// some machines (#1635): a headless launch opens Chrome for Testing, a visible one the system
// Chrome. Playwright's headless shell loses every WebGPU device right after the first frame, so
// a harness asking for it, or for another browser path, never gets it.
test('a headless launch opens Chrome for Testing, a visible one the system Chrome', () => {
  const given = "channel: 'chromium-headless-shell', executablePath: '/shell'"
  for (const [options, channel] of [
    ['', 'chromium'],
    [`{ headless: true, ${given} }`, 'chromium'],
    [`{ headless: false, ${given} }`, 'chrome'],
  ])
    assert.equal(
      scratchHarness(CHANNEL_AND_PATH, `launchChrome(${options})`),
      `["${channel}",null]\n`,
      options,
    )
})

test('a headless launch without Chrome for Testing is refused by name, with its install', () => {
  const printed = scratchHarness(CHANNEL_AND_PATH, 'launchChrome({ headless: true })', false)
  assert.match(
    printed,
    /^Chrome refused: Chrome for Testing\b.*pnpm exec playwright install chromium/,
  )
  const visible = scratchHarness(CHANNEL_AND_PATH, 'launchChrome({ headless: false })', false)
  assert.equal(visible, '["chrome",null]\n')
})
