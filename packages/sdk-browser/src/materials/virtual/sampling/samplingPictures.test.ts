// The follow hands `copies` every slot whose record's picture moved, a cooked chain's included —
// whose record may have gone live (`LoadedModel.setImage`) —, once a version, and nothing else: a
// live image left as it is, its records' samplings written image after image, is handed no more,
// and a cooked model whose pictures never move is handed nothing, as before live images. A visit
// that writes headers alone — a growth's, under a moved filtering — hands none and marks none
// followed: the next follow hands it.
import { MAX_ANISOTROPY } from '../../texture/maxAnisotropy.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { samplingHeaders } from './samplingHeaders.ts'
import type { WebgpuTileAtlas } from '../atlas/atlasTypes.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { textureJournals } from '../../../../../sdk-core/src/texture/writes.ts'

const FILTERING = { ceiling: MAX_ANISOTROPY, taps: true }

/** An atlas of cooked `records` after its fill slot, and one more slot of a host picture. */
function atlas(records: Texture[], host: Texture) {
  const textures = [
    { texture: undefined, source: { kind: 'bytes' } },
    ...records.map((texture) => ({ texture, source: { kind: 'baked' } })),
    { texture: host, source: { kind: 'host', map: host } },
  ]
  const pages = { words: new Uint32Array(1 << 16), setSampling: () => true }
  return { textures, pages } as unknown as WebgpuTileAtlas
}

/** A follow over 1000 cooked records and a host one under `filtering`, the slots it hands
 *  `copies`; `force` the visit a growth asks, which writes headers and copies nothing. */
function follow(filtering: () => typeof FILTERING = () => FILTERING) {
  const cooked = Array.from({ length: 1000 }, () => new Texture(null)),
    host = new Texture(null)
  const colour = atlas(cooked, host),
    data = atlas([], new Texture(null))
  const journal = textureJournals.open()
  const headers = samplingHeaders(colour, data, journal, filtering)
  const handed: number[] = []
  const copies = { refresh: (_: WebgpuTileAtlas, slot: number) => (handed.push(slot), false) }
  headers(true)
  return {
    cooked,
    host,
    handed,
    run: () => headers(false, copies),
    force: () => headers(true),
    journal,
  }
}

test('120 images of a live image left as it is, its records visited at each, hand its slot once, a cooked model none', () => {
  const { cooked, handed, run, journal } = follow()
  cooked[7].image = { data: new Uint8Array(4), width: 1, height: 1 }
  run()
  assert.deepEqual(handed, [8], 'its picture given: its slot, once')
  for (let image = 0; image < 120; image++) {
    // Each image visits every record: a sampling write journals it, no picture moved.
    for (const record of cooked) record.anisotropy = 1 + (image % 2)
    run()
  }
  assert.deepEqual(handed, [8], 'left as it is: never again, nor any other')
  textureJournals.close(journal)
})

test("a cooked record's picture moved hands its slot once, a sampling write none", () => {
  const { cooked, host, handed, run, journal } = follow()
  cooked[500].minFilter = 'nearest'
  run()
  assert.deepEqual(handed, [], 'a filter write moves no picture')
  cooked[500].image = { data: new Uint8Array(4), width: 1, height: 1 }
  run()
  run()
  assert.deepEqual(handed, [501], 'its slot, once')
  host.needsUpdate = true
  run()
  assert.deepEqual(handed, [501, 1001], 'a host picture as before')
  textureJournals.close(journal)
})

test("a picture moved before a growth's visit under a moved filtering is still handed by the next follow", () => {
  let filtering = FILTERING
  const { cooked, host, handed, run, force, journal } = follow(() => filtering)
  cooked[7].image = { data: new Uint8Array(4), width: 1, height: 1 }
  host.needsUpdate = true
  // A growth lays the tables out again (`../growth.ts`) as the filtering moved: every header is
  // written again under it, nothing copied.
  filtering = { ...FILTERING, taps: false }
  force()
  assert.deepEqual(handed, [], 'a visit that writes headers copies nothing')
  run()
  assert.deepEqual(handed, [8, 1001], 'the next follow hands both moved pictures, once')
  run()
  assert.deepEqual(handed, [8, 1001])
  textureJournals.close(journal)
})
