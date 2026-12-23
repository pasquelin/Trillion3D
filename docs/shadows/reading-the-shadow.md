# Reading the shadow

One estimator shades every surface: the receiver's trace (`trace/receiverTraceWgsl.ts`) — the normal
bias, a screen ray for the contact, then rays across the light's disk or sphere marched through the
stored depths. Opaque surfaces read it from the mask, where the projection pass traced it 64 pixels
a workgroup, every lane tracing exactly its ray count (`shadowRayCountDirectional`, `shadowRayCountLocal`): none by default and at every quality level, the map read through the filter below; one or more, jittered rays a pixel a frame (fresh blue noise each frame), which the spatial denoise (`pagedShadow/denoise/`) and the temporal antialiasing integrate. No adaptive ray count is kept: a block vote would bias sparse occlusion into 8x4 blocks. A blended surface reads its own fragment on
the same view and maps, as two project switches say (`shadowTranslucentQuality`,
`shadowTranslucentLocalLights`, read once when the session opens, `frame/prepare/setup.ts`, a later write refused by name): by
default one sample of the sun's map (`lighting/direct/shadowTraceWgsl.ts:pagedShadowSampleFactor`, the local
lights lit whole), at quality 1 the trace itself on the same view, noise, maps and depth pyramid
(`pagedShadowTraceFactor`), lone: it reads its ray count from the light's own kind and traces every ray, as a pixel of the projection does. A material asks more of its own:
`translucentDirectionalLightShadowQuality` above 0 takes the trace for the sun on its surfaces
whatever the project switch says, `translucentLocalLightShadow` shadows the local lights on them,
and `translucentLocalLightShadowQuality` above 0 takes the trace for those lights; the marks ride
the item's flags (`materials/surface/surfaceModelWord.ts:TRANSLUCENT_SHADOW_MARK`,
`lighting/direct/shadowWgsl.ts:translucentMarksFrom`), and the programs of a scene whose surfaces
ask nothing hold none of that code. A rectangle light lights a translucent surface as a point light
at its centre unless the project switch `translucentRectLights` is on
(`blend/shader.ts:translucentLitKey`), and the translucent programs then hold none of the rectangle
shading. The receiver's normal is the surface's shading normal — the G-buffer's for an opaque pixel,
the fragment's for a blended one —: nothing is stored per pixel for the shadow. Every pass reads the
pool through the same buffers, one a slice, bound whole (`pagedShadow/resources.ts`): 128 MiB at 2048 pages,
256 MiB at 4096, 512 MiB at 8192. The device's binding is WebGPU's limit on that size (§ 3.6.2,
`maxStorageBufferBindingSize`, `maxBufferSize`), the session asks the adapter's
(`session/engine/common.ts`), and a device that holds less than the level asks draws the largest
pool that fits (`pagedShadow/layoutBytes.ts:pagedShadowPoolPagesBound`). A page not drawn hands its point to the
next coarser level mapped; where none holds it, it is lit.

A light of no ray (`shadowRayCountDirectional`, `shadowRayCountLocal` at 0) reads its map through
the filter instead (`trace/traceFilteredWgsl.ts`): the sixteen texels around the receiver, each
compared with the receiver's plane carried to the texel and lifted by half its climb. Only the
pixels on a shadow's edge need them, and the suns' projection finds the edge first, from the pool's
edge bounds (`pagedShadow/edgeBoundsWgsl.ts`: the nearest and the farthest depth of every 4×4 texels of a
page's slice 0, rebuilt for the pages of a sun's map a frame cleared, drew or merged). A local
light's window reads every tap, whatever the host: its windows, receivers near their light and
often lit at a grazing angle, are seldom decided, and the test read before each one's taps cost
more than it saved (the open world's eight lamps; `trace/traceFilteredWgsl.ts:pagedShadowPcfEdge` leaves a
local map to its taps before any read, and a trace of no sun compiles no test). For each tile its window's
texels lie in, the plane's least and greatest over those texels are taken at the corners of their
centres, widened by a rounding of 2⁻²⁰ of their terms' size that no order of the taps' own sums
crosses (`trace/edgeRounding.test.ts`). Where the nearest depth of every tile lies under the
least, every tap would compare lit: the share is 1, no tap read. Where the farthest of every tile
lies over the greatest, every tap would compare blocked: the weights are summed as the taps sum
them, no tap read, the occluder at the mean of the tiles' farthest depths from the light — but for
a subsurface receiver, which reads the occluder's distance the taps give. Any other window reads its taps, as does one with a page that
is not mapped at its own level or mip (none, or a coarser one in its place, whose texels, depths
and lift are others). A blended surface's trace takes the same test for its suns, on the same bounds where the
device grants its fragment stage one storage buffer past those it binds (`blend/groupLayouts.ts:
grantsShadowEdges`, the bounds at `BLEND_SHADOW_EDGES_BINDING`): the bounds are the pool's, a tile
of a page's texels each, so they answer the window of a fragment in front of the opaque depth as
they answer an opaque pixel's; elsewhere, and in the views of the maps, every tap is read. Whenever
the test answers, its share is the taps', to the bit (`trace/edgeTest.test.ts`,
`tests/gpu/lighting/shadow-edge.gpu.ts`, `tests/gpu/paged-shadow/blend-edge.gpu.ts`).

A texel is a third to two thirds of a pixel (the clipmap's level follows the screen), so a sun of no
ray draws an edge one to two pixels wide at every distance from its occluder; the sun's disk (its
`angularRadius`) widens it in proportion to that distance, by several pixels under a building or a
tree, hard at the contact. The projection keeps each sun's occluder distance
past its layer of the mask (`projection/projectionEntryWgsl.ts`, `frame/pagedShadowMask.ts` `occluders`), and
before the lighting reads the mask a pass draws that penumbra in the screen
(`denoise/penumbraWgsl.ts`, on the denoise's tile list, whatever `shadowDenoise` says; the projection writes
the words the list is made from, a tile a workgroup: the suns that light it and how far their penumbras
reach, so that no pass reads the mask back and a hard shadow lists no tile): for each
pixel near an edge, a search out to the widest penumbra that
reaches its tile, 32 pixels at most, averages the distances of the
shadowed pixels of its plane whose penumbra reaches it, each by the light it takes there, so that a near occluder's
edge stays its own as a far one nears it; the penumbra's half width across the light is
that mean times the tangent of the sun's angular radius, less the spread the filter gave the edge
already, and the share is the mean over that disk across the light, its sixteen to thirty-two taps laid over the
ellipse the disk is on the receiver's plane in the screen (`pnEllipse`), whichever way that plane
leans from the eye and from the sun, a shadowed one shading no farther than its own occluder's penumbra reaches; past it, it lights no dark pixel, and
two shadows that touch stay dark between them. A disk under half a pixel leaves the edge
as the filter drew it; nothing in it is random. Without it the jittered pixels read every edge, and a
wire's or a branch's thin shadow, as sharp as the geometry's, a step that crawls along them.
