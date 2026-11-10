import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from '../../world/scene.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { BufferAttribute } from '../../../../../sdk-core/src/world/buffer/attribute.ts'
import { Vector2 } from '../../../../../sdk-core/src/world/math/vector2.ts'
import { decodePng } from '../../../../../sdk-node/src/image/png.mts'
import { preparedMaterials } from '../../../scene/host/prepared/materials.ts'
import { entry } from '../../../api/materialApi.fixture.ts'
import { frameCoatNormalScaleY, frameNormalScaleY } from '../../../visibility/frameNormal.ts'
import { hostSurface } from '../../world/materials/surface.ts'
import type { GltfDocument } from './document.ts'
import { accessorValues, asFloats, readGlb } from './glb.fixture.ts'

const list = (values: ArrayLike<number>, width: number, normalized = false) =>
  new BufferAttribute(values as Float32Array, width, normalized)
/** A quad of two triangles with UVs, and the tangents `tangent` where given. */
function quad(tangent?: number[]) {
  const g = new Geometry()
  g.setAttribute('position', list(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3))
  g.setAttribute('normal', list(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3))
  g.setAttribute('uv', list(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2))
  if (tangent) g.setAttribute('tangent', list(new Float32Array(tangent), tangent.length / 4))
  g.setIndex([0, 1, 2, 0, 2, 3])
  return g
}

test('NORMAL and TANGENT are written unit length, a tangent’s sign ±1, whatever the geometry holds', async () => {
  const packed = quad()
  // 8-bit normals read back near unit: (90, 90, 0) / 127 is 1.0022 long.
  const bytes = new Int8Array([90, 90, 0, 0, 0, 127, 127, 0, 0, 0, 90, 90])
  packed.setAttribute('normal', list(bytes, 3, true))
  const signed = quad([2, 0, 0, 0.5, 0, 3, 0, -3, 1, 1, 0, 0, 0, 0, 1, -0.25])
  const signless = quad([1, 0, 0, 0, 2, 0, 0, 0, 3, 3, 0, 0])
  const scene = new Scene()
  scene.add(object.mesh(packed), object.mesh(signed), object.mesh(signless))
  const { json, bin } = readGlb((await scene.exportGlb()).glb)
  const [a, b, c] = json.meshes!.map((mesh) => mesh.primitives[0].attributes)
  const h = Math.SQRT1_2
  assert.deepEqual(
    accessorValues(json, bin, a.NORMAL),
    asFloats([h, h, 0, 0, 0, 1, 1, 0, 0, 0, h, h]),
  )
  assert.deepEqual(
    accessorValues(json, bin, b.TANGENT),
    asFloats([1, 0, 0, 1, 0, 1, 0, -1, h, h, 0, 1, 0, 0, 1, -1]),
  )
  assert.deepEqual(
    accessorValues(json, bin, c.TANGENT),
    asFloats([1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 1, 0, 0, 1]),
  )
})

/** A 2 × 2 normal map in memory, sampled flipped as a page's pictures are: its green apart on
 *  each texel. */
const bumps = () =>
  new Texture(
    {
      data: new Uint8Array([
        128, 0, 255, 255, 128, 85, 255, 255, 128, 170, 255, 255, 128, 250, 255, 255,
      ]),
      width: 2,
      height: 2,
    },
    'data',
  )

/** +1 where the picture of texture info `info` holds `map`'s greens as the engine samples them,
 *  −1 where it holds them turned (255 less each). */
function greenSign(json: GltfDocument, bin: Uint8Array, info: { index: number }, map: Texture) {
  const view = json.bufferViews![json.images![json.textures![info.index].source].bufferView!]
  const { rgba } = decodePng(bin.subarray(view.byteOffset, view.byteOffset + view.byteLength))
  const held = (map.image as { data: Uint8Array }).data
  // A flipped picture is written bottom row first: glTF's row y is the engine's row 1 − y.
  const greens = [2, 3, 0, 1].map((texel) => held[texel * 4 + 1])
  const written = [0, 1, 2, 3].map((texel) => rgba[texel * 4 + 1])
  if (written.every((g, i) => g === greens[i])) return 1
  assert.deepEqual(
    written,
    greens.map((g) => 255 - g),
    'the greens as held, or turned',
  )
  return -1
}

