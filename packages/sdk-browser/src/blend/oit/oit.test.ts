import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ORDER_INDEPENDENT_TRANSLUCENCY_RULES as RULES,
  oitSampleCount,
} from '../../../../sdk-core/src/contracts/orderIndependentTranslucencyOptions.ts'
import { variantOfBlend, transmitBase, WATER_BASE, pipelineBase } from '../plan/planCull.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { packLight } from '../../gpu/core/smallFloatWgsl.ts'
import { unpackLightWord } from '../../gpu/core/smallFloat.ts'
import { wordViews } from '../../gpu/core/wordViews.ts'
import {
  oitDebugOffset,
  oitHeadWords,
  oitNodesFitting,
  oitParams,
  oitPoolCeiling,
  oitPoolMinimum,
  oitPoolWords,
  oitSamplesFitting,
  oitSplit,
  OIT_CLEAR_BYTES,
  OIT_DEBUG_WORDS,
  OIT_GLOBAL_WORDS,
  OIT_HEADER_WORDS,
  OIT_LIST_BOUND,
  OIT_NODE_WORDS,
  OIT_SLOT_WORDS,
  OIT_NO_CURSOR,
  OIT_PARAMS,
} from './oitLayout.ts'
import { OIT_PIXEL_BYTES, readOitPixel } from './oitDebug.ts'
import { oitDebugLines } from './oitDebugView.ts'
import { oitPipelineSet, oitRank } from './oitPipelines.ts'
import { grantsOit } from './oitDevice.ts'
import { BLEND_SAMPLED_TEXTURES_ALL } from '../../gpu/core/stageLimits.fixture.ts'

test('the settings carry their defaults', () => {
  const defaults = Object.fromEntries(Object.entries(RULES).map(([k, r]) => [k, r.default]))
  assert.deepEqual(defaults, {
    sortedTranslucentPixels: false,
    sortedTranslucentPixelsEnabled: true,
    oitPassType: 3,
    oitMaxSampleCount: 4,
    oitMethod: 1,
    oitTransmittanceThreshold: 0.05,
    oitDebug: 0,
    oitDebugCursorX: -1,
    oitDebugCursorY: -1,
  })
})

test('the samples a pixel keeps are the largest square at most the count asked, from 1 to 16', () => {
  const kept = [1, 2, 3, 4, 5, 8, 9, 15, 16, 40, 0].map(oitSampleCount)
  assert.deepEqual(kept, [1, 1, 1, 4, 4, 4, 9, 9, 16, 16, 1])
})

test('the cpu twin reads the engine packed light word back within the mantissa kept', () => {
  const { packLight: pack } = shaderRun<{ packLight: (c: number[]) => number }>(
    wgslModule(packLight),
    ['packLight'],
    {},
  )
  for (const rgb of [
    [0, 0, 0],
    [1, 0.5, 0.25],
    [120.5, 3.3, 0.01],
    [65000, 1, 1],
  ]) {
    const back = unpackLightWord(pack(rgb))
    rgb.forEach((v, c) => {
      const kept = c === 2 ? 2 ** -5 : 2 ** -6
      assert.ok(Math.abs(back[c]! - v) <= v * kept + 1e-4, `${rgb} channel ${c}: ${back[c]}`)
    })
  }
})

test('the buffers are the globals, the headers and some slots; the other slots, the pool and the figures of a pixel', () => {
  assert.equal(OIT_HEADER_WORDS, 9)
  assert.equal(OIT_LIST_BOUND, 256)
  assert.equal(OIT_NODE_WORDS, OIT_SLOT_WORDS + 1)
  assert.equal(
    oitHeadWords(100, 3),
    OIT_GLOBAL_WORDS + 100 * (OIT_HEADER_WORDS + 3 * OIT_SLOT_WORDS),
  )
  assert.equal(
    oitPoolWords(100, 4, 3, 400),
    100 * OIT_SLOT_WORDS + 400 * OIT_NODE_WORDS + OIT_DEBUG_WORDS,
  )
  // Only the pass's node count is cleared after a pass: the combination resets the words of the pixels it reads.
  assert.equal(OIT_CLEAR_BYTES, 4)
  assert.equal(oitDebugOffset(100, 4, 3, 400) + OIT_PIXEL_BYTES, oitPoolWords(100, 4, 3, 400) * 4)
  // The pool starts at its minimum and grows on the demand counted; a pixel's list bounds what it can ask.
  assert.equal(oitPoolMinimum(100), 1024)
  assert.equal(oitPoolMinimum(80000), 10000)
  assert.equal(oitPoolCeiling(100, 4), 100 * 252)
  // The largest pool a buffer holds: one node more would not fit.
  const bytes = oitPoolWords(100, 4, 3, 1000) * 4
  assert.equal(oitNodesFitting(100, 4, 3, bytes), 1000)
  assert.ok(oitPoolWords(100, 4, 3, 1001) * 4 > bytes)
  // The slots are split over two buffers so that the samples asked fit: 1080p with 4 samples is 166 MB of slots, over a 128 MiB binding.
  const pixels = 1920 * 1080
  const limit = 128 * 1024 * 1024
  const low = oitSplit(pixels, 4, limit)
  assert.ok(low > 0 && low < 4, `${low}`)
  assert.ok(oitHeadWords(pixels, low) * 4 <= limit)
  assert.ok(oitPoolWords(pixels, 4, low, oitPoolMinimum(pixels)) * 4 <= limit)
  assert.equal(oitSamplesFitting(pixels, 4, limit), 4)
  // Sixteen samples do not fit two such buffers: the most that do are kept, a square.
  assert.ok(oitSamplesFitting(pixels, 16, limit) < 16 && oitSamplesFitting(pixels, 16, limit) >= 4)
  assert.equal(oitSamplesFitting(pixels, 16, limit * 4), 16)
  assert.equal(oitSamplesFitting(100000, 4, 1000), 0)
  assert.equal(oitSplit(100000, 4, 1000), -1)
  const words = wordViews(new ArrayBuffer(OIT_PARAMS.words * 4))
  oitParams(words, 10, 60, 4, 3, 200, 0.05, OIT_NO_CURSOR)
  const at = OIT_PARAMS.at
  assert.deepEqual(
    [
      words.u[at.pitch],
      words.u[at.samples],
      words.u[at.pixels],
      words.u[at.nodes],
      words.u[at.low],
    ],
    [10, 4, 60, 200, 3],
  )
  assert.equal(words.u[at.cursor], OIT_NO_CURSOR)
  assert.equal(words.f[at.threshold], Math.fround(0.05))
})

