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
import { traceSceneShader } from './traceSceneWgsl.ts'
import { traceMeshShader } from './traceMeshWgsl.ts'

const { at } = VIEW_PROBE_PARAMS

/** The word `word` of the shipped parameters at each of the `images` first images a view casts, under `options`: the turn of the
 *  directions. Its noise's clock reads `clock` of them. */
function turnsOf(
  options: Record<string, unknown>,
  images: number,
  { word = at.mode + 3, clock = (cast: number) => cast } = {},
) {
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
  return Array.from({ length: images }, (_, cast) => {
    write(geometry, settings, { ...IMAGE_READS, frame: clock(cast), cast, sequence: cast })
    return held[word]!
  })
}

/** Whether the shipped trace takes the tile `k` of the four by four at an image, each traced once in `period`. */
function turnIn(period: number) {
  const { spTracedAt } = shaderRun<{ spTracedAt: (tile: number[], frame: number) => boolean }>(
    traceScreenShader(8, [4, 2], 'none', true, undefined, true),
    ['spTracedAt'],
    { sp: { lit: [0, 0, period, 0] } },
  )
  return (k: number, image: number) => spTracedAt([k & 3, k >> 2], image)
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
    const traced = turnIn(period)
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
        if (traced(k, frame)) drawn[turn]!++
      })
      const of = `period ${period}, ${directions} directions, tile ${k}: ${drawn}`
      assert.deepEqual(drawn, new Array<number>(directions).fill(3), of)
    }
  }
})

test('every tile is traced once in a period whatever its noise’s clock does: frozen, begun again, held', () => {
  const clocks = [() => 0, (cast: number) => cast % 3, (cast: number) => (cast < 9 ? cast : 0)]
  for (const period of [4, 10]) {
    const traced = turnIn(period)
    const options = { viewProbeAmortizedTracing: true, viewProbeAmortizedTracingPeriod: period }
    for (const clock of clocks) {
      const casts = turnsOf(options, period * 4, { word: at.lit + 3, clock })
      for (let k = 0; k < 16; k++) {
        const images = casts.flatMap((cast, image) => (traced(k, cast) ? [image] : []))
        const once = Array.from({ length: 4 }, (_, n) => images[0]! + n * period)
        assert.deepEqual(images, once, `period ${period}, tile ${k}`)
      }
    }
  }
})

test('a probe traced once in a period meets every one of its marches’ eight noises as often, past the screen too', () => {
  for (const period of [2, 3, 4, 8, 10]) {
    const options = { viewProbeAmortizedTracing: true, viewProbeAmortizedTracingPeriod: period }
    const words = turnsOf(options, period * 16, { word: at.frames + 1, clock: () => 0 })
    for (let phase = 0; phase < period; phase++) {
      const drawn = new Array<number>(8).fill(0)
      for (let image = phase; image < words.length; image += period) drawn[words[image]! % 8]!++
      const met = new Array<number>(8).fill(2)
      assert.deepEqual(drawn, met, `period ${period}, phase ${phase}: ${drawn}`)
    }
  }
  const moved = /spRayNoiseTexel\(index,t\)\+vec2u\(sp\.frames\.y%SP_TILE_JITTERS,0u\)/
  const texts = (amortized: boolean) => [
    traceSceneShader(8, [4, 2], false, [], undefined, false, amortized),
    traceMeshShader(8, [4, 2], false, undefined, amortized),
  ]
  assert.ok(texts(true).every((text) => moved.test(text)))
  assert.ok(texts(false).every((text) => !text.includes('sp.frames.y')))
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
