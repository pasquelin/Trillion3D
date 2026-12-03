# Light patterns

A light with a light pattern (`SceneLight.lightPattern`, id of a `material.lightPattern` material;
`world/material/lightPatternMaterial.ts`) multiplies its colour per point by the material. Material
colour = `emissive` × `emissiveIntensity` × `emissiveMap` at the projection coordinate; no world
position, no depth; drawn once per material.

The map is a slot of the materials' colour atlas (`lighting/lightPattern/maps.ts`:
`appendWebgpuTexture`; tiles asked by `warm`). Fields: `lightPattern`, `lightPatternScale` (10.24 m per axis),
`lightPatternFadeDistance` (1000 m), `lightPatternDisabledBrightness` (0.5), and for a rectangle
`lightPatternConeAngle` (0, at most 89 degrees) (`scene/light/lightPattern.ts`). The table entry
index rides in the light's kind word above the shadow bits (`LIGHT_PATTERN_SHIFT`; 0 = none), set by
the frame (`SceneLightStore.assignLightPattern`).

## Planning and the atlas

Each image (`modules/lightPatterns/frame.ts`, `plan.ts`) maps lights to entries, one per material.
`lightPatternMaxLights` (atlas slots) drops the farthest lights; a sun counts as at the eye.

- Table entries (`entries.ts`, `layout.ts`) per light: fade distance, kind, disabled brightness
  (half float), slot corner, cone tangent, world-to-light-axes matrix (`up, right, along`, each
  over its scale).
- Atlas (`atlas.ts`): one `rgba32uint` texture, slots on top, table under.
- A slot (`renderWgsl.ts`, over `uv` 0 to 1 across its texels) holds the square root of the colour,
  grey or three channels (`lightPatternFormat`); redrawn when its material or map changes; the held frame is drawn while
  a map is not resident (`lightPatternsWaiting`).

## The read

(`lightPatternReadWgsl`.) Point goes to light axes, kind to a coordinate: spot
`xy / (z tan) / 2 + 1/2`, rectangle the same with a cone, point light longitude/latitude, sun its
axes. Wraps; slot read bilinear, clamped, squared, faded to the disabled brightness by
`saturate((fade - distance) / (fade / 5))` from the eye.

Used by:

- Opaque lighting, diffuse and specular (`declaredLight`, `declaredLightSplit`).
- Volumetric fog: sun (`fogSun`; atlas, or own texture); local lights (`fogLocal`) where
  `lightPatternFog` is set. The sun's own texture drawn with other content than the image before
  (another material, one written, another program, drawn where none was or none where one was —
  its program, its maps or the material graph's compiler arrived) keeps a still view drawn for the
  volume's history horizon, which blends it in (`sunFogWaiting`, `settling`); a clock the graph
  reads restarts none of it.
- Translucent layers where `lightPatternTranslucent` is set; translucent light volume injection where
  `lightPatternDeferred` is.
- Surface atlas light term (`declaredIrradiance`, `irradianceTerm`): a light the function dims to
  nothing casts none. The cache's light settles again when a slot it reads is drawn with new content
  (`LightPatternAtlas.drawnAnew`, `lightPatternContent`: drawn at last, another material, one
  written, another format or maps' slots — never a clock's nor a detail's redraw).
- Where `lightPatternBounce` is set: probe cache trace (eye: cascades' uniform `BounceGrid.eye`)
  and view probes' scene trace (`TRACE_SCENE_LIGHT_PATTERN`, binding 16). Probes retrace
  (`restart`) when the atlas changes (`LightPatternAtlas.changes`, `lightPatternRevision`); a
  material reading `time` restarts them each image.
- Not used: reflection rays; clouds' lamps.

## Binding totals

Stage totals (`gpu/core/stageLimits.test.ts`): 16 of 16 sampled textures, 8 of 8 storage buffers (the
eighth: [fog spheres](fog.md#fog) lists), 4 of 4 storage textures (the fourth: translucent light volume, [Transparent surfaces](transparent-surfaces.md#transparent-surfaces)). Bounce programs:

- probe cache trace 7 of 16 (7 of 8, 1 of 4);
- view probes' scene trace 16 of 16 (8 of 8, 3 of 4; `bounce/hitLayouts.test.ts`);
- their temporal pass 15 of 16 (5 of 8, 2 of 4);
- pool kernels: none sampled (5 of 8, 2 of 4).
