// The directions a still view's probes draw their rays in (`sp.mode.w`, `viewProbeMaxRayDirections` of them in turn) where each probe is traced
// once in a period (`viewProbeAmortizedTracing`). Turned by the image's index alone, a period that shares a divisor with the directions traced
// a probe through the same few for ever: at the period of 4, two of eight. A small lamp stood in them or not, and its light with it. (#1663)
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { viewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.fixture.ts'
import {
  VIEW_PROBE_PARAMS,
  VIEW_PROBE_PARAMS_BYTES,
  viewProbeGeometry,
} from '../../../lighting/bounce/screen/viewProbeLayout.ts'
import { IMAGE_READS } from './imageReads.fixture.ts'
import { createViewProbeParams } from './params.ts'
import { traceScreenShader } from './traceWgsl.ts'

/** The turn of the directions the shipped parameters name at each of the `images` first images, under `options`. */
function turnsOf(options: Record<string, unknown>, images: number) {
  const held = new Uint32Array(VIEW_PROBE_PARAMS.words)
  const queue = {
    writeBuffer: (_: unknown, __: number, words: Uint32Array, first: number, count: number) =>
      held.set(words.subarray(first, first + count), first),
  }
  const settings = viewProbeSettings(options)
  const write = createViewProbeParams(
    { queue } as unknown as GPUDevice,
    { size: VIEW_PROBE_PARAMS_BYTES } as GPUBuffer,
  )
  const geometry = viewProbeGeometry(1920, 1080, settings)
  return Array.from({ length: images }, (_, frame) => {
    write(geometry, settings, { ...IMAGE_READS, history: true, frame })
    return held[VIEW_PROBE_PARAMS.at.mode + 3]!
  })
}

test('a probe traced once in a period goes through every direction as often, whatever the period and their count', () => {
  for (const [period, directions] of [
    [2, 8],
    [3, 8],
    [4, 8],
    [8, 8],
    [10, 8],
    [4, 6],
    [9, 6],
    [5, 1],
  ] as const) {
    const lit = [0, 0, period, 0]
    const { spTracedAt } = shaderRun<{ spTracedAt: (tile: number[], frame: number) => boolean }>(
      traceScreenShader(8, [4, 2], 'none', true, undefined, true),
      ['spTracedAt'],
      { sp: { lit } },
    )
    const turns = turnsOf(
      {
        viewProbeAmortizedTracing: true,
        viewProbeAmortizedTracingPeriod: period,
        viewProbeMaxRayDirections: directions,
      },
      period * directions * 3,
    )
    for (let k = 0; k < 16; k++) {
      const drawn = new Array<number>(directions).fill(0)
      turns.forEach((turn, frame) => {
        if (spTracedAt([k & 3, k >> 2], frame)) drawn[turn]!++
      })
      const of = `period ${period}, ${directions} directions, tile ${k}: ${drawn}`
      assert.deepEqual(drawn, new Array<number>(directions).fill(3), of)
    }
  }
})

test('with every probe traced at every image, or a direction held, the turn is the one it was', () => {
  const images = Array.from({ length: 24 }, (_, frame) => frame)
  assert.deepEqual(
    turnsOf({}, 24),
    images.map((frame) => frame % 8),
  )
  assert.deepEqual(
    turnsOf({ viewProbeAmortizedTracing: true, viewProbeFixedJitterIndex: 5 }, 24),
    images.map(() => 5),
  )
})
