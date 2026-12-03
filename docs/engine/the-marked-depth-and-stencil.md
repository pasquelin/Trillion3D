# The marked depth and stencil

While an object asks (`Object3D.renderMarkedDepth`, `markedDepth` not 0), `renderMarkedDepth`
(`frame/render/encodeMarkedDepth.ts`) draws the main view's image again before the main view, in a
persistent view of its own (`ViewOverrides.markedDepthCapture`: no lighting, shadow, fog, sky or
effect). It has the main view's camera, size and lists; roots of objects that do not ask are left out
of its cut (`writeCutViewSet`, the roots the view does not draw), so nothing in front of an asking
object hides it. The request, stencil value and write mask are one word (`markedDepthWord`,
`contracts/markedDepthAbi.ts`) held by the object's root (`RootOffsetRow.markedDepth`) and written to
its placement's record (`PlacementInfo.markedDepth`, in the record's padding); `createRootOffsets` lists
the asking roots (`askingMarkedDepth`). The view's image is the rastered visibility; in place of
shading, `encodeMarkedDepthView` runs the emission (`visibility/markedDepth/markedDepthEmit.ts`), one
full-screen pass writing, for each pixel showing a cluster, the view's depth into the marked depth
target (`depth32float`, cleared to the far) and, in the stencil-writing mode, the cluster's object value
(its value under its mask, the whole value for the default mask) into the second channel of the stencil
target (`rg16uint`). The targets are made when an object first asks (`markedDepth` 1 gives them back,
with the view, when none does; 2 and 3 keep them) and are retired, never destroyed.
