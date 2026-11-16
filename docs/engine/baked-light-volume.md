# Baked light volume

Baked by the compiler (`lightmapBake`, [COMPILER.md](../compiler/baked-light-volume.md#baked-light-volume)),
read by position (`lighting/bakedLightVolume/`, the read side, and `modules/bakedLight/`, the baked light module's
frame step, resources, streamer and reader; `sdk-core/src/lighting/bakedLightVolumeFile.ts`;
file: [FORMAT.md](../format/volumetric-lightmapbin.md#volumetric-lightmapbin)).
`parseBakedLightVolume(bytes)`; `createBakedLightVolumeTextures(device, data)` (nine 3D textures);
`writeBakedLightVolumeView(words, at, data, shown)` (four `vec4f`; zeros when absent or `shown`, the
`bakedLightVolume` setting, is false); `bakedLightVolumeWgsl(group, first)`: 11 bindings from `first`
(`bakedLightVolumeLayoutEntries`, `bakedLightVolumeGroupEntries`).

- `vlmBrickUvs(world)`: position clamped into the volume (at most 0.99 of its size) to brick atlas place.
- `vlmSh1`, `vlmSh2`, `vlmSh3(uv)`: one to three bands; coefficients [0, 1] back to [-1, 1], times the
  ambient and the scales `0.488603/0.282095` (linear ones), `1.092548/0.282095`,
  `4 · 0.315392/0.282095`, `2 · 0.546274/0.282095`. `vlmDotSh1`, `vlmDotSh2`, `vlmDotSh3` project them.
- `vlmSkyOpenDirection(uv)` ([-1, 1]; length is the sky's visibility). The stationary sun's shadowing
  layer is unread; a `static` light is baked into the indirect light. Baked without a shadowing sky
  light (`skyLight`), the fog's sky shadowing stays off (`lightmap.skyOpenDirection` undefined).

Finest bricks, where the file keeps cells (`loadingCellSize`), stream: atlas room at most
`bakedLightVolumeBrickMemory` MB (default 30); each image, cells within
`bakedLightVolumeLoadingRange` metres (default 64) are Range-read nearest first
(`modules/bakedLight/cells.ts`). A cell the room cannot hold is told once
(`baked-light-volume-room`); a failed read, `baked-light-volume-cell-failed`. The fog's static term:

```wgsl
// where the cell's world position is `world`, the fog's phase `phaseG` and the view direction `cameraVector`
// (from the eye to the point; the bake's coefficients are those of the scene's own axes, up or not)
var brickUvs=vec3f(0.0);
if(skyScattering>0.0||staticIntensity>0.0){brickUvs=vlmBrickUvs(world);}
// the sky's visibility, where the sky light wants its static shadowing
if(skyStaticShadowing>0.0){visibility=length(vlmSkyOpenDirection(brickUvs));}
// the static term: the indirect light of the stationary lights, the direct and indirect of the static
if(staticIntensity>0.0){
 let hg=vec4f(1.0,cameraVector.y,cameraVector.z,cameraVector.x)*vec4f(1.0,phaseG,phaseG,phaseG);
 lightScattering+=(staticIntensity/PI)*max(vlmDotSh2(vlmSh2(brickUvs),hg),vec3f(0.0));
}
```

`staticIntensity` is the height fog's `volumetric.staticLightingScatteringIntensity` (default 1, at
least 0) while `bakedLightVolume` is on, else 0. The session reads the file with the manifest
(`readBakedLightVolume`, `modules/bakedLight/fileLoad.ts`, checked against its size and
digest; `EngineContext.bakedLightVolumeData`); textures are made once (`bakedLightVolumeOf`).
All of it is the baked light module's (`bakedLight`, [modules](modules.md)): while it is off the
session's opening reads no file and the frame makes nothing, every reader answering black as for a
scene baked with none; its stop lets go of the file read (`bakedLightVolumeReader`, forgotten)
and retires the textures, and the first image after its start reads the file again.
