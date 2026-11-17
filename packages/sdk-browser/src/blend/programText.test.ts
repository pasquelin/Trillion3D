// The transparent programs' text, character for character, over every variant: the blend vertex
// stage lobed and lobeless and the blend module under every contract key, 66 texts. The digests pin the texts as the WGSL library
// assembles them, its declarations in their order; they prove no equivalence with an earlier text.
// A deliberate change to any WGSL these programs include, or to the order its fragments list their
// declarations in, takes new digests.
import test from 'node:test'
import assert from 'node:assert/strict'
import { textsDigest } from '../gpu/core/textsDigest.fixture.ts'
import { blendVertexWgsl } from './vertexWgsl.ts'
import { wgslModule } from '../../../math/src/wgsl/assemble.ts'
import { blendShader } from './shader.ts'
import type { ContractKey } from '../lighting/deferred/contractCuts.ts'

// Retaken when the vertex came to pass the item's responsiveness code above the triangle's rank
// (`TRI_RESPONSIVE_SHIFT`), the page reads drew a voxel row's bricks as boxes (`voxelWgsl.ts`), and
// the lobed vertex took the one texture set past the first its maps name (`channelsAlt`), the view
// came to hold the pre-exposure every light is written multiplied by (`preExposure`), a view with a
// plane draws with a module of its own (`clipping`), and the record came to carry its graph's word,
// neutral for a graph's surface.
// and the view gained the wall clock beside the world's time (`realTime`, `materials/graph/clocks.ts`),
// and then a copy of the tone table's baking words (`bake`, `viewLayout.ts`), which the layers drawn on display values show their
// colour through, and then the light buffer lost its sky table by direction (`LIGHT_AIR_MEMBERS`), the sky
// read of a point answering the sky light's cube alone (`skyRadianceAt`), and then the item flags gained
// the marks of the shadow reads a surface asks for itself (`translucentMarksFrom`, `vertexWgsl.ts`), and then
// the item flags gained the two bits that say how its surface is lit (`litFromFlags`,
// `lighting/translucency/modeWgsl.ts`), and then the stage left an item of the other pass of the image
// out of the draw (`otherPass`, the item's and the view's `translucencyPass`), its argument renamed off the
// language's reserved word `pass`,
// and then the code shrank to the two bits of the responsiveness (`RESPONSIVE_MASK`), and then a map's
// texture set took three bits of the channels word, the eight sets a page carries (`MAP_CHANNEL_BITS`), and then the record gained an
// eye's distance of the iris (`irisDistance`).
// The object's holdout bit joined the triangle word (`TRI_HOLDOUT_SHIFT`).
// The view joined the translucency global illumination volume's grid and slices' law (`giGrid`, `giZ`).
// The vertex stage no longer leaves an item of another pass out (`otherPass`, the view's `translucencyPass` and the item's are gone): each draw expands its own items alone (`expand/expansionViews.ts`).
// Retaken for the vertex stage's triangle word: the item's light groups and the material's facts it carries for the fragment (`TRI_LIGHT_GROUPS_SHIFT`, `TRI_MATERIAL_SHIFT`).
// Retaken for the sky material's flag in the triangle word (`MATERIAL_FLAG.sky`): the opaque layer a sky surface writes (`blendSurface`).
// Retaken for the translucent layers drawn smaller than the image (`translucencyScale.ts`): the view's `reduced` ratio, which the vertex stage's pixel
// measure (the facing test) multiplies by (the line's width counts image pixels, whatever the size drawn at), and the function the fragment entries scale their pixel back by (`sceneVsOut`): both (declared once, with the interpolants' structure) leave
// the text's results as they were at the ratio 1 every other pass holds.
// The paint-order word (`ordered`, `ORDER_WORD`) widens the interpolants' `words` only in the programs that sort their layers per pixel: the vertex stage pinned here is not one, so its text is the one the translucent layers drawn smaller took.
// Retaken (with the module) when the lobe extension came to hold the coat normal's second scale per
// frame (`PhysicalInfo.coatNormalScale`, three scales, the graph's law zero in `physicalAt`): the
// text changed there and nowhere else, the old digests coming back with those edits undone.
// Retaken when the fourth flat word came to carry, in a program that does not sort its layers per
// pixel, the rank of the item the vertex belongs to (`ITEM_WORD`, `out.words.w`), which the layers'
// motion stage reads its item's motion at (13951859de): the interpolants' `words` four wide in
// every program, the paint order's word in the one that sorts.
// Retaken (#1598) when the fourth flat word no longer carried the item's rank, the layers' motion
// read at its placement's poses by a stage of its own (`vsMoved`, 076b5b2617), and the view gained
// the view of the lit image every lit layer shows a term of (`BlendView.lightView`, in the word the
// reduced pair left: the size the same, dda6d53e9f): the digest the merged head's run printed.
// Retaken (#1527) when the engine came to speak its own names (e088fd8213): the text built before the
// rename and renamed by its map is the text the tree builds now (c8361be5ac). Retaken again when the
// blend view came to carry the front light's lit word (`BlendView.frontLit`, db4b8fb701), the layer's
// sampled light read only where the image packed it (500032ae79). Develop still pins the earlier digest.
const VERTEX = '929729e80c7defda15433060f3dc6842fdf3a213fdf0642072e06a0b3415433c'
// Retaken when the blend module took that vertex, the per-material responsiveness it writes for
// the temporal pass where its material asks one, and the stored tangents' frame in a
// module of its own (`tangentFrameWgsl.ts`) for the normal map and the lobes both, and then the
// sky: the surfaces read the sky light's diffuse light (`environmentSky`, then the volume's fade to it,
// `translucentSky`), the reflections' environment reads the sky by direction (`reflectionEnvironment`), and then the fog
// took the height law's fields: its block grew to six `vec4`, its text to the law's steps, and then
// a probe that holds no light yet leaves its share of a point unanswered (`probeFieldWgsl`), the
// indirect light of a point is one fragment (`indirectWgsl.ts`), and then that share goes to the sky
// light only where one shines, a scene with none keeping the probes' mean (`indirectGathered`), and
// then the probes came to be held by a pool, named by a table of the atlas (`tableEntry`,
// `poolProbe`) with the level each carries, over levels that follow the eye (`bounceRead`), and
// then a probe's distance along a direction came to be read from its two distance vectors
// (`distanceAlong`), the one rule its neighbours' filter reads them by too, and then the fog's height
// law came to be written over a ray apart from its point (`heightFogAlong`), for the sky's ray that
// leaves the scene (`fogBeyond`), and then the fog read whether an atmosphere shows by one text, and
// gained the test of a background no sky is drawn on (`fogsBackground`), and then the reflections'
// screen march came to be two walks of the depth pyramid, picked by its levels uniform
// (`screenMarch`, `hizTrace`), and then the reflection view's block gained the share of a surface's
// depth taken for its thickness (`thickness`), and then the fog's cubemap,
// volume and sampler were bound in the module and read where a pixel is fogged (`fogResourcesWgsl`),
// the volume's view being read from the light buffer, and the casters' memory, the blue noise and the
// front's radiance became read-only storage textures read by load (`loadOnlyTarget`), and then the
// layers came to write their light multiplied by the pre-exposure (`preExposed`), the sum clipped after it
// (`preExposedClipped`), and the sky light's cubes joined the reflection group, and then the fog
// started its ray at the view's clip plane (`heightFogAlong`, the plane in the fog's view block), and
// then took the fog's switches, its lobe and its observer from that block, and a light record its
// share in the volume (`DirectLight.volume`), and then the reflections' field stage held a ray's answer to a ceiling
// (`reflectionClampRay`) and read the trace's settings from the view (`reflectionView.lobe`, `.taps`, `.denoise`),
// and then the record gained its graph's word, the view the clock, the lighting a per-pixel
// reflectance (`surfaceF0`), a graph's anisotropy its law, and then the film curve's numbers came to be a structure its functions read (`Film`, `filmicFromAp1`),
// and then the sky light's first terms came to be read apart from its colour (`skyHarmonicsSimple`),
// and the view gained the wall clock beside the world's time (`realTime`, `materials/graph/clocks.ts`).
// and the fog's composition came to be a module of its own (`fogCompose.ts`), the volume's law one function (`fog/lawWgsl.ts`)
// and the light buffer a block of the fog spheres (`fogSphere`),
// and then the display route ran the baking's chain on the view's copy of its words (`displayRoute`, `lighting/toneBakeWgsl.ts`: the
// white balance, the grade, the film curve or the standard output transform with its hue tables, the transfer), where it had evaluated
// the film curve at its defaults, and then the reach table's weight at the hue's wrap became the distance past the lower entry
// (`acesReachAt`), and then the air's block took a twentieth slot, the planet's place on the ground
// plane (`ATMOSPHERE_SLOT.planetPlace`), which the light buffer's struct counts, and then the sun's far-shadow distance in the
// shadow maps' projection record became its edge (`farShadowEdge`, `sunCascades`), and then the
// haze's read took the volume's kind and an orthographic view's distance along its direction
// (`viewHazeFunction`, `VIEW_SLOT.ortho`), and then every page position came to call the offset of its row's
// surface (`pageWpoLocal`, `PageInfo.wpo`: a default of none, `wpoGraphWgsl.ts` the real one),
// and then the display route's chain gained the standard output transform's first version
// (`aces13Display`, `lighting/aces/aces13Wgsl.ts`), the glow's measures the two curves share (`RRT_MEASURES_WGSL`) and
// the table's range cut before the transform, and the display value read through the finite and storable cuts (`storableWgsl.ts`),
// and then the graphs' frame (the clocks and the camera of the image, one uniform: `graphFrameWgsl.ts`) replaced the clocks the
// table kept, an item carried the words of its object's offset (`wpoDisableSq`, `wpoCentre`, `wpoMost`), and the page geometry's
// offset became `pageOffset`, a brick of voxels taking the offset at the centre of its box, and then the light
// buffer lost its sky table by direction, and the fog's observer reach came to be written from the
// constant the view block is written with (`FOG_OBSERVER_REACH`), and then the height fog came to
// ask the view whether it shows it (`heightFogShown`) and the sky light to light it
// (`fogSkyLightStrength`, `fogSkyLightColour`, `heightFogLaw`), and then the coloured shadow of the
// translucent casters left the module (the transmittance binding and its reads), a rectangle light
// came to be lit as a point light unless the project switch `translucentRectLights` holds, and the
// surfaces' own shadow reads (`translucentMarksFrom`) were laid in the shadow code, and then the view
// gained the translucent light volume's boxes (`BlendView.volumeCorner`), the layer's surface was
// set apart from its lights (`blendLightsSet`) and the layout one more storage texture, the volume,
// and then the view gained the depth of field's split and the pass's side of it, and then the layer
// wrote its responsiveness mark where it covers a pixel (`blendResponsive`) in place of a share at its coverage,
// and then a graph's context took the direction an orthographic view looks along (`mgViewForward`), and then the
// as-is share lost its second channel: a layer's share output is written 0, and the particles' and the transmissive
// layers' reactive outputs left the module, and then the as-is share left it: a debug view's as-is pixels are
// composed from the surfaces after the temporal pass, the display layers and the responsiveness one location
// down, and then the stage's `otherPass` took an argument that is no reserved word, and then the
// view named a set of passes it draws (`otherPass` tests a bit of it, three passes) and the item carried
// the clip value of its surface's opacity mask, which the responsiveness mark is windowed by.
// The responsiveness left the colour pass for a pass of its own (`fsBlendResponsive`). The shading models a graph picks per pixel joined the light term and the lobes' hooks (skin, hair, eye), and then the preintegrated environment BRDF replaced the split-sum weight of every reflection, the subsurface profile joined the models and the pow5 of the Fresnel. Retaken last, once every blend change of the day was in (the ACES and film tone chain, the
// fog spheres, the clear coat and cloth lobes, the environment BRDF, the sky reads, the shadow reads, the profile and thin subsurface models): each added declaration traces to one of them. The alpha holdout joined: its accumulation stage (`fsBlendHoldout`, `holdoutOut`) and the fog's transmittance it reads (`fogThrough`, `fogHeld`). The fog went per blend mode (`foggedBy`, `fogThrough`), the layer's hdr writes black for a held-out primitive
// (`holdoutPrimitive`, the view's `holdout` word). The holdout stage flattened to one covers/held/seen ladder (`fsBlendHoldout`), the modulating layers' fog squared in one helper (`fogThroughModulating`), the inscattering share a function (`inscatterShare`), the fog opt-out and the mode tests one predicate each. The fog of a blended surface went per vertex (`fogLaidFar`, `fogLocalVertex`, `blendFog`, `fogVolumeOver`, the layer in one extra, the
// per-pixel mark in the triangle word) and the material record gained `fogPerPixel`; a program whose surfaces all take their fog per pixel holds none of its lanes; the cluster identity words moved behind the spans (`clusterIdentity`); the volume lights the translucent and additive layers alone (`blendLightsOf`). The see-through surfaces' indirect light became one fetch of the translucency global illumination volume (`translucentGiWgsl`) in
// place of a gather of the world's probes, their reflection behind the front surface the environment alone (`reflectionEnvironmentOf`). The volume's read drew the sky only where its fade leaves room for it, shared the harmonics' irradiance with the translucent light volume (`lvIrradiance`), and left the surfaces to give back its irradiance themselves (`lambertDiffuse`: the water reads it once). Retaken when the layer's light came to follow its
// material's lighting mode alone (`blendLightsOf`: forward, else none or the volume's), the plain module declaring the mode's codes, and its fog's text a fog-free thin layer reads no fog in. The vertex stage carries the shading model in the flags (`blendShadingFlags`: the unlit one clears the lit flag and the base colour, the others leave their pixel model for the hair's reflection, `blendUnreflecting`), the lightless lane a function
// (`lightlessLane`), and the fog spheres' vertex lost its second count guard. Retaken when the shading model's flags came from one rule (`shadingFlagsOfNumber`, `shadingNumberOfModel`) and a medium from `translucencyMedium`. The item's flags lost the diagnostic view's code (its bits are the pixel model's; the fragment reads the code from `uni.viewFlags`), a fragment that reflects nothing (a hair, a medium) takes no reflection
// (`forwardIndirect`'s `reflects`), and `blendLightsOf` takes the flags. The fragment took the lighting program a pipeline constant (`BLEND_LIGHTING`, `blendLightsOf`), the unlit one closing the lit path, and the vertex stage lost `otherPass`. The reflection lobe lost its probe bands and long axis (`reflectionLobeOf`), the environment alone standing for the probes' field. The standard material's Fresnel took the specular grazing value
// (`slabF90`, `fresnelSchlick(f0,f90,cosine)`) and the split sum its F90 (`math/src/wgsl/lighting.ts`); retaken for the sixth cut (`contactless`, always set in a blend program) and the occlusion that left the diffuse and toon models of a shadowed light. Retaken when the light terms' documentation and cache irradiance dependencies were reworded in the text (`lightTermsWgsl`) and the shadow factor became a declared block (`shadowFactorWgsl`).
// Retaken when the translucency global illumination volume's ambient and directional light were stacked in one texture and the freed slot bound the light profiles' atlas: the text moved in three places and nowhere else (the digest held through the run before). (1) The volume: one declaration `translucentBounceVolume` at binding 21 in place of two at 21 and 26, read by `giSampleVolume` (two `stackedSample` halves) in place of `giSampleVolumes`,
// which left `GI_SAMPLE_WGSL`. (2) Every key that is not `profileless` holds the profile read (`lightProfileOfWgsl`: the atlas at binding 26, its sampler at 49, `lightProfileMultiplier`, `lightProfileOf`) in place of the stand-in that answered 1 (`NO_LIGHT_PROFILE_WGSL`). (3) The light loop's term of a profiled light multiplies by it. Retaken (with the vertex stage) for the lighting lot of 28/10: the blend view's camera-map words in its padding
// (`volumeCamera`), the fog a blended surface takes through the density volumes' camera map (`blendVolumeFog`), the shared shading and declared-term text (`SHADING_TEXT`, `DECLARED_TERM_TEXT`), the front layer's depth carried by its traced radiance (`FRONT_TRACED_FORMAT`), and the direct loops' sine through `sinFromCosUnclamped`. The proofs of the blend on the GPU did not pass before this lot either. Retaken for c9's fourth deduplication sweep
// (29/10): the held layers' read (`loadHeld`) and the packed tables' reads (`packedTableWgsl`) declared once: the same operations. Retaken for the translucent surfaces' scene reflection (29/10): the reflection view's `translucent` words, which every blend reads; a device that does not grant the scene reflection keeps the environment read, its text otherwise the same. Retaken for the sky meshes capture (29/10): a sky surface writes an opaque
// layer (`blendSurface`: its cutout alone reads the base alpha), and the fog beyond a ray is worked out over any reach (`fogBeyondAlong`, `fogBeyondWith` its endless one). Retaken for the simple lights' word (30/10): the lights' tile slice declares the simple light word, `sampledTakes` reads it, and its text holds no backtick. Retaken for the translucent layers drawn smaller than the image (`translucencyScale.ts`): the layers' fragment entries
// hand their body the interpolants at the image's pixel (`layerEntry`), the view's `reduced` ratio being 1 outside the passes of the smaller layers. Retaken at 6f7bf6fe9d (translucent surfaces reflect the scene, order-independent sorted translucency): the module took the reflection view's `translucent` words and the sorted layers' reads (`ordered`), the pin of the commit itself having been taken on a transient tree; the digest has held since.
// Retaken when a verifying image's speaking pixels came to name what is missing (`feedbackMissing`, `feedbackSwap`): the rows swap each time they speak. Retaken when the shadow trace lost its block vote and its subgroup plumbing, and a translucent fragment's own trace took at least `PAGED_SHADOW_UNFILTERED_RAYS` rays, as it is never denoised. Retaken when the `wireframe` view, the x-ray's image under a second name, went: the edges are the
// x-ray's alone. Retaken when a light of no ray, the default, took the filtered read of its map (`traceFilteredWgsl.ts`) in place of one tap. Retaken when the lobe traced took its widths where it is read (`reflectionTopLobe`, `reflectionLobe` gone), to keep its shape under `reflectionSmoothBias`: at the material's own roughness the same widths, but where `lobeAxis` floored one. Retaken when a normal map came to bend in the frame of its UV
// transform (`dataMapFrame`, `materials/texture/mapFrameWgsl.ts`): the base map's and the coat's, stored or rebuilt; an untransformed map's frame is the one it was, bit for bit. Retaken when the transformed deltas' frame became a function of its own, the HLOD bake's too (`uvCotangentFrame`): the same operations. Retaken when a rect light came to read its barn doors (`rectBarnDoorsWgsl.ts`) and the classic filter its sharpen (`pcfWgsl.ts`): flat
// or zero-length doors take the old path. Retaken when the coat normal map came to take the second scale of the frame it is bent in (`physicalValues`, `select(...,stored)`) and the record its three scales (see `VERTEX`). Retaken when the shadow projection's light record carried its source in a word lane (`PagedShadowProjectionLight.sourceWord`, the 1286 review's packed bias word, L LOW): a classic view's bias word whose bits are a NaN's or a
// subnormal's reaches the trace whole; the soft rays read the same float through `bitcast<f32>`. Retaken when a kept layer's surface became a function of its own, the thin water's too (`blendLayerBegin`): the same operations, in the same order. Retaken (#1598) when that vertex came to hand the layers' motion a stage of its own (076b5b2617) and a lit layer came to show the term of the view of the lit image in place of its light, by the opaque
// passes' rules (`blendViewLight`, `blendViewSurface`, `litViewWgsl.ts`), the stage's tail laid by one function (`blendShownOut`) and the fog's inscattering share a text of its own (`INSCATTER_SHARE_TEXT`): the lit image's operations the same, past one test of the view's word (dda6d53e9f); the digest the merged head's run printed.
// Retaken (#1527) when the engine came to speak its own names (e088fd8213): the text built before the
// rename and renamed by its map is the text the tree builds now (c8361be5ac). Retaken again when the
// blend view came to carry the front light's lit word (`BlendView.frontLit`, db4b8fb701), the layer's
// sampled light read only where the image packed it (500032ae79). Develop still pins the earlier digest.
const BLEND = 'f6679b7275e25729b1ad0b6879e1777d7dbf24f343c6a35372015dfea9a4e100'

