// The cut's tables grown beside the ones it cuts on, put in place at an image's entry (`joinLandedRoots`), draw a view at rest again: drawn on the shorter list of visible clusters, its image kept the holes of what did not fit (#1745).
// Mutant: `resourcesChanged` dropped from `joinLandedRoots`, red: the view held on.
import test from 'node:test'
import assert from 'node:assert/strict'
import { waterSession } from '../../modules/water/waterSession.fixture.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

test('a view at rest is drawn again on the tables its cut grew into', async (t) => {
  const { backend, rt } = waterSession({}, false, undefined, {
      temporalAntialiasing: 'off',
      reflectionsGate: { drawn: false },
      bounceGate: { drawn: false },
    }),
    { run } = rt,
    camera = cameraAt(0.1, 5)
  await backend.prepare()
  /** The images drawn by `count` entries under a still camera. */
  const drawn = async (count: number) => {
    let images = 0
    for (let entry = 0; entry < count; entry++) {
      backend.render(camera)
      if (!run.frameHeld) images++
      await turns(4)
    }
    return images
  }
  await drawn(120) // its reflections' history settles
  assert.equal(await drawn(4), 0, 'at rest')
  let grown = true
  t.mock.method(run.gpuSelection!, 'commitGrownTables', () => {
    const put = grown
    grown = false
    return put
  })
  assert.ok((await drawn(4)) > 0, 'drawn on the tables put in place')
  await drawn(120)
  assert.equal(await drawn(4), 0, 'then at rest again')
  backend.dispose()
})
