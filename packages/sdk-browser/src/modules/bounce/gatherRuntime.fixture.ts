// A runtime the bounce lights the pixels of, by the final gather its settings name: enough of a
// session for the heads of the bounce's frame steps to read — a lamp, a view of the lit image, the
// host's word — and nothing drawn. For the gathers' own tests (`resampledGatherBounce.test.ts`,
// `screen/askAhead.test.ts`).
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** The runtime of `device`, its word on the bounce `wanted`, its settings `context` over the
 *  defaults: a lamp lights it, its view draws the lit image, no probe stands, no session wakes. */
export const gatherRuntime = (device: GPUDevice, context: Record<string, unknown>, wanted = true) =>
  ({
    bounce: { wanted, waking: false, asked: true, reason: null },
    gpu: { device, targetSize: [32, 32] },
    context,
    // The frame gate the gather's programs tell as they land: nothing to draw again here.
    run: { frame: 1, diagnostic: 'beauty', gate: { resourcesChanged() {} } },
    lights: { store: { count: 1, simple: { count: 0 }, unlit: false } },
    views: {
      active: { overrides: { lighting: true, skyLighting: true, cubeCapture: false } },
    },
    vis: {},
  }) as unknown as WebgpuPagesRuntime
