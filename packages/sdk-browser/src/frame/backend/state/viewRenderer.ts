import { EngineError } from '../../../../../sdk-core/src/contracts/cache.ts'
import type { removeWebgpuView, renderWebgpuView, resizeWebgpuView } from './persistentView.ts'

/** What draws, resizes and removes a persistent view; `persistentView.ts` registers it, and a view that renders a view of its own (a planar reflection) reaches it from here. */
export interface ViewRenderer {
  render: typeof renderWebgpuView
  resize: typeof resizeWebgpuView
  remove: typeof removeWebgpuView
}

let registered: ViewRenderer | undefined

/** Sets the renderer `viewRenderer()` returns. */
export function registerViewRenderer(renderer: ViewRenderer) {
  registered = renderer
}

/** The registered view renderer; throws when `persistentView.ts` has not been loaded. */
export function viewRenderer(): ViewRenderer {
  if (!registered) throw new EngineError('INTERNAL', 'The view renderer is not registered')
  return registered
}
