# Tyre marks

The `marks` module (`sdk-core/modules/marks/`, `modules/marks/`): the rubber a sliding tyre leaves
on the ground — wheelspin at a launch, a locked wheel, a slide across, a drift — and the print a
loaded tyre or track presses into soft ground (sand, snow, grass, mud), even without a slide. On by
default, no part, no requirement; its pass is the `marks` family, fetched by the first image of a
session whose world's vehicles laid a mark. A world with no vehicle, or whose vehicles never slid
on a ground that keeps rubber, costs nothing: no buffer, no program, no byte fetched.

## From a step to the ring

A tick of the physics worker keeps, beside each vehicle's newest record, the records of each step
it took, in order (`TickRecords.steps`, `physics/recordTick.ts`). The page hands each step's tyre
words, raw, to `layVehicleMarks` (`physics/vehicles/vehicles.ts`, `lay`;
`sdk-core/modules/marks/ring/layMarks.ts`, through `sdk-core/modules/marks/laying/engine.ts`), as
the tick comes or held for the per-step hooks' delay (`physics/step/stepReads.ts`): a slide of one
step marks whatever the steps a tick takes — at 30 images a second and 60 steps, two a tick. No
intermediate object, nothing allocated past a vehicle's first marks, each `vehicle.set` and each
making. The world's marks are found by the vehicle's scene (`markStoreOf`), born on the world's
clock (`EngineContext.worldClock`'s slot).

A vehicle made in the simulation (`vehicleMarksMade`, at its connection and at each making again)
has its wheels' widths read as the physics reads them, its wheels at the pose the page placed them
at: a strip's width never comes from a wheel's pose during a step, where a steered wheel's bounds
are wider. A vehicle taken out for good (`dropVehicleMarks`: removed from the world, its body gone
or made again, the session closed — not a vehicle made again by a `vehicle.set`) has its strips
cut and its tracks let go at once, whether an image is drawn or not: they hold the vehicle no
longer. What its strips laid stays in the ring.

Each wheel reads `WHEEL_TYRE_AT`: on the ground, the contact point and normal (held upward), the
load (N), `slideAlong` and `slideAcross` (m/s), the body and the terrain rank it touches. The ground
says what it keeps (`readGroundMatter`, read at every step, so a page's write marks from the next;
the body, whether it moves and the mesh it is read again only where it changes, so no step hands a
body's id into a call; off the ground a wheel holds none). The wheels' grounds and the tyre's law
there are read once a step for the marks and the vehicle sounds both (`readWheelGrounds`,
`sdk-core/modules/marks/ring/wheelGrounds.ts`): the page lays a tick's marks before it reads its
newest records, so the sounds hear the last step's without reading it again. A body its matter as the physics reads it — its
material's preset (`material.physics`, `PHYSICS_MATERIALS`:
`asphalt` keeps all the rubber, `sand` 0.5 print, `snow` 0.6, `grass` 0.3, `mud` 0.8), the
material's own `rubber` and `print` over it, the default's (a hard ground) for a group's body,
which wears none —, the body's own (`physics.rubber`, `.print`) over that; a height field's quad
its material at the rank (`TerrainPhysicalMaterial.rubber`, `.print`), a share it leaves out the
body's, as its friction and restitution are. A height field, a material and a body refuse a rubber
or a print that is not a number from 0 to 1 (`MATTER_SHARE_RULES`), as a terrain's physical
material does. Then:

- **rubber** = the ground's rubber × a smooth step of the slide from `slideStart` (1.5 m/s) to
  `slideFull` (6 m/s) × the load's share, at most 1;
- **print** = the ground's print × the load's share, at most 1; a tracked vehicle's is negative:
  its links, not a tyre's chevrons;
- **the load's share** is `2k / (1 + k)` of `k = load / loadRest` — 1 on the rest load, ⅔ at half
  of it, 4⁄3 at twice —, `loadRest` the mean load of the vehicle's wheels on the ground by default.

A strip is **cut** where the tyre leaves the ground, marks nothing (both 0), touches another body,
touches a body that is not static, or jumps more than 64 segments in a step. Each sample is **owed**
until the next shows how far it went: laid where it stands `marksSegmentLength` (0.25 m) from the
strip's last node, or turned from its last segment past `marksTurnAngle` (8°) once it went the
strip's half width at least — closer, the turn is the contact's own tremble: a tyre spinning on the
spot lays no node in place —, dropped else. A strip's first sample is laid at once; a cut lays the
owed one, so a strip ends where the tyre last marked.

**The ring** (`MarkStore.nodes`, `marksCapacity` × 12 floats, made at the first node): a node is
`MARK_NODE` — point, normal, half width (`contactWidth` × `wheelWidth` / 2), rubber, print, birth,
the tread's phase (metres along the strip over `treadPitch`, modulo 4096), and the ring index of the
node before it (−1 a strip's first). Full, the oldest is written over; a wheel whose last node was
written over begins a new strip. `world.clearMarks()` empties it; a new `marksCapacity` lets it go,
and so does the module's stop. The ring is the world's: a session's close — a lost device and the
world opened again — keeps it, and the next session's first image sends it whole.

## The pass

At the `writtenSurfaces` point, after the decals — rubber over road paint —, `encodeMarks`
(`modules/marks/markFrame.ts`) sends the nodes laid since the last image into the ring's copy, of
the ring's capacity (one `writeBuffer`, two where the range wraps, the whole ring where it went
round or the capacity changed), then the **heads** into their own copy, a second binding grown by
the engine's rule (`sizedBuffer`): more heads never make the ring's copy again. A head is one a
wheel that marks now, from its strip's last node to the tyre as the frame draws it — the wheel's
drawn centre brought down its last sample's normal onto that sample's ground (`writeMarkHeads`) —,
so the mark never runs ahead of the tyre. One instanced draw lays every segment and every head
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

A strip's first node and a head reach half the contact ahead or behind, softened. A segment whose
travel gives it no side — of no length, or along the normal — is no box of its own (`markAxis`): a
ring segment draws nothing and the next one caps its start, a head is a patch of no length. The
cover fades
by age — whole until `marksLifetime − marksFadeTime` (240 s), gone at `marksLifetime` (300 s) —,
by rank past the ring's oldest sixteenth, and is held to `marksMaxOpacity` (0.85). The rubber pulls
the base colour toward `marksRubberColor` (0.02), the metalness toward 0 and the roughness toward
`marksRubberRoughness` (0.55) through blend constants: marks laid over one another compose as
layers of one colour, in one draw. Rubber alone composes the same in any order; with a print, two
layers of rubber `a1`, `a2` covering `s1`, `s2` (`s = 1 − (1 − a)(1 − print)`) compose the same
either way only where `a1 · s2 = a2 · s1` — the instances are drawn in one fixed order, the ring's
then the heads', so nothing flickers. The print darkens the ground itself by the tread's pattern
along the strip — a tyre's chevrons, a track's links —, its mean where a pixel spans a pitch. The
normal is never written. A quiet view is drawn again while a node fades on the world's clock — the
oldest still alive past its lifetime less its fade (`marksFadeNow`, found by halving the ring, the
births growing with the nodes) — (the `tyreMarks` term); a paused world's stands.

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
  back the program, the uniform, the nodes' and the heads' copies, and the world's ring at once.

Tests: `sdk-core/modules/marks/ring/layMarks.test.ts` (launch, locked wheel, slide across,
darkness by slide and load, jump, kerb, a moving body, soft ground, a spin on the spot, the
ground's matter), `markRing.test.ts` (wrap, heads, a removal's tracks, widths as made, clear, off,
per-vehicle options, the quiet view's fade, no allocation), `modules/marks/markWgsl.test.ts`,
`modules/marks/marksModule.test.ts` (a session's close keeps the ring),
`physics/vehicles/vehicleMarkSteps.test.ts` (one step a tick or two, the same nodes).
