import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from '../../world/scene.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { BufferAttribute } from '../../../../../sdk-core/src/world/buffer/attribute.ts'
import { shininessRoughness } from '../../../materials/surface/surfaceFamilyModel.ts'
import { decodePng } from '../../../../../sdk-node/src/image/png.mts'
import { readGlb } from './glb.fixture.ts'

/** The glTF document of a scene of one box per material of `worn`, and what the export skipped. */
async function exported(...worn: Material[]) {
  const scene = new Scene()
  for (const m of worn) scene.add(object.mesh(geometry.box(1, 1, 1), m))
  const { glb, skipped } = await scene.exportGlb()
  return { ...readGlb(glb), skipped }
}

/** A 2 × 2 picture in memory, as `texture.data` makes one: red and green on its first row, blue
 *  and white on its second. */
const PIXELS = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255])
function pictured() {
  const t = new Texture({ data: PIXELS, width: 2, height: 2 }, 'data', 'rgba')
  t.flipY = false
  return t
}

test('a metal-rough material writes factors, alpha, sides, emission past 1', async () => {
  const glass = material.meshStandard({
    color: 0x808080,
    metalness: 0.3,
    roughness: 0.6,
    emissive: 0xff0000,
    emissiveIntensity: 4,
    transparent: true,
    opacity: 0.5,
    side: 'double',
  })
  const leaf = material.meshStandard({ alphaTest: 0.4 })
  const { json, skipped } = await exported(glass, leaf, material.meshBasic(), material.meshPhong())
  const [blend, mask, unlit, phong] = json.materials! as Record<string, any>[]
  assert.deepEqual(blend.pbrMetallicRoughness, {
    baseColorFactor: [...glass.color.toArray(), 0.5],
    metallicFactor: 0.3,
    roughnessFactor: 0.6,
  })
  assert.deepEqual(blend.emissiveFactor, [1, 0, 0])
  assert.deepEqual(blend.extensions, { KHR_materials_emissive_strength: { emissiveStrength: 4 } })
  assert.deepEqual([blend.alphaMode, blend.doubleSided], ['BLEND', true])
  assert.deepEqual([mask.alphaMode, mask.alphaCutoff, mask.doubleSided], ['MASK', 0.4, undefined])
  assert.deepEqual(unlit.extensions, { KHR_materials_unlit: {} })
  assert.equal(unlit.pbrMetallicRoughness.metallicFactor, 0)
  assert.equal(phong.pbrMetallicRoughness.roughnessFactor, shininessRoughness(30))
  assert.ok(json.extensionsUsed!.includes('KHR_materials_unlit'))
  assert.deepEqual(
    skipped.map((s) => s.reason),
    ['material-kind'],
  )
})

test('a physical material writes the KHR_materials_* its parameters switch on, alone', async () => {
  const physical = material.meshPhysical({
    transmission: 0.9,
    ior: 1.33,
    thickness: 0.2,
    clearcoat: 1,
    clearcoatRoughness: 0.1,
    sheen: 1,
    sheenColor: 0x00ff00,
    sheenRoughness: 0.5,
    specularIntensity: 0.7,
    iridescence: 0.5,
    anisotropy: 0.3,
    anisotropyRotation: 1,
  })
  const { json } = await exported(physical, material.meshStandard(), material.meshPhysical())
  const [full, standard, plain] = json.materials! as Record<string, any>[]
  assert.deepEqual(full.extensions, {
    KHR_materials_transmission: { transmissionFactor: 0.9 },
    KHR_materials_ior: { ior: 1.33 },
    KHR_materials_volume: { thicknessFactor: 0.2 },
    KHR_materials_clearcoat: { clearcoatFactor: 1, clearcoatRoughnessFactor: 0.1 },
    KHR_materials_sheen: { sheenColorFactor: [0, 1, 0], sheenRoughnessFactor: 0.5 },
    KHR_materials_specular: { specularFactor: 0.7 },
    KHR_materials_iridescence: { iridescenceFactor: 0.5 },
    KHR_materials_anisotropy: { anisotropyStrength: 0.3, anisotropyRotation: 1 },
  })
  assert.equal(standard.extensions, undefined)
  assert.deepEqual(plain.extensions, { KHR_materials_ior: { ior: 1.5 } })
})

