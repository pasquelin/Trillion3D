// A recapture asked while the captures' code has not arrived (`explorer.recaptureCubeCaptures`, #1739) is never waited for past the point where
// none will be made: the session closed, the last capture removed, the code's load refused. Apart from the tests that load the code,
// which stays lent for the life of their process.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { engineWorld } from '../../session/world/engineWorld.fixture.ts'
import { running } from '../../session/world/restyle.fixture.ts'
import { refusedFamily, servedFamily } from '../../frame/slots/passSlot.fixture.ts'

/** A running world whose session holds a capture, asked again, its family `served` as the test says; `kept` whether the promise was,
 *  `drawn` some of its frames led. */
async function asked(t: TestContext, served: ReturnType<typeof servedFamily>) {
  t.after(served.restore)
  const world = engineWorld(t)
  const floor = object.mesh(geometry.box(4, 0.1, 4), material.meshStandard())
  world.scene.add(floor)
  await running(world, () => world.draws(floor))
  const explorer = world.runtime.explorer!
  explorer.addCubeCapture({ id: 'hall', influenceRadius: 5 })
  let kept = false
  void explorer.recaptureCubeCaptures().then(() => (kept = true))
  const drawn = async (until = () => false) => {
    for (let frame = 0; frame < 20 && !until(); frame++) {
      world.runtime.render()
      await pause(4)
    }
  }
  return { explorer, kept: () => kept, drawn }
}

/** The captures' family on its way, never arrived. */
const onItsWay = () => servedFamily('cubeCaptures', () => new Promise(() => {}))

test('the session closed before the captures’ code arrived ends the wait', async (t) => {
  const { explorer, kept, drawn } = await asked(t, onItsWay())
  await drawn()
  assert.equal(kept(), false, 'the code on its way: waited for')
  explorer.dispose()
  await pause(0)
  assert.equal(kept(), true)
})

test('the last capture removed before the code arrived ends the wait', async (t) => {
  const { explorer, kept, drawn } = await asked(t, onItsWay())
  await drawn()
  assert.equal(kept(), false, 'the code on its way: waited for')
  explorer.removeCubeCapture('hall')
  await drawn(kept)
  assert.equal(kept(), true)
})

test('the code’s load refused ends the wait', async (t) => {
  const { kept, drawn } = await asked(t, refusedFamily('cubeCaptures'))
  for (let round = 0; round < 40 && !kept(); round++) await drawn(kept)
  assert.equal(kept(), true)
})
