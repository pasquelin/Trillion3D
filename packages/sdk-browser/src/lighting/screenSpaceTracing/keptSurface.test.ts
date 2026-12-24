// What the screen's indirect light keeps of an image for the next, and what it costs (#1679): a surface (depth and normals) where a denoiser accumulates, the depth alone where
// none does and the scene's reflection trace keeps none, and nothing where that trace keeps the depth the next image reads: no pass, no texture. The reflections' temporal
// history is read where the image before wrote it alone: older, it is held under another image's pre-exposure than the one it is brought from.
// Mutants, each red: the surface always kept; its normals always; the history read after a gap.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SCREEN_SPACE_VIEW_AT } from './screenSpaceViewAt.ts'
import { screenView } from './screenView.fixture.ts'

const PLAIN = { screenGiDenoiser: false }

test('no surface is kept, no pass run nor texture made, where nothing accumulates and the scene’s trace keeps the depth', () => {
  for (const context of [PLAIN, { screenGiDenoiserTemporal: false }]) {
    const { image, surfaces, keeps, sceneDepth } = screenView(context)
    for (const at of [1, 2, 3]) assert.equal(image(at, true, 'scene'), sceneDepth)
    assert.deepEqual([surfaces(), keeps()], [[], []])
  }
})

test('the depth alone is kept where nothing accumulates and the screen draws the reflections, and let go once the scene’s trace keeps one', () => {
  const { image, surfaces, keeps, sceneDepth } = screenView(PLAIN)
  for (const at of [1, 2]) assert.notEqual(image(at, false, 'screen'), sceneDepth)
  assert.deepEqual(surfaces(), ['depth 0', 'depth 1'])
  assert.deepEqual(keeps(), Array(2).fill('Trillion3D screen space denoise keep'))
  // The scene's trace draws image 3's: the depth of image 2 is the screen's still.
  assert.notEqual(image(3, false, 'scene'), sceneDepth)
  assert.equal(image(4, true, 'scene'), sceneDepth)
  assert.equal(keeps().length, 3, 'no pass at image 4')
  assert.deepEqual(surfaces(), [], 'the depths given back')
})

test('a denoiser that accumulates keeps the surface with its normals, whatever draws the reflections', () => {
  const { image, surfaces, keeps } = screenView()
  image(1, true, 'scene')
  assert.deepEqual(surfaces(), ['depth 0', 'depth 1', 'normals 0', 'normals 1'])
  assert.equal(keeps().length, 1)
})

test('the reflections’ temporal filter reads its history where the image before wrote it, and none after a gap', () => {
  const { reflected } = screenView()
  const cut = (image: number) => reflected(image)[SCREEN_SPACE_VIEW_AT.temporal + 3]
  assert.deepEqual([1, 2, 3, 7, 8].map(cut), [1, 0, 0, 1, 0])
})
