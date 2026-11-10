// The static tile a model's skinned node placed — its skin at rest, cooked before a skinned
// model's collision was its ragdoll — is of its model's collision group (ADD's `owner`), which that
// model's ragdoll never meets; a tile a node drawn as it stands placed is of none, ground to all.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { BodyRecord } from '../../../../sdk-core/src/physics/bodyRecord.ts'
import { collisionGroupOf } from '../bodies/collisionGroups.ts'
import { cooked, landed, modelStreamer, settle, stubFetch, tile } from './tiles.fixture.ts'

test("a tile its model's skinned node placed is of its model's group; one a still node placed, of none", async () => {
  // Node 1 draws through a skin; node 0 as it stands. Each places the one tile, 10 m apart.
  const at = (node: number) => ({
    ...{ node, collider: 0, position: [node * 10, 0, 0] },
    ...{ rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
  })
  const fetched = stubFetch(
    cooked([{ kind: 'mesh', tiles: [tile()] }], [at(0), at(1)]),
    new Uint8Array(8),
  )
  const streamer = modelStreamer({ bodies: 16 })
  Object.assign(streamer.model, { _skinned: (node: number) => node === 1 })
  // Each body's place along x and its owner, read as it is added: its pose is scratch.
  const owners: [number, number | undefined][] = []
  const add = streamer.writer.add.bind(streamer.writer)
  streamer.writer.add = (record: BodyRecord) => {
    owners.push([record.position[0], record.owner])
    add(record)
  }
  streamer.tiles.scan(streamer.scene)
  await landed()
  await settle({ ...streamer, fetched }, [0, 0, 0], 100)
  const group = collisionGroupOf(streamer.model)
  assert.deepEqual(
    owners.sort(([a], [b]) => a - b),
    [
      [0, undefined],
      [10, group],
    ],
  )
  assert.equal(collisionGroupOf(streamer.model), group, 'one group a model, kept')
  assert.notEqual(collisionGroupOf({}), group, 'another model, another group')
})
