// A ragdoll's asset bound to a loaded file's skeleton by the names the file gives its bones, as
// the compiler writes them (`RagdollPart.boneName`), whatever the loader's rule made of them for
// its clips' paths (`uniqueNames`): a name holding a character it drops (`ForeUpper.L`), two
// names it makes one (`ForeL`, `Fore.L`, the second it meets numbered), two bones of one name.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import type { PreparedSceneTables } from '../../../../sdk-core/src/scene/core/tableContracts.ts'
import { Skeleton } from '../../../../sdk-core/src/world/animation/skeleton.ts'
import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { preparedGraph } from '../../scene/host/prepared/graph.ts'
import { LoadedModel, type ModelRecord } from '../../session/world/models/loadedModel.ts'
import { bindAsset } from './ragdollBind.ts'
import { capsulePart } from './ragdollModel.fixture.ts'
import { skeletonOf } from './ragdollSkeleton.ts'

/** The root bone of every file here. */
const ROOT = 'Spine'

/** The tables a compile writes of a file whose nodes `names` names by rank: `ROOT` at the top,
 *  every other one its child, in rank order — the order the loader meets them. */
function tablesOf(names: readonly string[]) {
  const root = names.indexOf(ROOT)
  const node = (name: string, k: number) => ({
    name,
    children: k === root ? [...names.keys()].filter((c) => c !== root) : [],
    mesh: null,
    camera: null,
    skin: null,
    weights: null,
    matrix: null,
    translation: [0, k === root ? 1 : -0.3, 0],
    rotation: null,
    scale: null,
    visible: true,
  })
  return {
    scene: { name: '', nodes: [root] },
    nodes: names.map(node),
    partition: null,
    cameras: [],
    skins: [],
    animations: [],
  } as unknown as PreparedSceneTables
}

/** The file `names` names, loaded as a world loads a compiled model: its graph as the loader
 *  builds it (`preparedGraph`), renaming its nodes by its rule, and the model holding it. */
async function loaded(names: readonly string[]) {
  const none = (): never => {
    throw new Error('the file draws no mesh')
  }
  const { scene, sourced } = await preparedGraph({
    tables: tablesOf(names),
    meshes: [],
    geometryOf: none,
    materialOf: none,
  })
  const record = {
    manifestUrl: 'creature',
    base: 'https://cache.test/creature/',
    scene: { source: scene, nodes: sourced, partitions: [] },
  }
  return { scene, sourced, model: new LoadedModel(record as unknown as ModelRecord) }
}

/** The ragdoll the compile fits to the file `names` names: a part on each bone, its root's first,
 *  each on the bone's rank there and naming it as the file does. */
function assetOf(names: readonly string[]): RagdollAsset {
  const root = names.indexOf(ROOT)
  const ranks = [root, ...[...names.keys()].filter((k) => k !== root)]
  const limits = { normalHalfCone: 0.5, planeHalfCone: 0.5, twistMin: -0.2, twistMax: 0.2 }
  const parts = ranks.map((bone, k) => ({
    ...capsulePart([bone, k ? 0 : -1], [k ? 'other' : 'pelvis', 0], ['down', 0.3, 0.05, 2], limits),
    boneName: names[bone],
  }))
  return { parts }
}

/** The ranks `asset`'s parts are bound to on the skeleton of `root`, and its problems there. */
function boundOn(asset: RagdollAsset, root: Object3D) {
  const { asset: bound, problems } = bindAsset(asset, skeletonOf(root))
  return { bones: bound.parts.map(({ bone }) => bone), problems }
}

/** A creature's bones by rank: two names holding a character the loader drops, and two it makes
 *  one, `ForeL` met first. */
const FILE = [ROOT, 'ForeUpper.L', 'ForeUpper.R', 'ForeL', 'Fore.L']
/** The same file saved again: its bones ranked anew, `Fore.L` now met first. */
const SAVED = ['Fore.L', 'ForeUpper.R', 'ForeL', ROOT, 'ForeUpper.L']

test("a part binds the bone its file names, whatever the loader's rule made of the name", async () => {
  const file = await loaded(FILE)
  assert.deepEqual(
    file.model.skeleton.bones.map(({ name }) => name),
    [ROOT, 'ForeUpperL', 'ForeUpperR', 'ForeL', 'ForeL_1'],
    "the loader's names",
  )
  const asset = assetOf(FILE)
  const at = (names: readonly string[]) =>
    asset.parts.map(({ boneName }) => names.indexOf(boneName!))
  assert.deepEqual(boundOn(asset, file.model), { bones: at(FILE), problems: [] }, 'its own model')
  const saved = await loaded(SAVED)
  assert.equal(saved.sourced[SAVED.indexOf('Fore.L')].name, 'ForeL', 'named as ForeL is in FILE')
  const moved = { bones: at(SAVED), problems: [] }
  assert.deepEqual(boundOn(asset, saved.model), moved, 'the model of its file saved again')
  // Its bones skinning a mesh under a plain root, ranked as that file ranks them.
  const plain = await loaded(SAVED)
  const skin = new Mesh(new Geometry(), new Material('meshStandard'))
  skin.skeleton = new Skeleton([...plain.sourced], null, [...plain.sourced.keys()])
  plain.scene.add(skin)
  assert.deepEqual(boundOn(asset, plain.scene), moved, 'the skinned meshes of a root')
})

test('of bones their file names alike, a part binds the one of its rank, which the loader numbered', async () => {
  const twins = [ROOT, 'Hip', 'Hip']
  const { model } = await loaded(twins)
  assert.deepEqual(
    model.skeleton.bones.map(({ name }) => name),
    [ROOT, 'Hip', 'Hip_1'],
    "the loader's names",
  )
  assert.deepEqual(boundOn(assetOf(twins), model), { bones: [0, 1, 2], problems: [] })
})
