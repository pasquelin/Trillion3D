// A view's cloud programs hold the frames only before the session's first image
// (`askedWhileLoading`): made after it — clouds that appear, a quality or a sun's shadow that makes
// another key, the composition behind the single-layer water — they are started, no frame held; the
// image draws its clouds meanwhile with the programs the view last drew them with where they serve,
// given the image's own maps, channel and lamps, or none, no still view is drawn for them, and their
// landing is told once (`settled`), every view drawn again with them (`cloudDrawnWith`,
// `cloudViewProgramsOf`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { CloudPart } from '../../../../../sdk-core/src/modules/sky/clouds.ts'
import { gatedDevice } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { noteFirstImage, pipelinesCompiling } from '../../../lighting/deferred/compileLedger.ts'
import { DEFAULT_AIR_SHAPE } from '../../../lighting/atmosphere/shape.ts'
import { cloudSetupOf } from './cloudModes.ts'
import { KEY, QUALITY } from './trace.fixture.ts'
import type { CloudTraceKey } from './traceExtraLayout.ts'
import { cloudDrawnWith, type CloudDrawn } from './viewChoice.ts'
import { cloudViewProgramsOf } from './viewPrograms.ts'
import { cloudProgramsReady } from './viewResolve.ts'

/** A direct trace: the scene's depth read as it is, nothing reconstructed. */
const DIRECT = cloudSetupOf({ ...QUALITY, cloudRenderTarget: false })
const PART = {} as CloudPart
/** What an image hands the clouds: its shadow maps, its sun's channel, its lamps' lists. */
type Handed = Partial<Pick<CloudDrawn, 'maps' | 'channel' | 'tileLights'>>
/** An image that lists lamps. */
const LAMPS: Handed = { tileLights: {} as GPUBuffer }

/** The view programs of a gated device whose session showed its first image or not, what an image
 *  of a key wants to draw its clouds with, and the landings they told. */
function programsOn(shown: boolean, ...options: Parameters<typeof gatedDevice>) {
  const kit = gatedDevice(...options)
  if (shown) noteFirstImage(kit.device)
  const told = { landings: 0 }
  const programs = cloudViewProgramsOf(
    kit.device,
    DEFAULT_AIR_SHAPE,
    () => {},
    () => told.landings++,
  )
  const wanted = (key: CloudTraceKey = KEY, setup = DIRECT, handed: Handed = {}): CloudDrawn => ({
    part: PART,
    programs,
    setup,
    key,
    hazed: false,
    corners: false,
    maps: {} as CloudDrawn['maps'],
    channel: 0,
    tileLights: undefined,
    ...handed,
  })
  return { ...kit, programs, wanted, last: {}, told }
}

test('after the first image clouds that appear hold no frame: none drawn meanwhile, every view told once their programs land', async () => {
  const { device, land, wanted, last, told } = programsOn(true)
  assert.equal(cloudDrawnWith(last, wanted(), false), undefined, 'nothing drawn yet')
  assert.equal(pipelinesCompiling(device), false, 'no frame held')
  assert.equal(told.landings, 0, 'no still view drawn for them meanwhile')
  await land()
  assert.equal(told.landings, 1, 'told once they landed: every view drawn again')
  const drawn = wanted()
  assert.equal(cloudDrawnWith(last, drawn, false), drawn, 'landed: drawn with them')
})

test('a new key after the first image draws with the old key’s programs until its own land, then swaps', async () => {
  const { device, land, wanted, last, told } = programsOn(true)
  cloudDrawnWith(last, wanted(), false)
  await land()
  const old = wanted()
  assert.equal(cloudDrawnWith(last, old, false), old)
  const next = wanted({ ...KEY, emptySpace: true })
  assert.equal(cloudDrawnWith(last, next, false), old, 'the old key’s programs meanwhile')
  assert.equal(pipelinesCompiling(device), false, 'no frame held')
  assert.equal(told.landings, 1, 'nothing told while they compile')
  await land()
  assert.equal(told.landings, 2, 'their landing told')
  assert.equal(cloudDrawnWith(last, next, false), next, 'swapped as they land')
})

