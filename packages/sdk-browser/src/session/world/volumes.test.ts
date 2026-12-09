// A mesh wearing a volume material is an object of the fog's volume: written to the session's store
// under its own identifier, removed once hidden; a throw of the store leaves the frame, the
// identifiers it never added forgotten.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { createWorldVolumes } from './volumes.ts'
import { linkedScene } from './linkedScene.fixture.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'

/** The fog volume calls a world makes, in order. */
function calls(refuse = false) {
  const log: string[] = []
  return {
    log,
    addFogVolume(volume: { id: string }) {
      if (refuse) throw new RangeError('refused')
      log.push(`add ${volume.id}`)
    },
    setFogVolume: (id: string) => void log.push(`set ${id}`),
    removeFogVolume: (id: string) => void log.push(`remove ${id}`),
  }
}

/** `node` in a linked scene, taken by its members, and the objects of the fog's volume they keep
 *  in a session's store, none refused. */
function volumesOf(node: Object3D) {
  const { scene, members } = linkedScene()
  scene.add(node)
  members.take()
  return createWorldVolumes(members.volumes, () => assert.fail('nothing refused'))
}

test('a shown volume mesh is one object of the store, set while shown, removed once hidden', () => {
  const fog = object.mesh(geometry.box(1, 1, 1), material.volume())
  const api = calls()
  const volumes = volumesOf(fog)
  volumes.sync(api)
  volumes.sync(api)
  fog.visible = false
  volumes.sync(api)
  volumes.sync(api)
  assert.deepEqual(api.log, [
    'add world-fog-volume-1',
    'set world-fog-volume-1',
    'remove world-fog-volume-1',
  ])
})

test('a throw of the store leaves the sync, said to no one', () => {
  const volumes = volumesOf(object.mesh(geometry.box(1, 1, 1), material.volume()))
  assert.throws(() => volumes.sync(calls(true)), /refused/)
})

test('an add the store refused leaves no identifier behind: the next sync adds, never sets it', () => {
  const fog = object.instanced(geometry.box(1, 1, 1), material.volume(), 2)
  fog.count = 1
  const api = calls()
  const volumes = volumesOf(fog)
  volumes.sync(api)
  fog.count = 2
  assert.throws(() => volumes.sync(calls(true)), /refused/)
  volumes.sync(api)
  assert.deepEqual(api.log, [
    'add world-fog-volume-1',
    'set world-fog-volume-1',
    'add world-fog-volume-3',
  ])
})

test('a removal the store refuses leaves the sync once every other is done', () => {
  const fog = object.instanced(geometry.box(1, 1, 1), material.volume(), 3)
  const api = calls()
  const volumes = volumesOf(fog)
  volumes.sync(api)
  api.removeFogVolume = (id: string) => {
    if (id === 'world-fog-volume-2') throw new RangeError('unknown')
    api.log.push(`remove ${id}`)
  }
  fog.visible = false
  assert.throws(() => volumes.sync(api), /unknown/)
  assert.deepEqual(api.log.slice(3), ['remove world-fog-volume-1', 'remove world-fog-volume-3'])
  volumes.sync(api)
  assert.equal(api.log.length, 5, 'none held, none removed again')
})
