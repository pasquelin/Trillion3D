// The lighting's passes keep nothing of an image past its encode (`passes.ts`): the image's encoding,
// which its groups' entries read (`endLightingPasses`, at the end of the image's passes), the scene
// trace a group of it was asked for (`sceneGroup`) and the light apart from the atlas whose block was
// asked (`standaloneMaskPasses`), each let go once its group is answered. Red where the module kept
// the last of each until the next image lit — the whole encoding, the scene trace and the file of
// its rays through it, the program of a light function —, past a trace released, a light function
// removed or the lighting disposed while the session ran.
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectUntil } from '../../../../../sdk-core/src/runtime/collect.fixture.ts'
import { directPasses, endLightingPasses } from './passes.ts'
import { encodingOf, program } from './encoding.fixture.ts'

/** An image's encoding whose shadows are traced through the scene's triangles, with one light apart
 *  from the atlas: its scene trace holds a file of its own, as the scene's rays do. */
function tracedEncoding() {
  const sceneTrace = {
    ...{ params: {}, geometry: {}, table: {}, file: new ArrayBuffer(1 << 10) },
    maskReads: { sampler: {}, table: {}, frame: {}, color: { views: [], pages: { buffer: {} } } },
  }
  const apart = { slot: 0, kernel: program(), offset: 0, bytes: 16, maps: [] }
  return encodingOf((kernels) => ({
    standalone: { passes: [apart], flags: {}, given: {} },
    traced: { kernels, buffers: { masks: {}, traces: {} }, sceneTrace, views: {} },
  }))
}

/** An image's direct light encoded over its own encoding, its passes then ended as an image ends
 *  them: what is left to read of its encoding, its scene trace and its light apart. */
function litImage() {
  const e = tracedEncoding()
  directPasses(e)
  endLightingPasses()
  return {
    encoding: new WeakRef(e),
    trace: new WeakRef(e.traced!.sceneTrace),
    apart: new WeakRef(e.standalone.passes[0]!),
  }
}

test('the lighting’s passes, once an image’s are encoded, keep neither its encoding, nor the scene trace a group was asked for, nor a light apart from the atlas', async () => {
  const left = litImage()
  const gone = await collectUntil(
    () =>
      left.encoding.deref() === undefined &&
      left.trace.deref() === undefined &&
      left.apart.deref() === undefined,
  )
  assert.deepEqual(
    [!left.encoding.deref(), !left.trace.deref(), !left.apart.deref(), gone],
    [true, true, true, true],
    'the encoding, the scene trace and the light apart collected',
  )
})
