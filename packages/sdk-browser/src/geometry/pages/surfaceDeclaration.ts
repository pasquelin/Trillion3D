/**
 * WHAT AN OWNER DECLARES OF ITS SURFACE, in the engine's words: the argument the one surface record
 * is filled from (`surfaceRecord.ts`), never kept.
 */
import type { ResponsiveLevel } from '../../../../sdk-core/src/contracts/materialAbi.ts'
import type { Side } from '../../../../sdk-core/src/contracts/material.ts'
import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'
import type { SurfaceDisplacement } from '../../visibility/materialType.ts'
import type {
  Blending,
  TranslucencyLighting,
  TranslucencyPass,
} from '../../../../sdk-core/src/world/constants/index.ts'
import type { SurfaceFamily } from './surface.ts'
import type { Color } from '../../../../sdk-core/src/world/math/color.ts'
import type { Vector2 } from '../../../../sdk-core/src/world/math/vector2.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import type { SubsurfaceProfileInput } from '../../../../sdk-core/src/lighting/subsurfaceProfile/profile.ts'
import type { ToonProfileInput } from '../../../../sdk-core/src/lighting/toonProfile/profile.ts'
/** A colour a surface declares: three linear components, read one by one and never converted. */
export type SurfaceColour = Pick<Color, 'r' | 'g' | 'b'>

/**
 * What an owner declares of its surface. Every field but the family is optional: unsaid, it takes
 * its silent value — white, opaque, front, normal blending, depth tested and written. A map is the
 * texture record the material names there; `null` or unsaid, none.
 */
