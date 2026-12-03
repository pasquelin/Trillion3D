// An installer fetches its code, the page install family (`installCode.ts`), itself: a page staged
// before the family arrives is refused, one staged after it is installed. That the CDN core holds
// none of that code is the bundle gate's to prove (`scripts/build/not-in-core.ts`, "the page
// install"). This file imports no module that fetches the family first.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { families } from '../../../session/host/families.ts'
import { lazyInstaller } from './installer.ts'
import { diskPage, dispatched, nextTask } from './installer.fixture.ts'

test('the first installer fetches the page install family: a page staged before it arrives is refused (INSTALL_PASSES_NOT_READY), one staged after is installed', async () => {
  assert.equal(families.pageInstall.arrived, false, 'no module fetched the family')
  const gpu = fakeDevice({ kernel: () => () => {} })
  const pool = gpu.device.createBuffer({ size: 4, usage: GPUBufferUsage.STORAGE })
  const install = lazyInstaller(gpu.device, () => pool)
  const page = {
    bytes: diskPage(),
    offset: 0,
    room: 1 << 12,
    unit: 0,
    named: undefined,
    dependencies: () => [],
  }
  assert.throws(() => install.add(page), /INSTALL_PASSES_NOT_READY/)
  await install.ready()
  assert.equal(families.pageInstall.arrived, true, 'fetched by the installer itself')
  assert.equal(install.ready(), undefined, 'nothing more to wait for')
  await install.prepare()
  install.add(page)
  await nextTask()
  assert.deepEqual(dispatched(gpu), [1], 'the page transcoded by the family’s batch')
  install.dispose()
})