test('a picture is embedded as PNG, turned when flipped, sampler and transform', async () => {
  const map = pictured()
  map.flipY = true
  map.wrapT = 'clamp'
  map.magFilter = 'nearest'
  map.minFilter = 'linear'
  map.repeat.set(2, 3)
  map.offset.set(0.5, 0)
  map.rotation = 0.25
  map.channel = 1
  const packed = pictured()
  const m = material.meshStandard({
    map,
    metalnessMap: packed,
    roughnessMap: packed,
    aoMap: packed,
  })
  const box = geometry.box(1, 1, 1)
  box.setAttribute('uv1', new BufferAttribute(Float32Array.from(box.attributes.uv.array), 2))
  const scene = new Scene()
  scene.add(object.mesh(box, m))
  const { glb, skipped } = await scene.exportGlb()
  const { json, bin } = readGlb(glb)
  const [made] = json.materials! as Record<string, any>[]
  // Turned and stretched unevenly: glTF has no placement of the engine's matrix, written as the
  // engine's importer reads it back, and told.
  assert.deepEqual(made.pbrMetallicRoughness.baseColorTexture, {
    index: 0,
    texCoord: 1,
    extensions: { KHR_texture_transform: { offset: [0.5, 0], rotation: 0.25, scale: [2, 3] } },
  })
  assert.deepEqual(skipped, [{ item: map, reason: 'texture-transform' }])
  assert.deepEqual(made.pbrMetallicRoughness.metallicRoughnessTexture, { index: 1 })
  assert.deepEqual(made.occlusionTexture, { index: 1 })
  assert.equal(json.textures!.length, 2, 'a texture worn thrice is written once')
  assert.deepEqual(json.samplers![json.textures![0].sampler], {
    magFilter: 9728,
    minFilter: 9729,
    wrapS: 10497,
    wrapT: 33071,
  })
  const [turned, plain] = json.images!.map((image) => {
    assert.equal(image.mimeType, 'image/png')
    const view = json.bufferViews![image.bufferView!]
    return decodePng(bin.subarray(view.byteOffset, view.byteOffset + view.byteLength)).rgba
  })
  assert.deepEqual(Array.from(plain), Array.from(PIXELS))
  assert.deepEqual(Array.from(turned), [...PIXELS.subarray(8), ...PIXELS.subarray(0, 8)])
  assert.ok(json.extensionsUsed!.includes('KHR_texture_transform'))
})

test('what glTF cannot hold is listed in skipped, by reason, and the rest written', async () => {
  const unread = new Texture({ width: 4, height: 4 })
  // A metalness map of another size than the roughness map's: no one picture holds both.
  const wide = new Texture({ data: new Uint8Array(4 * 2 * 4), width: 4, height: 2 }, 'data')
  const m = material.meshStandard({
    map: unread,
    alphaMap: pictured(),
    metalnessMap: wide,
    roughnessMap: pictured(),
    blending: 'additive',
  })
  const fog = material.volume()
  const scene = new Scene()
  scene.add(object.mesh(geometry.box(1, 1, 1), m), object.mesh(geometry.box(1, 1, 1), fog))
  scene.add(object.sprite())
  const { glb, skipped } = await scene.exportGlb()
  const { json } = readGlb(glb)
  const reasons = skipped.map(({ item, reason, field }) => [item, reason, field])
  assert.deepEqual(reasons, [
    [m, 'material-blending', undefined],
    [m, 'material-map', 'alphaMap'],
    [unread, 'texture-image', undefined],
    [m, 'metal-rough-split', undefined],
    [fog, 'material-domain', undefined],
    [scene.children[2], 'sprite', undefined],
  ])
  const [made] = json.materials! as Record<string, any>[]
  assert.equal(made.pbrMetallicRoughness.baseColorTexture, undefined)
  assert.ok(made.pbrMetallicRoughness.metallicRoughnessTexture)
  assert.equal(json.meshes![1].primitives[0].material, undefined, 'a volume wears glTF default')
  assert.equal(json.nodes![2].mesh, undefined, 'the sprite node stays, bare')
})

test('a two-channel picture is embedded as RGB, its third channel zero, turned when flipped', async () => {
  // 2 × 3 texels of two channels: (10·row + column, 100 + 10·row + column).
  const data = new Uint8Array([0, 100, 1, 101, 10, 110, 11, 111, 20, 120, 21, 121])
  const picture = new Texture({ data, width: 2, height: 3 }, 'data', 'rg')
  picture.flipY = true
  const { json, bin } = await exported(material.meshStandard({ map: picture }))
  const [image] = json.images!
  const view = json.bufferViews![image.bufferView!]
  const { rgba } = decodePng(bin.subarray(view.byteOffset, view.byteOffset + view.byteLength))
  const texel = (row: number, column: number) => [
    10 * row + column,
    100 + 10 * row + column,
    0,
    255,
  ]
  const rows = [2, 1, 0].flatMap((row) => [...texel(row, 0), ...texel(row, 1)])
  assert.deepEqual(Array.from(rgba), rows)
})
