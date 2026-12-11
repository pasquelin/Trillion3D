// The scope a contact shadow's program runs in for the tests (`contactShadowWgsl.ts`): an orthographic view over 100 by 100
// pixels, the scene's reads and the march's privates as the run asks them.
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

/** The scope over the scene whose depth at a pixel is `depth` and whose surface flags are `flags`, at the image of phase `frame`,
 *  the pixel model `pixelModel`, the ray `asked` or not and its occlusion scaled by `attenuation`. */
export const contactScope = ({
  depth,
  flags,
  frame = 0,
  pixelModel = 0,
  asked = false,
  attenuation = 1,
}: {
  depth: (pixel: number[]) => number
  flags: () => number
  frame?: number
  pixelModel?: number
  asked?: boolean
  attenuation?: number
}) => ({
  view: {
    viewProjection: new Mat(Array.from(IDENTITY_MATRIX4)),
    viewport: [100, 100, 0, 0],
    jitter: [0, 0, 0, frame],
    contact: [0, 0, -1, 1],
    camera: [0, 0, 0, 0],
  },
  pixelModel,
  contactSceneDepth: depth,
  contactSceneFlags: flags,
  contactAsked: asked,
  contactAttenuation: (occlusion: number) => occlusion * attenuation,
  contactPoint: [0, 0, 0],
  contactStart: [0, 0, 0, 0],
  contactOrigin: [0, 0, 0],
  contactOwn: [0, 0],
  contactDepth: 0,
  contactScale: 0,
  contactAskedTolerance: 0,
})
