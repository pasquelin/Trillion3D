// A failed import of the engine's code under the page's security policy: a script-src refusal ends
// it at once by name, and an origin whose probes the policy refuses is never waited on for good.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { onDemand } from './onDemand.ts'
import { link } from '../../geometry/cluster/connectivity.ts'
import { outcome, platform, server, violation } from '../../geometry/cluster/checked.fixture.ts'
import { forgetPolicy } from '../../geometry/cluster/policyRefusals.ts'
import { fetchFailed } from './onDemand.fixture.ts'

test('a chunk the page’s policy refuses ends at once by name, the directive the page wrote to edit', async (t) => {
  forgetPolicy()
  // An address of the engine's own code: its chunks lie beside its modules.
  const url = new URL('../../geometry/cluster/trillion3d-particleCode-X.js', import.meta.url).href
  const { fire } = platform(t)
  const { run, probes } = server(t, [200])
  let imports = 0
  const told: EngineError[] = []
  const code = onDemand(
    'particles',
    async () => {
      imports++
      setTimeout(() => {
        const event = violation(url, 'enforce', 'script-src-elem')
        fire(
          Object.assign(event, {
            originalPolicy: "script-src 'self' https://policed.example/dist/trillion3d.js",
          }),
        )
      }, 0)
      throw fetchFailed(url)
    },
    (error) => told.push(error),
  )
  const loaded = outcome(code.load())
  await run(1_000, () => loaded.done)
  const error = loaded.error as EngineError
  assert.equal(error.code, 'RESOURCE_BLOCKED_BY_POLICY')
  assert.match(
    error.message,
    /particles family's code .* may not be loaded.*allow that origin in script-src,/,
  )
  assert.deepEqual(
    [error.details.family, error.details.url, error.details.directive, error.details.written],
    ['particles', url, 'script-src-elem', 'script-src'],
  )
  assert.deepEqual([imports, probes.length, told], [1, 0, [error]], 'one import, no probe')
})

test('a chunk whose probes the page’s policy refuses is never waited on for good: its origin cannot be probed, so its failure is its own', async (t) => {
  forgetPolicy()
  const url = 'https://unprobed.example/dist/trillion3d-hairCode-X.js'
  const { fire } = platform(t)
  const { run, fetched } = server(t, ['network'])
  fetched.mock.mockImplementation(async (asked: string, init: RequestInit = {}) => {
    // `connect-src 'self'`: every probe of the CDN refused, its violation a task later.
    if (init.cache === 'no-store') setTimeout(() => fire(violation(String(asked))), 0)
    throw new TypeError('Failed to fetch')
  })
  let imports = 0
  const code = onDemand(
    'hair strands',
    () => (imports++, Promise.reject(fetchFailed(url))),
    () => {},
  )
  const loaded = outcome(code.load())
  await run(30_000, () => loaded.done)
  assert.match(String(loaded.error), /FAMILY_LOAD_FAILED: the hair strands family did not load/)
  assert.equal(link.waits(), undefined, 'nothing left waiting')
  assert.equal(imports, 3, 'waited once at its gate, then sent again twice as no probe could tell')
})

test('a policy violation fired before the import rejects is heard: the page is listened to before the first import', async (t) => {
  forgetPolicy()
  const url = new URL('../../geometry/cluster/trillion3d-decalCode-X.js', import.meta.url).href
  const { fire } = platform(t)
  const { run, probes } = server(t, [200])
  const code = onDemand(
    'decals',
    async () => {
      fire(violation(url, 'enforce', 'script-src-elem'))
      throw fetchFailed(url)
    },
    () => {},
  )
  const loaded = outcome(code.load())
  await run(1_000, () => loaded.done)
  assert.equal((loaded.error as EngineError).code, 'RESOURCE_BLOCKED_BY_POLICY')
  assert.equal(probes.length, 0)
})
