// The grid the shading analysis runs on (`analysisGridWgsl.ts`, `analysisStepOf`): the step each
// level's work sets, the grid's size and bytes, the dispatch over it, its programs, the history it
// restarts, the uniform's words, and the passes after it reading it at a render texel.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { commandArgs } from '../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { FULL_ANALYSIS, TAA_LEVEL_KNOBS, analysisStepOf } from './levels.ts'
import { analysisBytes, gridBytesPerTexel, gridSizeOf } from './analysisTargets.ts'
import { taaInputs, taaShape, taaSlices } from './frame.fixture.ts'
import { NO_GATE } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { createTemporalAntialiasing } from './temporalAntialiasing.ts'
import { createVelocity } from './velocity.ts'
import { TAA_VIEW } from './bindingsWgsl.ts'
import { writeTaaView } from './view.ts'
import { createTaaFrameState } from './frameState.ts'
import { rejectShadingShader } from './rejectionWgsl.ts'
import { taaResolveShader } from './resolveWgsl.ts'
import { spatialAntiAliasingShader } from './spatialAntiAliasingWgsl.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'

test('every level pools 2×2 render texels, the thin geometry detection the render texels themselves', () => {
  for (const knobs of Object.values(TAA_LEVEL_KNOBS)) {
    assert.equal(analysisStepOf(knobs.work), 2)
    assert.equal(analysisStepOf(knobs.thinWork), 1)
  }
  assert.equal(analysisStepOf(FULL_ANALYSIS), 1, 'an analysis view runs the detection')
})

test("the grid is the render texels over the step, rounded up, and holds the analysis's histories", () => {
  assert.deepEqual(gridSizeOf(2056, 1147, 2), [1028, 574])
  assert.deepEqual(gridSizeOf(7, 5, 2), [4, 3])
  assert.deepEqual(gridSizeOf(7, 5, 1), [7, 5])
  const shape = taaShape(16, 8)
  // The grid's targets a quarter of the render texels, the others the render texels'.
  const grid = gridBytesPerTexel(shape.sequence, shape.formats)
  for (const [width, height] of [
    [8, 4],
    [7, 5],
  ]) {
    const [gridWidth, gridHeight] = gridSizeOf(width, height, 2)
    assert.equal(
      analysisBytes(width, height, shape, 1, 0) - analysisBytes(width, height, shape, 2, 0),
      (width * height - gridWidth * gridHeight) * grid,
    )
  }
  assert.ok(grid > 0)
})

/** The workgroups of the shading rejection an image of `work` dispatches over a render of
 *  `width × height`, the history made for `step`. */
async function rejectionGroups(work: typeof FULL_ANALYSIS, step: 1 | 2) {
  const { device, computePasses } = fakeDevice()
  const temporal = await createTemporalAntialiasing(device, createVelocity(device))
  temporal.resize(taaShape(120, 80), 60, 40, step)
  const encode = () => {
    computePasses.length = 0
    temporal.encode(device.createCommandEncoder(), taaInputs(), [60, 40], taaSlices(), false, work)
  }
  // The step 1's programs are made at their first ask, off the frame.
  encode()
  for (let i = 0; i < 100 && !temporal.ready(NO_GATE, taaInputs(), taaSlices(), work, false); i++)
    await new Promise((done) => setImmediate(done))
  encode()
  const groups = computePasses.flatMap(({ commands }) => {
    const pipelines = commandArgs(commands, 'setPipeline').map(
      ([pipeline]) => (pipeline as { module: { label: string } }).module.label,
    )
    const dispatches = commandArgs(commands, 'dispatchWorkgroups')
    return pipelines.flatMap((label, k) =>
      label.startsWith('TAA_REJECT_SHADING') ? [dispatches[k]?.slice(0, 2)] : [],
    )
  })
  temporal.dispose()
  return groups
}

test('the shading rejection dispatches over its grid: 26 × 26 grid texels a workgroup', async () => {
  // 60 × 40 render texels: a grid of 30 × 20 at the step 2, one workgroup down, two across; the
  // render texels themselves at the step 1, three across and two down.
  assert.deepEqual(await rejectionGroups(TAA_LEVEL_KNOBS.high.work, 2), [[2, 1]])
  assert.deepEqual(await rejectionGroups(TAA_LEVEL_KNOBS.high.thinWork, 1), [[3, 2]])
})

test('a change of step makes the analysis again and restarts the history; the display history stays', async () => {
  const { device } = fakeDevice()
  const temporal = await createTemporalAntialiasing(device, createVelocity(device))
  const shape = taaShape(16, 8)
  assert.equal(temporal.resize(shape, 8, 4, 2), true)
  assert.deepEqual([temporal.shading.grid, temporal.shading.step], [[4, 2], 2])
  assert.equal(temporal.resize(shape, 8, 4, 2), false, 'the same step keeps everything')
  const history = temporal.shape
  assert.equal(temporal.resize(shape, 8, 4, 1), true)
  assert.deepEqual([temporal.shading.grid, temporal.shading.step], [[8, 4], 1])
  assert.equal(temporal.shape, history, 'the display history is the same')
  temporal.dispose()
})

