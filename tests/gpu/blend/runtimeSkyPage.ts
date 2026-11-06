// Page of the runtime sky proof: a dome worn with a sky material the page made, whose picture the
// page rewrites, around a box. Generated scene: no file of the site.
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { texture } from '../../../packages/sdk-browser/src/materials/live/index.ts'
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { changed, imageOf, flatWorld } from '../world/appendProof.ts'
import type { ModuleOption } from '../../../packages/sdk-core/src/modules/descriptor.ts'

/** The two pictures the dome shows, linear bytes. */
export const GREEN = [40, 200, 60, 255],
  MAGENTA = [200, 40, 180, 255]
const BACKGROUND = '#5b8fd0'

const SIDE = 4
const fill = (pixels: Uint8Array, rgba: readonly number[]) => {
  for (let i = 0; i < pixels.length; i += 4) pixels.set(rgba, i)
}

/** The image at each step: the dome and the box in the plain scene, its picture rewritten, the sky
 *  module's atmosphere on and its sky light captured in real time. RGBA rows from the top. */
export async function run() {
  const errors: string[] = []
  const { world, canvas, ready } = flatWorld(BACKGROUND)
  try {
    await ready
    const pixels = new Uint8Array(SIDE * SIDE * 4)
    fill(pixels, GREEN)
    const map = texture.data(pixels, SIDE, SIDE)
    const dome = object.mesh(
      // Far enough for the air's haze to show, were it laid on the dome.
      geometry.sphere(100000, 32, 16),
      material.meshBasic({ sky: true, map, side: 'back', opacity: 0.25 }),
    )
    const box = object.mesh(geometry.box(2, 2, 2), material.meshStandard({ color: 0xffffff }))
    world.scene.add(dome)
    world.scene.add(box)
    const digest = await changed(world, '')
    const plain = await imageOf(world)
    fill(pixels, MAGENTA)
    map.needsUpdate = true
    const rewrittenDigest = await changed(world, digest)
    const rewritten = await imageOf(world)
    world.scene.sky = {
      sun: { intensity: 3 },
      skyLight: { realTimeCapture: true },
      heightFog: false,
      clouds: false,
    }
    // Nothing moves: the world holds, its capture of the dome included (`changed`).
    const seen = await changed(world, rewrittenDigest)
    const moduleMagenta = await imageOf(world)
    fill(pixels, GREEN)
    map.needsUpdate = true
    await changed(world, seen)
    const moduleGreen = await imageOf(world)
    const images = { plain, rewritten, moduleMagenta, moduleGreen }
    return { images, errors }
  } catch (error) {
    return { error: error instanceof Error ? error.stack : String(error), errors }
  } finally {
    world.dispose()
    canvas.remove()
  }
}

const NO_SKY = { sun: false, atmosphere: false, heightFog: false, clouds: false, skyLight: false }
const SKY_LIGHT = { ...NO_SKY, skyLight: true }
const SUN = { ...NO_SKY, sun: { intensity: 3 } }
/** A step that rewrites the dome's picture, magenta. */
const REPAINT = 'repaint'

/** `steps` given to a world of the default passes in turn, its temporal pass and its bounce on, of a floor under a green
 *  dome: the image it holds at the last, rows from the bottom, as a capture reads them. A world that never holds throws
 *  (`changed`). */
async function heldAfter(...steps: (ModuleOption | typeof REPAINT)[]) {
  const canvas = document.createElement('canvas')
  canvas.style.cssText = 'width:320px;height:240px;display:block'
  document.body.append(canvas)
  const world = createWorld(canvas, { interactive: false, pixelRatio: 1 })
  try {
    await world.ready
    world.exposure = 1
    world.toneMapping = 'none'
    world.vignette = 0
    world.exposureSettings = { localExposureHighlightContrast: 1, localExposureShadowContrast: 1 }
    world.bloom = { bloomQuality: 'off' }
    const pixels = new Uint8Array(SIDE * SIDE * 4)
    fill(pixels, GREEN)
    const map = texture.data(pixels, SIDE, SIDE)
    const dome = object.mesh(
      geometry.sphere(1000, 32, 16),
      material.meshBasic({ sky: true, map, side: 'back' }),
    )
    dome.castShadow = false
    world.scene.add(dome)
    const floor = object.mesh(geometry.box(40, 1, 40), material.meshStandard({ color: 0x808080 }))
    floor.position.set(0, -6.5, 0)
    world.scene.add(floor)
    for (const step of steps) {
      if (step === REPAINT) {
        fill(pixels, MAGENTA)
        map.needsUpdate = true
      } else world.scene.sky = step
      await changed(world, '')
    }
    return await imageOf(world)
  } finally {
    world.dispose()
    canvas.remove()
  }
}

/** The same floor by what came before: the sky light alone, after a sun, its dome repainted both ways, and all gone after a sun that shone with it. */
export const runAfterLamp = async () => ({
  images: {
    alone: await heldAfter(SKY_LIGHT),
    afterSun: await heldAfter(SUN, SKY_LIGHT),
    repainted: await heldAfter(SKY_LIGHT, REPAINT),
    repaintedAfterSun: await heldAfter(SUN, SKY_LIGHT, REPAINT),
    allGone: await heldAfter(SUN, { ...SUN, skyLight: true }, NO_SKY),
  },
})