export type SurfaceDeclaration = {
  /** The family that draws the surface, which sets the shading its other fields are read with. */
  readonly family: SurfaceFamily
  /** A label kept with the surface; empty where unsaid. */
  readonly name?: string
  /** The base colour of the surface; white where unsaid. */
  readonly color?: SurfaceColour
  /** The texture of the surface's colour; `null` or unsaid, none. */
  readonly map?: Texture | null
  /** A matcap surface's image; a toon surface's tone ramp, which no model reads (refused). */
  readonly matcap?: Texture | null
  /** The tone ramp of a toon surface; refused on a family that reads none. */
  readonly gradientMap?: Texture | null
  /** How metallic the surface is, 0 to 1. */
  readonly metalness?: number
  /** How rough the surface is, 0 for a mirror to 1 for a matte finish. @defaultValue 1 */
  readonly roughness?: number
  /** The texture of the surface's metalness, read with `metalness`. */
  readonly metalnessMap?: Texture | null
  /** The texture of the surface's roughness, read with `roughness`. */
  readonly roughnessMap?: Texture | null
  /** The normal map that perturbs the shading normal of the surface. */
  readonly normalMap?: Texture | null
  /** Two scale factors, a vector's two numbers. */
  readonly normalScale?: Pick<Vector2, 'x' | 'y'>
  /** Whether `normalScale` was written for a frame read from vertex tangents — the material
   *  table's tangent variant (`docs/FORMAT.md`); unsaid, unknown. */
  readonly forVertexTangents?: boolean
  /** The ambient occlusion map, which darkens the indirect light of the surface. */
  readonly aoMap?: Texture | null
  /** How strongly `aoMap` darkens the surface, 0 to 1. @defaultValue 1 */
  readonly aoMapIntensity?: number
  /** The colour the surface emits, added to its lit colour. */
  readonly emissive?: SurfaceColour
  /** How strongly `emissive` glows, in multiples of its colour. @defaultValue 1 */
  readonly emissiveIntensity?: number
  /** The texture whose colour multiplies `emissive`. */
  readonly emissiveMap?: Texture | null
  /** The colour light scatters through the subsurface of the surface. */
  readonly subsurfaceColor?: SurfaceColour
  /** The texture whose colour multiplies `subsurfaceColor`. */
  readonly subsurfaceMap?: Texture | null
  /** How opaque its subsurface is, 0 to 1. @defaultValue 1 */
  readonly subsurfaceOpacity?: number
  /** The subsurface profile of its pixels of the subsurface-profile and eye models (`SubsurfaceProfile`), the default skin's where unsaid. */
  readonly subsurfaceProfile?: SubsurfaceProfileInput | null
  /** The toon profile of its pixels of the toon model (`ToonProfile`), the default profile's where unsaid. */
  readonly toonProfile?: ToonProfileInput | null
  /** The shading model of the material (`MaterialShadingModel`), `defaultLit` where unsaid, and the iris share of an eye. */
  readonly shadingModel?: string
  /** The iris share of an eye's pixels, 0 to 1; unsaid, 1. */
  readonly irisMask?: number
  /** The depth of the iris under the eye's surface, 0 to 1; unsaid, 0.1. */
  readonly irisDistance?: number
  /** A Phong surface's exponent and highlight colour. */
  readonly shininess?: number
  /** The highlight colour of a Phong surface. */
  readonly specular?: SurfaceColour
  /** How strongly the highlight is stretched along the anisotropy direction, 0 to 1.
   *  @defaultValue 0 */
  readonly anisotropy?: number
  /** The rotation of the anisotropy direction on the surface. @defaultValue 0 */
  readonly anisotropyRotation?: number
  /** The texture whose colour scales the anisotropy of the surface. */
  readonly anisotropyMap?: Texture | null
  /** How strong the clear coat over the surface is, 0 to 1. @defaultValue 0 */
  readonly clearcoat?: number
  /** How rough the clear coat is, 0 to 1. @defaultValue 0 */
  readonly clearcoatRoughness?: number
  /** The texture whose colour scales `clearcoat`. */
  readonly clearcoatMap?: Texture | null
  /** The texture whose colour scales `clearcoatRoughness`. */
  readonly clearcoatRoughnessMap?: Texture | null
  /** The normal map that perturbs the normal of the clear coat alone. */
  readonly clearcoatNormalMap?: Texture | null
  /** Two scale factors of `clearcoatNormalMap`, a vector's two numbers. */
  readonly clearcoatNormalScale?: Pick<Vector2, 'x' | 'y'>
  /** The cloth shading model: switched on above 0 (unless a coat or a transmission takes the surface
   *  first), its fuzz colour and its cloth amount, the sheen roughness, and their maps. */
  readonly sheen?: number
  /** The fuzz colour of the sheen; black where unsaid. */
  readonly sheenColor?: SurfaceColour
  /** How rough the sheen is, 0 to 1; 0 where unsaid. */
  readonly sheenRoughness?: number
  /** The texture whose colour scales `sheenColor`. */
  readonly sheenColorMap?: Texture | null
  /** The texture whose colour scales `sheenRoughness`. */
  readonly sheenRoughnessMap?: Texture | null
  /** The specular input of a physical surface's dielectric, which a glTF `KHR_materials_specular`
   *  factor declares, and the map whose alpha scales it; unsaid, the surface keeps 0.5. */
  readonly specularIntensity?: number
  /** The map whose alpha scales `specularIntensity`. */
  readonly specularIntensityMap?: Texture | null
  /** The displacement the tessellation draws the surface with (`TESSELLATION_RULES`): the height map
   *  and what the table resolved of the material (`TableDisplacement`); a surface without a map
   *  is not displaced. */
  readonly displacementMap?: Texture | null
  /** The displacement values the table resolved for the material, read with `displacementMap`. */
  readonly displacement?: SurfaceDisplacement
  /** How much of the light reaching the surface passes through it, 0 to 1; 0 where unsaid. */
  readonly transmission?: number
  /** The index of refraction of the surface; the engine's default where unsaid. */
  readonly ior?: number
  /** The thickness of the volume the light passes through; 0 where unsaid. */
  readonly thickness?: number
  /** `Infinity`, or unsaid, when the volume attenuates nothing. */
  readonly attenuationDistance?: number
  /** The colour the light takes on as it passes through the volume; white where unsaid. */
  readonly attenuationColor?: SurfaceColour
  /** False keeps the surface outside the scene's fog. */
  readonly fog?: boolean
  /** True lets its graph's emission be negative (`VisMaterial.allowNegativeEmissive`). */
  readonly allowNegativeEmissive?: boolean
  /** The clip value of its graph's `opacityMask` and whether that mask is dithered
   *  (`VisMaterial.opacityMaskClipValue`, `ditherOpacityMask`). */
  readonly opacityMaskClipValue?: number
  /** True dithers the opacity mask rather than clipping it at its value. */
  readonly ditherOpacityMask?: boolean
  /** See `VisMaterial.transparentShadow`. */
  readonly transparentShadow?: boolean
  /** The scale on the opacity of its translucent object shadow (`VisMaterial.translucentShadowDensityScale`). */
  readonly translucentShadowDensityScale?: number
  /** See `VisMaterial.translucentShadowStartOffset`. */
  readonly translucentShadowStartOffset?: number
  /** See `VisMaterial.translucentSelfShadowDensityScale`. */
  readonly translucentSelfShadowDensityScale?: number
  /** See `VisMaterial.translucentSelfShadowSecondDensityScale`. */
  readonly translucentSelfShadowSecondDensityScale?: number
  /** See `VisMaterial.translucentSelfShadowSecondOpacity`. */
  readonly translucentSelfShadowSecondOpacity?: number
  /** See `VisMaterial.translucentBackscatteringExponent`. */
  readonly translucentBackscatteringExponent?: number
  /** See `VisMaterial.translucentMultipleScatteringExtinction`. */
  readonly translucentMultipleScatteringExtinction?: readonly [number, number, number]
  /** True takes a roughness from the change of its vertex normal (`VisMaterial.normalCurvatureToRoughness`). */
  readonly normalCurvatureToRoughness?: boolean
  /** What its graph's `worldPositionOffset` output asks of the offset (`VisMaterial.maxWorldPositionOffset`
   *  and the one after it). */
  readonly maxWorldPositionOffset?: number
  /** True evaluates the world position offset whatever the object's own switch and its distance
   *  say; false lets them turn it off. @defaultValue false */
  readonly alwaysEvaluateWorldPositionOffset?: boolean
  /** True lets the clouds in front of a fogged, blended surface be laid over its fog (`VisMaterial.cloudFog`). */
  readonly cloudFog?: boolean
  /** True works the fog of a blended surface out for each pixel, not each vertex (`VisMaterial.computeFogPerPixel`). */
  readonly computeFogPerPixel?: boolean
  /** True lets the lights cast contact shadows on a blended surface (`VisMaterial.contactShadows`). */
  readonly contactShadows?: boolean
  /** How a blended surface reads the shadow of the lights that reach it, beyond the project's
   *  switches (`VisMaterial.translucentLocalLightShadow` and the two after it). */
  readonly translucentLocalLightShadow?: boolean
  /** The quality of the shadow a local light casts on the blended surface; 0 where unsaid. */
  readonly translucentLocalLightShadowQuality?: number
  /** The quality of the shadow a directional light casts on the blended surface; 1 where the
   *  surface transmits, 0 where it does not. */
  readonly translucentDirectionalLightShadowQuality?: number
  /** How the lights light a blended surface (`VisMaterial.translucencyLighting`). */
  readonly translucencyLighting?: TranslucencyLighting
  /** The pass of the image a blended surface is drawn in (`VisMaterial.translucencyPass`). */
  readonly translucencyPass?: TranslucencyPass
  /** How far the temporal anti-aliasing trusts the history where the surface is drawn
   *  (`RESPONSIVE_SHIFT`): `'medium'` reads its pixels as a pixel animation, `'full'` restarts
   *  their history every image; `'off'`, the default, accumulates as usual.
   *  @defaultValue "off" */
  readonly responsive?: ResponsiveLevel
  /** True marks the material of a sky dome mesh (`VisMaterial.sky`): it is shown as its base colour alone,
   *  as an unlit surface is, whatever its family — no light reaches it, and its maps other than the
   *  base colour's are not read —, it is drawn by the sky pass, in the lit image
   *  after the opaque surfaces and before the atmosphere, the fog and the clouds (opaque, tested against the depth and writing none,
   *  in no layer of the translucency), takes no part in the opaque passes (depth, shadow
   *  casting, occlusion, surface atlas), and the sky light's real-time capture shows the meshes that wear one in place
   *  of the atmosphere.
   *  @defaultValue false */
  readonly sky?: boolean
  /** The width of a line surface; 0 where unsaid. */
  readonly lineWidth?: number
  /** The length of each dash of a dashed line; unset, the line is solid. */
  readonly dashSize?: number
  /** The length of the gap between two dashes of a dashed line; 0 where unsaid. */
  readonly gapSize?: number
  /** True draws the surface as a sprite that faces the camera. @defaultValue false */
  readonly sprite?: boolean
  /** The turn of a sprite on the screen. @defaultValue 0 */
  readonly rotation?: number
  /** True shrinks a sprite with its distance from the camera. @defaultValue true */
  readonly sizeAttenuation?: boolean
  /** The face of the surface that is drawn, `'front'` where unsaid. */
  readonly side?: Side
  /** How opaque the surface is, 0 to 1; 1 where unsaid. */
  readonly opacity?: number
  /** The alpha below which a pixel is clipped, 0 to 1; 0 where unsaid, none is clipped. */
  readonly alphaTest?: number
  /** True draws the surface in the translucent pass; `false` where unsaid. */
  readonly transparent?: boolean
  /** How the surface is blended with what is behind it; `'normal'` where unsaid. */
  readonly blending?: Blending
  /** True draws a `'double'`-sided surface as its back, then its face. @defaultValue false */
  readonly twoSidedPasses?: boolean
  /** True multiplies the surface colour by the colours of its vertices. @defaultValue false */
  readonly vertexColors?: boolean
  /** True shades each triangle with one normal, not smoothed across its vertices.
   *  @defaultValue false */
  readonly flatShading?: boolean
  /** The graph that computes the outputs in place of the parameters and maps; read by the families
   *  that draw the material's colour (`GRAPH_FAMILIES`, `surfaceFamily.ts`). */
  readonly graph?: MaterialGraph
}
