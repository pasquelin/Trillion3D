import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from '../../world/scene.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { BufferAttribute } from '../../../../../sdk-core/src/world/buffer/attribute.ts'
import { decodePng } from '../../../../../sdk-node/src/image/png.mts'
import type { GltfDocument } from './document.ts'
import { accessorValues, readGlb } from './glb.fixture.ts'
import { texture } from '../../../materials/live/index.ts'
import { textureRgba } from '../../../materials/texture/rawTexels.ts'

/** The texel at column `x`, row `y` from the top of the pictures below: red, green, blue apart. */
const texel = (x: number, y: number) => [10 * x + y, 100 + 10 * x + y, 200 - 10 * x - y, 255]
/** A `width` × `height` picture in memory of `texel`s, sampled flipped or not. */
function picture(width: number, height: number, flipY: boolean) {
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set(texel(x, y), (y * width + x) * 4)
  const t = new Texture({ data, width, height }, 'data', 'rgba')
  t.flipY = flipY
  return t
}
/** Channel `c` of the texel the engine samples `t` at, at column `x`, row `y` of glTF's picture:
 *  the picture's own row, or the one counted from the bottom where it is sampled flipped. */
const sampled = (t: Texture, x: number, y: number, c: number) =>
  texel(x, t.flipY ? t.height - 1 - y : y)[c]

/** The decoded picture of texture `rank` of `json`. */
function pictureOf(json: GltfDocument, bin: Uint8Array, rank: number) {
  const view = json.bufferViews![json.images![json.textures![rank].source].bufferView!]
  return decodePng(bin.subarray(view.byteOffset, view.byteOffset + view.byteLength))
}

/** The document of one box per material of `worn`, and what the export skipped. */
async function exported(...worn: Material[]) {
  const scene = new Scene()
  for (const m of worn) scene.add(object.mesh(geometry.box(1, 1, 1), m))
  const { glb, skipped } = await scene.exportGlb()
  return { ...readGlb(glb), skipped }
}

test('a metalness or a roughness map alone, or two pictures, are packed: green roughness, blue metalness, white where none', async () => {
  const rough = picture(3, 2, true),
    metal = picture(3, 2, false)
  const roughOnly = material.meshStandard({ roughnessMap: rough, roughness: 0.4 }),
    metalOnly = material.meshStandard({ metalnessMap: metal, metalness: 0.7 }),
    both = material.meshStandard({ roughnessMap: rough, metalnessMap: metal })
  const { json, bin, skipped } = await exported(roughOnly, metalOnly, both)
  assert.deepEqual(skipped, [])
  const expected = (r: Texture | undefined, m: Texture | undefined) =>
    Array.from({ length: 6 }, (_, i) => [i % 3, (i / 3) | 0]).flatMap(([x, y]) => [
      255,
      r ? sampled(r, x, y, 1) : 255,
      m ? sampled(m, x, y, 2) : 255,
      255,
    ])
  const cases = [
    [rough, undefined],
    [undefined, metal],
    [rough, metal],
  ] as const
  cases.forEach(([r, m], i) => {
    const { pbrMetallicRoughness } = json.materials![i] as Record<string, any>
    const { rgba, width, height } = pictureOf(
      json,
      bin,
      pbrMetallicRoughness.metallicRoughnessTexture.index,
    )
    assert.deepEqual([width, height], [3, 2])
    assert.deepEqual(Array.from(rgba), expected(r, m), `material ${i}`)
  })
  assert.equal((json.materials![0] as any).pbrMetallicRoughness.roughnessFactor, 0.4)
  assert.equal((json.materials![1] as any).pbrMetallicRoughness.metallicFactor, 0.7)
  assert.equal(json.images!.length, 3, 'each packed picture once')
})

test('two maps of other sizes or read otherwise cannot share a picture: the roughness packed alone, told', async () => {
  const placed = picture(2, 2, false)
  placed.repeat.set(2, 2)
  // The same numbers, composed in two orders: turned and stretched unevenly, two matrices.
  const turned = (repeatFirst: boolean) => {
    const t = Object.assign(picture(2, 2, false), { rotation: 0.25, repeatFirst })
    t.repeat.set(2, 3)
    return t
  }
  const cases = [
    [picture(2, 2, false), picture(3, 2, false)],
    [picture(2, 2, false), placed],
    [turned(true), turned(false)],
  ]
  const worn = cases.map(([roughnessMap, metalnessMap]) =>
    material.meshStandard({ roughnessMap, metalnessMap }),
  )
  const { json, bin, skipped } = await exported(...worn)
  assert.deepEqual(
    skipped,
    worn.map((item) => ({ item, reason: 'metal-rough-split' })),
  )
  cases.forEach(([r], i) => {
    const { pbrMetallicRoughness } = json.materials![i] as Record<string, any>
    const { rgba } = pictureOf(json, bin, pbrMetallicRoughness.metallicRoughnessTexture.index)
    const blue = Array.from({ length: 4 }, (_, p) => rgba[p * 4 + 2])
    const green = Array.from({ length: 4 }, (_, p) => rgba[p * 4 + 1])
    assert.deepEqual(blue, [255, 255, 255, 255], 'the metalness its factor alone')
    assert.deepEqual(
      green,
      [0, 1, 2, 3].map((p) => sampled(r, p % 2, (p / 2) | 0, 1)),
    )
  })
})

