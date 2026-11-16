/**
 * The repository's skinned figure (`tests/fixtures/scenes/skinned-figure/source`) built raw, as the
 * editor's model tab draws a model — no compile between: its file's nodes as scene nodes, its body
 * a mesh of the file's vertices, joints and weights bent by `animation.skeleton` over its skin's
 * joints; and the ragdoll the compile of that same file fitted to it, read from its compiled cache
 * as `ragdollCompiled.test.ts` reads it.
 */
import type { TestContext } from 'node:test'
import { readFile } from 'node:fs/promises'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { animation } from '../../../../sdk-core/src/world/animation/engine.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group, Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { GltfDocument } from '../../modules/gltfExport/document.ts'
import { accessorValues } from '../../modules/gltfExport/glb.fixture.ts'
import { compiledModel } from '../../session/world/models/compiledModel.fixture.ts'

/** Where the figure's source lies. */
const SOURCE = new URL(
  '../../../../../tests/fixtures/scenes/skinned-figure/source/',
  import.meta.url,
)

/** The body's geometry: its vertices, the joints and weights that bend them, its triangles. */
function bodyGeometry(gltf: GltfDocument, bin: Uint8Array) {
  const [{ attributes, indices }] = gltf.meshes![0].primitives
  const read = (rank: number) => accessorValues(gltf, bin, rank)
  const geometry = new Geometry()
  geometry.setAttribute(
    'position',
    new BufferAttribute(Float32Array.from(read(attributes.POSITION)), 3),
  )
  geometry.setAttribute(
    'skinIndex',
    new BufferAttribute(Uint16Array.from(read(attributes.JOINTS_0)), 4),
  )
  geometry.setAttribute(
    'skinWeight',
    new BufferAttribute(Float32Array.from(read(attributes.WEIGHTS_0)), 4),
  )
  geometry.setIndex(read(indices!))
  return geometry
}

/**
 * The figure built raw under a root of its own, standing at the root's origin: its root, its body
 * and its bone of a name. Its skin's joints are ranked `ranks(joints)` — the file's own node ranks
 * by default, as the editor builds it from its file —, its bind its inverse bind matrices.
 */
export async function rawFigure(ranks = (joints: readonly number[]): ArrayLike<number> => joints) {
  const gltf = JSON.parse(await readFile(new URL('geometry.gltf', SOURCE), 'utf8')) as GltfDocument
  const bin = new Uint8Array(await readFile(new URL('geometry.bin', SOURCE)))
  const nodes = gltf.nodes!.map(({ name = '', translation: t }) => {
    const node = new Object3D()
    node.name = name
    if (t) node.position.set(t[0], t[1], t[2])
    return node
  })
  gltf.nodes!.forEach(({ children = [] }, k) => children.forEach((c) => nodes[k].add(nodes[c])))
  const root = new Group()
  root.name = 'figure'
  const [{ joints, inverseBindMatrices }] = gltf.skins!
  const body = new Mesh(bodyGeometry(gltf, bin), new Material('meshStandard'))
  body.name = 'body'
  const bones = joints.map((joint) => nodes[joint])
  const binds = accessorValues(gltf, bin, inverseBindMatrices)
  body.skeleton = animation.skeleton(bones, binds, ranks(joints))
  root.add(body)
  // The bones' tree; the body is the mesh above, and the file's floor no part of the figure.
  for (const top of gltf.scenes![0].nodes!)
    if (gltf.nodes![top].mesh === undefined) root.add(nodes[top])
  const bone = (name: string) => nodes.find((node) => node.name === name)!
  return { root, body, bone }
}

/** The figure compiled (`tests/fixtures/scenes/skinned-figure`'s cache) and the ragdoll its
 *  compile fitted to it, whatever compiler cooked the cache: bound by its ranks alone (`asset`), and
 *  each part naming its bone as the model's skeleton does (`named`). */
export async function compiledFigure(t: TestContext) {
  const model = await compiledModel(t, 'skinned-figure')
  const parts = (model.skeleton.ragdoll as RagdollAsset).parts
  const asset = { parts: parts.map(({ boneName: _named, ...part }) => part) }
  const nameOf = (rank: number) => model.skeleton.bones.find(({ index }) => index === rank)!.name
  const named = { parts: asset.parts.map((part) => ({ ...part, boneName: nameOf(part.bone) })) }
  return { model, asset, named }
}
