// A world disposed lets go of its scene's hold on it: a node still under that scene names no world
// (`worldOfScene`), so what reads a node's world — a saved scene's terrain, a ragdoll's fit — takes
// it as a scene of no world, never the modules of a world gone, which read off and could never be
// switched on again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { headless } from '../../api/headlessFamily.ts'
import { refuseFitOff } from '../../compiler/engine.ts'
import { worldOfScene } from './session.ts'

test("a disposed world's scene names no world: a fit on a node still under it is no world's", async () => {
  const { createWorld } = await headless()
  const world = createWorld(null)
  const root = new Group()
  world.scene.add(root)
  assert.equal(worldOfScene(world.scene), world, 'its scene names it while it lives')
  world.dispose()
  assert.equal(worldOfScene(world.scene), undefined, 'disposed: its scene names no world')
  assert.equal(world.modules.state('compiler').enabled, false, 'its modules read off')
  assert.doesNotThrow(() => refuseFitOff(root), 'a fit under its scene is refused by no world')
})
