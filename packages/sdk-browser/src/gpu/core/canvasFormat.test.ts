// The canvas's format is read at its first use, never as a module loads (#1572): importing the engine asks nothing of
// `navigator.gpu`, so a page, a worker or a server that makes a world with no screen, or hands the device later, imports it.
// Mutant: the format read in a constant of `canvasFormat.ts`, or of a module that compiles for it, red.
import test from 'node:test'
import assert from 'node:assert/strict'

test('importing the modules that draw into a canvas reads no format; the first use reads it, once', async () => {
  let asked = 0
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { gpu: { getPreferredCanvasFormat: () => (asked++, 'rgba8unorm') } },
  })
  const { canvasFormat } = await import('./canvasFormat.ts')
  await import('./presentation.ts')
  await import('../../lighting/deferred/compositions.ts')
  await import('../../lighting/surfaceAtlas/debug.ts')
  await import('../../post/materials/postMaterials.ts')
  await import('../../blend/display/displayFilterProgram.ts')
  await import('../../diagnostic/see/frameDifference.ts')
  assert.equal(asked, 0, 'imported: nothing asked')
  assert.equal(canvasFormat(), 'rgba8unorm')
  assert.equal(canvasFormat(), 'rgba8unorm')
  assert.equal(asked, 1, 'read once')
})
