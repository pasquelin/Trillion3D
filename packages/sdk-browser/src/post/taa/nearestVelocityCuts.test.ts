// The nearest velocity's cut points, which the bench's dissection stops its kernel at to tell its
// steps apart (`node bench/dawn/run.ts <page> --dissect "Trillion3D temporal dilate velocity"
// --dissect-cut <cut>`: the temporal pass's steps run in one compute pass under that label, and the
// cut's name picks this kernel among them): the nearest surface (nine depths, the closest one's
// vector), the edge and the moving share, the closest depth stored and the depth error with the
// reprojection field's jacobian and boundary, the marks, then the occluder scatter — and, where the
// blur's flattening is fused into it, the flattening after the scatter. Each in the order a thread
// runs them, each a comment line the shipped program never reads, each variant one a device takes
// as far as its names go (`cutLines.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { assertCutsHold } from '../../lighting/shadows/pagedShadow/render/cutLines.fixture.ts'
import { velocityShader } from './nearestVelocityWgsl.ts'

/** The steps of every nearest velocity, then the one of the fused program alone. */
const CUTS = ['surface', 'moving', 'jacobian', 'marks']
const FUSED_CUTS = [...CUTS, 'scatter']

test('every nearest velocity program carries its cuts in the order its threads run them', () => {
  assertCutsHold(velocityShader(), CUTS, 'plain')
  for (const variant of [
    { directions: 1, flat: 'packed' },
    { directions: 2, flat: 'float' },
  ] as const)
    assertCutsHold(velocityShader(variant), FUSED_CUTS, `fused, ${variant.directions} directions`)
})

test('the scatter is the plain program’s last step, the fused one’s flattening comes after it', () => {
  const after = (code: string, cut: string) => code.slice(code.indexOf(`// @cut ${cut} `))
  // The scatter, then the occluders' window given to the buffer (`flushOccluders`).
  assert.match(
    after(velocityShader(), 'marks'),
    /^[^\n]*\n\s*if\(valid\)\{scatterOccluder\([^\n]*\n\s*flushOccluders\(lane\);\n\}\s*$/,
  )
  const fused = velocityShader({ directions: 1, flat: 'packed' })
  assert.match(after(fused, 'marks'), /^[^\n]*\n\s*if\(valid\)\{scatterOccluder\(/)
  assert.match(after(fused, 'scatter'), /^[^\n]*\n\s*var blurMotion=nearest\.xy;/)
})
