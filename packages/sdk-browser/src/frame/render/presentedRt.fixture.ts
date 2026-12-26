import { standInPresenter } from '../../gpu/core/presenter.fixture.ts'
import type { resolveMeshEdges } from '../../session/world/meshEdgesOption.ts'
import type { presentationOf } from './surfaceLighting.ts'

/** A stand-in runtime of what `presentationOf` reads: a presenter whose canvas is `canvas`, an
 *  8 × 4 display and the GPU parts `gpu` beside it, the view `diagnostic` with the edges
 *  `meshEdges` over the image, nothing captured; no shadow maps, no view probes' reader: the debug
 *  views' row reads the settings from the context (`debugViewsWanted`). */
export const presentedRt = (
  canvas: GPUTextureView,
  diagnostic: string,
  meshEdges: ReturnType<typeof resolveMeshEdges> = null,
  gpu: object = {},
) =>
  ({
    gpu: { presenter: standInPresenter({ targetView: () => canvas }), displaySize: [8, 4], ...gpu },
    run: { diagnostic, meshEdges, imageWithheld: false },
    capture: { capturing: false },
    views: { active: {} },
    context: {},
    lights: {},
    bounce: {},
  }) as unknown as Parameters<typeof presentationOf>[0]
