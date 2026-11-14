// `world.awaitPages` refused by a page that cannot arrive names the page and the model whose page
// it is: the model whose folder holds it, the deepest one when folders nest.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { MeasuredWorld } from '../explorer.ts'
import type { LoadedModel } from './models/loadedModel.ts'
import { awaitViewPages } from './session.ts'

const HERO = 'http://project/Models/Hero/native/full/manifest.json'
const PROPS = 'http://project/Models/manifest.json'
const PAGE = 'http://project/Models/Hero/native/full/pages/0003.bin'

/** A model read from `manifestUrl`, its files against its folder. */
const model = (manifestUrl: string) =>
  ({
    record: { manifestUrl, base: manifestUrl.slice(0, manifestUrl.lastIndexOf('/') + 1) },
  }) as LoadedModel

/** A page read past its tries, as the streamer refuses it (`failures.ts`). */
const givenUp = (key: string) =>
  new EngineError('PAGE_STREAM_FAILED', `PAGE_STREAM_FAILED: ${key} after 4 attempts: HTTP 416`, {
    key,
    attempts: 4,
  })

/** The world's wait over a session whose pages fail with `error`, the world holding `models`. */
const waitFailing = (error: unknown, models: LoadedModel[]) => {
  const session = { awaitPages: () => Promise.reject(error) } as unknown as MeasuredWorld
  const runtime = {
    drawable: async () => {},
    handing: () => false,
    untilEnded: (_: unknown, waited: Promise<unknown>) => waited.then(() => {}),
    models,
  }
  return awaitViewPages(runtime, () => session)
}

test('a page that cannot arrive refuses the wait by its name and its model', async () => {
  const failed = givenUp(PAGE)
  const refused = await waitFailing(failed, [model(PROPS), model(HERO)]).catch((error) => error)
  assert.equal(refused.code, 'PAGE_STREAM_FAILED')
  assert.deepEqual(refused.details, { key: PAGE, attempts: 4, model: HERO }, 'the deepest folder')
  assert.equal(refused.message, `${HERO}: ${failed.message}`)
  assert.equal(refused.cause, failed)
})

test('a page of no model the world holds, or another failure, refuses the wait as it came', async () => {
  const stray = givenUp('http://elsewhere/pages/0001.bin')
  assert.equal(await waitFailing(stray, [model(HERO)]).catch((error) => error), stray)
  const lost = new Error('WEBGPU_LOST')
  assert.equal(await waitFailing(lost, [model(HERO)]).catch((error) => error), lost)
})
