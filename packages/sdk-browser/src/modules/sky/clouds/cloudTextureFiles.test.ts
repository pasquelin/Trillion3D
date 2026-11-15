// The cloud tables (`cloudPattern.bin`, `cloudNoise.bin`) are the sky module's alone
// (`scripts/build/module-files.ts`): read only by the clouds part's material, made on the first
// image the part is followed (`followSkyModule`), so a world whose sky module is off, or on with
// its clouds part off, never asks for them; the part on asks for both.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { applySkyToRuntime, followSkyModule } from '../../../frame/render/encodeCloudsSky.ts'
import { runtime, SCENE, word } from '../../../frame/render/skyFollow.fixture.ts'

/** The textures made of the two table files: each is made by the one caller of its file's reader,
 *  right after the read (`createNoiseVolume`, `createLayoutPattern`). The fake device's kit hands
 *  the readers the repository's bytes beforehand (`cloudTextureFiles.fixture.ts`: Node follows no
 *  file URL), so no request is seen here: a table asked is its texture made. */
const TABLES = ['Trillion3D cloud layout pattern', 'Trillion3D cloud noise volume']

const turns = async (count: number) => {
  for (let turn = 0; turn < count; turn++) await new Promise((wake) => setImmediate(wake))
}

test('a world whose sky module is off, or whose clouds part is off, never asks for the cloud tables; the part on asks for both', async () => {
  installGpuGlobals()
  const fake = fakeDevice()
  const { device } = fake
  const tables = () =>
    fake.textures.flatMap(({ label }) => (label && TABLES.includes(label) ? [label] : [])).sort()
  const rt = runtime({})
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
