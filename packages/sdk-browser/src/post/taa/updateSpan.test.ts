// The history update's kernels read their render texels from the workgroup's span, which the
// workgroup loads once (`spanText`, `resolveWgsl.ts`), where each pixel read its five from the scene
// colour's buffer: every colour and validity the update stores is the one it stored reading them from
// the buffer, bit for bit — at the render scales the engine draws (all of the history's side to a sixth
// of it), under the jitter, the anti-aliaser's offsets, surfaces moving apart or not, workgroups past
// the history's edge — and no kernel reads the buffer past the span. The span fits the workgroup memory
// every device grants. The update runs in JavaScript from the shipped text.
// Mutants, each red here: the span's slot of a texel transposed (`l.y*${side}+l.x` as
// `l.x*${side}+l.y`): the colours move; a margin of one texel (`SPAN_MARGIN = KERNEL_STEP`): a kernel
// reads the buffer.
import test from 'node:test'
import assert from 'node:assert/strict'
import { GUARANTEED_WORKGROUP_BYTES } from '../../gpu/core/textureLimits.ts'
import { rand3dPcg16 } from '../../materials/graph/noiseHash.fixture.ts'
import { FULL_PRECISION, HALF_PRECISION } from './colorSpaceWgsl.ts'
import { historySampleLaws } from './historyWgsl.ts'
import { REPROJECT_BITS } from './reprojectWgsl.ts'
import { spanSideOf, taaResolveShader } from './resolveWgsl.ts'
import { texture, type Texel } from './stillView.fixture.ts'
import { updateLanesOf, updateTileOf } from './updateTile.ts'
import { updateWorkgroup } from './updateWorkgroup.fixture.ts'
import type { Wave } from './waveOps.ts'

type Update = {
  resolve: (wg: number[], lane: number) => void
  encodeVector: (v: number[]) => number
}

/** A draw in [0, 1) of texel (x, y), the `k`-th. */
const draw = (x: number, y: number, k: number) =>
  ((((x * 73856093) ^ (y * 19349663) ^ (k * 83492791)) >>> 0) % 1000) / 1000

/** The history's size and the render grid's, and the jitter, in render pixels. */
type Frame = { history: number[]; render: number[]; jitter: number[] }
const FRAMES: Frame[] = [
  // Drawn at the history's size: the most render texels a tile's pixels fall in.
  { history: [16, 16], render: [16, 16], jitter: [0.49, -0.49] },
  { history: [16, 16], render: [8, 8], jitter: [-0.3, 0.2] },
  // Tiles past the history's edge.
  { history: [20, 12], render: [11, 7], jitter: [-0.49, -0.05] },
  // A third of the display's side under a history twice it.
  { history: [24, 24], render: [4, 4], jitter: [0.25, 0.3] },
]
const WAVE: Wave = { lanes: 32, pinned: false }
const PROGRAMS = [
  ['plain', taaResolveShader(), undefined],
  ['wave', taaResolveShader(false, 'rgba16float', { wave: WAVE }), WAVE],
] as const

/** A scene colour, a channel past the largest small float at some texels, which a kernel holds below
 *  it. */
const colourAt = ([x, y]: number[]): Texel => [
  draw(x, y, 4) < 0.15 ? 1e5 : 2 * draw(x, y, 0),
  draw(x, y, 1),
  0.5 * draw(x, y, 2),
  0.5 + 0.5 * draw(x, y, 3),
]
/** A reprojection word: its edge (a far surface beside a nearer one where under one), restarting
 *  at some texels. */
const wordAt = ([x, y]: number[]) =>
  (Math.round(255 * Math.min(1, 2 * draw(x, y, 5))) << 8) |
  (draw(x, y, 6) < 0.1 ? REPROJECT_BITS.disoccluded : 0)

/**
 * One image of `program` (its workgroups of `wave`) over `frame`, surfaces apart or not (`apart`),
 * every workgroup's lanes run, from a history and an analysis that vary by texel — the anti-aliaser
 * on, its offsets each code; `later` stands in for what the entries read past the span's loads. The
 * colours and validities stored, and the reprojection words read from the buffer past the loads.
 */
