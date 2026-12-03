// A world whose meshes are cut in the page worker (`./workerCut.fixture.ts`), on a session handed
// its engine's factory (`MeasuredWorldOptions.engine`, a bench page's), in a process whose main
// thread never loaded the SDK module: no renderer family loads, and the session still builds its
// engine once the module has arrived (`../prepare.ts`), as `workerCutWorld.test.ts` proves of its
// own factory (#1580).
import test from 'node:test'
import assert from 'node:assert/strict'
import { webgpuPagesEngine } from '../../measurement/measurement.ts'
import { families } from '../host/families.ts'
import { cutInWorker } from './workerCut.fixture.ts'

test('a world cut in the page worker on a session handed its factory opens and grows, its main thread never having loaded the module', async (t) => {
  await cutInWorker(t, { engine: webgpuPagesEngine })
  assert.equal(families.webgpu.arrived, false, 'the handed factory: no renderer family')
})