test('the old key’s programs are drawn with this image’s shadow maps, sun channel and lamps, one record an image', async () => {
  const { land, wanted, last } = programsOn(true)
  const old = wanted({ ...KEY, localLights: true }, DIRECT, LAMPS)
  cloudDrawnWith(last, old, false)
  await land()
  assert.equal(cloudDrawnWith(last, old, false), old)
  const handed = { maps: {} as CloudDrawn['maps'], channel: 2, tileLights: {} as GPUBuffer }
  const next = wanted({ ...KEY, localLights: true, emptySpace: true }, DIRECT, handed)
  const drawn = cloudDrawnWith(last, next, false)
  assert.equal(drawn, old, 'the old key’s programs meanwhile')
  assert.equal(drawn!.maps, handed.maps, 'this image’s shadow maps')
  assert.equal(drawn!.channel, 2, 'its sun’s channel')
  assert.equal(drawn!.tileLights, handed.tileLights, 'its lamps’ lists')
})

test('a still camera at the waterline is drawn again once the composition behind the water lands, started after the first image, then rests', async () => {
  const { land, programs, wanted, last, told } = programsOn(true)
  cloudDrawnWith(last, wanted(), false)
  await land()
  // Single-layer water shown since: the composition behind it made ahead, never waited for.
  const drawn = wanted()
  assert.equal(cloudDrawnWith(last, drawn, true), drawn, 'drawn with the programs it has')
  const behind = programs.compose(DIRECT, 'behindWater').pipeline
  assert.equal(behind.ready, false, 'the composition behind the water compiles')
  assert.equal(told.landings, 1, 'nothing drawn for it while it compiles')
  await land()
  assert.equal(behind.ready, true)
  assert.equal(
    told.landings,
    2,
    'told as it lands: the view drawn again, the clouds behind the water in it',
  )
  await land()
  assert.equal(told.landings, 2, 'then at rest')
})

test('the programs last drawn with serve no image whose lamps are gone, nor one of another kind of trace', async () => {
  const { land, wanted, last } = programsOn(true)
  const lit = wanted({ ...KEY, localLights: true }, DIRECT, LAMPS)
  cloudDrawnWith(last, lit, false)
  await land()
  assert.equal(cloudDrawnWith(last, lit, false), lit)
  const next = { ...KEY, localLights: true, emptySpace: true }
  assert.equal(cloudDrawnWith(last, wanted(next, DIRECT, LAMPS), false), lit, 'lamps: it serves')
  assert.equal(cloudDrawnWith(last, wanted(next), false), undefined, 'the lamps gone: none')
  const rebuilt = wanted({ ...KEY, localLights: true }, cloudSetupOf(QUALITY), LAMPS)
  assert.equal(cloudDrawnWith(last, rebuilt, false), undefined, 'another kind of trace')
})

test('a program refused is told settled once, and keeps no view drawn', async () => {
  const { land, wanted, last, told } = programsOn(true, { failCompute: true })
  cloudDrawnWith(last, wanted(), false)
  await land()
  assert.equal(cloudDrawnWith(last, wanted(), false), undefined, 'the tracing refused')
  assert.equal(told.landings, 1, 'settled: one image drawn, nothing owed after')
})

test('before the first image a view’s cloud programs hold the frames, as prepare’s own', async () => {
  const { device, land, programs, told } = programsOn(false)
  assert.equal(cloudProgramsReady(programs, DIRECT, KEY, false, false), false)
  assert.equal(pipelinesCompiling(device), true, 'the first image waits for them')
  await land()
  assert.equal(cloudProgramsReady(programs, DIRECT, KEY, false, false), true)
  assert.equal(pipelinesCompiling(device), false)
  assert.equal(told.landings, 0, 'asked, the first image drawn with them: nothing to tell')
})
