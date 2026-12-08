// A family whose import fails again at an address of its chunk's own, its origin answering, is
// refused with what can be told and no more: a module of the family is absent from the server, or
// the browser keeps its failed fetch until the page reloads (`details.maybeKept`). Nothing more is
// asked of the server to tell them apart. Failing again with no address of its own, its chunk is at
// fault.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { onDemand } from './onDemand.ts'
import { outcome, server } from '../../geometry/cluster/checked.fixture.ts'
import { fetchFailed } from './onDemand.fixture.ts'

const CHUNK = 'https://kept.example/dist/trillion3d-effectCode-X.js'

/** The refusal of the effects family, every import failing, its chunk `at` the CDN bundle's where
 *  `bundled`; and the requests sent past the imports. */
async function refused(t: Parameters<typeof server>[0], bundled: boolean) {
  const { run, fetched } = server(t, [200])
  const code = onDemand(
    'effects',
    (address?: string) => Promise.reject(fetchFailed(address ?? CHUNK)),
    () => {},
  )
  if (bundled) code.at(CHUNK)
  const loaded = outcome(code.load())
  await run(2_000, () => loaded.done)
  return { error: loaded.error as EngineError, requests: fetched.mock.callCount() }
}

test('failing again at an address of its own, a module is absent or kept failed till a reload: said so, nothing more asked', async (t) => {
  const { error, requests } = await refused(t, true)
  assert.match(
    error.message,
    /the effects family did not load: a module of this family failed to load: it is absent from the server, or the browser keeps its failed fetch until the page reloads/,
  )
  assert.deepEqual([error.details.maybeKept, error.details.keptDependency], [true, undefined])
  assert.equal(error.details.chunk, CHUNK)
  assert.doesNotMatch(`${error.message} ${String(error.details.cause)}`, /#t3d-/)
  assert.ok(requests <= 4, `the judgements' probes alone: ${requests}`)
})

test('failing again with no address of its own, its chunk is at fault', async (t) => {
  const { run } = server(t, [200])
  const code = onDemand(
    'effects',
    () => Promise.reject(new TypeError('Importing a module script failed.')),
    () => {},
  )
  const loaded = outcome(code.load())
  await run(2_000, () => loaded.done)
  const error = loaded.error as EngineError
  assert.doesNotMatch(error.message, /absent from the server, or the browser keeps/)
  assert.equal(error.details.maybeKept, undefined)
})