/** The glTF placement `T · R · S` of a `KHR_texture_transform`, as the engine's columns
 *  (`Texture.transform`): `[m00, m10, m01, m11, tx, ty]`. */
function gltfPlacement(info: Record<string, any>) {
  const { offset = [0, 0], rotation = 0, scale = [1, 1] } = info.extensions.KHR_texture_transform
  const [c, s] = [Math.cos(rotation), Math.sin(rotation)]
  return [c * scale[0], -s * scale[0], s * scale[1], c * scale[1], offset[0], offset[1]]
}
const engineColumns = (t: Texture) => [0, 1, 3, 4, 6, 7].map((i) => t.transform[i])

test('a placement is exact where it stretches first, turns with one stretch or stretches unturned, told where glTF composes it otherwise', async () => {
  const placements = [
    [0.25, 2, 2, false],
    [0, 2, 3, false],
    [0.25, 2, 3, true],
    [0.25, 2, 3, false],
  ] as const
  const maps = placements.map(([rotation, x, y, repeatFirst]) => {
    const map = picture(2, 2, false)
    map.rotation = rotation
    map.repeat.set(x, y)
    map.offset.set(0.5, 0.25)
    map.repeatFirst = repeatFirst
    return map
  })
  const { json, skipped } = await exported(...maps.map((map) => material.meshStandard({ map })))
  maps.forEach((map, i) => {
    const info = (json.materials![i] as any).pbrMetallicRoughness.baseColorTexture
    const exact = gltfPlacement(info).every((v, k) => Math.abs(v - engineColumns(map)[k]) < 1e-12)
    assert.equal(exact, i < 3, `placement ${i}: glTF draws the engine's matrix`)
  })
  assert.deepEqual(skipped, [{ item: maps[3], reason: 'texture-transform' }])
})

// A grey picture is written a grey PNG, a colour one an RGB PNG: what a glTF reader decodes of
// them is what the engine samples (`textureRgba`, Unreal's G8 and RGB8 reads).
test('grey and colour texels are written as grey and RGB PNGs, read back as the engine samples them', async () => {
  const grey = texture.data(new Uint8Array([10, 20, 30, 40]), 2, 2, 'r')
  const colour = texture.data(
    Uint8Array.from({ length: 12 }, (_, i) => i * 20),
    2,
    2,
    'rgb',
  )
  const maps = [grey, colour]
  const { json, bin } = await exported(...maps.map((map) => material.meshBasic({ map })))
  maps.forEach((map, i) => {
    const rank = (json.materials![i] as any).pbrMetallicRoughness.baseColorTexture.index
    const view = json.bufferViews![json.images![json.textures![rank].source].bufferView!]
    // The PNG's colour type, byte 25 of the file: 0 grey, 2 RGB.
    assert.equal(bin[view.byteOffset + 25], [0, 2][i], `map ${i}`)
    assert.deepEqual([...pictureOf(json, bin, rank).rgba], [...textureRgba(map)!.data])
  })
})

/** A triangle whose UV set `n` of `sets` holds `n` + its vertex rank in each coordinate. */
function triangle(sets: number[]) {
  const g = new Geometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3))
  for (const n of sets) {
    const values = new Float32Array([n, n, n + 1, n + 1, n + 2, n + 2])
    g.setAttribute(n ? `uv${n}` : 'uv', new BufferAttribute(values, 2))
  }
  return g
}

test('UV sets are numbered from 0 without a gap, each map naming its set as its primitive numbers it; a set the geometry lacks is told', async () => {
  const map = picture(2, 2, false)
  map.channel = 2
  const m = material.meshStandard({ map })
  const gapped = triangle([0, 2]),
    full = triangle([0, 1, 2]),
    bare = triangle([0])
  const scene = new Scene()
  scene.add(object.mesh(gapped, m), object.mesh(full, m), object.mesh(bare, m))
  const { glb, skipped } = await scene.exportGlb()
  const { json, bin } = readGlb(glb)
  const [first, second, third] = json.meshes!.map((mesh) => mesh.primitives[0])
  assert.deepEqual(Object.keys(first.attributes).sort(), ['POSITION', 'TEXCOORD_0', 'TEXCOORD_1'])
  assert.deepEqual(accessorValues(json, bin, first.attributes.TEXCOORD_1), [2, 2, 3, 3, 4, 4])
  assert.deepEqual(accessorValues(json, bin, second.attributes.TEXCOORD_2), [2, 2, 3, 3, 4, 4])
  const sets = [first, second, third].map(
    (p) => (json.materials![p.material!] as any).pbrMetallicRoughness.baseColorTexture?.texCoord,
  )
  assert.deepEqual(sets, [1, 2, undefined])
  assert.equal(json.materials!.length, 3, 'one glTF material per set its wearers read')
  assert.deepEqual(skipped, [{ item: m, reason: 'uv-set', field: 'map' }])
})
