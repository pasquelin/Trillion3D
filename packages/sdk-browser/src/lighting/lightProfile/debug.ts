import { readLightProfileSetting } from '../../../../sdk-core/src/contracts/lightProfileOptions.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { lightProfileAtlasAsked } from '../../diagnostic/views/wanted.ts'
import {
  LIGHT_PROFILE_BLIT_PASS,
  LIGHT_PROFILE_DEBUG_PASS,
} from '../../diagnostic/time/stage/passLabels.ts'
import { DEBUG_COLORS, debugColor } from '../../diagnostic/see/debugLines.ts'
import { autoKernel } from '../../gpu/core/computeStages.ts'
import { postSamplers } from '../../gpu/core/postSamplers.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  atlasFormatName,
  createDebugOverlay,
  switchColour,
  type OverlayRow,
} from '../debugOverlay.ts'
import { PROFILE_DEBUG_WGSL, profileDebugRect } from './debugWgsl.ts'
import { PROFILE_ATLAS_FORMAT, type LightProfileDebugFigures } from './profileAtlas.ts'

/** The compute pass that draws the atlas, once a device (the blit that lays it over the image is `../overlayBlit.ts`). */
const program = autoKernel(LIGHT_PROFILE_DEBUG_PASS, PROFILE_DEBUG_WGSL, 'mainCs')

const overlay = createDebugOverlay({
  label: LIGHT_PROFILE_DEBUG_PASS,
  blitLabel: LIGHT_PROFILE_BLIT_PASS,
  program,
})

/** The sessions an image encoded the view for: its overlay may hold their state. */
const encodedFor = new WeakSet<object>()

/** Gives the debug view's resources back; whether an image encoded it since (its overlay's state,
 *  made once its pipelines are compiled). */
export function disposeLightProfileDebug(rt: WebgpuPagesRuntime) {
  overlay.dispose(rt)
  return encodedFor.delete(rt)
}

/** The figures of the atlas as rows of a name, its text and its colour, in the order the reference prints them. */
function figureRows(atlas: LightProfileDebugFigures, forceUpdate: boolean) {
  const used = atlas.used.reduce((sum, u) => sum + u, 0)
  const occupancy = used / atlas.slices
  const rows: OverlayRow[] = [
    ['Atlas resolution :', `${atlas.side}x${atlas.side}`, DEBUG_COLORS.orange],
    ['Atlas slice      :', `${used}/${atlas.slices}`, DEBUG_COLORS.orange],
    [
      'Atlas occupancy  :',
      `${(occupancy * 100).toFixed(1)}%`,
      debugColor(Math.min(1, occupancy), 1 - Math.min(1, occupancy), 0),
    ],
    ['Slot count       :', `${atlas.held}`, DEBUG_COLORS.orange],
  ]
  if (atlas.held > atlas.slices)
    rows.push([
      'Slot over budget :',
      `${atlas.held - atlas.slices} - ${atlas.held}/${atlas.slices}`,
      DEBUG_COLORS.red,
    ])
  rows.push(
    ['Force Update     :', forceUpdate ? 'True' : 'False', switchColour(forceUpdate)],
    ['Atlas format     :', atlasFormatName(PROFILE_ATLAS_FORMAT), DEBUG_COLORS.orange],
  )
  return rows
}

/**
 * The profile atlas's debug view (`lightProfileAtlasDebug`), over the display image: the figures of the atlas as text, then the atlas drawn
 * small as a grid of its slices (a compute pass writing a texture of the picture's size), laid over the image. Resources are given back
 * while the setting is off and the view is not asked; nothing is drawn while no light names a profile.
 */
export function encodeLightProfileDebug(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  if (!lightProfileAtlasAsked(rt)) return void disposeLightProfileDebug(rt)
  const atlas = rt.lights.lightProfile?.atlas.debugFigures()
  if (!atlas) return
  encodedFor.add(rt)
  overlay.encode(rt, device, encoder, cam, ({ width, shown, picture, upload }) => {
    const rect = profileDebugRect(width)
    return {
      rows: figureRows(atlas, readLightProfileSetting(rt, 'lightProfileAtlasForceUpdate')),
      entries: shown(rect)
        ? [
            {
              binding: 0,
              resource: upload(
                'figures',
                GPUBufferUsage.UNIFORM,
                new Uint32Array([
                  atlas.side,
                  atlas.side,
                  rect.width,
                  rect.height,
                  atlas.slices,
                  0,
                  0,
                  0,
                ]),
              ),
            },
            { binding: 1, resource: upload('used', GPUBufferUsage.STORAGE, atlas.used) },
            { binding: 2, resource: postSamplers(device).clamped },
            { binding: 3, resource: atlas.view },
            { binding: 4, resource: picture(rect) },
          ]
        : undefined,
    }
  })
}
