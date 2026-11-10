// A skinned model collides by its ragdoll alone, whatever cooked its file: the tile a cook made
// before placed by its skinned node — its skin at rest — is no body, as the compiler now cooks none
// and Unreal's skeletal mesh collides by its physics asset; a tile a node drawn as it stands placed
// is ground to all.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { BodyRecord } from '../../../../sdk-core/src/physics/bodyRecord.ts'
import { cooked, landed, modelStreamer, settle, stubFetch, tile } from './tiles.fixture.ts'

test('a tile its model placed by a skinned node is no body; one a still node placed is ground', async () => {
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
  // Each body's place along x, read as it is added: its pose is scratch.
  const added: number[] = []
  const add = streamer.writer.add.bind(streamer.writer)
  streamer.writer.add = (record: BodyRecord) => {
    added.push(record.position[0])
    add(record)
  }
  streamer.tiles.scan(streamer.scene)
  await landed()
  await settle({ ...streamer, fetched }, [10, 0, 0], 100)
  assert.deepEqual(added, [0], 'the still node’s tile alone, the skin at rest none')
  assert.deepEqual(streamer.errors, [])
})
