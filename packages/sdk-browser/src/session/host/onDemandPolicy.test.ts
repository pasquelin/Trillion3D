// A failed import of the engine's code under the page's security policy: a script-src refusal ends
// it at once by name, and an origin whose probes the policy refuses is never waited on for good.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { onDemand } from './onDemand.ts'
import { link } from '../../geometry/cluster/connectivity.ts'
import { outcome, platform, server, violation } from '../../geometry/cluster/checked.fixture.ts'
import { forgetPolicy } from '../../geometry/cluster/policyRefusals.ts'
import { fetchFailed } from './onDemand.fixture.ts'
import { RETRY_AFTER_CAP_MS } from '../../geometry/cluster/retryCap.ts'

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

/** A CDN whose every probe the page's policy refuses (`connect-src 'self'`), its violation fired a
 *  task later, and whose network is down while `up.now` says so. */
function unprobed(t: TestContext) {
  forgetPolicy()
  const { fire, state, back } = platform(t)
  const { run, fetched } = server(t, ['network'])
  const up = { now: false }
  fetched.mock.mockImplementation(async (asked: string, init: RequestInit = {}) => {
    if (init.cache === 'no-store') setTimeout(() => fire(violation(String(asked))), 0)
    throw new TypeError('Failed to fetch')
  })
  return { run, up, state, back }
}

test('a chunk whose probes the page’s policy refuses is its own probe: sent again at each step of its gate, never faster, it lands once the network is back within its steps', async (t) => {
  const url = 'https://unprobed.example/dist/trillion3d-hairCode-X.js'
  const { run, up } = unprobed(t)
  let imports = 0
  const code = onDemand(
    'hair strands',
    async () => {
      imports++
      if (!up.now) throw fetchFailed(url)
      return { name: 'hair strands' }
    },
    () => {},
  )
  const loaded = outcome(code.load())
  await run(8_000)
  assert.equal(loaded.done, false, 'waited on, never refused: the network may be down')
  assert.equal(link.waits(), 'unprobed.example')
  assert.ok(imports >= 2 && imports <= 5, `sent again at each step of its gate (${imports})`)
  up.now = true
  await run(10_000, () => loaded.done)
  assert.deepEqual(loaded.value, { name: 'hair strands' })
})

test('a chunk absent where the page’s policy lets no probe tell ends once its gate’s steps are spent: FAMILY_LOAD_FAILED naming the directive to widen', async (t) => {
  const url = 'https://unprobed-absent.example/dist/trillion3d-volumesCode-X.js'
  const { run } = unprobed(t)
  let imports = 0
  const code = onDemand(
    'density volumes',
    () => (imports++, Promise.reject(fetchFailed(url))),
    () => {},
  )
  const loaded = outcome(code.load())
  await run(60_000, () => loaded.done)
  const error = loaded.error as EngineError
  assert.equal(error?.code, 'FAMILY_LOAD_FAILED')
  assert.match(
    error.message,
    /density volumes family did not load: .*no probe .* tell a network outage from a missing file.*connect-src/,
  )
  assert.equal(error.details.directive, 'connect-src')
  assert.ok(imports <= 8, `ended within its gate's steps (${imports})`)
  await run(10_000)
  assert.equal(link.waits(), undefined, 'its gate, waited on by none, let go at its wait’s end')
})

test('offline, a chunk whose probes the page’s policy refuses waits for the platform: never sent in a loop', async (t) => {
  const url = 'https://unprobed-offline.example/dist/trillion3d-fogCode-X.js'
  const { run, up, state, back } = unprobed(t)
  state.online = false
  let imports = 0
  const code = onDemand(
    'fog',
    async () => {
      imports++
      if (!up.now) throw fetchFailed(url)
      return { name: 'fog' }
    },
    () => {},
  )
  const loaded = outcome(code.load())
  await run(30_000)
  assert.deepEqual([loaded.done, imports], [false, 1], 'one import, then the wait')
  up.now = true
  back()
  await run(1_000, () => loaded.done)
  assert.deepEqual(loaded.value, { name: 'fog' })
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

test('a family refused by a dependency’s policy violation stays refused so at its next round, though the browser keeps the failure and fires nothing again', async (t) => {
  forgetPolicy()
  const url = new URL('../../geometry/cluster/trillion3d-skyCode-X.js', import.meta.url).href
  const shared = new URL('../../geometry/cluster/trillion3d-shared-X.js', import.meta.url).href
  const { fire } = platform(t)
  const { run, clock } = server(t, [200])
  let imports = 0
  const code = onDemand(
    'sky',
    async () => {
      if (++imports === 1) fire(violation(shared, 'enforce', 'script-src-elem'))
      throw fetchFailed(url)
    },
    () => {},
  )
  const first = outcome(code.load())
  await run(1_000, () => first.done)
  assert.equal((first.error as EngineError).code, 'RESOURCE_BLOCKED_BY_POLICY')
  clock.now += RETRY_AFTER_CAP_MS
  const second = outcome(code.load())
  await run(RETRY_AFTER_CAP_MS + 1_000, () => second.done)
  assert.equal(
    (second.error as EngineError).code,
    'RESOURCE_BLOCKED_BY_POLICY',
    'kept for the family',
  )
  assert.equal(imports, 2)
})
