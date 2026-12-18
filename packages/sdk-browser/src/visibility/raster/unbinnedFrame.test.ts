// A session's first image may come while the binning's stages still compile: the binning encodes
// nothing and binds no group. The raster's passes then have no cluster to draw and no group to bind:
// they encode nothing, never a dispatch with group 0 unset, which the device refuses and is lost.
import test from 'node:test'
import assert from 'node:assert/strict'
import { STEPS_COMPILING, rasterOf } from './rasterFrame.fixture.ts'

for (const wide of [false, true])
  test(`an image whose binning still compiles dispatches no cluster raster, ${wide ? 'with' : 'without'} the 64-bit word`, async () => {
    const { frame } = rasterOf(false, false, wide)
    // The raster's own pipelines asked by a first image, landed before the next: only the binning's
    // still compile.
    frame(STEPS_COMPILING)
    await new Promise((done) => setTimeout(done, 0))
    const kernels = frame(STEPS_COMPILING)
    assert.deepEqual(
      kernels.filter((kernel) => kernel === 'clusterDepth' || kernel === 'clusterIds'),
      [],
    )
  })
