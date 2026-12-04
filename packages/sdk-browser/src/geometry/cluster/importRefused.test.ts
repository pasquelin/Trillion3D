// An import of the engine's own code the page's security policy refuses (`script-src`,
// `script-src-elem`): its violation kept apart from the reads', for the engine's code alone, and
// taken by the import it can belong to — its own address at any time, else one heard since it was
// sent.
import test from 'node:test'
import assert from 'node:assert/strict'
import { platform, violation } from './checked.fixture.ts'
import {
  importDone,
  importSent,
  forgetPolicy,
  importRefusal,
  listenPolicy,
  refusedByPolicy,
} from './policyRefusals.ts'

/** An address of the engine's own code: its chunks lie beside its modules. */
const chunk = (name: string) => new URL(`./${name}`, import.meta.url).href

test('an import of code the policy refuses is told to the imports, the directive the page wrote named, and refuses no read', async (t) => {
  const { fire } = platform(t)
  forgetPolicy()
  const url = chunk('trillion3d-explorer-X.js')
  const asked = importRefusal(url, importSent())
  fire(
    Object.assign(violation(url, 'enforce', 'script-src-elem'), {
      originalPolicy: "default-src 'self'; script-src https://chunks.example/dist/trillion3d.js",
    }),
  )
  assert.deepEqual(await asked, {
    blocked: url,
    directive: 'script-src-elem',
    written: 'script-src',
  })
  assert.equal(refusedByPolicy(url, new URL(url).origin), undefined, 'no read refused')
  assert.equal((await importRefusal(url, importSent()))?.blocked, url, 'kept for its address')
})

test('only the engine’s own code is kept, and an import whose error names no address takes only a violation heard since it was sent', async (t) => {
  const { fire } = platform(t)
  forgetPolicy()
  listenPolicy()
  const page = 'https://page.example/app/widget.js'
  fire(violation(page, 'enforce', 'script-src-elem'))
  assert.equal(await importRefusal(page, 0), undefined, 'a page’s own script: not the engine’s')
  fire(violation(chunk('trillion3d-fogCode-X.js'), 'enforce', 'script-src-elem'))
  const sent = importSent()
  assert.equal(await importRefusal(undefined, sent), undefined, 'heard before it was sent')
  const unnamed = importRefusal(undefined, sent)
  fire(violation(chunk('trillion3d-waterCode-X.js'), 'enforce', 'script-src-elem'))
  assert.equal((await unnamed)?.blocked, chunk('trillion3d-waterCode-X.js'))
})

test('the source tree’s modules are the engine’s code too, wherever their folder', async (t) => {
  const { fire } = platform(t)
  forgetPolicy()
  listenPolicy()
  const sent = importSent()
  const url = new URL('../../modules/family/familyCode.ts', import.meta.url).href
  const asked = importRefusal(url, sent)
  fire(violation(url, 'enforce', 'script-src-elem'))
  assert.equal((await asked)?.blocked, url)
})

test('an import refused for a chunk it depends on is refused, the violation heard even before it rejected', async (t) => {
  const { fire } = platform(t)
  forgetPolicy()
  listenPolicy()
  const sent = importSent()
  fire(violation(chunk('trillion3d-shared-X.js'), 'enforce', 'script-src-elem'))
  const asked = await importRefusal(chunk('trillion3d-skyCode-X.js'), sent)
  assert.equal(asked?.blocked, chunk('trillion3d-shared-X.js'))
  importDone() // judged: the next import is the one out
  const safari = importSent()
  fire(violation(chunk('trillion3d-shared-Y.js'), 'enforce', 'script-src-elem'))
  assert.equal((await importRefusal(undefined, safari))?.blocked, chunk('trillion3d-shared-Y.js'))
})

test('an import is never refused by another import’s chunk: two families, one refused, the other failing by the network', async (t) => {
  const { fire } = platform(t)
  forgetPolicy()
  listenPolicy()
  const mine = importRefusal(chunk('trillion3d-decalCode-X.js'), importSent()),
    theirs = importRefusal(chunk('trillion3d-markCode-X.js'), importSent())
  const refused = chunk('trillion3d-decalCode-X.js')
  fire(violation(refused, 'enforce', 'script-src-elem'))
  assert.equal((await mine)?.blocked, refused)
  assert.equal(await theirs, undefined, 'its own failure: the network’s')
})

test('a source tree served with a query on its modules (a dev server’s) still knows the packages folder as the engine’s code', async (t) => {
  const { fire } = platform(t)
  const queried = new URL('./policyRefusals.ts?t=1', import.meta.url).href
  const served = (await import(queried)) as typeof import('./policyRefusals.ts')
  const url = new URL('../../modules/family/familyCode.ts', import.meta.url).href
  const asked = served.importRefusal(url, served.importSent())
  fire(violation(url, 'enforce', 'script-src-elem'))
  assert.equal((await asked)?.blocked, url)
})

test('a violation no import named is taken only by the one import out: with two, it is left to the network’s judgement', async (t) => {
  const { fire } = platform(t)
  forgetPolicy()
  listenPolicy()
  const first = importRefusal(undefined, importSent()),
    second = importRefusal(chunk('trillion3d-hairCode-X.js'), importSent())
  fire(violation(chunk('trillion3d-shared-Z.js'), 'enforce', 'script-src-elem'))
  assert.deepEqual([await first, await second], [undefined, undefined], 'whose it is, none can say')
})
