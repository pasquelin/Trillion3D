import type { TranslucentLightVolumeField } from '../contracts/translucentLightVolumeOptions.ts'

/** What each setting of the translucent light volume means (`../contracts/translucentLightVolumeOptions.ts`):
 *  the field of the direct light around the camera that the see-through surfaces whose material sets
 *  `translucencyLighting` to `'volume'`, `'volumetric'` or `'volumetricNonDirectional'` read. */
export const TRANSLUCENT_LIGHT_VOLUME_MEANINGS: Readonly<Record<TranslucentLightVolumeField, string>> = {
  translucentLightVolume:
    "Whether the translucent light volume is made, each image: two nested cubes of cells around the camera into which every light is injected, the sun and the local lights each by its own shadow map read at the cell. true by default. Off, no pass runs and a surface that reads the volume reads black; the surfaces whose material lights them 'forward' (what a transmissive surface imported from a scene file is given), and those drawn in a mode other than normal or additive, or of a shading model other than the default lit and the thin subsurface, never read it (a volume mode lights them with no declared light); 'volumetricNonDirectional' is the default of a material made in code.",
  translucentLightVolumeDim:
    'Cells a side of each of the two cascades, a whole number from 4 to 2048, held to what the 3D textures of the device hold; 64 by default (24 at smooth and 32 at balanced). More cells resolve the light finer and cost the cube of the number in memory and in the injection.',
  translucentLightVolumeInnerDistance:
    'Metres from the camera at which the inner cascade ends, from 0; 15 by default. The inner cascade holds the view from the camera to this distance.',
  translucentLightVolumeOuterDistance:
    'Metres from the camera at which the outer cascade ends, from 0; 50 by default. The outer cascade holds the stretch from the inner distance to this one; a surface past it reads the sun unshadowed and no local light.',
  translucentLightVolumeBlur:
    'Whether each cell is the mean of eight trilinear reads of the light round it, which hides the cells; true by default (false at smooth and balanced). It runs after the temporal blend where translucentLightVolumeTemporal is on.',
  translucentLightVolumeTemporal:
    'Whether each cell is blended with the same point of the volume of the image before, the share translucentLightVolumeHistoryWeight, before the spatial blur; false by default. It gives a jitter-free light that answers a change with a delay.',
  translucentLightVolumeHistoryWeight:
    'Share of the image before kept in each cell when translucentLightVolumeTemporal is on, from 0 to 1; 0.9 by default. A higher share is steadier and slower to answer.',
  translucentLightVolumePositionOffsetRadius:
    'Cells, from 0; 0 by default. Above 0 a noise of this radius, different for each pixel and image, moves the point a surface reads the volume at, which breaks up the squares of the cells the temporal anti-aliasing then averages.',
  translucentLightVolumeAdaptToPerspective:
    "Whether the cascades are sized by the camera's own field of view and aspect, not a field of 45 degrees and a square view; false by default, so that zooming does not change the light.",
  translucentLightVolumeMinFov:
    'Degrees, from 0; 45 by default. The least field of view the cascades follow while translucentLightVolumeAdaptToPerspective is on, so that zooming in does not make the light pop.',
  translucentLightVolumeFovSnap:
    'Degrees, above 0; 10 by default. While translucentLightVolumeAdaptToPerspective is on, the field of view is rounded up to a multiple of this, which makes the volume jump in steps as the field animates, not crawl.',
  translucentLightVolumeMarkVoxels:
    'Whether the cells of the translucent light volume that the see-through surfaces read are marked first, and only those are lit and filtered; false by default. Each image, before the volume is made, the surfaces that read it are drawn once more, each fragment marking the eight cells round its point in either cascade; every marked cell then marks the eight cells at the corners of the cube round it, the cells marked are listed, and the injection runs over that list alone while the filters write nothing in a cell that is not marked, and take no history from a cell that was not. A scene whose surfaces cover a small part of the cascades lights far fewer cells; the light a surface reads is the same.',
  translucentLightVolumeVisualize:
    "Whether a sphere is drawn over the image at the centre of every cell of the translucent light volume, in the light a surface facing outward from it would read there (the cell's two bands of harmonics times the sphere's normal); false by default. The spheres are tested against the scene depth.",
  translucentLightVolumeVisualizeRadiusScale:
    'Centimetres, from 0; 2 by default. The radius of the spheres translucentLightVolumeVisualize draws is this times one more than the number of their cascade, so the outer cascade, whose cells are coarser, has larger ones.',
  translucentLightVolumeVisualizeCascadeIndex:
    'The one cascade whose cells translucentLightVolumeVisualize draws, 0 (inner) or 1 (outer); -1, the default, draws both.',
  translucentLightVolumeDebug:
    "Whether the translucent light volume is described over the image: the box of each cascade (inner green, outer yellow), the box of every cell the surfaces marked (translucentLightVolumeMarkVoxels) in the same colours, and a table of each cascade's size, the cells of it that the camera sees and the cells marked, as counts and shares of the cells (read back a few images late); false by default.",
  translucentLightVolumeDebugFreezePosition:
    "Whether the two cascades stay where the image before left them, whatever the camera does, so the volume can be looked at from outside; false by default. The cells' size follows translucentLightVolumeDim.",
}
