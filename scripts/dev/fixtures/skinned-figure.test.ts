import test from 'node:test'
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { readCacheManifest } from '../../../bench/runner/assets/cacheManifest.ts'
import { REPOSITORY_ROOT, readJson } from '../../git/repository-files.ts'
import { assertSourceReproduced } from './source-reproduced.ts'
import { writeSkinnedFigure } from './skinned-figure-source.ts'
import { readTableRagdoll } from '../../../packages/sdk-core/src/scene/core/tableRagdoll.ts'

const committed = resolve(REPOSITORY_ROOT, 'tests/fixtures/scenes/skinned-figure')

interface Cooked {
  colliders: unknown[]
  instances: { node: number }[]
}

test('the committed skinned figure matches its deterministic source generator', async () => {
  await assertSourceReproduced(committed, 'trillion3d-skinned-figure-', writeSkinnedFigure)
})

test('the figure cooks its ragdoll and no collider of its skin: its floor is its one ground', async () => {
  const { dir } = await readCacheManifest(join(committed, 'cache/native/full'))
  const gltf = readJson(join(committed, 'source/geometry.gltf')) as { nodes: { name: string }[] }
  const floor = gltf.nodes.findIndex(({ name }) => name === 'floor')
  const physics = readJson(join(dir, 'physics.json')) as Cooked
  assert.deepEqual(
    physics.instances.map(({ node }) => node),
    [floor],
    'the floor alone is static ground',
  )
  assert.equal(physics.colliders.length, 1, 'the skinned body cooks none')
  const tables = readJson(join(dir, 'scene-tables.json')) as { ragdoll: { parts: unknown[] } }
  assert.ok(tables.ragdoll.parts.length >= 12, `a ragdoll of ${tables.ragdoll.parts.length} parts`)
})

// The reader once dropped the swing cones' middles the compiler writes, and a fixture written by hand
// beside the reader could not see it: these are tables the compiler really wrote.
test("the figure's cooked ragdoll is read whole: every field its tables carry, its joints' swing cones' middles with them", async () => {
  const { dir } = await readCacheManifest(join(committed, 'cache/native/full'))
  const tables = readJson(join(dir, 'scene-tables.json')) as {
    ragdoll: { parts: { joint: { planeCentre?: number } }[] }
  }
  assert.ok(
    tables.ragdoll.parts.some(({ joint }) => joint.planeCentre !== undefined),
    "a joint of the cooked figure carries its swing cone's middle",
  )
  assert.deepEqual(
    readTableRagdoll(tables.ragdoll),
    tables.ragdoll,
    "the tables' reader reads every field the compiler wrote, equal",
  )
})
