# Tyre marks

The `marks` module (`sdk-core/modules/marks/`, `modules/marks/`): the rubber a sliding tyre leaves
on the ground — wheelspin at a launch, a locked wheel, a slide across, a drift — and the print a
loaded tyre or track presses into soft ground (sand, snow, grass, mud), even without a slide. On by
default, no part, no requirement; its pass is the `marks` family, fetched by the first image of a
session whose world's vehicles laid a mark. A world with no vehicle, or whose vehicles never slid
on a ground that keeps rubber, costs nothing: no buffer, no program, no byte fetched.

## From a step to the ring

After each physics step the page notes each vehicle's words (`physics/vehicles/vehicles.ts`,
`noteStates`) and hands the tyre words, raw, to `layVehicleMarks`
(`sdk-core/modules/marks/ring/layMarks.ts`): no intermediate object, nothing allocated past a
vehicle's first marks and each `vehicle.set`. The world's marks are found by the vehicle's scene
(`markStoreOf`), born on the world's clock (`EngineContext.worldClock`'s slot).

Each wheel reads `WHEEL_TYRE_AT`: on the ground, the contact point and normal (held upward), the
load (N), `slideAlong` and `slideAcross` (m/s), the body and the terrain rank it touches. The ground
says what it keeps (`readGround`, read again only where the body or the rank changes): a terrain
quad its height field's material at the rank (`TerrainPhysicalMaterial.rubber`, `.print`), any other
body its material's matter (`material.physics`, `PHYSICS_MATERIALS`: `asphalt` keeps all the
rubber, `sand` 0.5 print, `snow` 0.6, `grass` 0.3, `mud` 0.8). Then:

- **rubber** = the ground's rubber × a smooth step of the slide from `slideStart` (1.5 m/s) to
  `slideFull` (6 m/s) × the load's share, at most 1;
- **print** = the ground's print × the load's share, at most 1; a tracked vehicle's is negative:
  its links, not a tyre's chevrons;
- **the load's share** is `2k / (1 + k)` of `k = load / loadRest` — 1 on the rest load, ⅔ at half
  of it, 4⁄3 at twice —, `loadRest` the mean load of the vehicle's wheels on the ground by default.

A strip is **cut** where the tyre leaves the ground, marks nothing (both 0), touches another body,
touches a body that is not static, or jumps more than 64 segments in a step. Each sample is **owed**
until the next shows how far it went: laid where it stands `marksSegmentLength` (0.25 m) from the
strip's last node, or turned from its last segment past `marksTurnAngle` (8°), dropped else. A
strip's first sample is laid at once; a cut lays the owed one, so a strip ends where the tyre last
marked.

**The ring** (`MarkStore.nodes`, `marksCapacity` × 12 floats, made at the first node): a node is
`MARK_NODE` — point, normal, half width (`contactWidth` × `wheelWidth` / 2), rubber, print, birth,
the tread's phase (metres along the strip over `treadPitch`, modulo 4096), and the ring index of the
node before it (−1 a strip's first). Full, the oldest is written over; a wheel whose last node was
written over begins a new strip. `world.clearMarks()` empties it; a new `marksCapacity` lets it go.

## The pass

At the `writtenSurfaces` point, after the decals — rubber over road paint —, `encodeMarks`
(`modules/marks/markFrame.ts`) sends the nodes laid since the last image (one `writeBuffer`, two
where the range wraps, the whole ring where it went round), then the **heads**: one a wheel that
marks now, from its strip's last node to the tyre as the frame draws it — the wheel's drawn centre
brought down its last sample's normal onto that sample's ground (`writeMarkHeads`) —, so the mark
never runs ahead of the tyre. One instanced draw lays every segment and every head
(`modules/marks/markWgsl.ts`): a box along the segment, `marksThickness` (0.15 m) above and below,
drawn by its back faces. Its fragments read the opaque depth and keep the surface's point where it
lies:

- past the plane at the segment's start — perpendicular to the travel at its first node, the
  direction that reached it — and short of the one at its end: two segments that meet share one
  plane, and no part of a strip is laid twice;
- within the half width, the side softened over the pixel's size, and within the thickness;
- on a surface whose normal, from the depths around the pixel, is within `marksMaxSurfaceAngle` (60°)
  of the ground's — the tyre's tread and the underbody stay bare;
- on a surface that takes marks: not `NO_MARKS_SURFACE_FLAG`, which the resolve sets for a `movable`
  object or one a dynamic or kinematic body carries (`PLACEMENT_NO_MARKS`, `objectOffsetRow`).

A strip's first node and a head reach half the contact ahead or behind, softened. The cover fades
by age — whole until `marksLifetime − marksFadeTime` (240 s), gone at `marksLifetime` (300 s) —,
by rank past the ring's oldest sixteenth, and is held to `marksMaxOpacity` (0.85). The rubber pulls
the base colour toward `marksRubberColor` (0.02), the metalness toward 0 and the roughness toward
`marksRubberRoughness` (0.55) through blend constants: marks laid over one another compose as
layers of one colour, in any order, in one draw. The print darkens the ground itself by the tread's
pattern along the strip — a tyre's chevrons, a track's links —, its mean where a pixel spans a
pitch. The normal is never written. A quiet view is drawn again while the ring's oldest node fades
on the world's clock (the `tyreMarks` term); a paused world's stands.

## Settings and API

- `world.marks` (the `marks` family, `sdk-core/contracts/marksOptions.ts`), each live:
  `marksCapacity` (20 000, at most 2 097 152), `marksLifetime` (300 s), `marksFadeTime` (60 s),
  `marksRubberColor` (0.02), `marksRubberRoughness` (0.55), `marksMaxOpacity` (0.85),
  `marksThickness` (0.15 m), `marksMaxSurfaceAngle` (60°), `marksSegmentLength` (0.25 m),
  `marksTurnAngle` (8°). `world.clearMarks()` lets every mark go.
- Per vehicle, live, never made again: `vehicle.set({ marks: { enabled, slideStart, slideFull,
loadRest, contactWidth, treadPitch } })` (`VehicleMarksOptions`, checked by `vehicleMarksFault`):
  `true`, 1.5 m/s, 6 m/s, `null` (the mean load), 0.85, `null` (0.04 m a tyre, 0.15 m a track).
- The ground: `rubber` and `print` (0 to 1) of a `TerrainPhysicalMaterial`, and of each
  `PHYSICS_MATERIALS` preset.
- The engine stats' scene section counts the nodes held (`tyreMarks`).
- Off (`world.modules.set('marks', false)`): no node laid, no draw, nothing fetched; the stop gives
  back the program, the uniform and the nodes' copy, and the world's ring.

Tests: `sdk-core/modules/marks/ring/layMarks.test.ts` (launch, locked wheel, slide across,
darkness by slide and load, jump, kerb, a moving body, soft ground), `markRing.test.ts` (wrap,
heads, clear, off, per-vehicle options, no allocation), `modules/marks/markWgsl.test.ts`,
`modules/marks/marksModule.test.ts`.
