// The scene shapes the census runs (T1): the lit view of the quad under the sun, the bounce off
// (`WITHOUT_BOUNCE`), and each shape a pass slot must keep — the occlusion off, the bounce, a raw and a
// debug view, a view beside the main one, the sampled lighting, a sky word, the occlusion over the
// screen probes' light —, each with what its frames must reach or lack. Read by the session's run
// (`censusScene.fixture.ts`), the occlusion's (`censusOcclusion.fixture.ts`) and `census.test.ts`.
import { word } from '../render/skyFollow.fixture.ts'
import type { Engine, EngineContext, EngineView } from '../../session/engine/types.ts'

/** A shape of the lit view: the settings and switches of its session over `WITHOUT_BOUNCE`, and
 *  what it is given once prepared — a diagnostic view, a sky word, a view beside the main one, which
 *  then draws after the main view in every frame. `lacks` and `reaches`, what its frames' commands must
 *  not and must hold: what proves the census sees the occlusion where it draws and only there. */
export interface SceneShape {
  context?: Partial<EngineContext>
  open?: (backend: Engine) => Promise<EngineView | undefined>
  reaches?: readonly RegExp[]
  lacks?: readonly RegExp[]
}

/** A shape's opening that gives the engine a word and adds no view. */
const given = (act: (backend: Engine) => void) => async (backend: Engine) => (
  act(backend),
  undefined
)

/** The rectangle of the main view's canvas a view beside it is drawn at. */
const SIDE_RECT = { x: 4, y: 4, width: 16, height: 8 }

/** A pass of the ambient occlusion, or of its ray-traced method, by its label. */
export const OCCLUSION = /ambient occlusion/

/** A draw of the lit program: its pipelines are named by their key (`DIRECT…`, `BOUNCE…`,
 *  `contractVariants.ts`). */
const LIT_DRAW = / ← (DIRECT|BOUNCE)/

/**
 * The session every shape starts from: the bounce off. The engine's own default has it on, where the
 * screen probes carry their own short-range occlusion and the ambient occlusion draws nothing
 * (`ambientOcclusionMode`): the lit view the occlusion draws in is the one without it.
 */
export const WITHOUT_BOUNCE: Partial<EngineContext> = { bounce: false }

/**
 * THE SHAPES THE CENSUS RUNS, in the order it runs them: those that never draw the ambient occlusion
 * first (its switch off, the bounce on, a raw view), so that no family a later shape fetches has
 * arrived when they are recorded. Each name starts with the design's number of its shape; S9, the
 * occlusion laid over the screen probes' light (its mode `probes`), is the census's own.
 */
export const SCENE_SHAPES: Readonly<Record<string, SceneShape>> = {
  'S3 the lit view, the ambient occlusion off': {
    context: { ambientOcclusion: false },
    lacks: [OCCLUSION],
  },
  "S2 the lit view with the bounce, the engine's default": {
    context: { bounce: true },
    lacks: [OCCLUSION],
  },
  'S4 a raw diagnostic view': {
    open: given((backend) => backend.setDiagnostic('clusters')),
    lacks: [OCCLUSION],
  },
  'S1 the lit view: a sun, its shadows, every default but the bounce': {
    reaches: [OCCLUSION, LIT_DRAW],
  },
  "S9 the bounce with the ambient occlusion over the screen probes' light": {
    context: {
      bounce: true,
      ambientOcclusionWithScreenProbes: true,
      screenProbeShortRangeOcclusion: false,
    },
    reaches: [OCCLUSION, LIT_DRAW],
  },
  'S5 the lit view with a view beside the main one': {
    open: (backend) => backend.addView({ rect: SIDE_RECT }),
    reaches: [OCCLUSION],
  },
  // The sun is sampled too: with a sun alone and the directional lights left out, the sampled lighting
  // would light nothing.
  'S6 the lit view with the sampled lighting': {
    context: { sampledLights: true, sampledLightsDirectional: true },
    reaches: [OCCLUSION],
  },
  'S7 the lit view under a sky word with its sky light and clouds': {
    open: given((backend) => backend.applySky(word({ skyLight: true, clouds: true }))),
    reaches: [OCCLUSION],
  },
  'S8 a debug view of the lit image': {
    open: given((backend) => backend.setDiagnostic('virtual-shadow-map-shadow-factor')),
    reaches: [OCCLUSION],
  },
}
