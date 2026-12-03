import { defineModule } from '../descriptor.ts'

/**
 * The benchmark module: the engine's own measure of the machine — its processor tests in a worker,
 * its graphics tests on the world's device —, whose result gives each quality group its level under
 * the preset `'auto'` and is kept for the adapter between visits; its code is fetched by the first
 * run. On unless a source switches it off, so a page that says nothing measures as it always did: a
 * world under `'auto'` with nothing kept for its adapter runs it once its first image is shown,
 * drawn at `balanced` until its answer lands, never waiting for it. Off,
 * the machine is never measured — no code fetched, no worker started, no work given the device —:
 * `'auto'` reads the result kept for the adapter, else draws every group at `max`, and a run asked
 * (`world.quality.benchmark()`) is refused; its stop ends a run under way, which keeps nothing, and
 * its start starts none. It has no parts.
 */
export const BENCHMARK_MODULE = defineModule({
  name: 'benchmark',
  summary:
    "The engine's measure of the machine, which gives each quality group its level under the preset 'auto' and is kept for the adapter, its code fetched by the first run.",
  enabledByDefault: true,
  requires: [],
  parts: [],
})
