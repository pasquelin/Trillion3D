// A tile its picture cannot fill: a picture of another size, laid out at the old one, or a video with no frame. Asked all the same, each feedback
// failed on it, or copied a crop into the old layout; left waiting, the view would never hold.
import test from 'node:test'
import assert from 'node:assert/strict'
import { serveHost } from './serveTile.ts'

const hostOf = (image: object) => ({
  layout: { width: 4, height: 4 },
  source: { kind: 'host', map: { image } },
})

test('a host tile asks its working texture only of a picture that can fill it', () => {
  const frame = { width: 4, height: 4, videoWidth: 4, videoHeight: 4, readyState: 2 }
  for (const [picture, served] of [
    [hostOf({ width: 4, height: 4 }), 'waiting'],
    [hostOf(frame), 'waiting'],
    [hostOf({ width: 8, height: 8 }), 'refused'],
    [hostOf({ ...frame, readyState: 1 }), 'refused'],
  ] as const) {
    let asked = 0
    const scratches = { get: () => undefined, ask: () => void asked++ }
    const verdict = serveHost(
      scratches as never,
      0,
      { atlas: { textures: [picture] }, key: { slot: 0 }, frame: 1 } as never,
      () => ({}) as never,
    )
    assert.equal(verdict, served, JSON.stringify(picture.source.map.image))
    assert.equal(asked, served === 'waiting' ? 1 : 0)
  }
})
