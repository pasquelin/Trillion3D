// The light a pixel keeps (`temporalWgsl.ts`): this image's read of the probes, whose memory by direction is the light's — no history
// of it blended, which kept what a mover lit or shaded where it left —; a pixel that read nothing shows the last image's light, set
// aside for the young history's filter to give it its neighbours' read: never black, never a frozen image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { LONGEST, temporalPixel } from './temporalPixel.fixture.ts'

const ROAD = {
  occlusion: [0, 1, 0, 0.6],
  hood: [
    [0, 1, 0, 0.6],
    [0.05, 0.05, 0.05, 0.05],
  ],
}
const near = (a: number, b: number) => Math.abs(a - b) < 0.01

test('a pixel keeps this image’s read of the probes, whatever its history held: no light of the last image blended in', () => {
  // The road's history 0.1 over ten images, where a car's shadow lay; the probes now read 0.8, still or near a mover.
  for (const moving of [0.004, 0.5]) {
    const pixel = temporalPixel({
      ...ROAD,
      fresh: [0.8, 0.8, 0.8, moving],
      kept: { light: [0.1, 0.1, 0.1], occlusion: [0, 1, 0, 0.6], counts: [LONGEST, 0, LONGEST] },
    })
    assert.ok(near(pixel.light[0]!, 0.8), `moving ${moving}: ${pixel.light}`)
    assert.equal(pixel.frames, LONGEST, `moving ${moving}: its surface seen, not cut`)
    assert.equal(pixel.aside, false, `moving ${moving}: settled, no filter`)
  }
})

test('the light’s count is the images its surface was seen in a row: one more each image, none on a surface newly seen', () => {
  const seen = (counts?: number[]) =>
    temporalPixel({
      ...ROAD,
      fresh: [0.5, 0.5, 0.5, 0.004],
      ...(counts && { kept: { light: [0.5, 0.5, 0.5], occlusion: [0, 1, 0, 0.6], counts } }),
    })
  assert.deepEqual([seen().frames, seen().aside], [0, true], 'newly seen: young, filtered')
  const three = seen([3, 0, LONGEST])
  assert.ok(three.frames > 3 && three.frames < 5, `${three.frames}`)
  assert.equal(seen([LONGEST, 0, LONGEST]).frames, LONGEST, 'held to the longest')
})

test('a pixel that read nothing shows the last image’s light, set aside for its neighbours’ read: never black', () => {
  const pixel = temporalPixel({
    ...ROAD,
    fresh: [0, 0, 0, 0],
    kept: { light: [0.4, 0.3, 0.2], occlusion: [0, 1, 0, 0.6], counts: [LONGEST, 0, LONGEST] },
  })
  assert.ok(
    near(pixel.light[0]!, 0.4) && near(pixel.light[1]!, 0.3) && near(pixel.light[2]!, 0.2),
    `the last image's light: ${pixel.light}`,
  )
  assert.deepEqual([pixel.frames, pixel.aside], [0, true], 'young: the filter gives its neighbours')
  assert.equal(pixel.youngTiles.count, 1, 'its tile listed for the filter')
})

test('a pixel that read nothing and holds nothing keeps nothing, set aside: the filter fills it from its neighbours', () => {
  const pixel = temporalPixel({ ...ROAD, fresh: [0, 0, 0, 0] })
  assert.deepEqual(pixel.word, [0, 0, 0, 0], 'no word of its own')
  assert.equal(pixel.aside, true)
})
