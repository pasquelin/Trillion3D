// What a played page loads of its caches stops the play in words (`cacheWatch.ts`, #1850): a cache
// file the server refuses or the network keeps failing, or the engine's refusal of a cache it read.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { EngineError } from '../../../packages/sdk-core/src/contracts/cache.ts'
import { watchCaches, type PageLoads } from './cacheWatch.ts'

/** A page heard by `watchCaches`, and the reasons it stopped the play for, in order. */
function heard() {
  const page = new EventEmitter()
  const stops: string[] = []
  watchCaches(page as unknown as PageLoads, (why) => stops.push(why))
  return { page, stops }
}

const NATIVE = 'http://127.0.0.1:4300/assets/examples/district/cache/native'
const CACHE = `${NATIVE}/full`

/** A console line of `type` saying `text`, as Chrome writes it: an engine's error logged by its
 *  stack, whose head says its code. */
const line = (type: string, text: string) => ({ type: () => type, text: () => text })

test('a cache file the server refuses stops the play; any other answer does not', () => {
  const { page, stops } = heard()
  const response = (url: string, status: number) => ({ url: () => url, status: () => status })
  page.emit('response', response(`${CACHE}/manifest.json`, 200))
  page.emit('response', response('http://127.0.0.1:4300/favicon.ico', 404))
  page.emit('response', response(`${CACHE}/manifest.json`, 404))
  assert.deepEqual(stops, [`SITE_PLAY_CACHE: ${CACHE}/manifest.json answered 404`])
})

// Behaviour: the engine asks again what the network failed, and the page goes on: a cut that passes
// stops nothing, however many reads it fails; one that lasts does, the engine's probes counted.
test('a network that goes on failing the cache stops the play; a cut that passes does not', (t) => {
  t.mock.timers.enable({ apis: ['Date'] })
  const { page, stops } = heard()
  const fail = (file: string, errorText = 'net::ERR_CONNECTION_REFUSED') =>
    page.emit('requestfailed', { url: () => `${NATIVE}/${file}`, failure: () => ({ errorText }) })
  for (let cut = 0; cut < 3; cut++) {
    for (let k = 0; k < 20; k++) fail(`objects/${k}.bin`, 'net::ERR_NETWORK_CHANGED')
    t.mock.timers.tick(3_000)
    fail('full/manifest.json')
    page.emit('response', { url: () => `${NATIVE}/full/manifest.json`, status: () => 200 })
    t.mock.timers.tick(60_000)
  }
  for (let k = 0; k < 9; k++) {
    fail('objects/ab.bin', 'net::ERR_ABORTED')
    fail('textures/v13/ab/base-3.bc7')
    t.mock.timers.tick(1_000)
  }
  // Two cuts with no read between them: the page gave up the first's, then asked nothing.
  fail('objects/ab.bin')
  t.mock.timers.tick(60_000)
  fail('objects/ab.bin')
  assert.deepEqual(stops, [])
  t.mock.timers.tick(5_000)
  fail('textures/v13/ab/base-3.bc7?t3d-probe=1')
  assert.deepEqual(stops, [
    `SITE_PLAY_CACHE: ${NATIVE}/textures/v13/ab/base-3.bc7?t3d-probe=1 could not be read: net::ERR_CONNECTION_REFUSED`,
  ])
})

// Behaviour: a server that goes on answering 503 is asked again until the engine's tries are spent:
// its session did not open, or the page's own load failed, over the cache file its error names.
test('a session or a load that a cache file kept shut stops the play', () => {
  const { page, stops } = heard()
  const said = (url: string) =>
    `World session failed EngineError RESOURCE_HTTP_ERROR: ${url}: HTTP 503`
  page.emit('console', line('error', said('http://127.0.0.1:4300/assets/sky.hdr')))
  page.emit('console', line('error', `[trillion3d] offline ${CACHE}/manifest.json`))
  assert.deepEqual(stops, [])
  page.emit('console', line('error', said(`${CACHE}/manifest.json`)))
  assert.deepEqual(stops, [
    `SITE_PLAY_CACHE: the engine refused a cache: ${said(`${CACHE}/manifest.json`)}`,
  ])
  page.emit(
    'pageerror',
    new EngineError('RESOURCE_HTTP_ERROR', `${CACHE}/manifest.json: HTTP 503, type absent`),
  )
  assert.equal(stops.length, 2, 'a load the page awaited, uncaught')
})

