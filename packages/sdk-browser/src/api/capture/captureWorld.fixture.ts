import type { MeasuredWorld } from '../../session/explorer.ts'
import { Scene } from '../../session/world/scene.ts'
import { awaitViewPages, registerWorld } from '../../session/world/session.ts'
import { runtimeOf, type Open } from '../../session/world/runtime.fixture.ts'

/** A world wired as `createWorld` wires one (`../../session/world/world.ts`) on a runtime whose
 *  session `open` opens: its scene, and its disposal. `failed` hears an opening refused. */
export function captureWorld(open: Open, failed: () => void = () => {}) {
  const scene = new Scene()
  const runtime = runtimeOf(scene, Promise.resolve(), failed, open)
  const view = () => runtime.explorer as MeasuredWorld | null
  const world = { render: () => void runtime.render() }
  registerWorld(
    world,
    { session: view, last: () => null, awaitPages: () => awaitViewPages(runtime, view) },
    { particles: [] },
  )
  return { world, scene, dispose: runtime.dispose }
}
