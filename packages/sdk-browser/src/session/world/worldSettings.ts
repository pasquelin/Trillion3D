import type { TemporalAntialiasingLevel } from '../../../../sdk-core/src/contracts/compilerAbi.ts'
import type { TemporalAntialiasingOption } from '../../../../sdk-core/src/contracts/materialOptions.ts'
import type { RenderScale } from '../../frame/scale/renderScaleOption.ts'
import type { WorldParts } from './worldParts.ts'
import { joined } from '../../../../sdk-core/src/runtime/joined.ts'

/** The cut's and the raster's settings, each applied from the next frame over the quality preset. */
function rasterSettings({ switches, live }: WorldParts) {
  return {
    /** The DAG cut's screen error, in pixels; the page's value holds over a quality preset. */
    get pixelError() {
      return switches.pixelError
    },
    set pixelError(value: number) {
      live()
      switches.pixelError = value
    },
    /** The software raster (`WorldOptions.softwareRaster`): on, a cluster whose longest edge
     *  projects under `hardwareRasterEdgePixels` and whose box crosses neither clip plane is
     *  rastered in compute; `false` hands every cluster to the hardware rasterizer. Written, it
     *  applies from the next frame over the quality preset; `undefined` gives it back to it. */
    get softwareRaster(): boolean {
      return switches.softwareRaster
    },
    set softwareRaster(option: boolean | null | undefined) {
      live()
      switches.softwareRaster = option
    },
    /** The projected edge in pixels from which a cluster goes to the hardware rasterizer
     *  (`WorldOptions.hardwareRasterEdgePixels`): a finite number above zero, applied from the
     *  next frame over the quality preset; `undefined` gives it back to it. Above 64 it draws as
     *  64, the widest triangle the software rasterizer sets up; it reads back as written. */
    get hardwareRasterEdgePixels(): number {
      return switches.hardwareRasterEdgePixels
    },
    set hardwareRasterEdgePixels(option: number | null | undefined) {
      live()
      switches.hardwareRasterEdgePixels = option
    },
  }
}

/** The software raster's depth buckets, applied from the next frame over the quality preset. */
function bucketSettings({ switches, live }: WorldParts) {
  return {
    /** Whether the software raster's cutout clusters are ordered nearest first by depth bucket
     *  (`WorldOptions.depthBinning`): on by default, on every scene;
     *  applied from the next frame over the quality preset;
     *  `undefined` gives it back to it. */
    get depthBinning(): boolean {
      return switches.depthBinning
    },
    set depthBinning(option: boolean | null | undefined) {
      live()
      switches.depthBinning = option
    },
    /** The depth in metres the buckets start at (`WorldOptions.depthBinsMinZ`): a finite number
     *  above zero, applied from the next frame over the quality preset; `undefined` gives it back
     *  to it. */
    get depthBinsMinZ(): number {
      return switches.depthBinsMinZ
    },
    set depthBinsMinZ(option: number | null | undefined) {
      live()
      switches.depthBinsMinZ = option
    },
    /** The depth in metres the buckets end at (`WorldOptions.depthBinsMaxZ`): a finite number
     *  above zero, applied from the next frame over the quality preset; `undefined` gives it back
     *  to it. */
    get depthBinsMaxZ(): number {
      return switches.depthBinsMaxZ
    },
    set depthBinsMaxZ(option: number | null | undefined) {
      live()
      switches.depthBinsMaxZ = option
    },
  }
}

