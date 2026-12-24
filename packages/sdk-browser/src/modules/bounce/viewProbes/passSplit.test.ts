// The second half of an image of the view probes in three compute passes (#983): the near
// occlusion with the classification of the first closure's tiles, which read nothing the trace
// writes and write nothing it reads, in a pass of their own encoded before the trace, which waits
// on none of it; the trace; then the pixels. Every kernel the head dispatches is dispatched again
// once an image, over the same groups and grid (`HEAD`, which this test printed on the head's
// code), and no two dispatches the lot puts in another order than the head's share a resource one
// of them writes: each read follows the writes it followed at the head and precedes the others —
// at each level that casts probes, over three closures and over the world's probes with their
// probe cache (`passSplit.fixture.ts`). The occlusion's pass is opened only where a kernel of it
// runs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CLASSIFIED_POINTS } from './integratePassWgsl.ts'
import { encodeFieldOcclusion } from './frame.ts'
import {
  imagePasses,
  probeCache,
  reorderedConflicts,
  threeClosures,
  type World,
} from './passSplit.fixture.ts'
import { tileRuntime, turn } from './tileRuntime.fixture.ts'
import {
  encodeProbeImage,
  probesRuntime,
} from '../../../lighting/deferred/viewProbesRuntime.fixture.ts'

/** The levels that cast probes, as the context names them: `ultra` the one the level `max` draws
 *  at, its defaults'. */
const LEVELS = ['high', 'ultra', 'cinematic'] as const
type Level = (typeof LEVELS)[number]
type WorldName = Level | 'closures' | 'cache'

/** A world an image is cast in: how the tests' titles name it, its context's options and what it
 *  adds to the runtime (`World`). */
interface Cast {
  title: string
  options: Record<string, unknown>
  world?: World
}

/** Each level that casts probes, then the defaults over a view of three closures and over the
 *  world's probes with their probe cache: where the second half of the image reorders the most. */
const WORLDS: Record<WorldName, Cast> = {
  high: { title: 'at high', options: { viewProbes: 'high' } },
  ultra: { title: 'at ultra', options: { viewProbes: 'ultra' } },
  cinematic: { title: 'at cinematic', options: { viewProbes: 'cinematic' } },
  closures: { title: 'over three closures', options: {}, world: threeClosures },
  cache: { title: 'over the probe cache', options: {}, world: probeCache },
}

/** The keys of the dispatches of the second image of each world at the head (`imagePasses`, its
 *  passes one after the other), in the head's order: printed by this test on the head's code
 *  (`TRY keys`, where the keys differ from these) and written here. */
