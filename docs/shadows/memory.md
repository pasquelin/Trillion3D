# Memory

The set, the mask and the raster's lists are granted within the room
the GPU budget leaves the shadows (`modules/shadows/vsm/frame/vsmGrant.ts:grantEngineVsm`); their
total is `shadowPoolBytes` (`lighting/shadows/vsm/frame/vsmStats.ts`). Rules a contributor keeps:

- **Made only for what casts.** No set exists while no light casts or nothing casts into the maps:
  every root of the cut parked or `castShadow = false` (`castsIntoMaps`,
  `lighting/shadows/vsm/frame/vsmCasters.ts`; a world DAG's root counts as a caster). The frame
  plans no map, funds no mask and reserves no set (`castingLights`); a set held from before is freed
  or kept by `shadowDynamicDeallocationMode`, as when the shadows are off. A 256 × 144 preview of a
  mesh that casts no shadow under a casting sun allocated 1197 MiB on the tests' device, 315 MiB
  without the set (`vsmCasters.test.ts`).
- **Fixed size.** The physical pool is the setting's (`shadowMaxPhysicalPages`, rounded up to whole
  rows of 128 pages, as the reference rounds it), held to what one binding of the device holds
  (`vsmAsked`, `lighting/shadows/vsm/frame/vsmLightMaps.ts`). It follows neither the view's size nor
  its fill: a full pool raises the global resolution bias instead (below).
- **Made again without a gap.** A setting that makes the set again after the first image (the pool
  asked, the occlusion culling, its second layer, the kept pages, the receivers' cover, the
  prefiltered distant shadow, the maps switched between virtual and classic, the overdraw view's
  counts) keeps the set held while the next set's programs compile off the frame; their landing
  swaps the next set in, told once (`setMoveHeld`, `modules/shadows/vsm/frame/vsmSetMove.ts`).
  Meanwhile every reader of what the maps draw reads the settings of the held set's last plan
  (`planMapSettings`, `lighting/shadows/vsm/frame/vsmMapSettings.ts`): the plan, the cache's key,
  the frame's lights, the marking, the raster, the projection, the masks (the suns' occluder layer,
  the lights a pixel keeps), the level of detail, the occlusion pyramid's build, the sampled lights'
  kind of maps. The hold is decided before the set is sized: held, it is grown for the lights its
  own settings read, never the new ones', and a set granted meanwhile (an overflow of its maps, a
  growth refused) is asked the held set's flags, whose programs are compiled, the move holding it
  in its place (`SetMove`, one record a session). A
  move whose programs are compiled — a quality level's pool alone — swaps at once.

- **Never a crash, never an allocation the budget refuses.** Past the room, the pool is made with
  half the pages, down to an eighth: coarser shadows, said once (`gpu-out-of-memory`). When not
  even an eighth fits, the lights read no shadow, by name, until the room holds it or the lights
  change. A set the device refuses is undone whole and asked again only for other lights.
- **Coarser, then finer again.** A pool the GPU budget drew short of the setting (no part of the reference) grows back to it once the room holds it, at most
  every `VSM_PRESSURE_CALM_FRAMES` (`shadow-pool-regrown`). A full pool raises a global resolution
  bias (`VsmCacheManager.readPoolFeedback`, `modules/shadows/vsm/cacheManager.ts`).
- **Said, never hidden.** `shadowResolutionBias` is the pool's halvings from the one asked plus that bias, which reads
  `0` once its fall has stalled under `VSM_PRESSURE_BIAS_NONE` (a bias no level feels); above `0` the reference mode
  refuses its capture (`REFERENCE_SHADOWS_REDUCED`).
