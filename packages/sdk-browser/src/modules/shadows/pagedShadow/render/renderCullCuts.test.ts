// The shadow cull's cut points (`renderCullWgsl.ts`), which the bench's dissection stops the cull at to
// tell its steps apart (`node bench/dawn/run.ts <page> --dissect "pagedShadow.render.cull 0"`): every
// program the engine makes of it carries them, in the order a thread runs them, each variant one a
// device takes as far as its names go (`cutLines.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { cutAt, cutsOf } from '../../../../../../../bench/dawn/passes/shaderCuts.ts'
import { OFF, ON } from '../prefiltered.fixture.ts'
import { pagedShadowRenderCullWgsl } from './renderCullWgsl.ts'
import {
  assertCutsHold,
  cutFault,
} from '../../../../lighting/shadows/pagedShadow/render/cutLines.fixture.ts'

/** The cull's steps: the caster's layer in the map, its frustum and depth range, its object's box,
 *  then for each mip its rects, its pages to draw, its level of detail, the occlusion's tests and
 *  its raster; past the last, the records' emit and the bin over them. */
const CULL_CUTS = ['layer', 'frustum', 'object', 'rects', 'pages', 'lod', 'hidden', 'bin']

const PROGRAMS = [OFF, ON].flatMap((layout) =>
  [false, true].flatMap((throttled) =>
    [false, true].map((marks) => ({
      code: pagedShadowRenderCullWgsl(layout, throttled, marks),
      where: `prefiltered ${layout.prefilteredDistant}, throttled ${throttled}, marks ${marks}`,
    })),
  ),
)

test('every cull program carries the cuts in the order its threads run them, each variant building', () => {
  for (const { code, where } of PROGRAMS) assertCutsHold(code, CULL_CUTS, where)
})

test('a cut in a mip view ends that view, one before it ends the caster in the map', () => {
  const [{ code }] = PROGRAMS
  const stop = (name: string) => {
    const cut = cutsOf(code).find((c) => c.name === name)!
    return cutAt(code, name).split('\n')[cut.line + 1].trim()
  }
  for (const name of ['layer', 'frustum', 'object']) assert.equal(stop(name), 'return; }', name)
  for (const name of ['rects', 'pages', 'lod', 'hidden', 'bin'])
    assert.equal(stop(name), 'continue; }', name)
})

test('a keep statement naming what its line does not see, or a return the function refuses, is told', () => {
  const [{ code }] = PROGRAMS
  // `objectRect` is declared in the mip loop, after the frustum's cut.
  const early = code.replace(
    '// @cut frustum keep: if(',
    '// @cut frustum keep: if(f32(objectRect.x)+',
  )
  const frustum = cutsOf(early).find((c) => c.name === 'frustum')!
  assert.match(cutFault(early, frustum), /objectRect not in scope/)
  const valued = code.replace('// @cut layer keep:', '// @cut layer -> 1u keep:')
  const layer = cutsOf(valued).find((c) => c.name === 'layer')!
  assert.match(cutFault(valued, layer), /a value returned from a function that gives none/)
  assert.throws(() => assertCutsHold(code, [...CULL_CUTS].reverse(), 'reversed'))
})
