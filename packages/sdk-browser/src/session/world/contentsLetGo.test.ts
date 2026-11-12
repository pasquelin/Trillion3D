// A mesh the scene lost is let go by the change set that took it away (`contents.ts`,
// `leaving.ts`): once let go, nothing of it is left to read — a headless world, which runs no
// resolve, holds none of the meshes its page made and dropped.
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { createWorldContents } from './contents.ts'

test('a mesh let go leaves nothing to read: a world that runs no resolve holds none it dropped', () => {
  const scene = object.group()
  const contents = createWorldContents(scene, createWorldNotices())
  for (let k = 0; k < 3; k++) {
    const mesh = object.mesh(geometry.box(1, 1, 1), material.meshStandard())
    // Gained at one prologue, lost at the next: each one's take, no resolve between.
    scene.add(mesh)
    contents.changed(scene)
    contents.handOver()
    scene.remove(mesh)
    contents.changed(scene)
    contents.handOver()
  }
  assert.equal(contents.staleCount, 0, 'no mesh left to read')
  contents.cuts.dispose()
})
