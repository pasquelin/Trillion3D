// A display pixel's temporal anti-aliasing read from its own programs (#1598), the pure part: the
// instrument asked; the history update's and the shading rejection's programs as the engine makes
// them, rewritten for one pixel — every note where its cut stands, the entry stopped before its
// stores, the lane or the tile the pixel's — and recognised by what their text holds; the words
// decoded, and the lines telling why a grid texel stands still or not and what the update weighed.
// Mutants, each red here: a note written after its cut where it goes before; the entry left at its
// lanes or its tile (`wg`) unchanged; the update's span left the workgroup's (`spanOf`), of which one
// lane loads three or four slots; the stop put after the stores; a word read from another slot;
// a texel standing still under a layer whose motion is not drawn.
import test from 'node:test'
import assert from 'node:assert/strict'
import { taaResolveShader } from '../../../packages/sdk-browser/src/post/taa/resolveWgsl.ts'
import { rejectShadingShader } from '../../../packages/sdk-browser/src/post/taa/rejectionWgsl.ts'
import { HDR_FORMAT } from '../../../packages/sdk-browser/src/scene/targetFormats.ts'
import { readInstrument } from './vanPoseReport.ts'
import { kindOfCode } from './taaPixelCapture.ts'
import {
  R,
  rewriteRejection,
  rewriteUpdate,
  U,
  UPDATE_WORDS,
  REJECT_WORDS,
} from './taaPixelText.ts'
import { rejectionLines, rejectionOf, stillWhy, updateLines, updateOf } from './taaPixelReport.ts'

const UPDATE = taaResolveShader(false, HDR_FORMAT, { half: true })
const WAVE = taaResolveShader(false, HDR_FORMAT, { wave: { lanes: 32, pinned: true } })
const REJECTION = rejectShadingShader('rgba8unorm')

test('the TAA pixel is asked by its display pixel, at the segments named', () => {
  assert.deepEqual(readInstrument('taa-pixel:1565,380', 'still 00,still 03'), {
    kind: 'taa-pixel',
    pixel: [1565, 380],
    at: ['still 00', 'still 03'],
  })
  for (const kind of ['taa-pixel', 'taa-pixel:1', 'taa-pixel:1,2:3'])
    assert.throws(() => readInstrument(kind, 'a'), /BENCH_INSTRUMENT/, kind)
})

test('the update and the rejection are told by their text, no other program', () => {
  assert.equal(kindOfCode(UPDATE), 'update')
  assert.equal(kindOfCode(WAVE), 'update')
  assert.equal(kindOfCode(REJECTION), 'reject')
  assert.equal(kindOfCode('fn main(){}'), null)
})

/** The lines of `code`, and the index of the first that begins (indentation aside) with `start`. */
const lineOf = (code: string, start: string) =>
  code.split('\n').findIndex((l) => l.trimStart().startsWith(start))

test('the update runs one lane for the display pixel, every cut noted before its line, stopped at dither before its stores', () => {
  for (const program of [UPDATE, WAVE]) {
    const { code, entry, missing } = rewriteUpdate(program)
    assert.equal(entry, 'taaUpdatePixel')
    assert.deepEqual(missing, [])
    const lines = code.split('\n')
    const at = lineOf(code, 'fn taaUpdatePixel(')
    assert.equal(lines[at - 1], '@compute @workgroup_size(1)')
    assert.equal(lineOf(code, 'fn resolve('), -1)
    assert.ok(lineOf(code, 'let hp=taaHistoryPixel();') > at)
    // One lane loads no workgroup's span: the span is empty, every kernel texel read from the buffer.
    assert.ok(lineOf(code, 'let span=TaaSpan(vec2i(1),vec2i(0));') > at)
    assert.equal(lineOf(code, 'let span=spanOf('), -1)
    // A note before its cut: the weights' before `// @cut weights`, the head's before `// @cut head`.
    assert.equal(
      lineOf(code, `taaF(${U.hysteresis}u,f32(hysteresis))`),
      lineOf(code, '// @cut weights') - 1,
    )
    assert.equal(lineOf(code, `taaP(${U.hp}u,hp)`), lineOf(code, '// @cut head') - 1)
    // Stopped at dither: its note, then a return, before any store of the frame.
    const stop = lines.indexOf(' return;}')
    assert.ok(stop > 0 && lineOf(code, `{ taaF(${U.color}u`) === stop - 1)
    assert.ok(stop < lineOf(code, 'if(all(hp<vec2i(textureDimensions(historyOut))))'))
    assert.equal(lineOf(code, '// @cut dither'), -1)
  }
  assert.deepEqual(rewriteUpdate('fn other(){}').entry, '')
})

