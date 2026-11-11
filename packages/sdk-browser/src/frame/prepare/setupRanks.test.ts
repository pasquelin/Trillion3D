// The catalogue a session opens is tabled by request rank where the setup opens it (`setup.ts`):
// a moved frame closes its cut over the table, and reads no record's bundles (#1569).
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { quadScene } from '../backend/testScenes.fixture.ts'
import { createWebgpuPagesRuntime } from '../backend/runtime.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import { countBundleReads, packedList } from '../../geometry/streaming/hostRanks.fixture.ts'
import { arenaInts } from '../../wasm/arenaInts.ts'

installGpuGlobals()

test('the records of the catalogue a session opens are tabled: a moved frame reads none of their bundles', () => {
  const rt = createWebgpuPagesRuntime({
    textureCaches: createTextureCaches(createPageCache()),
    ...quadScene(),
    gpuDevice: fakeDevice().device,
    maxResidentPages: 2,
    viewport: [64, 64],
  })
  const records = rt.setup.allPages.filter((rec) => rec.requestIndex !== undefined)
  assert.ok(records.length > 0, 'the catalogue ranks its records')
  const reads = countBundleReads(records)
  // A moved frame keeping every packed page.
  const pages = Array.from({ length: rt.layout.packedPages.length }, (_, packed) => packed)
  const cut = packedList({ ints: arenaInts(), count: 0 }, pages)
  const { heldCount } = rt.setup.hostRanks.retain(cut, cut)
  assert.ok(heldCount > 0, 'the frame keeps ranks')
  assert.equal(reads.count, 0)
})
