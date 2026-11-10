# A camera's post-process

`camera.postProcessSettings` (`null`) and `camera.postProcessBlendWeight` (`1`) are Unreal's camera
Post Process Settings and Post Process Blend Weight: the view drawn through the camera — the world's
own (`world.camera`) or a view's (`addView({ camera })`) — takes the settings it names over the
world's, for its own images alone, as `FSceneView::OverridePostProcessSettings` takes a camera's.

```ts
world.camera.postProcessSettings = {
  whiteTemperature: 4200,
  colorSaturationMaster: 0.6,
  filmGrainIntensity: 0.3,
  vignette: 0.8,
}
world.camera.postProcessBlendWeight = 0.5 // half the way from the world's
```

- A field is the world's setting of that name (`world.exposureSettings`, `world.film`,
  `world.colorGrading`, `world.ambientOcclusion`, `world.screenSpaceTracing`), or the world's
  `vignette` and `sharpness`. A field left out, or `null`, leaves the world's.
- A number the reference blends (`LERP_PP`) is taken `weight` of the way from the world's value to
  the camera's; a switch, a choice, a whole number and the ray-traced occlusion's radius and
  intensity (`SET_PP`) are the camera's whole once the weight is above 0. A weight of 0 or less takes
  none, past 1 is 1.
- The fields are those of `FPostProcessSettings` the engine has: the automatic and local exposure
  and the manual camera (bias, range, histogram, percentages, speeds, method, shutter, ISO, the
  local exposure's contrasts, detail, blur, grey bias and thresholds), the film grain, colour
  fringe, vignette shape and colour, scene tint, the film curve, white balance and the colour
  grade's eighty numbers, the screen-space ambient occlusion and its ray-traced switch, samples,
  radius and intensity, the screen-space reflections' intensity, quality and roughness.
  `CAMERA_POST_PROCESS_SCHEMA` (`trillion3d/llm`) lists each with its family, how it blends and its
  schema. The world's console-variable settings (a quality, a table's size, a project switch) stay
  the world's; the lighting methods, the global illumination, the path tracer, the sampled lights
  and the ambient cubemap, which feed state the views share, the effects' own passes (bloom, depth of
  field, motion blur) and the exposure's curves are not a camera's yet.
- A write is checked whole: a field no camera takes, or a value its rule refuses, throws naming it,
  and the camera keeps what it held. Read, the settings are a frozen copy. A write of other settings
  or another weight redraws the views through the camera; a write of those it holds, compared by
  value, costs nothing and draws nothing, so a page may write them at every edit or image.
- A camera with no settings, or a weight of 0, costs nothing: its views read the world's settings
  as they always did. One with settings reads them through a context of its own, made again only
  when the world's settings, the camera's or its weight move; each view keeps the images it graded,
  the one tone table baked again where two views grade differently.
