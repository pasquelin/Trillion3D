// The indirect capsule shadows' light directions over a lightmap that arrives after the session's first image: derived
// from the sky light's harmonics while the program over the lightmap compiles, swapped in at its landing, told once —
// the shadows never undrawn meanwhile —, and every program a pass needs asked in the same image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { noteFirstImage } from '../../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import { directionsLightmap, indirectProgramsReady, type CapsuleSources } from './frame.ts'
import type { CapsuleProgramKey } from './pipelines.ts'

/** A program compiled (`ready`) or compiling until `land`, counting its asks and starts. */
function program(ready: boolean, label: string) {
  let landed = () => {}
  const compile = new Promise<void>((resolve) => (landed = resolve))
  const pipe = {
    ready,
    pending: !ready,
    label,
    asked: 0,
    started: 0,
    prepare: () => compile,
    ask: () => (pipe.asked++, pipe),
    start: () => (pipe.started++, pipe),
  }
  const land = () => {
    pipe.ready = true
    pipe.pending = false
    landed()
  }
  return { pipe, land }
}

/** The programs of a pass: its stage, and the light directions over the lightmap and over the sky light. */
function programsOf(stageReady: boolean, skyReady: boolean) {
  const stage = program(stageReady, 'stage'),
    sky = program(skyReady, 'sky'),
    lightmap = program(false, 'lightmap')
  const programs = {
    shadow: () => ({ stage: stage.pipe }),
    upsample: () => stage.pipe,
    composeSun: () => stage.pipe,
    directions: (over: boolean) => (over ? lightmap.pipe : sky.pipe),
  } as unknown as Parameters<typeof indirectProgramsReady>[1]
  return { programs, stage, sky, lightmap }
}

const KEY: CapsuleProgramKey = { mode: 'skylight', casters: false }
const DERIVE = { derive: { sky: undefined } }

/** A session past its first image (`shown`), its sources holding `lightmap`, the causes its gate is told. */
function session(lightmap: object, shown = true) {
  const device = {} as GPUDevice
  if (shown) noteFirstImage(device)
  const told: number[] = []
  const sources = {
    lightmap,
    gate: { resourcesChanged: (cause: number) => void told.push(cause) },
  } as unknown as CapsuleSources
  return { device, sources, told }
}

test('a lightmap arriving after the first image: the sky light derives the directions until its program lands, then it does, told once', async () => {
  const lightmap = {}
  const { device, sources, told } = session(lightmap)
  const { programs, lightmap: over } = programsOf(true, true)
  const job = { data: DERIVE, sources }
  assert.equal(indirectProgramsReady(device, programs, KEY, undefined, job), true, 'drawn at once')
  assert.equal(directionsLightmap(programs, sources), undefined, 'from the sky light meanwhile')
  assert.equal(over.pipe.started, 1, "the lightmap's program started off the frame")
  assert.equal(indirectProgramsReady(device, programs, KEY, undefined, job), true, 'drawn again')
  over.land()
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(told, [CAUSE.programLanded], 'its landing told once')
  assert.equal(directionsLightmap(programs, sources), lightmap, 'swapped in')
  assert.equal(indirectProgramsReady(device, programs, KEY, undefined, job), true)
  assert.equal(told.length, 1, 'nothing told again')
})

test("a pass's programs and the light directions' are asked in the same image", () => {
  const { device, sources } = session({})
  const { programs, stage, sky } = programsOf(false, false)
  const job = { data: DERIVE, sources: { ...sources, lightmap: undefined } }
  assert.equal(indirectProgramsReady(device, programs, KEY, undefined, job), false)
  assert.equal(stage.pipe.asked, 1, "the pass's stage asked")
  assert.equal(sky.pipe.started, 1, 'the directions asked with it, not after its landing')
})

test("before the first image, which waits for it, the lightmap's program alone is asked", () => {
  const { device, sources } = session({}, false)
  const { programs, sky, lightmap } = programsOf(true, false)
  assert.equal(
    indirectProgramsReady(device, programs, KEY, undefined, { data: DERIVE, sources }),
    false,
  )
  assert.equal(lightmap.pipe.asked, 1, "the lightmap's asked, the first image waiting for it")
  assert.equal(sky.pipe.asked + sky.pipe.started, 0, "the sky light's not asked beside it")
})
