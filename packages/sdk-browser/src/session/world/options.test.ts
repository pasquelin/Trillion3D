// What a page names when it creates a world reaches every session the world opens: the session's
// own options, the exposure's curves, the pools; and the world's published options are those it
// takes, the explorer's own left out.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sessionOptions, type WorldOptions } from './options.ts'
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