test("the uniform holds the grid's textures, its step and this image's grid", () => {
  const { device, writes } = fakeDevice()
  const state = createTaaFrameState()
  const cam = {
    viewProjection: IDENTITY_MATRIX4,
    eye: [0, 0, 0],
    projection: IDENTITY_MATRIX4,
  } as unknown as EngineCamera
  const view = (shading?: { grid: number[]; step: 1 | 2 }) => {
    writeTaaView(
      device,
      {} as GPUBuffer,
      state,
      cam,
      [7, 5],
      [14, 10],
      [8, 6],
      false,
      false,
      false,
      null,
      0,
      undefined,
      undefined,
      1,
      undefined,
      1,
      undefined,
      shading,
    )
    const u = writes.at(-1)!.data as Float32Array
    const at = TAA_VIEW.at
    return [
      ...u.subarray(at.shadingGrid, at.shadingGrid + 2),
      ...u.subarray(at.shadingStep, at.shadingStep + 4),
    ]
  }
  assert.deepEqual(view({ grid: [4, 3], step: 2 }), [4, 3, 2, 0.5, 4, 3])
  assert.deepEqual(
    view(),
    [8, 6, 1, 1, 7, 5],
    'none given: the render-resolution textures, the step 1',
  )
})

test('the analysis takes its step as a pipeline constant; the passes after it read the grid at a render texel', () => {
  const analysis = wgslSource(rejectShadingShader('rgb10a2unorm'))
  assert.match(analysis, /override STEP:i32=2;/)
  assert.match(analysis, /let size=gridSize\(\);/)
  assert.match(
    analysis,
    /if\(STEP==1&&view\.quality\.w!=0\.0\)\{/,
    'the thin geometry on the render texels alone',
  )
  const update = wgslSource(taaResolveShader())
  // At the step 1 the texel's own rejection, as the render-resolution analysis wrote it; at 2 a
  // bilinear tap of the grid at the texel's centre, its bits the grid texel's (run by
  // `resurrectionGrid.test.ts`).
  assert.match(update, /if\(view\.shadingStep\.x==1\.0\)\{return textureLoad\(rejection,c,0\);\}/)
  assert.match(update, /let own=textureLoad\(rejection,analysisCell\(c\),0\);/)
  assert.match(update, /textureSampleLevel\(rejection,historySampler,at,0\.0\)\.rgb,own\.a/)
  assert.match(update, /let rejected=vec4f\(analysisAt\(at\)\);/)
  assert.match(update, /if\(any\(dilatedAt!=at\)\)\{dilated=vec4f\(analysisAt\(dilatedAt\)\);\}/)
  // Whether the pixel restarts is its texel's reprojection word's, never the grid's.
  assert.match(update, /let word=sceneWordAt\(dilatedAt\);/)
  assert.match(update, /let disoccluded=!offScreen&&isRestarted\(word\);/)
  // A restart is a render texel's own: on the grid of 2×2 the analysis zeroes no quad's lift or
  // drop for a restart; the update takes the lift and the drop of the texel that restarts, never of
  // its quad or of its neighbours — the pixel's own texel and the one the field sends it to, as the
  // step 1's least of the two. A resurrection is the quad's: the analysis resurrects only a quad
  // whose texels restart alike and sends each of its texels to that frame, and the update takes
  // that frame's history wherever it takes that frame's words.
  assert.match(analysis, /let reset=STEP==1&&restarted&&!resurrect\[r\];/)
  assert.match(
    analysis,
    /resurrect\[r\]=closer\[r\]&&fromOther\.blend\[r\]-blend\[r\]>[^;]*&&inner\[r\]&&quadRestartsAlike\(pixel\[r\]\);/,
  )
  assert.match(
    analysis,
    /let t=quadCorner\(g\)\+vec2i\(k%STEP,k\/STEP\);\s*if\(any\(t>=vec2i\(view\.render\.xy\)\)\)\{continue;\}/,
  )
  assert.match(update, /let resurrected=\(bits&1u\)!=0u;/)
  assert.match(
    update,
    /if\(view\.shadingStep\.x!=1\.0\)\{\s*var reset=isRestarted\(word\)&&!resurrected;\s*if\(any\(dilatedAt!=at\)\)\{reset=reset\|\|\(isRestarted\(sceneWordAt\(at\)\)&&\(ownBits&1u\)==0u\);\}\s*if\(reset\)\{clampLift=f32\(0\.0\);validityDrop=f32\(1\.0\);\}/,
  )
  const antiAlias = wgslSource(spatialAntiAliasingShader())
  assert.match(antiAlias, /let bits=analysisBitsAt\(p\);/)
  assert.match(antiAlias, /isRestarted\(textureLoad\(reprojected,p,0\)\.r\)/)
  assert.doesNotMatch(antiAlias, /antiAliasMask/)
})
