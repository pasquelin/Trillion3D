import test from 'node:test'
import assert from 'node:assert/strict'
import { cardPixelError } from './cardDescentWgsl.ts'

/** A runtime of the view's pixel error and the capture's detail factor. */
const rt = (pixelError: number, surfaceCacheCaptureLodScaleFactor = 1) =>
  ({
    run: { gate: { pixelError } },
    surfaceCache: { settings: { surfaceCacheCaptureLodScaleFactor } },
  }) as unknown as Parameters<typeof cardPixelError>[0]

test('a page is drawn to an error of at most one of its own pixels over the detail factor: a view’s pixel error above one has no part in it', () => {
  assert.equal(cardPixelError(rt(1)), 1, 'the reference’s')
  assert.equal(
    cardPixelError(rt(4)),
    1,
    'a view that spares its own pixels spares none of a page’s',
  )
  assert.equal(cardPixelError(rt(0)), 0, 'a view that keeps every leaf keeps them on its cards')
  assert.equal(cardPixelError(rt(0.5)), 0.5, 'a finer view asks finer')
  assert.equal(cardPixelError(rt(4, 4)), 0.25, 'above 1, finer clusters')
  assert.equal(cardPixelError(rt(4, 0.5)), 2, 'under 1, coarser')
})