const HEAD: Record<WorldName, string> = {
  high:
    'youngCopy:f1bad023 placeUniform:b65ae204 adaptiveMark:9e56e60e adaptiveSpawn:7aa90fbe ' +
    'adaptiveNumber:824cc582 adaptiveWrite:b2c05d6e probeArgs:b36e6658 screenData:d25fa01f ' +
    'genRays:e776e777 traceScreen:5c9d0a20 traceScene:894788d5 composite:8e75fd6 ' +
    'spatialFilter:94f25c93 spatialFilter:6a6992f4 spatialFilter:680c86cd convert:f5c4a938 ' +
    'fixup:89ceecc5 occlusion:f84addb2 tileInit:439a338c tileClassify:d35e678 ' +
    'tileFinish:15c28f95 integrateSimple:b2c40c27 integrateSampled:386aff6e ' +
    'integrateComplete:2a367064 temporal:a7648890 youngFilter:5a5ae102 youngCopy:195c26d9',
  ultra:
    'youngCopy:f1bad023 placeUniform:b65ae204 adaptiveMark:54f106f adaptiveSpawn:71a3731f ' +
    'adaptiveNumber:824cc582 adaptiveWrite:bf5704cf probeArgs:b36e6658 screenData:d25fa01f ' +
    'genRays:e776e777 traceScreen:5c9d0a20 traceScene:894788d5 composite:8e75fd6 ' +
    'spatialFilter:94f25c93 spatialFilter:6a6992f4 spatialFilter:680c86cd convert:f5c4a938 ' +
    'fixup:1d732a57 occlusion:51a70b32 tileInit:439a338c tileClassify:d35e678 ' +
    'tileFinish:15c28f95 integrateSimple:b2c40c27 integrateSampled:386aff6e ' +
    'integrateComplete:2a367064 temporal:a7648890 youngFilter:5a5ae102 youngCopy:195c26d9',
  cinematic:
    'youngCopy:f1bad023 placeUniform:b65ae204 adaptiveMark:fe522686 adaptiveSpawn:97f267f6 ' +
    'adaptiveNumber:824cc582 adaptiveWrite:45b9a66 probeArgs:b36e6658 screenData:d25fa01f ' +
    'genRays:e776e777 traceScreen:5c9d0a20 traceScene:894788d5 composite:8e75fd6 ' +
    'spatialFilter:94f25c93 spatialFilter:6a6992f4 spatialFilter:680c86cd convert:f5c4a938 ' +
    'fixup:355950da occlusion:51a70b32 tileInit:439a338c tileClassify:d35e678 ' +
    'tileFinish:15c28f95 integrateSimple:b2c40c27 integrateSampled:386aff6e ' +
    'integrateComplete:2a367064 temporal:a7648890 youngFilter:5a5ae102 youngCopy:195c26d9',
  closures:
    'youngCopy:a68a3015 youngCopy:bc30c65 youngCopy:24f196c2 placeUniform:b65ae204 ' +
    'adaptiveMark:54f106f adaptiveSpawn:71a3731f adaptiveNumber:824cc582 adaptiveWrite:bf5704cf ' +
    'probeArgs:b36e6658 screenData:d25fa01f genRays:e776e777 traceScreen:5c9d0a20 ' +
    'traceScene:894788d5 composite:8e75fd6 spatialFilter:94f25c93 spatialFilter:6a6992f4 ' +
    'spatialFilter:680c86cd convert:f5c4a938 fixup:1d732a57 occlusion:51a70b32 tileInit:439a338c ' +
    'tileClassify:d35e678 tileFinish:15c28f95 integrateSimple:b2c40c27 integrateSampled:386aff6e ' +
    'integrateComplete:2a367064 temporal:357d65da youngFilter:f7165316 youngCopy:6bf71460 ' +
    'occlusion:82186602 tileInit:b3cf9c26 tileClassify:ae43b9fb tileFinish:aa4b35b9 ' +
    'integrateSimple:c171f66b integrateSampled:e0919a2 integrateComplete:8ce6df88 ' +
    'temporal:4fb62f70 youngFilter:16e5a2f4 youngCopy:6bb7ec37 occlusion:277c11c6 ' +
    'tileInit:3bed9eeb tileClassify:810ba913 tileFinish:ed4b0cb0 integrateSimple:fe1fa8e7 ' +
    'integrateSampled:415b39b6 integrateComplete:844b2e9c temporal:3c2e4abe youngFilter:ea77ca73 ' +
    'youngCopy:8a74850d',
  cache:
    'youngCopy:f1bad023 placeUniform:b65ae204 adaptiveMark:54f106f adaptiveSpawn:71a3731f ' +
    'adaptiveNumber:824cc582 adaptiveWrite:bf5704cf probeArgs:b36e6658 screenData:d25fa01f ' +
    'clearLobes:8c8dee46 scatterLobes:2c6495 generateLobeTiles:e171e2f2 traceTiles:1c84efef ' +
    'filterMaps:eae83801 fixupMaps:5637771e genRays:e37ea003 traceScreen:5c9d0a20 ' +
    'traceScene:2844e967 composite:8e75fd6 spatialFilter:94f25c93 spatialFilter:6a6992f4 ' +
    'spatialFilter:680c86cd convert:f5c4a938 fixup:1d732a57 occlusion:51a70b32 tileInit:439a338c ' +
    'tileClassify:d35e678 tileFinish:15c28f95 integrateSimple:b2c40c27 integrateSampled:386aff6e ' +
    'integrateComplete:2a367064 temporal:a7648890 youngFilter:5a5ae102 youngCopy:195c26d9',
}

/** The near occlusion alone of a world the diffuse grid gathers, on a view of 64 × 64 at the
 *  head: its pass, its kernel, its grid and its end, printed by this test on the head's code
 *  (`TRY field`) and written here. */
const FIELD = ['Trillion3D view probes', 'occlusion', '8x8', 'end']

/** The images of each world, cast once for the tests that read them. */
const images = new Map<WorldName, ReturnType<typeof imagePasses>>()
function imageAt(name: WorldName) {
  const { options, world } = WORLDS[name]
  if (!images.has(name)) images.set(name, imagePasses(options, world))
  return images.get(name)!
}

/** The kernels of the occlusion's pass, and those of the pixels' pass after the trace. */
const OCCLUSION = new Set([
  'occlusion',
  'occlusionTriangles',
  'tileInit',
  'tileClassify',
  'tileFinish',
])
const PIXELS = new Set<string>([
  'integrateEvery',
  'stochasticOffsets',
  'temporal',
  'youngFilter',
  'youngCopy',
])
for (const point of CLASSIFIED_POINTS) PIXELS.add(point)

test('at max the occlusion and classification precede the trace, the pixels follow', async () => {
  const passes = (await imageAt('ultra')).map((pass) => pass.map(({ entry }) => entry))
  assert.deepEqual(passes.slice(1), [
    ['occlusion', 'tileInit', 'tileClassify', 'tileFinish'],
    [
      'genRays',
      'traceScreen',
      'traceScene',
      'composite',
      'spatialFilter',
      'spatialFilter',
      'spatialFilter',
      'convert',
      'fixup',
    ],
    [
      'integrateSimple',
      'integrateSampled',
      'integrateComplete',
      'temporal',
      'youngFilter',
      'youngCopy',
    ],
  ])
})

