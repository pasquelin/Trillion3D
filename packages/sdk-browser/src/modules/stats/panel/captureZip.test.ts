import test from 'node:test'
import assert from 'node:assert/strict'
import { pictureOf } from './captureZip.ts'
import { askDrawingSize, drawingShown } from '../../../gpu/core/drawingSize.ts'

test('a picture has the shape the canvas is drawn at, never its buffer kept while it moves', async (t) => {
  const bitmap = t.mock.fn(async () => {
    throw new Error('no bitmap here')
  })
  Object.assign(globalThis, { createImageBitmap: bitmap })
  t.after(() => Reflect.deleteProperty(globalThis, 'createImageBitmap'))
  const canvas = { width: 100, height: 100 }
  drawingShown(canvas)
  askDrawingSize(canvas, 200, 100)
  const { size, png } = pictureOf(canvas as unknown as HTMLCanvasElement, 'native')
  assert.deepEqual(size, { width: 200, height: 100 })
  await png
})
