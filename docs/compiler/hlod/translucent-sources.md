# Translucent sources

A translucent source — one that transmits light (`KHR_materials_transmission`) or one drawn
alpha-blended — is baked by default as it is seen through (`translucency: 'seenThrough'`), on every
level alike, so a far glass tower keeps the tint it has up close. The engine draws such a surface as
a layer over what lies behind it: its own lit layer covers a share `c` of the pixel — its opacity
where it is blended, times, where it transmits, `max(1 − transmission, metallic, roughness)` —, and
what lies behind it shows through the rest, tinted where it transmits by its colour through both
faces' Fresnel. A baked texel is one opaque surface, so the bake adds up what each layer sends back
— its diffuse albedo `(1 − metallic) × colour` and its specular reflectance, at the share of the
light the layers before it let through, its roughness weighed by that reflectance — front to back
until an opaque surface (eight layers at most), then solves for the one base colour and metallic
that send back as much: the diffuse albedo per channel, the reflectance at its luminance. Where
nothing opaque lies behind, the last layer met stands for what no layer covered, so a pane against
the sky keeps its own colour. The normal is the outermost surface's. An `approximate` layer's views
compose the layers along each pixel's ray; a `merge` layer's atlas bakes a translucent material on
its mesh and composes each texel over what the ray from it inward along its normal meets among the
merged objects. For the curtain wall of a tower — base colour 0.35/0.45/0.55, metallic 0.3,
roughness 0.06, transmission 0.4 — half a metre before its core — 0.08/0.09/0.10, roughness 0.6 —
`c` is 0.6 and the core is seen through the pane's tint, about 0.11/0.13/0.14 of it: the texel
bakes to base colour 0.212/0.274/0.335, metallic 0.268, roughness 0.087 — the pane's reflection
sharp, the core dark behind it —, where mixing each channel at the shares baked a paler
0.244/0.307/0.374, metallic 0.18, roughness 0.27. `surfaceOnly` bakes the surface alone: an
approximation's views skip it and show what lies behind, a merged atlas bakes its own colour.