test('the rejection runs the one tile whose inner texels hold the pixel’s grid texel, noted by that texel’s row, stopped at edge', () => {
  const { code, entry, missing } = rewriteRejection(REJECTION)
  assert.equal(entry, 'taaRejectPixel')
  assert.deepEqual(missing, [])
  const head = lineOf(code, 'fn taaRejectPixel(')
  assert.match(code.split('\n')[head], /@builtin\(workgroup_id\) taaWg:vec3u/)
  assert.match(code.split('\n')[head + 1], /^ let wg=vec3u\(vec2u\(taaCell\(\)\/26\),0u\);$/)
  assert.match(code, /fn taaCell\(\)->vec2i\{return taaRenderTexel\(\)\/STEP;\}/)
  const load = code.split('\n')[lineOf(code, '// @cut load') - 1]
  assert.match(
    load,
    /^ for\(var r=0;r<\d+;r\+\+\)\{if\(all\(pixel\[r\]==taaCell\(\)\)&&inner\[r\]\)\{taaB\(64u,phased\[r\]\);/,
  )
  const stop = code.split('\n').indexOf(' return;}')
  assert.ok(stop > 0 && stop < lineOf(code, 'textureStore(guideOut'))
  assert.match(
    code.split('\n')[stop - 1],
    new RegExp(`taaF\\(${UPDATE_WORDS + R.historyEdge}u,f32\\(historyEdge\\[r\\]\\)\\)`),
  )
  assert.equal(lineOf(code, '// @cut edge'), -1)
})

/** Words of a read: the update's from `update`, the rejection's from `reject` (slot → value; a float where not whole). */
function wordsOf(update: Record<number, number>, reject: Record<number, number>) {
  const words = new Uint32Array(UPDATE_WORDS + REJECT_WORDS)
  const floats = new Float32Array(words.buffer)
  const put = (at: number, v: number) =>
    Number.isInteger(v) && v >= 0 ? (words[at] = v) : (floats[at] = v)
  for (const [slot, v] of Object.entries(update)) put(Number(slot), v)
  for (const [slot, v] of Object.entries(reject)) put(UPDATE_WORDS + Number(slot), v)
  return { words, floats }
}

test('the words decode into the update and the rejection the pixel ran; none where no entry ran it', () => {
  const pack = (x: number, y: number) => x | (y << 16)
  const { words, floats } = wordsOf(
    {
      [U.hp]: pack(1565, 380),
      [U.at]: pack(782, 190),
      [U.word]: 4,
      [U.restarted]: 0,
      [U.animated]: 1,
      [U.ran]: 1,
    },
    { [R.cell]: pack(391, 95), [R.phased]: 1, [R.ran]: 1 },
  )
  floats[U.lowFrequency] = 0.5
  floats[U.currentWeight] = 0.0625
  floats[U.prevWeightClamped] = 0.25
  floats[U.view + 6] = 1
  const update = updateOf(words)!
  assert.deepEqual([update.hp, update.at, update.animated], [[1565, 380], [782, 190], true])
  assert.equal(update.rejection.lowFrequency, 0.5)
  assert.equal(update.view.layers[2], 1)
  assert.match(updateLines(update).join('\n'), /word 4 \[animated\]/)
  assert.match(updateLines(update).join('\n'), /the image's share 0\.2000/)
  const rejection = rejectionOf(words)!
  assert.deepEqual([rejection.cell, rejection.phased], [[391, 95], true])
  assert.equal(updateOf(new Uint32Array(UPDATE_WORDS + REJECT_WORDS)), null)
  assert.equal(rejectionOf(new Uint32Array(UPDATE_WORDS + REJECT_WORDS)), null)
  assert.match(rejectionLines(null, 1 / 1024)[0], /no lane of its tile/)
})

test('why a grid texel stands still or not, from its inputs in the order the engine tests them', () => {
  const read = (over: object) => {
    const { words } = wordsOf({}, { [R.ran]: 1 })
    return { ...rejectionOf(words)!, layers: [0, 0, 0, 1], ...over } as ReturnType<
      typeof rejectionOf
    > &
      object
  }
  const view = (layers: number[]) => ({
    params: [0, 0, 0, 0],
    layers,
    rates: [0, 0],
    step: 2,
    field: 0,
    jitter: [0, 0],
  })
  const moving = view([1, 0, 1, 2])
  assert.equal(stillWhy(read({ view: moving }), 1 / 1024), 'stands: no layer over it')
  assert.match(stillWhy(read({ view: moving, animated: true }), 1 / 1024), /moves: pixel animation/)
  assert.match(stillWhy(read({ view: moving, slid: [0.01, 0] }), 1 / 1024), /moves: slides 0\.010/)
  const covered = { layers: [0.1, 0.1, 0.1, 0.5] }
  assert.equal(
    stillWhy(read({ ...covered, view: view([0, 0, 0, 0]) }), 1 / 1024),
    'stands: a still image',
  )
  assert.match(
    stillWhy(read({ ...covered, view: view([0, 0, 1, 2]) }), 1 / 1024),
    /its motion not drawn/,
  )
  assert.match(
    stillWhy(read({ ...covered, view: moving, layerKnown: 1 }), 1 / 1024),
    /known motion/,
  )
  assert.match(
    stillWhy(read({ ...covered, view: moving, layerKnown: 0 }), 1 / 1024),
    /no known motion/,
  )
  // The engine's verdict over the quad, where it tells one, before the closest texel's.
  const over = (layersStand: boolean) =>
    stillWhy(read({ ...covered, view: moving, layerKnown: 0, layersStand }), 1 / 1024)
  assert.match(over(true), /known motion/)
  assert.match(over(false), /no known motion/)
  assert.match(
    rewriteRejection(REJECTION).code,
    /taaB\(114u,layersStandOver\(pixel\[r\]\)\);taaU\(115u,1u\);/,
  )
})
