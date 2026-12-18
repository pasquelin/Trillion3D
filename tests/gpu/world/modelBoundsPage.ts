// The page of the model bounds' proof (`model-bounds.gpu.ts`): a model's box is the box of what it holds, read from a real
// compile: a cube of two metres centred on its origin, its centre on a corner of the grid's cells. The cells' bounds stop at
// their cell (clipped, the default), and the object is drawn whole.
import { rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { measureOutput } from '../../../bench/core/paths.ts'
import { open } from './appendProof.ts'
import { box, compileModel, shapeSource } from './generatedShapes.ts'

/** The box a world reads of the model it loads. */
export async function run() {
  const out = measureOutput('gpu-proofs', 'model-bounds')
  const source = resolve(out, 'source')
  shapeSource(source, box([-1, -1, -1], [1, 1, 1]), [0.6, 0.6, 0.6, 1])
  const { world, close } = open()
  try {
    const { min, max } = (
      await world.scene.load(compileModel(out, source, { simplification: 'none' }))
    ).bounds
    return { low: [min.x, min.y, min.z], high: [max.x, max.y, max.z] }
  } finally {
    close()
    rmSync(out, { recursive: true, force: true })
  }
}
