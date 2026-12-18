// The decals' programs asked while a decal's graph waits for the material graph's compiler
// (`askDecalPrograms`): the store is walked once a revision — the plain decals' programs asked at
// once —, then not again before the compiler arrived, each entry asking the compiler alone; once it
// arrived the walk asks the graph's programs and the revision is asked for good. No fixture holds the
// compiler here: the family is the test's own (`servedFamily`).
import { translationList } from '../../../../math/src/matrix/matrix4.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSceneDecalStore } from '../../../../sdk-core/src/scene/decal/store.ts'
import { heldCompiles, pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { askDecalPrograms } from './decalFrame.ts'
import { decalRuntime } from './decalRuntime.fixture.ts'
import { constantGraph } from '../../materials/graph/tinted.fixture.ts'

test('a decal graph waiting for the compiler: the store walked once, not again before it arrived, then its programs asked', async () => {
  const served = servedFamily('materialGraph', () => import('../../materials/graph/graphCode.ts'))
  try {
    const store = createSceneDecalStore()
    store.add({ id: 'plain', matrix: translationList(1), color: [1, 0, 0] })
    store.add({
      id: 'graphed',
      matrix: translationList(2),
      graph: constantGraph('deferredDecal', 'baseColor'),
    })
    // Each walk of the store counted.
    const values = Object.getOwnPropertyDescriptor(store, 'values')!.get!.bind(store)
    let walks = 0
    Object.defineProperty(store, 'values', {
      get: () => {
        walks++
        return values()
      },
    })
    const { device, rt } = decalRuntime(store)
    askDecalPrograms(rt, device)
    assert.equal(walks, 1)
    assert.ok(heldCompiles(device).length > 0, 'the plain decal’s programs asked at once')
    await pipelinesSettled(device)
    askDecalPrograms(rt, device)
    askDecalPrograms(rt, device)
    assert.equal(walks, 1, 'no walk while the compiler is on its way')
    assert.equal(heldCompiles(device).length, 0, 'nothing more asked meanwhile')
    assert.equal(served.asked(), 1, 'the compiler asked')
    served.open()
    await served.demand.settled()
    askDecalPrograms(rt, device)
    assert.equal(walks, 2, 'walked again once it arrived')
    assert.ok(heldCompiles(device).length > 0, 'the graph’s programs asked')
    askDecalPrograms(rt, device)
    assert.equal(walks, 2, 'the revision asked for good')
  } finally {
    served.restore()
  }
})
