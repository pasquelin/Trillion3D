// A raster made again at another size — a resize — compiles nothing: its pipelines, the export's and
// its tessellation's are of no size, made once a device (`raster.ts`, `export.ts`,
// `../../modules/displacement/programs.ts`). A frame held while they compiled
// again showed the last image stretched to the new box at every size of a drag.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_RASTERS } from '../../materials/graph/graphRasters.ts'
import { createGpuRaster } from './raster.ts'
import { rasterOf } from './rasterFrame.fixture.ts'

/** What a device compiled: its shader modules and its pipelines, render and compute. */
const compiled = (given: ReadonlyArray<object | undefined>) =>
  given.filter((made) => !!made && ('code' in made || 'compute' in made || 'vertex' in made)).length

/** What a displaced surface asks of the tessellation (`../tessellation/wanted.ts`). */
const ASKED = { candidate: 1000, visible: 1000, records: 192 }

for (const wide of [false, true])
  test(`a raster made at another size compiles nothing, ${wide ? 'with' : 'without'} the 64-bit word`, () => {
    const { f, device, raster } = rasterOf(false, false, wide)
    // With its tessellation, which a raster made again makes again.
    raster.followTessellation(device, ASKED)
    const made = compiled(f.given)
    assert.ok(made > 0, 'the first raster compiles its pipelines')
    raster.dispose()
    const again = createGpuRaster(device, 96, 48, 4096, NO_RASTERS)
    again.followTessellation(device, ASKED)
    again.dispose()
    assert.equal(compiled(f.given), made, 'the second, at another size, finds them made')
    const other = rasterOf(false, false, wide)
    other.raster.followTessellation(other.device, ASKED)
    assert.equal(compiled(other.f.given), made, 'another device compiles its own')
  })