/** The surface the engine's importer builds of glTF material `made` on a primitive with or without
 *  `TANGENT`: the compiler's table entry of its normal factors (`material_entry`,
 *  `asset-compiler-rust/src/compiler/tables/materials.rs`: `normalScale`, `normalScaleY` turned
 *  without tangents, `derivativeTangents`; `physical.rs`: `clearcoatNormalScale`), then the
 *  prepared scene's surface of it. */
async function imported(made: Record<string, any>, tangents: boolean, physical: boolean) {
  const scale = made.normalTexture?.scale ?? 1
  const coat = made.extensions?.KHR_materials_clearcoat?.clearcoatNormalTexture?.scale
  const table = entry({
    kind: physical ? 'physical' : 'standard',
    normalScale: scale,
    normalScaleY: tangents ? scale : -scale,
    derivativeTangents: !tangents,
    extensions: coat === undefined ? {} : { clearcoatNormalScale: coat },
  })
  const plain = { vertexColors: false, flatShading: false, twoSided: false }
  return preparedMaterials([table], async () => null)(0, plain)
}

test('a normal map is written in the frame a reader bends it in: read back by the engine, the frame the engine draws', async () => {
  const straight = material.meshStandard({ normalMap: bumps(), normalScale: new Vector2(0.5, 0.5) })
  const mirrored = material.meshStandard({
    normalMap: bumps(),
    normalScale: new Vector2(0.5, -0.5),
  })
  const coated = material.meshPhysical({
    normalMap: bumps(),
    clearcoat: 1,
    clearcoatNormalMap: bumps(),
    clearcoatNormalScale: new Vector2(0.7, 0.7),
  })
  const worn: Material[] = [straight, mirrored, coated]
  const along = [1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1]
  const scene = new Scene()
  for (const m of worn) scene.add(object.mesh(quad(), m), object.mesh(quad(along), m))
  const { glb, skipped } = await scene.exportGlb()
  const { json, bin } = readGlb(glb)
  assert.deepEqual(skipped, [])
  assert.equal(json.materials!.length, 6, 'one glTF material per frame its wearers bend it in')
  const turned: boolean[] = []
  for (const [rank, node] of json.nodes!.entries()) {
    const m = worn[rank >> 1]
    const primitive = json.meshes![node.mesh!].primitives[0]
    const tangents = primitive.attributes.TANGENT !== undefined
    assert.equal(tangents, (rank & 1) === 1)
    const made = json.materials![primitive.material!] as Record<string, any>
    const page = hostSurface(m)
    const back = await imported(made, tangents, m === coated)
    const sign = greenSign(json, bin, made.normalTexture, m.normalMap as Texture)
    turned.push(sign < 0)
    assert.equal(back.normalScale, page.normalScale)
    assert.equal(
      frameNormalScaleY(back, tangents) * sign,
      frameNormalScaleY(page, tangents),
      `material ${rank >> 1}, ${tangents ? 'vertex tangents' : 'a rebuilt frame'}`,
    )
    if (m !== coated) continue
    // The clear coat's map takes its second factor per frame, as the base map does (`relief`).
    const coat = made.extensions.KHR_materials_clearcoat.clearcoatNormalTexture
    const coatSign = greenSign(json, bin, coat, m.clearcoatNormalMap as Texture)
    assert.equal(back.clearcoatNormalScale![0], page.clearcoatNormalScale![0])
    assert.equal(
      frameCoatNormalScaleY(back, tangents) * coatSign,
      frameCoatNormalScaleY(page, tangents),
      `the clear coat, ${tangents ? 'vertex tangents' : 'a rebuilt frame'}`,
    )
  }
  assert.deepEqual(turned, [true, false, false, true, true, false])
})

test('a normal map bent by two strengths of different sizes is told, the first written', async () => {
  const m = material.meshPhysical({
    normalMap: bumps(),
    normalScale: new Vector2(1, 0.5),
    clearcoat: 1,
    clearcoatNormalMap: bumps(),
    clearcoatNormalScale: new Vector2(2, -1),
  })
  const scene = new Scene()
  scene.add(object.mesh(quad(), m))
  const { glb, skipped } = await scene.exportGlb()
  const [made] = readGlb(glb).json.materials! as Record<string, any>[]
  assert.equal(made.normalTexture.scale, undefined)
  assert.equal(made.extensions.KHR_materials_clearcoat.clearcoatNormalTexture.scale, 2)
  assert.deepEqual(skipped, [
    { item: m, reason: 'normal-scale', field: 'normalScale' },
    { item: m, reason: 'normal-scale', field: 'clearcoatNormalScale' },
  ])
})