const CUTS = ['narrow', 'unshadowed', 'rectless', 'sunless', 'localless', 'lobeless'] as const
/** Every contract key: bit `k` of the rank sets `CUTS[k]`. */
const KEYS = Array.from(
  { length: 1 << CUTS.length },
  (_, bits) =>
    Object.fromEntries(CUTS.map((cut, k) => [cut, (bits & (1 << k)) !== 0])) as ContractKey,
)

// The texts are those of a program that reads no word of a copy of a model's instances: the page
// record leaves a copy's words unnamed in its padding (`PAGE_INFO_STRUCT_WGSL`), and no lane, no word
// of the item record past its 28, no context field of a copy enters them.
test('the blend vertex stage text is pinned, lobed and lobeless', () => {
  assert.equal(
    textsDigest([true, false].map((lobes) => wgslModule(blendVertexWgsl(lobes)))),
    VERTEX,
  )
})

test('the blend module text is pinned under every contract key', () => {
  assert.equal(textsDigest(KEYS.map((key) => blendShader(key))), BLEND)
})

// Retaken when the texture sets a map reads grew to four (the record's two-bit `channels`).
test('a lobed vertex reads a set past the first only where a map of its surface or its lobes names one', () => {
  const text = wgslModule(blendVertexWgsl(true))
  assert.match(
    text,
    /var alt=channelsAlt\(m\.channels\);\s*if\(alt==0u&&m\.lobes!=0u\)\{alt=channelsAlt\(physicalAt\(m\.lobes\)\.channels\);\}\s*if\(alt!=0u&&pageHasUvSet\(page,h,alt\)\)\{uv1=pageUvSet\(/,
  )
})
