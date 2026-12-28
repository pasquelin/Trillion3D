// The refusals of `cache.ts` by value: each names its code, the facts a host acts on in `details`,
// and words for a person that carry the values refused.
import assert from 'node:assert/strict'
import { Session } from 'node:inspector'
import test from 'node:test'
import {
  assertCachePointer,
  assertCacheReady,
  assertCacheRoot,
  assertFormat,
  EngineError,
} from './cache.ts'
import { DAG_ERROR_MODEL } from './base.ts'
import { refuses, root } from './cache.fixture.ts'

test('pointers return their URL only when ready, with compatible optional scope and format', () => {
  const pointer = { status: 'ready', url: 'cache/model/clusters.json' }
  assert.equal(assertCachePointer(pointer, 'full'), pointer.url)
  assert.equal(
    assertCachePointer({ ...pointer, scope: 'full', formatVersion: 11 }, 'full'),
    pointer.url,
  )
  for (const value of [undefined, null, false, 'pointer', 3, Object.assign(() => {}, pointer)])
    refuses(() => assertCachePointer(value, 'full'), 'INVALID_POINTER')
  refuses(() => assertCachePointer(Object.assign([], pointer), 'full'), 'INVALID_POINTER')
  for (const [patch, details] of [
    [{ status: 1 }, { status: 1, url: pointer.url }],
    [{ status: undefined }, { status: null, url: pointer.url }],
    [{ url: 1 }, { status: 'ready', url: 1 }],
    [{ url: '' }, { status: 'ready', url: '' }],
    [{ url: undefined }, { status: 'ready', url: null }],
  ])
    refuses(() => assertCachePointer({ ...pointer, ...patch }, 'full'), 'INVALID_POINTER', details)
  refuses(() => assertCachePointer({ ...pointer, status: 'pending' }, 'full'), 'CACHE_NOT_READY', {
    status: 'pending',
  })
  refuses(
    () => assertCachePointer({ ...pointer, scope: 'slice' }, 'full'),
    'SCOPE_MISMATCH',
    { requestedScope: 'full', pointerScope: 'slice' },
    ['full', 'slice'],
  )
  refuses(
    () => assertCachePointer({ ...pointer, formatVersion: 1 }, 'full'),
    'UNSUPPORTED_FORMAT',
    { formatVersion: 1 },
    ['11', '12', 'received 1'],
  )
})

test('cache roots reject malformed, unfinished, mismatched and unsupported metadata', () => {
  assert.doesNotThrow(() => assertCacheRoot(root, 'full'))
  for (const value of [undefined, null, [], 'root'])
    refuses(() => assertCacheRoot(value, 'full'), 'INVALID_CACHE')
  const unnumbered = { ...root, formatVersion: undefined }
  refuses(() => assertCacheRoot(unnumbered, 'full'), 'UNSUPPORTED_FORMAT', {
    formatVersion: undefined,
  })
  refuses(() => assertCacheRoot({ ...root, status: undefined }, 'full'), 'INVALID_CACHE', {
    status: null,
  })
  refuses(() => assertCacheRoot({ ...root, status: 'pending' }, 'full'), 'INVALID_CACHE', {
    status: 'pending',
  })
  refuses(
    () => assertCacheRoot({ ...root, scope: 'slice' }, 'full'),
    'SCOPE_MISMATCH',
    { requestedScope: 'full', cacheScope: 'slice' },
    ['full', 'slice'],
  )
  for (const format of [0, 1, 8, 9, 10, 15, NaN])
    refuses(() => assertFormat(format), 'UNSUPPORTED_FORMAT', { formatVersion: format })
  for (const format of [11, 12, 13, 14]) assert.doesNotThrow(() => assertFormat(format))
})

test('ready cache counts must be finite numbers and nodes must be safe integers', () => {
  assert.equal(assertCacheReady(root, 'full'), 0)
  assert.equal(assertCacheReady({ ...root, selectedTriangles: 123, selectedNodes: 7 }, 'full'), 123)
  for (const patch of [
    { primitives: {} },
    { selectedNodes: 0.5 },
    { selectedNodes: Number.MAX_SAFE_INTEGER + 1 },
    { selectedNodes: NaN },
    { selectedTriangles: NaN },
    { selectedTriangles: Infinity },
    { selectedTriangles: '0' },
  ])
    refuses(() => assertCacheReady({ ...root, ...patch }, 'full'), 'INVALID_CACHE')
  // A host that checks a head is refused what the engine would refuse: the versions' one rule
  // (`assertCacheVersions`), every cache alike.
  assert.equal(assertCacheReady({ ...root, errorModel: DAG_ERROR_MODEL }, 'full'), 0)
  for (const errorModel of [undefined, 'legacy-v2'])
    refuses(
      () => assertCacheReady({ ...root, clusterStrategy: 'dag-groups', errorModel }, 'full'),
      'STALE_CACHE',
      { errorModel: errorModel ?? null, expected: DAG_ERROR_MODEL },
      [errorModel ?? 'absent', DAG_ERROR_MODEL],
    )
  refuses(
    () => assertCacheReady({ ...root, textures: { url: 't', version: 1 } }, 'full'),
    'STALE_CACHE',
  )
})

// Behaviour: an engine's error says its code where a person reads it: its text, the head of its
// stack, and a browser's console, which writes an error itself from its name and message (#1850).
test("an engine's error shows its code wherever it is printed", () => {
  const error = new EngineError('STALE_CACHE', 'Cache error model absent cannot be used')
  const shown = 'EngineError: Cache error model absent cannot be used (STALE_CACHE)'
  assert.equal(String(error), shown)
  assert.equal(error.stack?.split('\n')[0], shown)
  assert.equal(error.name, 'EngineError', 'a name a program may test, whatever the code')
  // Told again by its code and message — a worker's, another copy's —, or of words that hold it.
  assert.equal(new EngineError(error.code, error.message).message, error.message)
  assert.equal(new EngineError('CANCELLED', 'CANCELLED').message, 'CANCELLED')
  // The inspector's own words for it: those a console and an uncaught error's report are given.
  const inspector = new Session()
  inspector.connect()
  const held = globalThis as { shownError?: EngineError }
  held.shownError = error
  let described: string | undefined
  inspector.post('Runtime.evaluate', { expression: 'globalThis.shownError' }, (_, answer) => {
    described = answer.result.description
  })
  delete held.shownError
  inspector.disconnect()
  assert.equal(described?.split('\n')[0], shown)
})
