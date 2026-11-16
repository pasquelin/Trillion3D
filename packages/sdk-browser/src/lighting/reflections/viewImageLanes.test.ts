// The lanes of the reflection's view that follow its image: a ray's ceiling under the pre-exposure, the
// exposure, the lit image traced, the depth test's thickness, the sky light's leak and the frame index.
// Split from `viewLanes.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { REFLECTION_VIEW_AT } from '../rays/view/viewLayout.ts'
import { stillView } from './viewWrite.fixture.ts'
import { stageReflectionImage } from './image.ts'
import type { ReflectionFrame } from './viewWrite.ts'
import { lanesOf, reflections } from './viewLanes.fixture.ts'

test('the ceiling of a ray, in the display’s white, is divided by the image’s pre-exposure: the radiance a ray holds is not yet multiplied by it', () => {
  const ceiling = (preExposure?: number) =>
    lanesOf({ settings: reflections({}), preExposure }).floats('light')[0]
  assert.equal(ceiling(), 40, 'none: the setting')
  assert.equal(ceiling(0.25), 160)
  assert.equal(ceiling(4), 10)
})

test('the exposure the hit lighting’s lights are strengthened under travels in the view, each view its own', () => {
  const exposure = (value?: number) =>
    lanesOf({ settings: reflections({}), exposure: value }).floats('radiance')[2]
  assert.equal(exposure(), 1, 'none: unit')
  assert.equal(exposure(0.5), 0.5)
  assert.equal(exposure(8), 8)
})

test('the view tells whether the screen is traced against a lit image no cut has made another, and whether the depth kept is that image’s', () => {
  const traced = (extra: object) => {
    const { sent, write, held, frame } = stillView(extra)
    write(frame, held)
    return [sent.bits[REFLECTION_VIEW_AT.traced], sent.bits[REFLECTION_VIEW_AT.traced + 1]]
  }
  assert.deepEqual(traced({}), [1, 0], 'a held image, no depth of its image')
  assert.deepEqual(traced({ depthKept: true }), [1, 1])
  assert.deepEqual(
    traced({ historyCut: true, depthKept: true }),
    [0, 1],
    'a cut of the view: no history',
  )
  assert.deepEqual(traced({ historyCut: false }), [1, 0])
})

test('the thickness of the depth test of a screen hit and the roughness scale of the reconstruction are the settings’, the thickness over the projection’s scale', () => {
  const scalars = (options: object) => {
    const { sent, write, held, frame } = stillView({ settings: reflections(options) })
    write(frame, held)
    const at = (field: 'historyThickness' | 'reconstructionScale') =>
      Math.fround(sent.words[REFLECTION_VIEW_AT[field]])
    return [at('historyThickness'), at('reconstructionScale')]
  }
  assert.deepEqual(scalars({}), [0.005, 1].map(Math.fround), 'the defaults: 0.5 % and 1')
  assert.deepEqual(
    scalars({
      reflectionHistoryDepthTestRelativeThickness: 0.02,
      reflectionReconstructionRoughnessScale: 2,
    }),
    [0.02, 2].map(Math.fround),
  )
})

test('the sky light’s leaking is one colour, the strength times its tint, with the albedo a hit reflects it by beside it', () => {
  const settings = reflections({
    reflectionSkylightLeaking: 0.5,
    reflectionSkylightLeakingTintRed: 1,
    reflectionSkylightLeakingTintGreen: 0.5,
    reflectionSkylightLeakingTintBlue: 0.25,
    reflectionSkylightLeakingAverageAlbedo: 0.4,
  })
  assert.deepEqual(
    settings.skylightLeakColor,
    [0.5, 0.25, 0.125],
    'the colour the screen probes take whole',
  )
  assert.equal(settings.skylightLeakAlbedo, 0.4, 'the albedo, applied by the reflections alone')
  assert.deepEqual(reflections({}).skylightLeakColor, [0, 0, 0], 'none by default')
})

test('a fixed state frame index holds the image’s index and the turn of the ray sequence at itself, else the index moves with the image and the turn with the sequence', () => {
  const staged = (options: object, frameIndex: number, turn: number) => {
    const reflection = {
      turn,
      images: 0,
      lit: { held: {} },
      writeView() {},
    } as unknown as Parameters<typeof stageReflectionImage>[0]
    const frame = { frameIndex, settings: reflections(options) } as ReflectionFrame
    stageReflectionImage(reflection, frame)
    return [frame.frameIndex, frame.turn]
  }
  assert.deepEqual(staged({}, 9, 3), [9, 4], 'none: the engine’s index, the next turn')
  assert.deepEqual(
    staged({ reflectionFixedStateFrameIndex: 13, reflectionMaxRayDirections: 8 }, 9, 3),
    [13, 5],
    'held: the index, and the turn it gives modulo the sequence',
  )
  assert.deepEqual(
    staged({ reflectionFixedStateFrameIndex: 0 }, 9, 3),
    [0, 0],
    'zero is an index, not none',
  )
})
