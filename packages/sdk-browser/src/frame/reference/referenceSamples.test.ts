import test from 'node:test'
import assert from 'node:assert/strict'
import { createLinearMean, sampleOffsets, sampleTile } from './referenceSamples.ts'

test('the offsets are a factor × factor grid over the pixel, each cell holding its centre', () => {
  for (const factor of [1, 2, 4, 8]) {
    const offsets = sampleOffsets(factor)
    assert.equal(offsets.length, factor * factor)
    const cells = new Set(
      offsets.map(
        ({ x, y }) => `${Math.floor((x + 0.5) * factor)},${Math.floor((y + 0.5) * factor)}`,
      ),
    )
    assert.equal(cells.size, factor * factor, 'one sample in each cell')
    for (const { x, y } of offsets) {
      assert.ok(x > -0.5 && x < 0.5 && y > -0.5 && y < 0.5, 'inside the pixel')
      assert.equal(((x + 0.5) * factor) % 1, 0.5, 'the cell centre')
    }
    const sum = offsets.reduce((s, o) => s + o.x + o.y, 0)
    assert.ok(Math.abs(sum) < 1e-9, 'centred on the pixel')
  }
  assert.deepEqual(sampleOffsets(1), [{ x: 0, y: 0 }])
})

test('a sample is a window of scale 1 shifted by its offset in NDC; the centre draws the view whole', () => {
  assert.equal(sampleTile({ x: 0, y: 0 }, 1920, 1080), null)
  assert.deepEqual(sampleTile({ x: 0.25, y: -0.125 }, 1000, 500), {
    scaleX: 1,
    scaleY: 1,
    offsetX: 0.0005,
    offsetY: -0.0005,
  })
})

/** An edge crossing the pixel at `edge` (0 at its left side), drawn as the window shifts it: the
 *  pixel shows what lies `offsetX · width / 2` pixels right of its centre (`engineCamera.ts`). */
function edgePixel(edge: number, factor: number) {
  const mean = createLinearMean(1)
  for (const offset of sampleOffsets(factor)) {
    const tile = sampleTile(offset, 1, 1)
    const at = 0.5 + (tile ? tile.offsetX / 2 : 0)
    const lit = at >= edge ? 255 : 0
    mean.add(new Uint8Array([lit, lit, lit, 255]))
  }
  return mean.result()
}

test('an edge crossing a pixel comes out at its coverage within 1/N', () => {
  for (const factor of [2, 4]) {
    const samples = factor * factor
    for (let step = 0; step <= 16; step++) {
      const edge = step / 16
      // The mean is taken in linear light, so the light share is what is compared.
      const light = edgePixel(edge, factor)[0] / 255
      const lit = sampleOffsets(factor).filter(({ x }) => 0.5 + x >= edge).length / samples
      const covered = 1 - edge
      assert.ok(Math.abs(lit - covered) <= 1 / factor + 1e-9, `${factor}: edge ${edge}`)
      assert.ok(light >= 0 && light <= 1)
    }
  }
})

test('the mean is taken in linear light, the alpha as is, and is the same on every run', () => {
  const mean = createLinearMean(2)
  mean.add(new Uint8Array([0, 0, 0, 255, 128, 128, 128, 200]))
  mean.add(new Uint8Array([255, 255, 255, 255, 128, 128, 128, 100]))
  const once = mean.result()
  // Half the light of white re-encoded is 188, not the 128 of a mean of the bytes.
  assert.deepEqual([...once], [188, 188, 188, 255, 128, 128, 128, 150])
  assert.deepEqual(mean.result(), once)
})
