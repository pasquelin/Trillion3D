// What a page names when it creates a world reaches every session the world opens: the session's
// own options, the exposure's curves, the pools; and the world's published options are those it
// takes, the explorer's own left out.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sessionOptions, type WorldOptions } from './options.ts'
import type { MeasuredWorldOptions } from '../options.ts'
import { sessionPools, worldPools } from './budget.ts'
import {
  EXPLORER_OPTIONS_SCHEMA,
  WORLD_OPTIONS_SCHEMA,
} from '../../../../sdk-core/src/llm/explorerOptionsSchema.ts'

const MIB = 1024 * 1024

test('the options a page names at a world’s creation reach every session it opens', () => {
  const given: WorldOptions = {
    maxTextureUploadMsPerFrame: 2.5,
    preload: 'all',
    stageProfile: true,
    diagnosticDetail: 'trace',
    exposureCurve: [
      [0, 0],
      [10, 1],
    ],
    localExposureHighlightContrastCurve: [[0, 1]],
    localExposureShadowContrastCurve: [[0, 0.5]],
  }
  const opened = sessionOptions(given, {})
  for (const [field, value] of Object.entries(given))
    assert.deepEqual(opened[field as keyof typeof opened], value, field)
  assert.equal(sessionOptions({}, {}).preload, undefined, 'none named: the session’s own default')
})

/** Every option a world takes that no session types, each named: a new one is a compile error
 *  here until it is decided. */
const WORLD_ONLY: Required<
  Pick<WorldOptions, Exclude<keyof WorldOptions, keyof MeasuredWorldOptions>>
> = {
  controls: 'orbit',
  device: {} as GPUDevice,
  physics: true,
  quality: { preset: 'smooth' },
  debug: true,
  loadingIndicator: true,
}

test('every option a session types reaches it; the world’s own and the explorer’s own never do', () => {
  // The cube and the metering mask a page names at creation, which the sessions once never saw.
  const cube = { faces: [] } as unknown as NonNullable<WorldOptions['ambientCubemap']>
  const mask = { width: 1, height: 1 } as NonNullable<WorldOptions['exposureMeterMask']>
  const given = sessionOptions({ ambientCubemap: cube, exposureMeterMask: mask }, {})
  assert.equal(given.ambientCubemap, cube)
  assert.equal(given.exposureMeterMask, mask)
  const explorers = { manifestUrl: 'a.json', scope: 'x', importedLights: true, replicaCount: 4 }
  const tests = { slotFloor: 1 }
  const opened = sessionOptions(
    { ...WORLD_ONLY, ...explorers, ...tests, clearColor: 0 } as WorldOptions,
    {},
  )
  for (const name of [
    ...Object.keys(WORLD_ONLY),
    'scope',
    'replicaCount',
    'clearColor',
    'slotFloor',
  ])
    assert.ok(!(name in opened), name)
  assert.deepEqual([opened.manifestUrl, opened.importedLights], ['', false], 'the world’s own')
  assert.equal(sessionOptions({}, {}).interactive, true, 'a world draws its own loop')
  assert.equal(sessionOptions({ interactive: false }, {}).interactive, false)
})

test('the pools a page names at a world’s creation are the ones its sessions are asked to hold', () => {
  const pools = worldPools({ geometryPoolBytes: 300 * MIB, texturePoolBytes: 200 * MIB })
  const opened = sessionPools(pools)
  assert.deepEqual([opened.geometryPoolBytes, opened.texturePoolBytes], [300 * MIB, 200 * MIB])
  assert.deepEqual(
    [sessionPools(worldPools()).geometryPoolBytes, worldPools().texturePool],
    [undefined, undefined],
    'none named: the split of the GPU total',
  )
})

test('a world’s published options are the explorer’s but those of the one scene it opens', () => {
  const world = Object.keys(WORLD_OPTIONS_SCHEMA.properties)
  for (const own of ['manifestUrl', 'scope', 'importedLights', 'replicaCount', 'clearColor'])
    assert.ok(!world.includes(own), own)
  for (const passed of ['geometryPoolBytes', 'texturePoolBytes', 'maxTextureUploadMsPerFrame'])
    assert.ok(world.includes(passed), passed)
  assert.equal(world.length, Object.keys(EXPLORER_OPTIONS_SCHEMA.properties).length - 5)
})
