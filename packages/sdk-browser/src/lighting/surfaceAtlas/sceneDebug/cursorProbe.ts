import { retireOrDestroy } from '../../../gpu/core/frameRetire.ts'
import { createGpuPeriodicReadback } from '../../../gpu/core/periodicReadback.ts'
import { uniformBuffer } from '../../../gpu/core/uniformBlock.ts'
import { heldTable } from './heldTable.ts'

/** What a debug view that reads the pixel under the cursor keeps between images, named `name`: the cursor's uniform and the
 *  four floats it is written from, the kernel's result of `bytes` bytes and its readback into `words` floats, the table of its
 *  text; made at the first image the view is shown. */
export function createCursorProbe(device: GPUDevice, name: string, bytes: number, words: number) {
  const query = uniformBuffer(device, `Trillion3D debug ${name} query`, 16)
  const found = device.createBuffer({
    label: `Trillion3D debug ${name} result`,
    size: bytes,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  })
  const read = new Float32Array(words)
  const reader = createGpuPeriodicReadback(
    device,
    { label: `Trillion3D debug ${name} readback`, bytes, eager: true },
    (mapped) => read.set(new Float32Array(mapped, 0, read.length)),
  )
  return {
    query,
    cursor: new Float32Array(4),
    found,
    words: read,
    table: heldTable(),
    reader,
    /** After the image's submit: the readback's copy maps. */
    submitted: () => reader.submitted(),
    /** Gives the query and the found words back, each retired on `on` — the device the owner holds
     *  now — with the image that may still name it, destroyed at once where it holds none —, and the
     *  readback. */
    dispose(on: GPUDevice | undefined) {
      retireOrDestroy(on, query)
      retireOrDestroy(on, found)
      reader.dispose()
    },
  }
}
