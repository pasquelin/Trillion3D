import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { ToneMapping } from '../../../../sdk-core/src/world/constants/index.ts'
import {
  resolveExposure,
  type ExposureOption,
  type SceneExposure,
} from '../../../../sdk-core/src/contracts/exposureOptions.ts'
import type { ViewOptions, ViewRect } from './views.ts'
import type { WorldParts } from './worldParts.ts'
import type { WorldLoading } from './loading/state.ts'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'

/** What a world shows of its view: its loading, canvas, device, scene, controls, camera, and its
 *  display (`worldDisplay`). */
export function worldView(parts: WorldParts) {
  const { canvas, device, scene, controls, state, adopt, invalidate } = parts
  return joined(worldLoadingView(parts), worldDisplay(parts), {
    /** The canvas the world draws into. */ canvas,
    /** A promise that settles once the world holds its WebGPU device. */ ready: device.ready,
    /** The scene: everything added to it is drawn. */ scene,
    /** The mouse and keyboard controller that moves the camera. */ controls,
    /** The camera the image is seen through; set another to switch. */ get camera() {
      return state.camera
    },
    set camera(next: Camera) {
      state.camera = adopt(next)
      controls.follow()
      invalidate()
    },
  })
}

/** What a person in front of the world waits for (`world.loading`, `world.onLoading`). */
const worldLoadingView = ({ loading }: Pick<WorldParts, 'loading'>) => ({
  /** What a person in front of the world waits for now (`WorldLoading`), a snapshot a change
   *  replaces: the step under way — its id, its English words, its count —, whether a person
   *  waits, whether the first image is still to come, the fault that stopped the opening. What
   *  the engine's indicator shows, and what a page that draws its own reads. */
  get loading() {
    return loading.read()
  },
  /** Runs `hook` with `world.loading` at each change of it; returns its remover.
   *  @example world.onLoading(({ words, fault }) => (screen.textContent = fault?.message ?? words)) */
  onLoading: (hook: (state: WorldLoading) => void) => loading.listen(hook),
})

/** How a world's image is brought to the display: its curve, exposure, sharpening and vignette,
 *  each change told to its runtime. */
function worldDisplay({ state, runtime }: Pick<WorldParts, 'state' | 'runtime'>) {
  return {
    /** The curve that brings scene radiance into the display range; the film curve by default. */
    get toneMapping() {
      return state.toneMapping
    },
    set toneMapping(curve: ToneMapping) {
      state.toneMapping = curve
      runtime.displayChanged()
    },
    /** Scene exposure, the multiplier the lighting applies before the display curve: a number
     *  above zero, `'auto'` — the default — to measure the image each frame and bring its mean to
     *  middle grey (`world.exposureSettings` tunes it), `true` the default, `false` none (1). A
     *  view lit by no declared lamp keeps an exposure of 1. */
    get exposure(): SceneExposure {
      return state.exposure
    },
    set exposure(value: ExposureOption | null | undefined) {
      state.exposure = resolveExposure(value)
      runtime.displayChanged()
    },
    /** The tonemapper's sharpening, before the curve, so it sharpens linear light: 0 none,
     *  up to 10 (`SceneEnvironment.sharpness`). */
    get sharpness() {
      return state.sharpness
    },
    set sharpness(value: number) {
      state.sharpness = value
      runtime.displayChanged()
    },
    /** The vignette: the lit image darkens toward its corners after its exposure and before its
     *  curve, as a lens does — 0 none, 0.4 by default, 1 strong (`SceneEnvironment.vignette`). */
    get vignette() {
      return state.vignette
    },
    set vignette(value: number) {
      state.vignette = value
      runtime.displayChanged()
    },
  }
}

/** The world's views beside its main one: one scene, several cameras (`views.ts`). */
export function worldViewMethods({ views, live }: WorldParts) {
  return {
    /** Adds a view of the world's scene: its own camera, drawn into a canvas of its own or over a
     *  rectangle of the world's, each frame after the main image, on the world's one budget.
     *  Everything a camera does not change is the world's and shared: pages, shadows, materials,
     *  physics, clips. @param options - Where it draws, and how (`ViewOptions`).
     *  @example const side = world.addView({ canvas: 'side', camera: camera.perspective() }); */
    addView(options: ViewOptions) {
      live()
      return views.addView(options)
    },
    /** The views added, in their order; the main one is the world itself. */
    get views() {
      return views.list
    },
    /**
     * The rectangle of the canvas, CSS pixels from its top left, the world's own camera is drawn
     * over — at its size and shape, the canvas cleared around it, as one of four views on one
     * canvas whose others are added over the rest (`addView({ viewport })`) —; the whole canvas
     * when unset. Set, from the next frame; read, a copy. `world.raycast` and a transform control on
     * the world (`controls.transform(world)`) read a canvas point in it.
     * @example world.viewport = { x: 0, y: 0, width: canvas.clientWidth / 2, height: canvas.clientHeight / 2 }
     */
    get viewport(): ViewRect | undefined {
      return views.viewport
    },
    set viewport(rect: ViewRect | undefined) {
      views.viewport = rect
    },
  }
}
