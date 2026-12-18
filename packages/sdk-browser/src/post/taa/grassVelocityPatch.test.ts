// The grass's patch of the velocity stage (`velocity.ts`, `grassPrograms`, `grassPatch`): the
// stage's program makes none of it until it is asked (`askGrassVelocityProgram`, the blades' ask);
// once asked, an image whose blades drew their own vectors (`drawGrass`) dispatches it after the
// surfaces' own, in the stage's pass, and the next image that drew none dispatches none; its group
// is made once a vectors view. Where a blade drew its word it is the texel's vector, its flags none;
// a word of 0 — no blade there, or one that did not move by itself — leaves the stage's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { pipelinesSetIn } from '../../../../../tests/kit/fakeDevice/fakeStandIns.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { VELOCITY_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { taaInputs } from './frame.fixture.ts'
import { SURFACE_VELOCITY_WGSL } from './surfaceVelocityWgsl.ts'
import { askGrassVelocityProgram, askVelocityProgram, createVelocity } from './velocity.ts'

test("the stage's program makes nothing of the grass's patch until it is asked, and makes it once", async () => {
  const { device, computePipelines, bindGroupLayouts } = fakeDevice()
  const pipelines = () =>
    computePipelines.filter(({ compute }) => compute.entryPoint === 'grassVelocity').length
  const layouts = () =>
    bindGroupLayouts.filter(({ label }) => label === `${VELOCITY_PASS} grass`).length
  void askVelocityProgram(device, false)
  await pipelinesSettled(device)
  assert.deepEqual([pipelines(), layouts()], [0, 0], 'nothing of the grass')
  askGrassVelocityProgram(device)
  askGrassVelocityProgram(device)
  await pipelinesSettled(device)
  assert.deepEqual([pipelines(), layouts()], [1, 1])
})

test("an image whose blades drew their vectors patches them after the surfaces' own, once; its group made once a view", async () => {
  const { device, bindGroups } = fakeDevice()
  const velocity = createVelocity(device)
  velocity.ensure(8, 4)
  void askVelocityProgram(device, false)
  askGrassVelocityProgram(device)
  await pipelinesSettled(device)
  const vectors = {} as GPUTextureView,
    inputs = taaInputs()
  const image = (drawn: GPUTextureView | undefined) => {
    const encoder = device.createCommandEncoder()
    const set = pipelinesSetIn(encoder)
    velocity.drawGrass(drawn)
    velocity.encode(encoder, inputs, [8, 4], false)
    return set.map((pipeline) => pipeline.entryPoint)
  }
  assert.deepEqual(image(vectors), ['surfaceVelocity', 'grassVelocity'])
  const groups = bindGroups.length
  assert.deepEqual(image(vectors), ['surfaceVelocity', 'grassVelocity'])
  assert.equal(bindGroups.length, groups, 'a second image makes no group')
  assert.deepEqual(image(undefined), ['surfaceVelocity'], 'no blade drawn: no patch')
  // A view's vectors drawn, then forgotten at the next image's entry before any measure.
  velocity.drawGrass(vectors)
  velocity.drawGrass(undefined)
  const encoder = device.createCommandEncoder()
  const set = pipelinesSetIn(encoder)
  velocity.encode(encoder, inputs, [8, 4], false)
  assert.deepEqual(
    set.map((pipeline) => pipeline.entryPoint),
    ['surfaceVelocity'],
  )
  // The measure took them: the image after patches none.
  velocity.drawGrass(vectors)
  velocity.encode(device.createCommandEncoder(), inputs, [8, 4], false)
  assert.deepEqual(image(undefined), ['surfaceVelocity'])
  velocity.dispose()
})

test("a blade's word is its texel's vector, flags none; a word of 0 leaves the stage's", () => {
  const stored = new Map<string, number[]>()
  const words = new Map([['1,0', 0x8001_7fff]])
  const grassVectors = {},
    depth = {},
    vectorOut = {}
  const { grassVelocity } = shaderRun<{ grassVelocity(gid: number[]): void }>(
    SURFACE_VELOCITY_WGSL,
    ['grassVelocity'],
    {
      // The camera stood since the last image: its motion is none (`cameraMotion`).
      view: { render: [4, 2, 0.25, 0.5], draws: [0, 1, 0, 0] },
      grassVectors,
      depth,
      vectorOut,
      textureLoad: (t: unknown, [x, y]: number[]) =>
        t === grassVectors ? [words.get(`${x},${y}`) ?? 0, 0, 0, 0] : 0.5,
      textureStore: (_t: unknown, [x, y]: number[], v: number[]) => void stored.set(`${x},${y}`, v),
    },
  )
  for (let y = 0; y < 3; y++) for (let x = 0; x < 5; x++) grassVelocity([x, y, 0])
  assert.deepEqual([...stored.keys()], ['1,0'], "the blade's texel alone, none past the grid")
  assert.deepEqual(stored.get('1,0'), [0x8001_7fff, 0, 0, 0])
})
