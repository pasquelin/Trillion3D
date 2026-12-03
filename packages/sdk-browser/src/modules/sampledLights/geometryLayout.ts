import { computeBufferEntry, computeTextureEntry } from '../../gpu/core/computeBindings.ts'
import { DEFERRED_BINDINGS as D } from '../../lighting/deferred/bindings.ts'

/** The layout entries every kernel over the pixels' layers starts from: the words, the depth, the view and the lights. */
export const geometryLayoutEntries = () => [
  computeTextureEntry(D.words, 'uint', '2d-array'),
  computeTextureEntry(D.depth, 'depth', '2d'),
  computeBufferEntry(D.view, 'uniform'),
  computeBufferEntry(D.lights, 'read-only-storage'),
]
