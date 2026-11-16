# Density volumes: preshading and level of detail

`densityVolumesPreshading` (`false`) bakes a volume's material into three 3D textures
(extinction, albedo, emission) before the march, which then reads the textures instead of
evaluating the material at each step. `densityVolumesCLOD` (`true`) makes a volume far from
the view coarser: its lighting cache, occlusion and baked grid have fewer voxels and its march steps
are longer.

| Setting | Default | Meaning |
| - | - | - |
| `densityVolumesPreshadingMipLevel` | `0` | level of the baked textures the march reads; levels are filtered from the first, which the reference never does |
| `densityVolumesPreshadingPixelFormat` | `2` | `0` keeps the red channel alone, `1` to `3` the colour channels |
| `densityVolumesPreshadingCLOD` | `1` | baked grid size: `0` the volume's, `1` over the level of detail's factor, `2` the lighting cache's |
| `densityVolumesCLODBias` | `0` | above `0` coarser, below `0` sharper |
| `densityVolumesVolumeResolutionX` / `Y` / `Z` | `0` | above `0`, replaces that axis of the resolution the bake, lighting cache and occlusion use |
| `densityVolumesAmbientOcclusionRayCountX` / `Y` | `4` | occlusion rays a side, `1` to `8` |

```js
// Baked volumes, sharper than the default level of detail, lit at 64 voxels on every axis.
const world = createWorld('viewer', {
  densityVolumesPreshading: true,
  densityVolumesCLODBias: -1,
  densityVolumesVolumeResolutionX: 64,
  densityVolumesVolumeResolutionY: 64,
  densityVolumesVolumeResolutionZ: 64,
})
```