for (const level of LEVELS) {
  test(`at ${level} placement, occlusion, trace, pixels: four passes in this order`, async () => {
    const passes = (await imageAt(level)).map((pass) => pass.map(({ entry }) => entry))
    assert.equal(passes.length, 4, JSON.stringify(passes))
    const [, occlusion, trace, pixels] = passes
    assert.ok(occlusion!.includes('tileClassify'), `the occlusion's: ${occlusion}`)
    assert.ok(trace!.includes('traceScreen'), `the trace's: ${trace}`)
    assert.ok(pixels!.includes('temporal'), `the pixels': ${pixels}`)
    assert.ok(
      occlusion!.every((entry) => OCCLUSION.has(entry)),
      `the occlusion's: ${occlusion}`,
    )
    assert.ok(
      trace!.every((entry) => !OCCLUSION.has(entry) && !PIXELS.has(entry)),
      `the trace's: ${trace}`,
    )
    assert.ok(
      pixels!.every((entry) => PIXELS.has(entry)),
      `the pixels': ${pixels}`,
    )
  })
}

for (const name of Object.keys(WORLDS) as WorldName[]) {
  const { title } = WORLDS[name]
  test(`${title} each kernel of the head runs once, on its groups and its grid`, async () => {
    const keys = (await imageAt(name)).flat().map(({ key }) => key)
    const lot = [...keys].sort(),
      head = HEAD[name].split(' ').sort()
    if (lot.join() !== head.join())
      for (let at = 0; at < keys.length; at += 12)
        console.log(`TRY keys ${name} ${at}: ${keys.slice(at, at + 12).join(' ')}`)
    assert.deepEqual(lot, head)
  })

  test(`${title} no two reordered dispatches share a resource one of them writes`, async () => {
    assert.notEqual(HEAD[name], '', 'the head’s keys, to read')
    const image = (await imageAt(name)).flat()
    assert.deepEqual(reorderedConflicts(HEAD[name].split(' '), image), [])
  })
}

/** The device the exact mode runs on: a workgroup of 1024 threads a probe, which the session asks
 *  of the adapter, and the workgroup memory of a device that grants them. */
const exactDevice: World = ({ h }) => {
  Object.assign(h.device.limits, {
    maxComputeInvocationsPerWorkgroup: 1024,
    maxComputeWorkgroupStorageSize: 32768,
  })
}

/** The settings under which no near occlusion is searched and no tile is classified: the exact
 *  mode (`viewProbeExactMode`), and both switched off. */
const NOTHING_AHEAD = [
  { name: 'the exact mode', options: { viewProbeExactMode: true }, world: exactDevice },
  {
    name: 'no occlusion, no classification',
    options: { viewProbeNearOcclusion: false, viewProbeIntegrationTileClassification: false },
  },
]

test('no pass without a dispatch: the exact mode, no occlusion nor classification', async () => {
  for (const { name, options, world } of NOTHING_AHEAD) {
    const image = await imagePasses(options, world)
    const passes = image.map((pass) => pass.map(({ entry }) => entry))
    const told = `${name}: ${JSON.stringify(passes)}`
    assert.equal(passes.length, 3, `the placement, the trace and the pixels alone, ${told}`)
    assert.ok(
      passes.every((pass) => pass.length > 0),
      told,
    )
  }
  assert.deepEqual(
    (await imageAt('ultra')).map((pass) => pass.length > 0),
    [true, true, true, true],
    'at the defaults the placement and the three passes, each dispatching',
  )
})

test("off encodes no pass; the diffuse grid's occlusion is one pass, as the head", async () => {
  const off = await probesRuntime({ viewProbes: 'off' })
  encodeProbeImage(off.rt, off.h.encoder)
  assert.deepEqual(off.h.computePasses, [], 'off')
  const { rt } = tileRuntime({ viewProbes: 'ultra' })
  const taken: string[] = []
  const pass = {
    setPipeline: ({ entryPoint }: { entryPoint: string }) => taken.push(entryPoint),
    setBindGroup() {},
    dispatchWorkgroups: (x: number, y: number) => taken.push(`${x}x${y}`),
    end: () => taken.push('end'),
  }
  const encoder = {
    beginComputePass: ({ label = '' }: GPUComputePassDescriptor) => {
      taken.push(label)
      return pass
    },
  } as unknown as GPUCommandEncoder
  for (let wait = 0; wait < 50 && !encodeFieldOcclusion(rt, encoder); wait++) await turn()
  taken.length = 0
  assert.ok(encodeFieldOcclusion(rt, encoder), 'the kernel landed, the occlusion searched')
  if (taken.join() !== FIELD.join()) console.log(`TRY field: ${JSON.stringify(taken)}`)
  assert.deepEqual(taken, FIELD)
})
