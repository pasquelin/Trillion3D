// What a slot's readers take for its body's physics: the one the body was made with
// (`slots.physicsAt`), never the mesh's now — a page may clear or replace `mesh.physics` at any
// time, in a handler or between a frame and a tick, and the body stays until the next frame lets
// it go. The tick that names it ends whole, its buffer handed back; the page's write goes through;
// and what each reads is the body's own: whether it is decorative (`poses.ts`), whether the water
// wakes it (`sessionControls.ts`), whether its world goes on in a session opened again
// (`sessionCarry.ts`), the flags it is sent (`sessionHost.ts`). A soft body's vertices are
// `../soft/softPage.test.ts`'s.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ASLEEP_BIT, EVENT, OP } from '../../../../sdk-core/src/physics/layout.ts'
import type { PhysicsOption } from '../../../../sdk-core/src/physics/options.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { light } from '../../../../sdk-core/src/world/light/light.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { poseRecord } from '../worker.fixture.ts'
import { liveOptions } from './liveOptions.fixture.ts'

type World = Awaited<ReturnType<typeof liveOptions>>

/** What the page sets on the mesh after the frame that made its body: none, or another physics —
 *  static, so a reader that took the mesh's physics now for the body's would read another motion
 *  as well as another flag. */
const NEXT: (PhysicsOption | null)[] = [null, { type: 'static', sensor: true }]

/** How a case is named in a failure. */
const howOf = (next: PhysicsOption | null) => (next ? 'replaced' : 'cleared')

/** A box of `physics` added to `world`'s scene and made by a frame: its slot and engine id. */
function made(world: World, physics: PhysicsOption) {
  const mesh = new Mesh(box(1, 1, 1), new Material('meshStandard'))
  mesh.physics = physics
  world.scene.add(mesh)
  world.frame(1 / 60)
  return { mesh, slot: mesh.physics!._index, id: world.physics.session()!.engineIdOf(mesh) }
}

/** The first words of the commands the next frame sends: those written before it. */
function firstCommand(world: World, words: number) {
  const worker = world.workers.at(-1)!
  worker.words.length = 0
  world.frame(1 / 60)
  return Array.from(worker.words[0].subarray(0, words))
}

test('a decorative body asleep in the first record a tick brings of it, its physics cleared or replaced since its frame: the tick ends whole, and the body is taken out, decorative as it was made', async () => {
  for (const next of NEXT) {
    const world = await liveOptions({ budget: { bodies: 8 } })
    try {
      const { mesh, id } = made(world, { type: 'dynamic', decorative: true, gravityScale: 0 })
      mesh.physics = next
      const before = world.handed()
      world.tick([poseRecord(id | ASLEEP_BIT, [0, 0.5, 0, 0, 0, 0, 1])])
      const how = howOf(next)
      assert.equal(world.handed(), before + 1, `${how}: its tick’s buffer handed back`)
      assert.equal(world.physics.handle.stats.bodies, 0, `${how}: taken out`)
      assert.equal(mesh.position.y, 0.5, `${how}: placed where it fell asleep`)
    } finally {
      world.restore()
    }
  }
})

test('water set after a body’s physics was cleared or replaced, before the frame that lets it go: the write goes through, and the body woken is the one its slot holds, never the new physics not made yet', async () => {
  for (const next of NEXT) {
    const world = await liveOptions({ budget: { bodies: 8 } })
    try {
      const { mesh, slot } = made(world, { type: 'dynamic', gravityScale: 0 })
      mesh.physics = next
      world.physics.handle.water = { waves: [], level: 2 }
      // Written at once, before the frame's reconcile lets the body go.
      assert.deepEqual(firstCommand(world, 2), [OP.wake, slot], howOf(next))
    } finally {
      world.restore()
    }
  }
})

test('the envelopes written after a body’s physics was cleared or replaced, before the frame that lets it go: the write goes through, nothing of that body is asked of the ended worker, and the session opened again makes the mesh as the page holds it', async () => {
  for (const next of NEXT) {
    const world = await liveOptions({ budget: { bodies: 8 } })
    try {
      const { mesh } = made(world, { type: 'dynamic', gravityScale: 0 })
      mesh.physics = next
      world.physics.handle.budget.bodies = 16
      const how = howOf(next)
      const asked = world.sent.filter(({ message }) => message.type === 'carryOut')
      assert.deepEqual(asked, [], `${how}: no world of it carried`)
      world.ready()
      world.frame(1 / 60)
      const id = world.physics.session()!.engineIdOf(mesh)
      assert.equal(id !== -1, next !== null, `${how}: made afresh as the page holds it`)
      assert.equal(world.physics.handle.error, null, how)
    } finally {
      world.restore()
    }
  }
})

test('a body’s last handler let go of inside its own enter handler, its physics cleared or replaced there: the tick ends whole, and the flags its body is sent are its own', async () => {
  for (const next of NEXT) {
    const world = await liveOptions({ budget: { bodies: 8, contactEvents: 4 } })
    try {
      const other = made(world, 'static')
      const { mesh, slot, id } = made(world, { type: 'dynamic', gravityScale: 0 })
      const off = mesh.physics!.on('enter', () => {
        mesh.physics = next
        off()
      })
      // The flags its handler asked for, sent.
      world.frame(1 / 60)
      const before = world.handed()
      world.tick([], [[EVENT.begin, id, other.id]])
      const how = howOf(next)
      assert.equal(world.handed(), before + 1, `${how}: its tick’s buffer handed back`)
      // No handler left: no events asked; nothing else of it changed.
      assert.deepEqual(firstCommand(world, 3), [OP.flags, slot, 0], how)
    } finally {
      world.restore()
    }
  }
})

test('a page’s own data under `physics` on a node that holds no body — a light, a bare node — is no body: the frame reconciles them refusing nothing, and makes a mesh beside them', async () => {
  const world = await liveOptions({ budget: { bodies: 8 } })
  try {
    const [lamp, bare] = [light.point({ intensity: 2 }), new Object3D()]
    for (const node of [lamp, bare]) Object.assign(node, { physics: { mass: 3 } })
    world.scene.add(lamp, bare)
    const { id } = made(world, 'static')
    assert.equal(world.physics.handle.error, null, 'nothing refused')
    assert.equal(world.physics.handle.stats.bodies, 1, 'the mesh’s body alone')
    assert.notEqual(id, -1)
    for (const node of [lamp, bare]) assert.equal(world.physics.session()!.engineIdOf(node), -1)
  } finally {
    world.restore()
  }
})
