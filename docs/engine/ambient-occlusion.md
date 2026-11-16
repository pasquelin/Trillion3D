# Ambient occlusion

**Ambient occlusion** (`modules/ambientOcclusion/`). After depth pyramid and screen probes, before the lit image's
passes, a view drawing it runs one of two methods (`AoMethod`).

- Disc search, up to five fragment passes:
  - setup of half and quarter (four surfaces per pixel, farthest depth, normals averaged by depth);
  - search per coarser resolution (`rgba16float` setup in, `r8unorm` occlusion out);
  - last pass at image size: blends coarser result by depth and normal, fades, raises to the power,
    weighs by intensity; at one resolution it is alone, taps reading the depth pyramid.
  - Compute option: that pass over the depth's normals, no quad blur, then a smoothing pass.
- Horizon search, four passes:
  - search with its integral;
  - spatial filter, compute: 16 × 8 workgroup, float texture, **stored value held to [0, 1]**;
  - temporal filter (history reprojected by camera motion or the surface's own vector; two
    alternating textures; history is white outside its texture);
  - upsample.

Colour and indirect passes multiply emission, sky light diffuse and, where asked, screen probes'
light by it (`ambientOcclusionApplied`); off, a one-texel stand-in and view word 0 are bound.

**Horizon history settles before the view rests.** Temporal filter keeps `1 − blend` of history per
image; after `n` images the first weighs `(1 − blend)ⁿ`: within a tenth of convergence after `ceil(ln 0.1 / ln(1 − blend))` images
(`settlingImages`: 22 at blend 0.1; 1 for blend 0 or at least 1). `HorizonHistory.images`
counts images drawn since history was dropped (a cut or remade view restarts it; an intensity change
doesn't). A view with horizon occlusion on, temporal and drawn is redrawn until it has them
(`ambientOcclusionSettling`, `'occlusion'` reason of `frame/loop/unsettled.ts`). History reprojects by
the previous camera (`frame/backend/state/previousCamera.ts`) when its last image is the preceding
one; else it restarts as after a cut.

Not drawn: where the bounce is on, without drawn depth, in a diagnostic or unlit view. Textures are
budget-refused as screen probes' (`ledgerAdmitted`, `ResourceAllocator`).

**Its code is a family** (`ambientOcclusion`, `aoCode.ts`), drawn through its row of the renderer's
pass slots ([The frame, in order](the-frame-in-order.md)): the renderer reads its door alone
(`engine.ts`: the row, and whether an image casts the ray-traced rays, for which the surface
cache's lighting keeps the scene trace); the texture's format, its stand-in and its read in the lit
passes are the lighting's (`lighting/deferred/ambientOcclusionWgsl.ts`, `setup.ts`). The row wants an image (`wanted.ts`) where the
contract's lighting draws light and the mode the settings and the bounce give is not `none` — read
with the ray-traced method drawn and not, as its code draws it only where the scene trace is there —:
a superset of what the code draws or writes. A page whose images want none fetches none of it. One
whose options want it at its opening waits for it before its first image; one that comes to want it
later — a raw view left for the lit one, the switch turned on — draws on without it and takes it the
frame after it arrived, and a page's read meanwhile waits for it; a code refused (a file the host
left out, a network down) is told once per round, a round asked at most once per pause of the
family, and the view draws on without it. A capture waits for it before its first image. The view's state is
kept under its key (`occlusions`), released with the view and counted in its bytes; while the code
is absent the lighting binds the stand-in and the metric `ambientOcclusion` is `null` until an image
of the view passed the occlusion's point, then reads as the code's for a view that draws none —
nothing drawn, no byte, no reason, the method the settings name (`occlusionIdleMetric`,
`wanted.ts`).

**It is a module** (`ambientOcclusion`, [Modules](modules.md)), on by default, a switch over its
settings: the world's word (`EngineContext.ambientOcclusionGate`) is read by one reader the row, the
code and `rayTracedAoTraced` share (`occlusionRuns`, `wanted.ts`). Off, the mode is `none` whatever
the settings say, the ray-traced method's included: the row wants no image, the code returns at
its head (`drawOff`: no record of a view, no setting read, no pass) and tells the lighting mode 0,
so the stand-in is bound and the pixel is lit as `ambientOcclusion: false` lights it with the
ray-traced occlusion off, and the scene trace is not kept for its rays. The stop gives back every
view's state, its ray-traced uniforms, groups and denoiser history and the hair strands' sky
occlusion its code laid on the view (`release.ts`, `releaseHairSkyAo`, through `retire`); a view parked or let go gives back its own (`releaseOcclusionView`). The programs made
once on the session's handle of the device stay, as before the module.