function image(
  [, program, wave]: (typeof PROGRAMS)[number],
  { history, render, jitter }: Frame,
  apart: number,
  later: object = {},
) {
  const [width, height] = history,
    [across, down] = render
  const laws = historySampleLaws(1)
  const past = {
    color: texture(width, height, (x, y) => [draw(x, y, 7), 0.4 * draw(x, y, 8), 0.3, 1]),
    validity: texture(width, height, (x, y) => [0.5 + 0.5 * draw(x, y, 9), 0, 0, 0]),
  }
  const next = {
    color: texture(width, height, () => [0, 0, 0, 0]),
    validity: texture(width, height, () => [0, 0, 0, 0]),
  }
  const view = new Proxy<Record<string, number[]>>(
    {
      viewport: [width, height, 1 / width, 1 / height],
      render: [across, down, 1 / across, 1 / down],
      jitter: [...jitter, 0, 0],
      draws: [7, 0, 0, 0],
      history: [laws.samples, laws.hysteresis, laws.rejectedDrop, laws.movingDrop],
      fraction: [laws.speedInverse, 1, 0, 0],
      shadingStep: [1, 1, across, down],
      preExposure: [1, 1, 0, 0],
      // The anti-aliaser on, the kernel moving its far neighbour.
      quality: [0, 1, 1, 0],
      layers: [0, 0, apart, 0],
    },
    { get: (fields, name: string) => fields[name] ?? [0, 0, 0, 0] },
  )
  const vectorWords: number[] = []
  let words = 0
  const update = updateWorkgroup<Update>(
    program,
    ['resolve', 'encodeVector'],
    {
      rand3dPcg16,
      view,
      history: past.color,
      validityHistory: past.validity,
      historyResurrected: past.color,
      validityResurrected: past.validity,
      historySampler: {},
      historyOut: next.color,
      validityOut: next.validity,
      sceneColorAt: colourAt,
      sceneWordAt: wordAt,
      vectors: { load: ([x, y]: number[]) => [vectorWords[y * across + x], 0, 0, 0] },
      antiAliasing: {
        load: ([x, y]: number[]) => [
          Math.floor(256 * draw(x, y, 10)),
          Math.floor(256 * draw(x, y, 11)),
          0,
          0,
        ],
      },
      analysisAt: ([x, y]: number[]) => [
        0.3 * draw(x, y, 12),
        draw(x, y, 13),
        0.2 * draw(x, y, 14),
        0,
      ],
      textureSampleLevel: (t: ReturnType<typeof texture>, _s: unknown, uv: number[]) =>
        t.sample(uv),
      textureStore: (t: ReturnType<typeof texture>, p: number[], value: Texel) => t.store(p, value),
    },
    {
      size: updateLanesOf(wave),
      later: { sceneWordAt: (c: number[]) => (words++, wordAt(c)), ...later },
    },
  )
  for (let y = 0; y < down; y++)
    for (let x = 0; x < across; x++)
      vectorWords.push(
        update.encodeVector([0.03 * (draw(x, y, 15) - 0.5), 0.03 * (draw(x, y, 16) - 0.5)]),
      )
  const [tileX, tileY] = updateTileOf(wave)
  let lanes = 0
  for (let wy = 0; wy * tileY < height; wy++)
    for (let wx = 0; wx * tileX < width; wx++) {
      update.workgroup([wx, wy, 0])
      lanes += updateLanesOf(wave)
    }
  return { color: next.color.texels, validity: next.validity.texels, words, lanes }
}

/** Each frame's name. */
const nameOf = ({ history, render }: Frame, apart: number) =>
  `history ${history.join('×')}, render ${render.join('×')}, apart ${apart}`

test('the update stores every colour and validity it stored reading its kernels from the scene buffer, bit for bit', () => {
  for (const run of PROGRAMS)
    for (const frame of FRAMES)
      for (const apart of [0, 1]) {
        const name = `${run[0]}, ${nameOf(frame, apart)}`
        const span = image(run, frame, apart)
        // The update as it was: every texel of its kernels read from the buffer.
        const buffer = image(run, frame, apart, { spanSlot: () => -1 })
        assert.deepEqual(span.color, buffer.color, `${name}: colours`)
        assert.deepEqual(span.validity, buffer.validity, `${name}: validities`)
      }
})

test('no kernel reads the scene buffer past the span, at every render scale the engine draws', () => {
  const read = () => {
    throw new Error('a kernel read the scene colour from the buffer')
  }
  for (const run of PROGRAMS)
    for (const frame of FRAMES)
      for (const apart of [0, 1]) {
        // The span loaded by the workgroup alone; past it, the buffer's words are the pixel's own.
        const { words, lanes } = image(run, frame, apart, {
          loadSpan: () => {},
          sceneColorAt: read,
        })
        assert.equal(words, lanes, `${run[0]}, ${nameOf(frame, apart)}: one word a pixel, its own`)
      }
})

test('the span fits the workgroup memory every device grants, in every program of the update', () => {
  const BYTES: Record<string, number> = { vec4f: 16, vec4h: 8, u32: 4 }
  for (const wave of [
    undefined,
    { lanes: 16, pinned: true },
    WAVE,
    { lanes: 64, pinned: false },
  ] as const)
    for (const precision of [FULL_PRECISION, HALF_PRECISION])
      for (const half of [false, true]) {
        const text = taaResolveShader(false, 'rgba16float', { wave, precision, half })
        const declared = [...text.matchAll(/var<workgroup> (\w+):array<(\w+),(\d+)>;/g)]
        const [side, rows] = spanSideOf(wave)
        for (const name of ['spanColor', 'spanWord'])
          assert.equal(Number(declared.find((d) => d[1] === name)?.[3]), side * rows, name)
        const bytes = declared.reduce(
          (sum, [, , type, count]) => sum + BYTES[type] * Number(count),
          0,
        )
        assert.ok(
          bytes <= GUARANTEED_WORKGROUP_BYTES,
          `${wave?.lanes ?? 'plain'} ${precision.F}: ${bytes}`,
        )
      }
})
