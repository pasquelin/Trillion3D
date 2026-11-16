# Translucent sources

A translucent source — one that transmits light (`KHR_materials_transmission`) or one drawn
alpha-blended — is baked by default as it is seen through (`translucency: 'seenThrough'`), on every
level alike, so a far glass tower keeps the tint it has up close. The engine draws such a surface as
a layer over what lies behind it: its own lit layer covers a share of the pixel, and what lies
behind it shows through the rest. The bake's share `c` is the surface's opacity where it is
blended, times, where it transmits, `max(1 − transmission, metallic)`. A baked texel is opaque, so
each of its channels but the normal — base colour, roughness, metallic, specular, emission — holds
`c` of the surface's own value and `1 − c` of the value of the first opaque surface behind it,
translucent layers composing front to back (eight at most); where nothing opaque lies behind, the
last layer met stands for it, so a pane against the sky keeps its own colour. The normal is the
outermost surface's. An `approximate` layer's views compose the layers along each pixel's ray; a
`merge` layer's atlas bakes a translucent material on its mesh and composes each texel over what
the ray from it inward along its normal meets among the merged objects; both by the one sum, so no
level differs from the next. The absorption colour and the Fresnel the engine lays on the light
passing through are not baked: they tint light, which no material channel holds. For the curtain
wall of a tower — base colour 0.35/0.45/0.55, metallic 0.3, roughness 0.06, transmission 0.4 — `c`
is 0.6: the texel holds 0.6 of the pane over 0.4 of the core behind it; before a core of
0.08/0.09/0.10, roughness 0.6, it bakes to about 0.24/0.31/0.37, metallic 0.18, roughness 0.27.
`surfaceOnly` bakes the surface alone: an approximation's views skip it and show what lies behind,
a merged atlas bakes its own colour.

What a merged atlas folds into a translucent part's texels is no surface of the merged mesh. Left
in, the core's sides are still surface the actor's cluster DAG (`clusterDag`) simplifies, each
surface priced on its own: a coarser level holds each within a pixel where it is drawn, a pixel a
kilometre away spans more than the half metre between wall and core, and wherever a coarser level
moves the wall in or the core out, the core's own dark, rough texels stand nearest the eye — the
far tower takes its core's look, a change no error of a distance counts. So a triangle leaves the
mesh when every point a lattice samples on it looks along its own normal first at the back of a
part seen through — the ray the bake casts inward from that part, turned back —, and, where the
flattened material draws both faces, its back looks first at the back of another surface, into a
closed one. The wall alone stands for both at every level, its texels holding both, and the DAG has
fewer triangles to cut. Whatever no such part covers stays: the core's top, a surface behind an
opaque one, one a pane looks at face on, or one behind a pane modelled as a box, whose inner face
looks at it. `surfaceOnly` folds nothing, and takes nothing out. The distance field and the cards
of the cell's actors read the mesh as it is left (`hlod/flatten/merge/flat/folded.rs`).
