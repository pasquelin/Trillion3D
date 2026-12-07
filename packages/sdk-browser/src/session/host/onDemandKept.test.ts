// A family whose import fails again at an address of its chunk's own, its origin answering: the
// chunk served as JavaScript and each chunk of the bundle it imports answering, a module it imports
// is one the browser keeps failed until the page reloads (`details.keptDependency`); a chunk it
// imports absent or of another type is named, absent or broken; a chunk that imports none — a copy
// of a shipped file — is at fault itself.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { onDemand } from './onDemand.ts'
import { outcome, server } from '../../geometry/cluster/checked.fixture.ts'
import { fetchFailed } from './onDemand.fixture.ts'

const CHUNK = 'https://kept.example/dist/trillion3d-effectCode-X.js'
const SHARED = 'https://kept.example/dist/trillion3d-chunk-AB.js'
const JS = { 'content-type': 'text/javascript' }

/** A server where the chunk is `head` (its text, its type) and the chunk it imports answers
 *  `shared`; anything else answers. */
function bundle(head: { text: string; type?: string }, shared: number) {
  return (url: string) => {
    const path = url.split('?')[0]
    if (path === CHUNK)
      return new Response(head.text, {
        headers: { 'content-type': head.type ?? JS['content-type'] },
      })
    if (path === SHARED)
      return new Response(shared < 400 ? 'x' : null, { status: shared, headers: JS })
    return new Response(null)
  }
}

/** The refusal of the effects family, its chunk `at` the CDN bundle's, every import failing. */
async function refused(t: Parameters<typeof server>[0], answer: ReturnType<typeof bundle>) {
  const { run } = server(t, [answer])
  const code = onDemand(
    'effects',
    (address?: string) => Promise.reject(fetchFailed(address ?? CHUNK)),
    () => {},
  )
  code.at(CHUNK)
  const loaded = outcome(code.load())
  await run(2_000, () => loaded.done)
  return loaded.error as EngineError
}

const IMPORTS = 'import{a}from"./trillion3d-chunk-AB.js";export const e=a;'

test('a chunk served, each chunk it imports answering, is a dependency the page keeps failed', async (t) => {
  const error = await refused(t, bundle({ text: IMPORTS }, 200))
  assert.match(
    error.message,
    /the effects family did not load: its chunk .* is served, but a module it imports keeps .* until the page reloads/,
  )
  assert.equal(error.details.keptDependency, true)
  assert.doesNotMatch(String(error.details.cause), /#t3d-/)
})

test('a chunk it imports absent is named, absent or broken: no reload brings it', async (t) => {
  const error = await refused(t, bundle({ text: IMPORTS }, 404))
  assert.match(
    error.message,
    /its module https:\/\/kept\.example\/dist\/trillion3d-chunk-AB\.js is absent or broken/,
  )
  assert.equal(error.details.keptDependency, undefined)
})

test('a chunk served as another type than JavaScript is at fault itself', async (t) => {
  const error = await refused(t, bundle({ text: IMPORTS, type: 'text/html' }, 200))
  assert.doesNotMatch(error.message, /keeps|absent or broken/)
  assert.equal(error.details.keptDependency, undefined)
})

test('a chunk that imports none — a copy — is never a kept dependency', async (t) => {
  const error = await refused(t, bundle({ text: 'export default "AAAA"' }, 200))
  assert.doesNotMatch(error.message, /keeps/)
  assert.equal(error.details.keptDependency, undefined)
})
