// The screen's indirect light places the last image's light by the depth that image showed (`prevFrameWgsl.ts`: a pixel takes the
// last image's colour only where the point that image's depth puts there is its own). The depth the scene's reflection trace keeps
// (`ScreenReflection.depthView`) is the last image's only where that trace ran in it (`ReflectionFrame.depthKept`): a view whose
// reflections are the screen's too traces the scene once, at its first image, the screen not yet holding a lit image, and never again.
// Read as the last image's, that depth held the first image's pose for ever: a camera that moved since placed the last image's light
// against a view it left, and the light it bounced stayed apart, image after image, from a world that always stood there (#1679, the
// screen traces' ghost proof, `tests/gpu/ghost/screen-trace.gpu.ts`, its camera cases 12 levels apart 358 images after the stop).
//
// Mutant, red: the reduction reads the scene trace's depth whatever image kept it —
//   in `encodeScreenSpaceIndirect` (`stage.ts`), `lastDepth` replaced by `reflection.depthView`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { screenView } from './screenView.fixture.ts'

test('the screen’s indirect light reads the last image’s depth where the scene’s trace kept it, and the one the screen kept where it did not', () => {
  const { sceneDepth, image } = screenView()
  // Image 1: the scene's trace ran at image 0 (the screen held no lit image yet) and kept its depth.
  assert.equal(image(1, true), sceneDepth, 'the scene trace’s depth, image 0’s')
  // Images 2 and 3: the screen's alone ran since; the depth the scene's trace kept is image 0's.
  const read = [2, 3].map((at) => image(at, false))
  read.forEach((depth, at) => {
    assert.ok(depth, `image ${at + 2}: the reduction reads a depth`)
    assert.notEqual(
      depth,
      sceneDepth,
      `image ${at + 2}: not the depth the scene’s trace kept at image 0`,
    )
  })
  // Each reads the depth of the image just before, kept in turn in one of two slots.
  assert.notEqual(read[0], read[1], 'image 3 reads image 2’s depth, not image 1’s')
})
