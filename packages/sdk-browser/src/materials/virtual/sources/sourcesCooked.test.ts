// A cooked chain's record written: nothing of it is copied — its chain is its texels — unless its
// picture went live (`LoadedModel.setImage`), when its slot is told no longer to fit and takes a new
// one. A model's image, given again — over a chain or not: a preview not whole, a copy for another
// coordinate set —, is copied in place, its places counted refreshed and on its texture, which the
// imprints follow — those that wear it —, and no tile served; the sessions drawing it are told. Given back over a chain, its slot is told no longer
// to fit; over none, copied in place and followed alike. A page's picture is neither; every picture's places copied
// are counted `copied`, which a still classic sun follows.
import test from 'node:test'
import assert from 'node:assert/strict'
import { liveImages, writtenImages } from '../../texture/liveImages.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import type { TexturePreview } from '../../../../../sdk-core/src/texture/previewContracts.ts'
import { chain, picture, sourcesOver } from './sources.fixture.ts'

/** `map` shown live as a model's image is (`setModelImage`). */
const showLive = (map: Texture) => (liveImages.add(map), writtenImages.add(map))

test('a cooked chain written is copied from nothing, and told no longer to fit once its record is live', () => {
  const map = new Texture(picture())
  const { atlas, sources, told, moved, textures } = sourcesOver(map)
  const made = textures.length
  assert.equal(atlas.textures[1].source.kind, 'bytes')
  map.needsUpdate = true
  assert.equal(sources.refresh(atlas, 1), false)
  assert.deepEqual([told, textures.length], [[], made], 'not live: left as it is, nothing built')
  liveImages.add(map)
  assert.equal(sources.refresh(atlas, 1), false)
  assert.deepEqual(told, [[map, 'color']], 'live: told no longer to fit, to take a new slot')
  assert.equal(textures.length, made, 'and nothing copied from its chain')
  assert.deepEqual(moved, [], 'nor told moved')
  liveImages.delete(map)
  sources.destroy()
})

test('a live picture over a chain is copied in place, its places counted refreshed, and told once given back', () => {
  const map = new Texture(picture())
  showLive(map)
  const { atlas, sources, counters, told, moved } = sourcesOver(map)
  assert.deepEqual(atlas.textures[1].source, { kind: 'host', map, cooked: true })
  map.image = picture()
  assert.equal(sources.refresh(atlas, 1), true)
  assert.equal(counters.refreshed, 2, 'its tail and its tile, copied again')
  assert.equal(atlas.textures[1].landed, 2, 'on its texture: the imprints that wear it follow them')
  assert.deepEqual(
    [counters.served, counters.landed(), counters.texelsWritten()],
    [0, 2, 2],
    'none served: the imprints follow them, and a still classic sun',
  )
  assert.deepEqual(moved, [[map, 'color']], 'its sessions told')
  assert.ok(sources.liveBytes > 0, 'it keeps its working texture, live')
  assert.deepEqual(told, [])
  liveImages.delete(map)
  assert.equal(sources.refresh(atlas, 1), false)
  assert.deepEqual(told, [[map, 'color']], 'given back: told no longer to fit')
  assert.deepEqual([counters.refreshed, moved.length], [2, 1], 'and nothing copied')
  sources.release(atlas, 1)
  assert.equal(sources.liveBytes, 0, 'its slot given back lets its working texture go')
  sources.destroy()
})

/** A chain the sidecar does not hold whole: no chain stands for its record. */
const partial: TexturePreview = { ...chain, firstLevel: 2, bakedLevels: 0 }

for (const [over, held] of [
  ['a preview not whole', partial],
  ['no chain, as a copy for another coordinate set', null],
] as const)
  test(`a model's image over ${over}, given again or back at its size, is copied in place and followed`, () => {
    const map = new Texture(picture()),
      standIn = map.image
    const { atlas, sources, counters, told, moved } = sourcesOver(map, held)
    assert.deepEqual(atlas.textures[1].source, { kind: 'host', map }, 'no chain waits for it')
    showLive(map)
    map.image = picture()
    assert.equal(sources.refresh(atlas, 1), true)
    assert.deepEqual([counters.refreshed, counters.served], [2, 0], 'refreshed, none served')
    liveImages.delete(map)
    map.image = standIn
    assert.equal(sources.refresh(atlas, 1), true, 'given back at its size: copied in place')
    assert.deepEqual([counters.refreshed, counters.served], [4, 0], 'and followed too')
    assert.deepEqual(moved, [
      [map, 'color'],
      [map, 'color'],
    ])
    assert.deepEqual(told, [])
    sources.destroy()
  })

test("a page's picture, copied in place, counts nothing the imprints follow and tells nothing; its texels written are counted", () => {
  const map = new Texture(picture())
  const { atlas, sources, counters, moved } = sourcesOver(map, null)
  assert.deepEqual(atlas.textures[1].source, { kind: 'host', map })
  assert.equal(sources.refresh(atlas, 1), true)
  assert.deepEqual([counters.served, counters.landed()], [0, 0], 'a canvas or a video counts none')
  assert.equal(atlas.textures[1].landed ?? 0, 0, 'nor on its texture')
  assert.deepEqual(moved, [], 'nor moves a scene image after image')
  assert.equal(
    counters.texelsWritten(),
    2,
    'its tail and its tile written: a masked caster reads them',
  )
  sources.destroy()
})
