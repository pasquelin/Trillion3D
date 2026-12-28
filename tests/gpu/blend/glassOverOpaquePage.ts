// Page of the glass proof: the real WebGPU engine lit by the bench sun (`sunlitEngine`) on the
// kit's backdrop scene (`backdropScene.ts`), an opaque blue backdrop filling the view. Over it, a
// clear glass square; the same glass with a red volume; an opaque red tile in front of the glass,
// and the same tile without the glass; the glass moved out of view; and the backdrop alone.
import { cameraFace } from '../../kit/device/sharedSceneProof.ts'
import { backdropScene, type Backdrop } from '../../kit/device/backdropScene.ts'
import { colorAt, HELD_WITHIN, sunlitEngine, untilHeld } from '../../kit/device/sceneImageProof.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'

/** An exposure of one: the glass changes what the image's mean asks of the automatic exposure, so
 *  the tile behind or beside it would be shown at another exposure; the proof reads light, not that. */
const FIXED_EXPOSURE = { exposure: 1 }

/** The held image of `layout`: its pixels at the centre, and all of them (kept in the page). The
 *  images are compared to the bit, so each is drawn until the view holds (`HELD_WITHIN`): the
 *  reflections' history forgets a change in more images than the default limit draws, and an image
 *  not held carries its dither at whatever phase the session's start left, a display step apart
 *  from one session to the next. */
async function imageOf(device: GPUDevice, events: unknown[], layout: Backdrop) {
  const camera = cameraFace()
  const { backend, release } = await sunlitEngine(backdropScene(layout), device, events, {
    environment: FIXED_EXPOSURE,
    // The local exposure pulls each pixel toward the light around it, so a glass behind a tile
    // would shift the tile; neutral contrasts leave the tile its own light.
    localExposureHighlightContrast: 1,
    localExposureShadowContrast: 1,
  })
  try {
    const { settled, held } = await untilHeld(backend, camera, undefined, HELD_WITHIN)
    const pixels = Uint8Array.from(settled)
    return { held, centre: colorAt(pixels, camera, 0, 0), pixels }
  } finally {
    await release()
  }
}

/** What a layout's image tells the proof: whether it held, and its centre. */
type Image = { held: boolean; centre: number[] }
/** Every layout's image, by name; and how many pixels the glass out of view changed of the
 *  backdrop's image, the one comparison of whole images, made here. */
export type Images = Record<
  'bare' | 'clear' | 'volume' | 'front' | 'frontAlone' | 'away',
  Image
> & {
  awayChanged: number
}

export const run = () =>
  runOnDevice<Images>(async (device, events, result) => {
    const shot = async (layout: Backdrop) => {
      const { held, centre, pixels } = await imageOf(device, events, layout)
      return { image: { held, centre }, pixels }
    }
    const bare = await shot({})
    result.bare = bare.image
    result.clear = (await shot({ glass: { at: 0, volume: false } })).image
    result.volume = (await shot({ glass: { at: 0, volume: true } })).image
    result.front = (await shot({ glass: { at: 0, volume: false }, tile: true })).image
    result.frontAlone = (await shot({ tile: true })).image
    const away = await shot({ glass: { at: 40, volume: false } })
    result.away = away.image
    result.awayChanged = compareImages(away.pixels, bare.pixels).differentPixels
  })
