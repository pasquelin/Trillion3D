# Decals

A decal is a box projected on the opaque surfaces inside it (Unreal's deferred decal). A mesh that
wears `material.deferredDecal(...)` draws no surface of its own: the box of its geometry, placed by
its pose, is projected along its own `-z`; each pixel of an opaque surface inside the box has the
decal laid over its base colour, metalness, roughness and normal before it is lit, and the decal's
emission added once it is. `world` sessions also take decals declared alone:
`addDecal({ id, matrix, boundsMin, boundsMax, color, opacity, emissive, blend, sortOrder, graph })`,
`setDecal`, `removeDecal`, `decals()` (bad fields: `INVALID_SCENE_DECAL`).

Its texture coordinates run across the box: `(0, 0)` at its corner `(-x, -y)`, `(1, 1)` at
`(+x, +y)`, as a plane facing `+z` lays its texture. A decal's normal output is in the box's axes:
`x` right, `y` up, `z` out of the surface.

| Output (`material.graph('deferredDecal')`) | Laid |
| - | - |
| `baseColor`, `metallic`, `roughness`, `normal` | over the surface's, by `opacity`; an output not wired leaves the surface's |
| `emissive` | added to the lit image, by `opacity` |
| `opacity` | 0 to 1 |

A decal's graph reads the world position, the camera (`cameraPosition`, `cameraVector`), its box's
centre (`objectPosition`), the time, parameters and textures; `vertexNormal`, `pixelNormal` and
`vertexColor` are refused (`INVALID_MATERIAL`), as `specular` and `ambientOcclusion` (the surfaces
hold no value of them). Without a graph a decal lays its `color` by its `opacity` and adds `emissive`
times `emissiveIntensity`.

| Material field | Default | Meaning |
| - | - | - |
| `blending` | `'normal'` | `'normal'`: each output mixed with the surface's by the opacity. `'alphaComposite'`: outputs already multiplied by the opacity, added to the surface's times one minus it; no normal is written. Any other blending is drawn as `'normal'` |
| `renderOrder` (on the mesh) | `0` | of two decals over a pixel, the greater is laid last, ties in the order added |

```js
import { material, object, geometry, Texture } from 'trillion3d'

// A painted arrow on the ground, two metres long, rougher than the asphalt it lies on.
const g = material.graph('deferredDecal')
const paint = g.textureSample(new Texture(arrowImage), { uv: g.texCoord(0) })
g.output('baseColor', g.channel(paint, 'rgb'))
g.output('opacity', g.channel(paint, 'a'))
g.output('roughness', g.constant(0.9))
const arrow = object.mesh(geometry.box(1, 2, 0.5), material.deferredDecal({ graph: g }))
arrow.rotation.x = -Math.PI / 2 // its -z points down, onto the ground
scene.add(arrow)
```

A decal costs only the pixels its box covers on the screen: a decal outside the view is a test of
its eight corners, a scene without one pays nothing, not even its code's bytes. Its textures join the colour atlas at their
first use, read at the detail the box shows on the screen. Decals lie on the first closure of a pixel
and in the main lit image; the transparent surfaces, drawn later, are never under one. A view whose
resolve paints a diagnostic draws none.

The decals are a module, `decals`, on by default ([Modules](../modules.md)):
`world.modules.set('decals', false)` keeps every decal as declared — the meshes, their materials, a
session's `addDecal` — and lays none, adds no emission, holds no buffer, program nor pipeline and
fetches nothing; back on, they are drawn as they stand. Their code is fetched by the first image of a world
that holds a decal: a page that holds none never downloads it, a world that holds one from its
opening draws it from its first image, and a decal added later is drawn from the image after its
code arrived, the images going on without it meanwhile.