test("the engine's refusal of a cache it read, logged, stops the play by its code", () => {
  const { page, stops } = heard()
  const logged = `World session failed ${new EngineError('STALE_CACHE', 'Cache error model').stack}`
  page.emit('console', line('warning', 'STALE_CACHE said as a warning'))
  page.emit('console', line('error', 'World session failed EngineError SESSION_OPEN_FAILED: x'))
  page.emit('console', line('error', logged))
  assert.deepEqual(stops, [
    'SITE_PLAY_CACHE: the engine refused a cache: World session failed EngineError STALE_CACHE: Cache error model',
  ])
})

// Behaviour: the site plays its pinned engine by default, and any commit `--engine` names: one from
// before the code stood in the name prints a version's refusal by its words alone.
test('the refusal of an engine that prints no code stops the play by its words', () => {
  for (const words of [
    'Cache error model absent cannot be used; recompile with dag-group-qem-v4',
    'Cache texture levels are version 12, this runtime reads 13; recompile the cache (…)',
    'Expected cache format 12, 13, received 9',
    'A cluster root without its culling hierarchy: recompile',
  ]) {
    const { page, stops } = heard()
    page.emit('console', line('error', `World session failed EngineError: ${words}\n    at x`))
    assert.deepEqual(stops, [
      `SITE_PLAY_CACHE: the engine refused a cache: World session failed EngineError: ${words}`,
    ])
  }
})

// Behaviour: every file of a cache counts — the clusters' pages under `objects/` as the manifest —
// but those the engine reads past: a texture level its coarse level stands for, a model's lights
// or physics absent, a status it asks again (#1850).
test('a refused cache file stops the play unless the engine reads past it', () => {
  const { page, stops } = heard()
  const response = (url: string, status: number) => ({ url: () => url, status: () => status })
  for (const [url, status] of [
    [`${NATIVE}/textures/v13/ab/base-3.bc7`, 404],
    [`${CACHE}/key/lights.json`, 404],
    [`${CACHE}/key/physics.json`, 403],
    [`${CACHE}/key/light-profile-0123456789abcdef.bin`, 404],
    [`${NATIVE}/objects/ab/cd.bin`, 408],
    [`${NATIVE}/objects/ab/cd.bin`, 429],
    [`${NATIVE}/objects/ab/cd.bin`, 503],
    [`${NATIVE}/objects/ab/cd.bin`, 404],
    [`${CACHE}/key/physics.json`, 500],
    [`${CACHE}/key/physics.json`, 410],
  ] as const)
    page.emit('response', response(url, status))
  assert.deepEqual(stops, [
    `SITE_PLAY_CACHE: ${NATIVE}/objects/ab/cd.bin answered 404`,
    `SITE_PLAY_CACHE: ${CACHE}/key/physics.json answered 410`,
  ])
})

// Behaviour: an engine's refusal a page left uncaught reaches the play as Chrome hands it on, and
// stops it by the code the engine's error shows (#1850).
test("an engine's refusal the page left uncaught stops the play by its code", () => {
  const { page, stops } = heard()
  page.emit('pageerror', new EngineError('UNSUPPORTED_FORMAT', 'Expected cache format 13'))
  page.emit('pageerror', new Error('no code here'))
  assert.deepEqual(stops, [
    'SITE_PLAY_CACHE: the engine refused a cache: EngineError UNSUPPORTED_FORMAT: Expected cache format 13',
  ])
})
