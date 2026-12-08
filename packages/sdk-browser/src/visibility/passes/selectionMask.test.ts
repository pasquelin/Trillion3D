// The selection's mask: its rows are the chosen roots' the image decoded; its vertices land where
// the camera's unjittered matrix puts them, in the rectangle's own pixels; its stages cut as the
// raster does and say where the scene shows the selection; an image whose visibility drew nothing
// draws no mask.
import test from 'node:test'
import assert from 'node:assert/strict'
import { transformHomogeneousPoint } from '../../../../math/src/vector/vector.ts'
import { clipPixelX, clipPixelY } from '../../../../math/src/projection/clip.ts'
import { selectionClip, selectionMasksOf } from './selectionMask.ts'
import { SELECTION_HEAD_WGSL, SELECTION_ROWS_WGSL } from './selectionRowsWgsl.ts'
import { visSelectionShader } from './selectionMaskWgsl.ts'
import { jitterViewProjection, taaJitter } from '../../post/taa/jitter.ts'
import { nearly } from '../../../../math/src/float/near.fixture.ts'
import { sceneDepthLimit } from '../../../../math/src/wgsl/sampling.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'

/** A perspective-like view-projection, column-major: x and y scaled, w the depth. */
const MATRIX = Float64Array.from([1.2, 0, 0, 0, 0, 1.6, 0, 0, 0, 0, 0.1, 1, 0.3, -0.2, 0.5, 2])

/** The clip position of `p` by the column-major `m`. */
const clipOf = (m: ArrayLike<number>, [x, y, z]: number[]) =>
  transformHomogeneousPoint([0, 0, 0, 0], m, x!, y!, z!)

/** The display pixel (y down) a clip position lands at over a `width × height` square. */
const pixelOf = ([x, y, , w]: number[], width: number, height: number) => [
  clipPixelX(x!, w!, width),
  clipPixelY(y!, w!, height),
]

test('a vertex lands in the rectangle where the camera’s unjittered matrix puts it on the display, whatever the jitter', () => {
  const target = [640, 360],
    display = [1280, 720],
    rect = [300, 120, 700, 380]
  const [rw, rh] = [rect[2]! - rect[0]!, rect[3]! - rect[1]!]
  const clip = new Float64Array(4)
  for (let k = 0; k < 17; k++) {
    const jitter = taaJitter(k, new Float64Array(2), 17)
    const jittered = jitterViewProjection(
      new Float64Array(16),
      MATRIX,
      jitter[0]!,
      jitter[1]!,
      target[0]!,
      target[1]!,
    )
    selectionClip(clip, jitter, target, display, rect)
    for (const point of [
      [0.1, 0.2, 1],
      [-0.4, 0.3, 2],
      [0.7, -0.5, 3],
    ]) {
      const p = clipOf(jittered, point)
      const cropped = [
        p[0]! * clip[0]! + clip[2]! * p[3]!,
        p[1]! * clip[1]! + clip[3]! * p[3]!,
        0,
        p[3]!,
      ]
      const [x, y] = pixelOf(cropped, rw, rh)
      const [ux, uy] = pixelOf(clipOf(MATRIX, point), display[0]!, display[1]!)
      assert.ok(
        nearly(x!, ux! - rect[0]!, 1e-9) && nearly(y!, uy! - rect[1]!, 1e-9),
        `${k} ${point}`,
      )
    }
  }
})

test('the rows listed are the chosen roots’ the image decoded, both rasters’, an instance a batch, never a stale or empty row', () => {
  // Room for eight records: three software clusters from the bottom, two hardware ones from the top;
  // rows 3 to 5 hold an older image's pages, of a chosen root too.
  const cap = 8
  const visible = new Array(16 + 3 * cap).fill(0)
  visible[0] = 3
  visible[1] = 2
  const page = (placement: number, indexCount: number) => ({ placement, indexCount })
  const pages = [
    page(1, 30),
    page(2, 30),
    page(4, 0),
    page(1, 30),
    page(1, 30),
    page(1, 30),
    page(4, 12),
    page(33, 9),
  ]
  const selected = [(1 << 1) | (1 << 4), 1 << 1]
  const drawn = new Array(4 + cap * 2).fill(7)
  // Sixteen corners an instance, two at most a row (the selection's words 12 and 13).
  const selection = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [2, 16, 0, 0],
  ]
  const rowsArgs = new Uint32Array(4).fill(7)
  const { selectionRowsHead } = shaderRun<{ selectionRowsHead: () => void }>(
    SELECTION_HEAD_WGSL,
    ['selectionRowsHead'],
    { visible, drawn, selection, rowsArgs },
  )
  const { selectionRows } = shaderRun<{ selectionRows: (id: number[], n: number[]) => void }>(
    SELECTION_ROWS_WGSL,
    ['selectionRows'],
    { visible, pages, selected, drawn, selection },
  )
  selectionRowsHead()
  assert.deepEqual([...rowsArgs.slice(0, 3)], [1, 1, 1], 'a workgroup for the five rows listed')
  for (let t = 0; t < cap; t++) selectionRows([t, 0, 0], [1, 1, 1])
  assert.deepEqual(drawn.slice(0, 4), [16, 4, 0, 0], 'sixteen corners, four instances')
  // Row 0 (30 corners: two batches), row 6 (12: one), row 7 (9: one), each entry `row · 2 + batch`.
  assert.deepEqual(
    drawn.slice(4, 8).sort((a, b) => a - b),
    [0, 1, 12, 14],
  )
})

test('the rows’ dispatch covers the rows the image listed, both rasters’, not the list’s room', () => {
  // Room for 200 records, 40 software and 30 hardware listed: two workgroups of 64 rows.
  const cap = 200
  const visible = new Array(16 + 3 * cap).fill(0)
  visible[0] = 40
  visible[1] = 30
  const rowsArgs = new Uint32Array(4)
  const drawn = new Array(8).fill(7)
  const selection = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [2, 16, 0, 0],
  ]
  shaderRun<{ selectionRowsHead: () => void }>(SELECTION_HEAD_WGSL, ['selectionRowsHead'], {
    visible,
    drawn,
    selection,
    rowsArgs,
  }).selectionRowsHead()
  assert.deepEqual([...rowsArgs.slice(0, 3)], [2, 1, 1])
  assert.deepEqual(drawn.slice(0, 5), [16, 0, 0, 0, 7], 'the head alone written')
})

test('the selection’s stages draw their own rows and read the shared depth rule', () => {
  const text = visSelectionShader()
  const vertex = text.slice(
    text.indexOf('fn vis_selection_vs'),
    text.indexOf('fn vis_selection_fs'),
  )
  assert.ok(vertex.includes('let at=selectionBatch(instanceIndex);'), 'its own list, not the slots')
  assert.ok(text.includes(sceneDepthLimit.text), 'the depth rule of the guides, shared')
  assert.ok(text.includes('fn selectionDraws('), 'the selection never hides itself')
})

test('an image whose visibility drew nothing draws no mask', () => {
  const rt = { gpu: {}, vis: {}, run: { depthDrawn: false } } as never
  assert.equal(
    selectionMasksOf(rt).draw({} as GPUCommandEncoder, {} as GPUBuffer, [0, 0, 8, 8], 0),
    undefined,
  )
})
