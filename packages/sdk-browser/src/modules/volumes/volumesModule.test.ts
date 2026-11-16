// The heterogeneous volumes are a module, on by default: a world that says nothing draws them as it
// always did. Their code is asked only by a session whose store holds a volume its module draws;
// switched off, a session draws none, asks none of their code, reads none of their file and gives
// back at once all it holds of them — each view's state and the scene's part, their file's read
// with it —, the volumes staying declared in its store; switched on again, they are drawn again as
// they stand, their file read again. A turn of the word is told to the world, which asks its open
// session an image, the session's release first where the module stopped.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { VOLUMES_MODULE } from '../../../../sdk-core/src/modules/volumes/descriptor.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { draw } from '../../frame/slots/passSlot.fixture.ts'
import { releaseSlotViews } from '../../frame/slots/run.ts'
import { VOLUMES_SLOT } from './engine.ts'
import { createVolumesGate } from './world/gate.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import { servedVolumes, volumesSession } from './session.fixture.ts'

/** A world's modules over its volumes' life: the turns it told the world, each with the word it took
 *  (`turned`, which a world binds to its open session's release and image, `slotTurned`). */
function worldOf(t: TestContext) {
  const gate = createVolumesGate()
  const told: boolean[] = []
  const life = createSlotLife(gate, (drawn) => void told.push(drawn))
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { volumes: life },
  })
  t.after(() => modules.dispose())
  return { gate, modules, told }
}

test('the volumes module is on by default, with no part', () => {
  assert.deepEqual(
    [VOLUMES_MODULE.name, VOLUMES_MODULE.enabledByDefault, VOLUMES_MODULE.requires],
    ['volumes', true, []],
  )
  assert.deepEqual(VOLUMES_MODULE.parts, [])
})

test('no word: the volumes are drawn as they always were, nothing told', (t) => {
  const world = worldOf(t)
  const { enabled, by } = world.modules.page.state('volumes')
  assert.deepEqual([enabled, by], [true, 'default'])
  assert.equal(world.gate.drawn, true)
  assert.deepEqual(world.told, [], 'the first start finds the gate on')
})

test('off: the gate turns and the world is told, once; on again, told again', (t) => {
  const world = worldOf(t)
  world.modules.page.set('volumes', false)
  assert.deepEqual([world.gate.drawn, world.told], [false, [false]])
  world.modules.page.set('volumes', false)
  assert.equal(world.told.length, 1, 'a word that changes nothing tells nothing')
  world.modules.page.set('volumes', true)
  assert.deepEqual([world.gate.drawn, world.told], [true, [false, true]])
})

test('a session opened while the module is off is told to give back as a stop is; while on, nothing', (t) => {
  const world = worldOf(t)
  world.modules.opened()
  assert.deepEqual(world.told, [], 'on: nothing')
  world.modules.page.set('volumes', false)
  world.modules.opened()
  assert.deepEqual(world.told, [false, false])
})

test("the editor's off holds over the page's on", (t) => {
  const world = worldOf(t)
  world.modules.page.set('volumes', true)
  world.modules.page.editor.set('volumes', false)
  const { enabled, by } = world.modules.page.state('volumes')
  assert.deepEqual([enabled, by, world.gate.drawn], [false, 'editor', false])
  world.modules.page.editor.clear('volumes')
  assert.equal(world.gate.drawn, true)
})

test('a session that never holds a volume asks nothing of them, the module on or off', async () => {
  const points: string[] = []
  const served = servedVolumes(points)
  served.open()
  const session = volumesSession([])
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    session.gate.drawn = false
    assert.equal(session.backend.releasePassSlot('volumes'), false, 'nothing held to give back')
    session.gate.drawn = true
    await draw(session.backend, 2)
    assert.deepEqual([served.tries(), session.file.reads(), session.viewHeld()], [0, 0, false])
  } finally {
    session.close()
    served.restore()
  }
})

test('off, a session gives back all it holds of its volumes and makes none; on again, it draws them again', async () => {
  const points: string[] = []
  const served = servedVolumes(points)
  served.open()
  const session = volumesSession()
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    assert.ok(served.tries() > 0, 'the family asked')
    assert.deepEqual([session.viewHeld(), session.file.reads()], [true, 1], 'drawn')
    // The module's stop, as its life writes it: the gate off, then what the session holds given back.
    session.gate.drawn = false
    assert.equal(VOLUMES_SLOT.wanted(session.rt), false, 'its code is asked no more')
    assert.equal(session.backend.releasePassSlot('volumes'), true, 'what it held given back')
    assert.deepEqual([session.viewHeld(), session.file.forgets()], [false, 1], 'its file let go')
    assert.equal(session.backend.releasePassSlot('volumes'), false, 'nothing left')
    await draw(session.backend, 2)
    assert.deepEqual(
      [session.viewHeld(), session.file.reads()],
      [false, 1],
      'nothing made while off',
    )
    assert.equal(session.store.count, 1, 'the volume still declared')
    session.gate.drawn = true
    await draw(session.backend, 2)
    assert.deepEqual(
      [session.viewHeld(), session.file.reads()],
      [true, 2],
      'drawn again, read again',
    )
  } finally {
    session.close()
    served.restore()
  }
})

test('a view parked or let go gives back what the volumes hold for it, the volume still declared', async () => {
  const served = servedVolumes([])
  served.open()
  const session = volumesSession()
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    assert.equal(session.viewHeld(), true)
    releaseSlotViews(session.rt.gpu)
    assert.deepEqual([session.viewHeld(), session.store.count], [false, 1])
    await draw(session.backend, 1)
    assert.equal(session.viewHeld(), true, 'its next image makes it again')
  } finally {
    session.close()
    served.restore()
  }
})