/** The world's loop: the most frames a second it draws, and whether it draws them. */
function loopSettings({ switches }: WorldParts) {
  return {
    /** The most frames a second the world draws, even while its scene moves
     *  (`WorldOptions.maxFrameRate`), from the next frame; Infinity, the display's rate. */
    get maxFrameRate(): number {
      return switches.maxFrameRate
    },
    set maxFrameRate(rate: number) {
      switches.maxFrameRate = rate
    },
    /**
     * Whether the world draws its frames; `true` by default. `false` stops its images while the
     * page covers the canvas — a loading screen —: no view is drawn, no image work reaches the GPU.
     * The world still ticks: at every frame — each display frame, each `render()` of a world
     * its page leads — its clock runs, its physics, clips, controls and `beforeFrame` hooks step, its
     * models load and join, the pages and cells around the camera stream, and the programs its next
     * image binds compile. Only the images stop, and with them the `onFrame` hooks, which follow a
     * drawn frame: the first one after is handed the seconds lived since the last. Its session
     * stays open, its memory held — a page left hidden still gives it back after a while, as ever.
     * An image the page asks itself (`awaitPages()`, a capture) is still drawn. `true` draws again
     * from the next frame; its view has settled at the first main image `world.diagnostic.why`
     * records `still` after it.
     */
    get drawing(): boolean {
      return switches.drawing
    },
    set drawing(on: boolean) {
      switches.drawing = on
    },
  }
}

/** The world's drawing settings: screen error, quality, bounce, antialiasing, scale, effects. */
export function worldSettings(parts: WorldParts) {
  const { switches, modules } = parts
  return joined(rasterSettings(parts), bucketSettings(parts), loopSettings(parts), {
    /** The quality: a preset, each group's level over it, and the resolution the image is drawn at. */
    quality: switches.quality,
    /** Light bounced off the surfaces, traced against the resident proxy; on by default. Applied
     *  in place on a path that carries it, taken by the next opening on one that does not. Written,
     *  over the quality preset; `undefined` gives it back to it. */
    get bounce(): boolean {
      return switches.bounce
    },
    set bounce(on: boolean | null | undefined) {
      switches.bounce = on
    },
    /** Temporal antialiasing: sub-pixel jitter accumulated over frames, at a quality level —
     *  `'off'`, `'low'`, `'medium'`, `'high'`, `'max'` (the default) —, `true` the default level
     *  and `false` off. Written, it takes effect at the next frame, no session reopened, over the
     *  quality preset and the scene's level; `undefined` gives it back to them. Read, the level
     *  resolved; whether the image carries it — not while its program compiles, nor on a device
     *  that refuses it — is the `'temporal antialiasing'` capability. */
    get temporalAntialiasing(): TemporalAntialiasingLevel {
      return switches.temporalAntialiasing
    },
    set temporalAntialiasing(option: TemporalAntialiasingOption | null | undefined) {
      switches.temporalAntialiasing = option
    },
    /** The fraction of the display per axis the image is drawn at (`WorldOptions.renderScale`),
     *  from the next frame. Read, the scale of the last image drawn. */
    get renderScale(): number {
      return switches.renderScale
    },
    set renderScale(scale: RenderScale) {
      switches.renderScale = scale
    },
    /** The reference mode the world draws in (`WorldOptions.reference`): the samples a pixel gets,
     *  the approximations switched off and what the last capture drew; null outside it. */
    get reference() {
      return switches.reference
    },
    /** The engine's modules, whole features that are off until a source switches them on: `sky`
     *  (the air, the sun, the sky light, the height fog and the clouds, each a part), `stats` (the
     *  profiler overlay) and `physics` (the simulation; `world.physics.enabled` is this word).
     *  The page's word holds over the quality's and the scene's (`scene.sky`), under the editor's:
     *  `set(name, value)` takes `true`, `false` or an object of parts, each `true`, `false` or its
     *  settings, and applies at once; `clear(name)` takes the word back, to the weaker sources and
     *  the module's default; `state(name)` says whether the module runs, who decided, and its
     *  merged parts; `word(name)` the page's own word, as it wrote it, none where it wrote none; `list()` gives every module of the engine, in its order, with its summary,
     *  parts, requirements, default and state (`ModuleInfo`). `editor.set(name, value)` and
     *  `editor.clear(name)` are the editor's word, written by an editor hosting the world, never by
     *  a game: it holds over every other source's for the whole project, the page's kept beneath
     *  it and holding again once it is cleared. A refused value changes nothing. */
    modules: modules.page,
    /** The effect chain: passes drawn over the image (`effect`). */ effects: switches.held.effects,
  })
}