test('the figures of a pixel are read back with the depth un-negated', () => {
  const words = new Uint32Array(OIT_DEBUG_WORDS)
  const floats = new Float32Array(words.buffer)
  words[0] = 2
  words[1] = 5
  floats[2] = -0.25
  words[3] = 0x7ff
  words[4] = 0
  floats[5] = -0.5
  const figures = readOitPixel(words, 4)
  assert.equal(figures.count, 4)
  assert.equal(figures.samples.length, 2)
  assert.equal(figures.samples[0]!.depth, 0.25)
  assert.equal(OIT_PIXEL_BYTES, words.byteLength)
  const lines = oitDebugLines(1, 4, 3, 2, [10, 20], figures)
  assert.ok(lines.global[0]!.endsWith('MLAB'))
  assert.ok(lines.own.includes('Sample Count: 4 4'))
  const metres = oitDebugLines(1, 4, 3, 2, [10, 20], figures, (z) => z * 100)
  assert.ok(metres.own.includes('Depth 25.0000'))
})

test('the plan ranks the pixels sort are the normal and additive blends alone', () => {
  const forward = 'forward' as const
  assert.ok(oitRank(pipelineBase('normal', forward)))
  assert.ok(oitRank(pipelineBase('additive', forward) + 2))
  for (const mode of ['subtractive', 'multiply', 'alphaComposite', 'alphaHoldout'] as const)
    assert.ok(!oitRank(pipelineBase(mode, forward)), mode)
  assert.ok(!oitRank(transmitBase(false, false)))
  assert.ok(!oitRank(WATER_BASE))
  assert.ok(variantOfBlend('normal', forward) >= 0)
})

test('the pass that blends leaves the ranks the sorted pass has a pipeline for to that pass, which draws those alone', () => {
  const pipeline = {} as GPURenderPipeline
  const set = { at: () => pipeline, skips: (rank: number) => rank === 9 }
  const oit = oitPipelineSet((rank) => (rank === 3 ? pipeline : undefined))
  const apart = oit.apart(set)
  assert.equal(oit.apart(set), apart)
  assert.deepEqual(
    [2, 3, 9].map((rank) => apart.skips!(rank)),
    [false, true, true],
  )
  assert.deepEqual(
    [2, 3, 9].map((rank) => oit.collects.skips!(rank)),
    [true, false, true],
  )
})

test('a device grants the sorted translucency from ten storage buffers a fragment stage, and the collect’s depth beside the blends’ textures', () => {
  // The sampled textures of the blends with every feature granted: the collect's depth among them.
  const textures = { maxSampledTexturesPerShaderStage: BLEND_SAMPLED_TEXTURES_ALL }
  const device = (limits: Record<string, number>) => ({ limits }) as unknown as GPUDevice
  assert.ok(!grantsOit(device({ maxStorageBuffersPerShaderStage: 9, ...textures })))
  assert.ok(!grantsOit(device({ maxStorageBuffersPerShaderStage: 8, ...textures })))
  assert.ok(grantsOit(device({ maxStorageBuffersPerShaderStage: 10, ...textures })))
  const own = { maxStorageBuffersPerShaderStage: 10, maxStorageBuffersInFragmentStage: 8 }
  assert.ok(!grantsOit(device({ ...own, ...textures })))
  // WebGPU's sixteen: the blends' group holds sixteen, the collect's depth would be a seventeenth — unless the object shadow's read folds
  // it into its packed table (`foldsDepth`).
  const sixteen = device({
    maxStorageBuffersPerShaderStage: 10,
    maxSampledTexturesPerShaderStage: 16,
  })
  assert.ok(!grantsOit(sixteen), 'the buffers granted, the depth not: nothing sorts')
  assert.ok(grantsOit(sixteen, true), 'the depth folded into the packed table')
})
