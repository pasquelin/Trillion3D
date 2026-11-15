// The cloud tables (`cloudPattern.bin`, `cloudNoise.bin`) are the sky module's alone
// (`scripts/build/module-files.ts`): read only by the clouds part's material, made on the first
// image the part is followed (`followSkyModule`), so a world whose sky module is off, or on with
// its clouds part off, never asks for them; the part on asks for both.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { applySkyToRuntime, followSkyModule } from '../../../frame/render/encodeCloudsSky.ts'
import { runtime, SCENE, word } from '../../../frame/render/skyFollow.fixture.ts'

const TABLES = ['cloudNoise.bin', 'cloudPattern.bin']

/** The cloud tables the page has fetched, by name, sorted: every request answered 404. */
function tablesAsked(t: TestContext) {
  const asked: string[] = []
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    asked.push(input instanceof Request ? input.url : String(input))
    return new Response('', { status: 404 })
  })
  return () =>
    asked
      .map((url) => url.slice(url.lastIndexOf('/') + 1))
      .filter((name) => TABLES.includes(name))
      .sort()
}

const turns = async (count: number) => {
  for (let turn = 0; turn < count; turn++) await new Promise((wake) => setImmediate(wake))
}

test('a world whose sky module is off, or whose clouds part is off, never asks for the cloud tables; the part on asks for both', async (t) => {
  installGpuGlobals()
  const tables = tablesAsked(t)
  const { device } = fakeDevice()
  const rt = runtime({})
  // The material's failure to read the refused tables, told and let go.
  Object.assign(rt, { diag: { diagnosticFailure: () => {} } })
  // The sky module off: the world gives no word, or none again.
  followSkyModule(rt, device)
  applySkyToRuntime(rt, undefined, SCENE)
  followSkyModule(rt, device)
  // On, its sky light but no clouds.
  applySkyToRuntime(rt, word({ skyLight: true, clouds: false }), SCENE)
  followSkyModule(rt, device)
  await turns(4)
  assert.deepEqual(tables(), [], 'nothing asked')
  // The clouds part on: its material made, both tables read, each once.
  applySkyToRuntime(rt, word({ skyLight: true, clouds: true }), SCENE)
  followSkyModule(rt, device)
  for (let turn = 0; turn < 20 && tables().length < TABLES.length; turn++) await turns(1)
  assert.deepEqual(tables(), TABLES)
})
