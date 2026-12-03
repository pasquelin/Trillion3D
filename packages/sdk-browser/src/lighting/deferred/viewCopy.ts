import { retire } from '../../gpu/core/frameRetire.ts'
import { viewState } from '../../frame/backend/state/viewState.ts'
import { VIEW_BYTES } from './view.ts'

/** A view's copy of the view uniform, and the device it was made on. */
type ViewCopy = { device: GPUDevice; buffer: GPUBuffer }

/** The copies, by view, given back with their view (retired: this image's commands may still name
 *  it). */
const copies = viewState<ViewCopy>((copy) => retire(copy.device, copy.buffer))

/**
 * THE VIEW'S OWN COPY OF THE VIEW UNIFORM (`createDeferredView`), which the composition of its image
 * onto the canvas alone reads (`compose`'s `own`). The lighting's uniform is one for every view and
 * each view writes it — its words, its sizes, the exposure its meter copies in —; the copy is taken
 * at that composition, every word of the image in it, and nothing else writes it: a held frame or a
 * read that composes the image again (`recompose`) reads the words the canvas got, whatever view
 * drew since. Made at the view's first such image, on `device`, and given back with the view; an
 * image composed onto the canvas alone copies the uniform's bytes into it (`VIEW_BYTES`, 336), on
 * the GPU, a view at rest nothing.
 */
export function viewUniformCopy(gpu: { viewKey?: object }, device: GPUDevice) {
  let copy = copies.get(gpu)
  if (!copy) {
    const buffer = device.createBuffer({
      label: 'Trillion3D deferred view copy',
      size: VIEW_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
    copies.set(gpu, (copy = { device, buffer }))
  }
  return copy.buffer
}
