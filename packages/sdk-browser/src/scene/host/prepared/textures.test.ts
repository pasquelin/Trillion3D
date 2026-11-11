import test from 'node:test'
import assert from 'node:assert/strict'
import { preparedTextures } from './textures.ts'
import type { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import type { PreparedSceneTables } from '../../../../../sdk-core/src/scene/core/tableContracts.ts'
import type { TableDocument } from '../../../../../sdk-core/src/scene/core/tableDocuments.ts'

/** One texture table row on the image of `image` rank, repeating and trilinear. */
const tableOf = (image: number) =>
  ({
    textures: [
      {
        name: '',
        sampler: null,
        image,
        wrapS: 'repeat',
        wrapT: 'repeat',
        magFilter: 'linear',
        minFilter: 'linear-mip-linear',
      },
    ],
  }) as unknown as PreparedSceneTables

// A texture whose only image is an `EXT_texture_webp` one reads the image the table
// names — the compiler carries the extension's source — as the host loader reads it.
test('a texture reads the image rank its table row names, a WebP-only one included', async () => {
  const tables = tableOf(1)
  const document = {
    images: [
      { uri: 'a.png', view: null, mimeType: null, name: '' },
      { uri: 'b.webp', view: null, mimeType: 'image/webp', name: '' },
    ],
  } as unknown as TableDocument
  const read: number[] = []
  const slot = preparedTextures(
    tables,
    document,
    (rank) => (read.push(rank), Promise.resolve({ width: 1, height: 1 })),
    new Map(),
  )
  const texture = await slot({ texture: 0, texCoord: 0, slotTexCoord: 0, transform: null }, true)
  assert.deepEqual(read, [1])
  assert.equal(texture?.name, 'b.webp')
  // The compiler's filter words read once, at load, into the engine's own.
  assert.deepEqual([texture?.minFilter, texture?.wrapS], ['linearMipLinear', 'repeat'])
  assert.deepEqual([texture?.flipY, texture?.colorSpace], [false, 'srgb'])
})

// A slot naming another coordinate set than the first reads a copy of its texture, which answers to
// no rank; a copy a transform alone made — or one sent to another set — keeps its texture's rank.
test('a slot reading another set or moved reads a copy, ranked unless the slot named its own set', async () => {
  const tables = tableOf(0)
  const document = {
    images: [{ uri: 'a.png', view: null, mimeType: null, name: '' }],
  } as unknown as TableDocument
  const ranks = new Map<Texture, number>()
  const slot = preparedTextures(
    tables,
    document,
    () => Promise.resolve({ width: 1, height: 1 }),
    ranks,
  )
  type Offset = readonly [number, number] | null
  const at = (texCoord: number, slotTexCoord: number, offset: Offset = null) =>
    slot(
      {
        texture: 0,
        texCoord,
        slotTexCoord,
        transform: { offset, rotation: null, scale: null },
      },
      false,
    )
  const plain = (await slot({ texture: 0, texCoord: 0, slotTexCoord: 0, transform: null }, false))!
  assert.equal(ranks.get(plain), 0)
  const cases: [number, number, Offset, number | undefined][] = [
    [0, 1, null, undefined], // its own set 1 sent back to 0
    [1, 0, null, 0], // its own set 0 sent to 1
    [1, 1, null, undefined], // its own set 1 named again
    [0, 0, [0.25, 0.5], 0], // its own set 0, moved
  ]
  for (const [texCoord, slotTexCoord, offset, rank] of cases) {
    const texture = (await at(texCoord, slotTexCoord, offset))!
    const name = `set ${slotTexCoord} read as ${texCoord}${offset ? ', moved' : ''}`
    assert.notEqual(texture, plain, `${name}: a copy`)
    assert.equal(texture.channel, texCoord, name)
    assert.equal(ranks.get(texture), rank, name)
    if (offset) assert.deepEqual([texture.transform[6], texture.transform[7]], offset, name)
  }
  assert.equal(await at(0, 0), plain, 'its own set, unmoved: the texture itself')
})

// glTF stretches the coordinates, then turns them, then slides them (`KHR_texture_transform`'s
// `Translation · Rotation · Scale`, Unreal's importer: its UV scale, then its rotator, then its
// offset): a turn with an uneven stretch is placed so, not turned before it is stretched.
test('a slot placed by its KHR_texture_transform composes it as glTF does: stretched, turned, slid', async () => {
  const document = {
    images: [{ uri: 'a.png', view: null, mimeType: null, name: '' }],
  } as unknown as TableDocument
  const slot = preparedTextures(
    tableOf(0),
    document,
    () => Promise.resolve({ width: 1, height: 1 }),
    new Map(),
  )
  const transform = { offset: [0.5, 0.25], rotation: 0.25, scale: [2, 3] } as const
  const m = (await slot({ texture: 0, texCoord: 0, slotTexCoord: 0, transform }, false))!.transform
  const at = (u: number, v: number) => [m[0] * u + m[3] * v + m[6], m[1] * u + m[4] * v + m[7]]
  // The rotation glTF's [[c, s], [−s, c]]: (1, 0) → (2, 0) → (2c, −2s); (0, 1) → (0, 3) → (3s, 3c).
  const [c, s] = [Math.cos(0.25), Math.sin(0.25)]
  const near = (got: number[], want: number[]) => got.every((x, k) => Math.abs(x - want[k]) < 1e-12)
  assert.ok(near(at(1, 0), [2 * c + 0.5, -2 * s + 0.25]), `${at(1, 0)}`)
  assert.ok(near(at(0, 1), [3 * s + 0.5, 3 * c + 0.25]), `${at(0, 1)}`)
})

// A model's image replaced live reaches every texture built over it (`LoadedModel.setImage`): each
// is filed by the image it shows — the one its row names, a second sampler's copy of it, and a
// slot's copy for another set, which answers to no rank.
test('every texture built is filed by the image it shows, a copy answering to no rank included', async () => {
  const tables = {
    textures: [0, 1, 0].map((image, rank) => ({
      ...tableOf(image).textures[0],
      sampler: rank === 2 ? 1 : null,
    })),
  } as unknown as PreparedSceneTables
  const document = {
    images: [
      { uri: 'a.png', view: null, mimeType: null, name: '' },
      { uri: 'b.png', view: null, mimeType: null, name: '' },
    ],
  } as unknown as TableDocument
  const ranks = new Map<Texture, number>(),
    shown = new Map<Texture, number>()
  const slot = preparedTextures(
    tables,
    document,
    () => Promise.resolve({ width: 1, height: 1 }),
    ranks,
    shown,
  )
  const at = (texture: number, slotTexCoord = 0) =>
    slot({ texture, texCoord: slotTexCoord, slotTexCoord, transform: null }, true)
  const [a, b, sampled, another] = [await at(0), await at(1), await at(2), await at(0, 1)]
  assert.equal(new Set([a, b, sampled, another]).size, 4, 'four textures')
  assert.deepEqual(
    [a, b, sampled, another].map((texture) => shown.get(texture!)),
    [0, 1, 0, 0],
  )
  assert.equal(ranks.get(another!), undefined, 'the copy for another set answers to no rank')
})
