# Performance audit — lossless frame rate

Issue #1339. Base: `develop` at `8b43efc6b3`. Machine: Apple M2 Max, macOS 27.0, Node 26.9.0 (Dawn).

## Method

- **Bench:** the Dawn bench (`bench/dawn/run.ts`), Chrome's raster path (`--features-off atomic-vec2u-min-max`),
  quality `fine` (`BENCH_QUALITY`), render scale 0.5 fixed, display 4112×2294 at ratio 2 (Retina), warm-up 240
  frames after loading, a 120 Hz clock, three plays in fresh processes.
- **Scenes** (copies of the site's examples, engine read from the checkout measured):

  | role                    | page                            | what it loads                                                                                   |
  | ----------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------- |
  | light                   | `a-first-world`                 | one cube on a floor, orbit camera                                                               |
  | dense                   | `ten-thousand-objects`          | 10 000 objects, orbit camera                                                                    |
  | open world              | `long-district`                 | HLOD district, first person, animated clip                                                      |
  | heavy lighting and post | `a-walk-down-the-bistro-street` | Bistro, first person                                                                            |
  | dense geometry          | `a-walk-across-emerald-square`  | Emerald Square, 10 M triangles, first person (sky dome flat colour: the bench has no 2D canvas) |

- **Scenario** (deterministic, per scene): `settle` 360 frames unmeasured, `still` 240 frames (camera still: the
  still-scene case), `move` 480 frames (orbit pose A→B, or W held), `back` 240 frames (B→A, or S+A held),
  `rest` 360 frames (still after motion). Every measured segment is captured at its last frame.
- **Measured:** GPU time per frame on the bench's timestamp queries (union of the passes, median, p95, worst), the
  engine's own GPU timer, engine CPU per frame, frame interval p95/p99, hitches (frame over twice the median),
  draw calls, triangles, render/compute passes, copies, bind groups and pipelines made per frame, pipelines and
  shader modules made in all, GPU memory (`gpuAllocatedBytes`, frame targets), JS heap, GC pauses and allocated
  bytes per frame (V8 `total_allocated_bytes`), and why each image was drawn (`drawnBecause`).
- **One command:** `.worktrees/logs/fps/perfref.sh <checkout> <tag> [plays] [scene…]` → `runs/<tag>/table.md`.
  A/B: `.worktrees/logs/fps/ab.sh <worktree> <A> <B> <name> [rounds] [scene…]` switches the one worktree between the
  two commits and plays A then B, one fresh process each, round after round; `compare.md` gives the medians and the
  image diff A vs B per round and A vs A. A gain is the median over rounds of each round's B/A.
- **Image rule:** a change is kept only if every capture of every scene is identical to the base (0 px), or
  SSIM ≥ 0.999. Where the base differs from itself between two plays (the streamed scenes: textures still landing at
  every capture, SSIM 0.85–0.99 between two base plays), A against B is held to the base's own spread, and the change
  must be proven to decide the very same thing image by image in its tests.

## Reference (step 1)

`develop` at `8b43efc6b3`, 3 fresh plays a scene, 2026-11-05 11:00–11:39, GPU not shared (each play's GPU busy before
it: 0–7 %), CPU loaded by another session's tests (load 5–16): CPU figures are noisy, GPU ones are not. Medians over
the plays; frame p95/p99 are the intervals between drawn images in the bench, where each frame waits for its GPU
(the bench's frame = CPU + GPU, never overlapped).

| scene                         | segment | GPU ms p50 / p95 / worst | engine CPU ms | bench frame ms | frame p95 / p99 ms | hitches | draw calls | triangles | passes R/C | copies | GC ms (count, worst) | JS KiB/image | drawn because                                      |
| ----------------------------- | ------- | ------------------------ | ------------- | -------------- | ------------------ | ------- | ---------- | --------- | ---------- | ------ | -------------------- | ------------ | -------------------------------------------------- |
| a-first-world                 | still   | 0.00 / 0.00 / 0.0        | —             | 0.1            | 0.1 / 0.2          | 10      | 0          | 24        | 0/0        | 0      | 0 (0, 0)             | 113          | held:720                                           |
| a-first-world                 | move    | 21.07 / 21.55 / 22.7     | 6.02          | 22.5           | 24.2 / 28.7        | 4       | 43         | 24        | 34/38      | 33     | 361 (93, 13)         | 1964         | cutMoving:1434 held:3 view:3                       |
| a-first-world                 | back    | 21.59 / 25.69 / 29.5     | 5.50          | 22.0           | 23.5 / 25.9        | 3       | 43         | 24        | 34/38      | 33     | 182 (44, 26)         | 1898         | cutMoving:717 screenProbes:3                       |
| a-first-world                 | rest    | 14.08 / 14.38 / 29.0     | 5.29          | 20.4           | 21.9 / 29.6        | 6       | 40         | 24        | 34/36      | 29     | 377 (66, 54)         | 1747         | taaConverging:900 screenProbes:177 cutMoving:3     |
| a-walk-across-emerald-square  | still   | 41.37 / 90.25 / 106.2    | 21.89         | 70.7           | 108.1 / 150.9      | 7       | 55         | 1587938   | 34/39      | 36     | 1595 (111, 681)      | 4710         | texturesPending:718 metricsPending:2               |
| a-walk-across-emerald-square  | move    | 55.27 / 79.69 / 95.7     | 24.17         | 79.8           | 102.5 / 124.8      | 6       | 55         | 1341264   | 34/48      | 61     | 1516 (262, 166)      | 5445         | cutMoving:1400 metricsPending:37 texturesPending:3 |
| a-walk-across-emerald-square  | back    | 54.95 / 59.47 / 67.5     | 22.02         | 77.4           | 84.1 / 88.8        | 3       | 55         | 1213120   | 34/50      | 79     | 751 (147, 91)        | 6245         | cutMoving:720                                      |
| a-walk-across-emerald-square  | rest    | 54.98 / 66.80 / 92.5     | 20.54         | 74.6           | 90.9 / 105.4       | 6       | 55         | 1293549   | 34/47      | 45     | 1198 (210, 114)      | 5809         | texturesPending:1071 metricsPending:6 cutMoving:3  |
| a-walk-down-the-bistro-street | still   | 35.45 / 37.45 / 47.5     | 16.84         | 51.8           | 55.6 / 61.0        | 1       | 71         | 533218    | 38/46      | 45     | 359 (91, 56)         | 4171         | texturesPending:720                                |
| a-walk-down-the-bistro-street | move    | 45.61 / 80.65 / 102.2    | 18.57         | 63.3           | 101.5 / 115.7      | 10      | 71         | 449122    | 38/54      | 85     | 1300 (237, 126)      | 5008         | cutMoving:1357 metricsPending:80 texturesPending:3 |
| a-walk-down-the-bistro-street | back    | 48.49 / 55.20 / 60.8     | 18.93         | 66.5           | 74.3 / 90.9        | 0       | 71         | 361909    | 38/54      | 129    | 418 (119, 26)        | 5311         | cutMoving:679 metricsPending:41                    |
| a-walk-down-the-bistro-street | rest    | 44.18 / 51.31 / 64.3     | 17.64         | 61.0           | 67.1 / 70.0        | 0       | 71         | 469815    | 38/48      | 48     | 601 (167, 22)        | 5050         | texturesPending:1073 metricsPending:4 cutMoving:3  |
| long-district                 | still   | 38.01 / 40.10 / 72.9     | 14.25         | 50.1           | 77.3 / 124.7       | 6       | 48         | 482544    | 45/56      | 101    | 1085 (89, 331)       | 3904         | texturesPending:720                                |
| long-district                 | move    | 40.75 / 49.63 / 72.3     | 15.18         | 54.6           | 75.5 / 85.7        | 4       | 48         | 482983    | 45/61      | 111    | 990 (226, 201)       | 4571         | cutMoving:1420 metricsPending:17 texturesPending:3 |
| long-district                 | back    | 47.23 / 52.36 / 64.3     | 16.33         | 61.9           | 68.8 / 83.2        | 0       | 48         | 471820    | 45/62      | 127    | 388 (111, 18)        | 4665         | cutMoving:709 metricsPending:11                    |
| long-district                 | rest    | 39.61 / 45.66 / 61.0     | 14.90         | 52.0           | 75.3 / 96.7        | 3       | 48         | 477961    | 45/57      | 103    | 492 (128, 26)        | 3662         | texturesPending:1077 cutMoving:3                   |
| ten-thousand-objects          | still   | 0.00 / 16.67 / 17.0      | 12.55         | 0.2            | 31.4 / 32.6        | 121     | 0          | 2182286   | 0/0        | 0      | 25 (13, 2)           | 754          | held:609 taaConverging:108 noisePhase:3            |
| ten-thousand-objects          | move    | 20.32 / 22.19 / 25.8     | 13.23         | 35.5           | 41.2 / 49.3        | 7       | 43         | 2187216   | 34/39      | 36     | 393 (163, 14)        | 3461         | cutMoving:1431 held:3 view:3                       |
| ten-thousand-objects          | back    | 20.52 / 23.02 / 31.9     | 13.99         | 36.1           | 39.5 / 47.9        | 2       | 43         | 2191627   | 34/39      | 38     | 234 (87, 19)         | 3571         | cutMoving:720                                      |
| ten-thousand-objects          | rest    | 16.74 / 17.58 / 37.7     | 14.06         | 32.5           | 35.1 / 45.2        | 5       | 40         | 2171069   | 34/37      | 30     | 289 (115, 14)        | 3186         | taaConverging:900 screenProbes:123 cutMoving:51    |

| scene                         | ready s | GPU memory MiB (frame targets) | pipelines (shader modules) | JS heap MiB |
| ----------------------------- | ------- | ------------------------------ | -------------------------- | ----------- |
| a-first-world                 | 12.1    | 2420 (1141)                    | 395 (196)                  | 168         |
| a-walk-across-emerald-square  | 58.5    | 3456 (1169)                    | 441 (215)                  | 466         |
| a-walk-down-the-bistro-street | 77.1    | 4139 (1441)                    | 461 (227)                  | 586         |
| long-district                 | 54.4    | 3525 (1476)                    | 525 (254)                  | 308         |
| ten-thousand-objects          | 17.1    | 3457 (1141)                    | 416 (211)                  | 316         |

**Bottleneck.** Every scene is GPU-bound: in a browser, which overlaps the CPU and the GPU, the frame is the larger of the
two, and the GPU is 1.5 to 3 times the engine's CPU here. The nearest to CPU-bound is `ten-thousand-objects`: 13–14 ms
of CPU against 20 ms of GPU, with the very commands per image of the light scene (34 render and 38–39 compute passes,
33–36 copies), which spends 6 ms: about 7 ms of CPU there grow with the 10 000 objects while only the camera moves.

**Images.** Captured at the last frame of each segment. A/A between plays: `a-first-world` is identical to the pixel on
`still`, `move` and `rest` (`back` differs by 13–82 kpx); the four other scenes differ between plays (textures still
streaming at every segment: `texturesPending`; `ten-thousand-objects` by 0.23 Mpx even still). A change is judged on
`a-first-world` to the pixel, and on the others against their own A/A spread.

**GPU, the passes that weigh most in motion (`move`, ms):**

| pass                      | a-first-world | ten-thousand | long-district | Bistro | Emerald |
| ------------------------- | ------------- | ------------ | ------------- | ------ | ------- |
| temporal resolve (TSR)    | 5.47          | 6.02         | 5.65          | 5.83   | 6.15    |
| material bins and shading | 1.00          | 0.61         | 2.59          | 6.80   | 7.67    |
| screen probes             | 2.50          | 2.29         | 4.46          | 4.22   | 5.16    |
| reflection scene          | 0.01          | 0.01         | 3.73          | 2.44   | 5.08    |
| raster occluder depth     | 0.14          | 1.55         | 0.47          | 2.66   | 6.44    |
| VSM render cull           | 0.31          | 1.32         | 1.77          | 3.61   | 3.01    |
| visibility primary        | 0.03          | 0.03         | 0.38          | 3.29   | 4.26    |
| raster identifiers        | 0.12          | 1.57         | 0.48          | 1.41   | 3.54    |
| DAG selection             | 0.31          | 1.38         | 1.50          | 1.61   | 2.16    |
| bloom                     | 0.81          | 0.81         | 0.82          | 0.82   | 0.82    |

**Timer note.** In motion the bench's union of the passes reads more than the sum of their own shares (light scene:
21.1 against 15.4 ms, the engine's own timer 15.5); still, they agree (14.2 / 14.1). Gains are compared on the bench
union and on the engine timer both.

**GC note.** The JS allocated per image (1.7–6.2 MiB) and the GC pauses (to 681 ms on Emerald) are mostly the bench's: a
sampling of every allocation of the light scene's `move` puts 0.4–0.56 MiB an image under the engine's own frames, the
rest under the bench's hooks and Node's WebGPU binding. They are not taken as the engine's in a browser.

## Audit (step 2)

Found by reading our code, Unreal 5.8 (`~/Unreal/unreal/UE_5.8`) and the history of the engine; the reference's numbers
only point where to read. Sorted by gain over risk. "Sans perte": the image cannot change (same arithmetic, or work
whose result nothing reads); "compromis visuel": the image changes, listed, never applied.

### Lossless (sans perte)

| #   | lead                                                                                                                                                                                                                                   | proof (file:line, numbers)                                                                                                                                                                                                                                                                                                                                                                                                   | gain expected                                                                               | risk                                                                                                                                                                                                | effort                               | state                    |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | ------------------------ |
| L1  | The surface cache walks every placement it holds at every image, though nothing moved: visibility, lighting channels and the material's version of each, 10 000 times a frame on `ten-thousand-objects`                                | `lighting/surfaceCache/frame.ts:715` calls `placements.sync` → `poll` (`placements.ts`), with no revision gate; the distance fields' twin walk cost 0.61 ms at 10 000 objects and was gated in `eb9c50d844`, whose message leaves this one open ("surfaceCache/placements.ts keeps a poll of its own"). `ten-thousand-objects` spends 13.2 ms of engine CPU against 6.0 for the light scene with the same commands per image | 0.5–1 ms CPU at 10 000 objects (est. from the twin), growing with the objects; nothing at 2 | low: a write that bypasses its home (`worldMoved`, `settleRoot`, `followHidden`, `markCasting`, `surfaceWritten`, `rootOffsets.hold`) would be missed; the same contract as `rootsRevision`, tested | small                                | kept with L5, see step 3 |
| L5  | The card law is asked about every card of every mesh cards at every image, though the eye moved a few centimetres: 60 000 cards on `ten-thousand-objects`                                                                              | `sdk-core/src/lighting/surfaceCache/requests.ts` `planSlice`: `cardResLevel` per card per eye per image; the law is monotone in the distance (`cardResolution.ts` `cardResLevel`), so a settled card keeps its level while the eye stays within a span of its distance                                                                                                                                                       | the law's CPU, ~6 ms an image at 10 000 boxes in a CPU micro-benchmark                      | low if the slack is proven: a wrong skip leaves a card at a stale level                                                                                                                             | medium                               | kept with L1, see step 3 |
| L2  | Small copies and clears scattered between the compute passes: 33 copies and 12 clears an image on the light scene, 85–129 copies on Bistro and long-district; each run of copies between two compute passes is a blit encoder on Metal | counts from the reference (`Commands per frame`); list heads reset by copy at `gpu/dispatch/list.ts:39` (`resetListIn`), 122 copy sites in `sdk-browser/src`; a compute→blit switch measured at 3.7–43 µs depending on the passes' size (step 3)                                                                                                                                                                             | measured bound: < 1.1 % of the frame even if every copy left (step 3)                       | medium: a copy moved earlier must not cross a pass that reads or writes its buffers                                                                                                                 | high: the copies live in ~50 modules | rejected (< 3 %)         |
| L3  | Programs compiled while the scene plays: 37 (still) and 74 (move) on Emerald, 111 (move) on Bistro over three plays                                                                                                                    | probe `pipelinesMadeInSegment`; one hitch carried 3 of them (Bistro frame 305, 161 ms, with the ray file's 381 MiB upload)                                                                                                                                                                                                                                                                                                   | measured bound: every hitch of the reference together is ≤ 2.1 % of the frame time (step 3) | low                                                                                                                                                                                                 | medium                               | rejected (< 3 %)         |
| L4  | The engine's own JS allocations, 0.40–0.56 MiB an image on the light scene                                                                                                                                                             | heap sampling of `move`: `resolveSettingsInto` (`sdk-core/src/contracts/settingRules.ts:397`) 24 KiB, `encodeReflectionTrace` (`lighting/reflections/trace/traceEncode.ts:318`) 19, the full-screen draw's closure (`post/filters/fullscreenDraw.ts:14`) 16, the surface cache's `bindAll` (`lighting/surfaceCache/lighting/passes.ts:198`) 15, the screen probes' `dispatchOver` (`lighting/bounce/screen/encode.ts:83`) 13 | measured bound: all GC pauses, the bench's included, are ≤ 1.7 % of the frame (step 3)      | low                                                                                                                                                                                                 | medium                               | rejected (< 3 %)         |

### Read and found at Unreal's parity (no lossless lead)

- **Temporal resolve (TSR), 5.5–6.2 ms in every scene**: the same passes and constants as Unreal's TSR — shading
  rejection tiles of 32 with an overscan of 3 (`post/taa/rejectionNetworkWgsl.ts:10`, Unreal
  `TemporalSuperResolution.cpp:205`, `r.TSR.ShadingRejection.TileOverscan` 3, clamped at 2763), the update and
  resolve at display resolution. A wider tile would raise the useful lanes from 66 to 74 % but no longer fits the
  32 KiB of workgroup memory (measured in an earlier mission). Uniform branches already pipeline constants
  (`RESURRECTION`, `HALF`); the quality flags are all taken at `fine`.
- **Material shading** (0.6–7.7 ms): one pipeline per material class (`materials/classes/materialPasses.ts`), Nanite's
  shading bins; no untaken branch held in registers found.
- **Bloom** (0.82 ms everywhere): Unreal's Gaussian glow over six levels (`modules/effects/bloom/bloomGaussian.ts`); a
  linear-sampling blur halves the taps but changes the rounding: a compromise (P4).
- **Two-phase software raster** (`raster occluder depth` + `raster identifiers`, 10 ms on Emerald): Chrome grants no
  64-bit atomic (`atomic-vec2u-min-max`), so depth then identifiers; no exact single pass with 32-bit atomics.

### Not leads

- **Still images of the streamed scenes drawn at full cost** (long-district, Bistro, Emerald: 720 of 720 still frames,
  `texturesPending`): texture tiles still land, the image still changes; holding them would lose detail.
- **GC pauses in the bench** (to 681 ms): the bench's and Node's WebGPU binding's (see the GC note).
- **Bench union against the passes in motion** (light scene 21.1 against 15.4 ms): a reading of the timer, open.

### Visual compromises

Listed with the result (end of this file): proposed, never applied.

## Implementation (step 3)

Each lead built, tested, then measured with `ab.sh`: A (base) and B (change) played alternately in fresh processes,
one round = one A play and one B play of a scene; the gain of a segment is the median over rounds of each round's B/A.
Frame = the bench's frame (CPU and GPU in series). Images: each round's captures compared A against B, beside the
base's own spread (two base plays, A/A). The leads were measured against the reference commit `8b43efc6b3`; the kept
change, rebased, against `develop` at `c90d46019b` (its final measure below). Leads whose mechanism alone cannot reach
3 % of the frame were measured by that bound rather than built across the engine.

### L1 — the surface cache's placements polled only when what they read moved: under 3 % alone

First version (`71e1104920`): `placements.sync` skipped its walk of every placement when `rootsRevision`, a new count
of surface writes (`surfacesRevision`, beside `surfaceJournals`) and a new count of the objects' rows
(`rootOffsets.revision`) stood where the last walk read them. Tests: 15 (12 placements, 6 root offsets), the gate's three
triggers each shown.

| ten-thousand-objects | frame A → B             | engine CPU A → B        |
| -------------------- | ----------------------- | ----------------------- |
| still                | 0.2 → 0.2 ms            | 14.5 → 13.1 ms (−9.5 %) |
| move                 | 35.6 → 35.7 ms (+0.2 %) | 13.7 → 13.3 ms (−2.7 %) |
| back                 | 36.0 → 35.4 ms (−1.4 %) | 13.9 → 13.2 ms (−4.7 %) |
| rest                 | 32.4 → 30.9 ms (−4.5 %) | 13.7 → 12.6 ms (−8.2 %) |

`a-first-world` (2 placements): unchanged within noise, images identical to the pixel on `still`, `move`, `rest`.
CPU micro-benchmark of the sync alone, 10 000 run-time boxes, nothing written between images, 5 fresh processes each,
interleaved (`pollbench.ts`): 0.68–0.84 ms an image (median; p90 1.6–18 ms, the walk's garbage) → 0.0001–0.0004 ms.
Alone, below 3 % of the frame in motion: not kept alone (see L1+L5).

### L5 — the law asks only the mesh cards whose answers may have changed: under 3 % alone

First version (`e739e8f7fc` alone, `c0ff49426a` over L1): `planSlice` (`sdk-core/src/lighting/surfaceCache/requests.ts`) leaves
unasked a mesh cards whose every card is settled (at the level its coarsest mip was made for, or out of the law) while
every eye stayed, in its space, within the least slack of its cards: the law (`cardResLevel`) never rises with the
distance, and the distance moves no more than the eyes do, so its level cannot have changed (`planMemo.ts`). Proof:
4 tests (`planMemo.test.ts`: 600 images of 400 boxes with a walk, a sway, a stop, two eyes, a jump, few captures then
many, a fast camera; a box grown where it stands; an eye that leaves; the slack over 2 000 random cases), every
decision equal image by image to a side that asks every card; mutants: 7 of 8 caught (the eighth only asks more).

CPU micro-benchmark of the whole update (`updateSurfaceCache`), 10 000 boxes of 1–3 m in a ring, eye moving 3 cm an
image, 5 interleaved fresh processes (`planbench.ts`): 24.4 → 17.9 ms an image (median of medians, −27 %); half the
mesh cards stay asked there, their cards waiting for room in a full atlas.

Bench, alone, `ten-thousand-objects` (3 rounds): frame +0.1 % (move), −2.7 % (back), −5.7 % (rest); engine CPU −2.2,
−5.0, −9.1 %; `a-first-world` images identical to the pixel on `still`, `move`, `rest` in all 3 rounds.

### L1 + L5 together — the surface cache's image walks only what may have changed: kept

Each alone stayed under 3 % of the frame in motion; both act on the same per-image CPU walk of the surface cache, so
they are measured and kept as one change. `ten-thousand-objects`, 9 rounds (3 at 12:15, 6 at 13:14, under a machine
loaded by other sessions: load 20–50), median of the per-round ratios B/A, rounds where B is faster:

| ten-thousand-objects | Δ frame (paired)   | B faster | Δ engine CPU | Δ GPU  |
| -------------------- | ------------------ | -------- | ------------ | ------ |
| still                | held (0.2 ms both) | —        | −18.3 %      | —      |
| move                 | −4.2 %             | 6/9      | −9.2 %       | +0.3 % |
| back                 | −6.8 %             | 7/9      | −17.1 %      | −0.3 % |
| rest                 | −6.7 %             | 7/9      | −15.2 %      | 0.0 %  |

The sides' own medians mix two loads (base frame 35–39 ms in motion at 12:15, 38–48 ms at 13:14); each round's B is
compared with the A played just before it. The GPU does not move: the change is the CPU's alone. Images: A against B within the spread of two base plays in
every round (SSIM 0.99966–0.99987 against A/A 0.99966–0.99987, `move` the lowest in both).

The other scenes, one round each (13:39–14:16, the Emerald pair replayed after its B play lost its device to another
process's GPU error): the GPU moves by ±25 % between a single A and B on the streamed scenes under that load, and the
engine CPU with it (up on long-district, down by as much on the Bistro), so a single round says nothing of their frame
either way; the commands are the same (draw calls, passes, copies equal A and B). They serve for the images:

| scene                         | engine CPU A → B (still / move / back / rest, ms)     | images A vs B                                                      | images A vs A (base, 3 plays) |
| ----------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------- |
| a-first-world (2 placements)  | — / 6.12 → 6.65 / 6.12 → 6.30 / 6.47 → 6.18           | identical to the pixel on still, move, rest; back 16.7 kpx, max 17 | back differs too (13–82 kpx)  |
| long-district                 | 13.7 → 15.7 / 15.0 → 17.2 / 16.2 → 18.1 / 16.6 → 19.0 | SSIM 0.968–0.988                                                   | SSIM 0.966–0.988              |
| a-walk-down-the-bistro-street | 30.0 → 15.7 / 25.0 → 16.9 / 26.1 → 19.1 / 25.9 → 18.6 | SSIM 0.974–0.996                                                   | SSIM 0.969–0.992              |
| a-walk-across-emerald-square  | 25.7 → 21.1 / 27.3 → 23.3 / 24.1 → 22.5 / 22.1 → 20.9 | SSIM 0.868–0.992                                                   | SSIM 0.854–0.993              |

### L2 — the small copies between compute passes: rejected (< 3 %, measured bound)

The mechanism alone, built on this machine's Dawn (`switchbench.mjs`, scratch): 36 compute passes with a 16-byte copy
between each two (33 blit runs) against the same passes with the same copies all at the start (one run), timestamps
on the first and last pass, 400 images alternated. A switch compute → copy → compute costs 43 µs between passes of
64 workgroups, 26 µs at 1 024, 16 µs at 4 096 and 3.7 µs at 16 384, the size of the engine's full-screen passes (a
2056×1147 image is ~37 000 groups of 64). Even with every copy run of an image gone — 33 on `a-first-world`, 85–129
on the streamed scenes, many of which feed the next pass and cannot move —, the gain is ≤ 33 × 3.7 µs = 0.12 ms of
21 ms (0.6 %) and ≤ 129 × 3.7 µs = 0.48 ms of 45 ms (1.1 %). Not built: under 3 % by its own bound.

### L3 — programs compiled while the scene plays: rejected (< 3 %, measured bound)

Removing every hitch of the reference — compiles or not — saves at most the hitches' excess over the median frame:
0.44–1.72 % on `a-first-world`, 0.70–0.92 % on `ten-thousand-objects`, 0.89–0.94 % on `long-district`, 0–2.06 % on
the Bistro, 1.16–1.50 % on Emerald (`hitchbound.mjs` over the reference's frame intervals). The compiles are a part
of those hitches. Kept for the record as a stutter lead (p99), not a frame-time one.

### L4 — the engine's JS allocations: rejected (< 3 %, measured bound)

Every GC pause of the reference, the bench's and Node's binding's included, sums to 0.77–1.71 % of the frame time
(`ten-thousand-objects` 0.77–0.90 %, `a-first-world` 1.11–1.71 %, the streamed scenes 0.87–1.49 %); the engine's
own share of the allocations is 0.4–0.56 MiB of 1.7–6.2 MiB an image. Below 3 % even if the engine allocated nothing.

### The kept change, final: reviewed, rebased, measured

`perf(surface cache)` on `develop` at `c90d46019b` (one commit). After the reviews (simplification, then correctness):
the memo lives in fields of the mesh cards (`MeshCardsInstance.lawEyes`, `lawSlack`, `lawStamp`) and of the cache
(`lawLimits`, `lawStamp`), not in side maps; a placement that only moves or turns keeps its memo (the eyes, taken in its
space, see it), a new scale takes it away (`moveMeshCards`); a mesh cards' slack is worked out only once all its cards
are settled, each card first tried at the slack already found; the poll's surfaces are read from the engine's write
journal (`surfaceJournals`) rather than a second count, and its channels from `rootOffsets.channelsRevision`, which
moves with the channel bits alone; a poll that throws is taken again. Tests: the 38 of the touched files and the
1 084 related ones green (`check:changed`); mutants: 8 of 9 caught on the memo (the ninth drops a check the law's
arithmetic already makes, no case found over 2 000 random ones), 6 of 6 on the poll's gate.

CPU, the update alone (`planpair.ts`: base and change in one process on the same 10 000 boxes and eyes, alternated image
by image, median of the per-image ratios, two processes):

| eye speed                | 3 cm an image   | 10 cm           | 30 cm           | 100 cm        |
| ------------------------ | --------------- | --------------- | --------------- | ------------- |
| `updateSurfaceCache` B/A | −40.5 / −39.6 % | −22.7 / −21.6 % | −15.4 / −13.7 % | +1.0 / +4.0 % |

At a metre an image (a jump every image) every mesh cards is asked again and the slack is worked out for nothing: up to
4 % of the update there, which stays in the noise of the frame.

Final A/B, `develop` at `c90d46019b` (A) against the change (B), 15:02–15:56, the bench as in the method. Frame and
engine CPU: median over rounds of each round's B/A; GPU: the same; images: A against B beside the base's own spread.

| scene                         | rounds                        | frame Δ (still / move / back / rest)                         | engine CPU Δ                   | GPU Δ                      | commands per image                                                   | images A vs B (base A/A)                                                                                             |
| ----------------------------- | ----------------------------- | ------------------------------------------------------------ | ------------------------------ | -------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| ten-thousand-objects          | 4                             | held / −3.1 % / −6.6 % / −19.6 % (B faster in 2, 4, 4 of 4)  | −10.8 / −8.3 / −12.9 / −25.2 % | +0.7 / 0.0 / −0.7 %        | equal (43 draws, 36–38 copies)                                       | SSIM 0.99966–0.99988 (0.99968–0.99988)                                                                               |
| a-first-world                 | 1                             | images only                                                  | —                              | —                          | equal                                                                | identical to the pixel on still, move, rest; back 45 kpx, max 24, SSIM 0.99999 (back differs between base plays too) |
| long-district                 | 4 (2 each order, 16:08–16:34) | −8.5 % / −3.9 % / −2.7 % / +8.9 % (clean rounds: 2, 4, 4, 3) | −17.0 / −4.3 / −6.1 / +11.8 %  | −0.8 / −0.2 / 0.0 / +0.1 % | equal (48 draws, 45 render and 56–61 compute passes, 109–118 copies) | SSIM 0.964–0.997 (0.963–0.988)                                                                                       |
| a-walk-down-the-bistro-street | 1                             | images only                                                  | —                              | —                          | equal                                                                | SSIM 0.975–0.994 (0.969–0.992)                                                                                       |
| a-walk-across-emerald-square  | 1                             | images only                                                  | —                              | —                          | equal                                                                | SSIM 0.862–0.993 (0.854–0.993)                                                                                       |

On `long-district` a first window (15:20–15:56) could not be read: another client held the GPU (every stage slower in
the change's plays, the post effects' fixed work included, 1.43 → 1.99 ms and 1.44 → 2.30 ms, and two plays, base and
change alike, lost their device to a Metal GPU hang at 15:48–15:50). It was played again from 16:08 with the other
sessions' engine tabs parked, two rounds in each order (`districtpairs.mjs`: each round's change against its base, a
round set aside where the post effects' fixed GPU work differs by more than 10 % between its two plays). The GPU is
the same (±0.8 %); the frame and the engine CPU are lower still, moving and coming back. At rest the second play of a
round stutters whatever it runs (the base played second: 39 hitches, the change played first: 5): the two forward
rounds, the change second, give +69 % and +9 %, the reversed one −5 %; the change's whole work there, 131 mesh cards and
310 placements, is bounded at 0.3 ms an image, far below that swing. The single rounds of the light scene, the Bistro
and Emerald, run in the first window, swing as much (the light scene's GPU +37 % on two placements) and are used for
their images only.

### A defect of the kept change, found and mended

Building the last lead, a property test of the slack under a bound found a defect of the kept change: `lawSlack`
checked the law at the distance less the slack, which, under the bound another card of the mesh cards gives, can fall
below zero, where the law's arithmetic means nothing. A card too small to be kept near the eye (level -1) then passed
the check and its mesh cards were left unasked, though the eye coming nearer would have asked them again: a decision
the memo could have taken differently from asking every card. Mended in `ab9fa08b56` (merged): the near end is read as
the law reads a distance, held at a metre (`viewerDistance`); a test of 4 000 cases of small cards near the eye under
bounds up to three times their distance fails before and passes after. Its cost, the update alone (`planpair.ts`):
+3.2 % at 3 cm an image, +0.2 % at a metre, the price of the cases it held wrongly.

`long-district` at rest, two more rounds against the base with the change as mended played first (17:08–17:20): +2.2
and −4.9 % frame, engine CPU +7.8 and −8.9 %. With the reversed round above, the change played first reads −5.3 /
+2.2 / −4.9 % at rest, played second +69 / +9 %: the order, not the change.

## Result

**Kept: one change** (`perf(surface cache)`, the image walks only the placements and mesh cards whose answers may have
changed), the CPU's alone: the GPU does the very same work. Cumulative gain over `develop`, on the scene where the CPU
weighs (`ten-thousand-objects`, 10 000 objects): the bench's frame −3.1 % moving, −6.6 % coming back, −19.6 % at rest
(4 rounds; the first version over 9 rounds: −4.2, −6.8, −6.7 %), engine CPU −8 to −25 %. On the four other scenes the
change has few placements to skip (2 to 310): `long-district` reads −3.9 % moving and −2.7 % coming back on 4
rounds, the others are not claimed. In a browser, which overlaps the CPU and the GPU,
every scene here is GPU-bound (step 1), so the frame rate in Chrome on this machine moves only where the CPU was the
longer of the two: the gain is the CPU's headroom, and the frame's on CPU-bound machines and scenes.

**Rejected, and why:**

| lead                                             | why                                                                      | measure                                                                                                          |
| ------------------------------------------------ | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| L1 alone (poll gate)                             | under 3 % of the frame in motion alone; kept inside the kept change      | dense, 3 rounds: frame +0.2 / −1.4 / −4.5 %                                                                      |
| L5 alone (law memo)                              | under 3 % of the frame in motion alone; kept inside the kept change      | dense, 3 rounds: frame +0.1 / −2.7 / −5.7 %                                                                      |
| L2 copies between passes                         | bound under 3 %                                                          | 3.7 µs a switch at the engine's pass size: ≤ 0.6 % (light), ≤ 1.1 % (streamed)                                   |
| L3 compiles in play                              | bound under 3 %                                                          | every hitch together ≤ 2.06 % of the frame                                                                       |
| L4 engine allocations                            | bound under 3 %                                                          | every GC pause together ≤ 1.71 % of the frame                                                                    |
| Poll of the placements wearing a written surface | built, measured: no reference scene writes a surface while it plays      | the poll 0.57 → 0.001 ms with one surface of 10 000; the bench within noise                                      |
| Slack past the law's reach                       | built, measured                                                          | the update −2.5 to −7.1 % of 0.3 ms; the bench within noise                                                      |
| Poll of the written ranks alone (`writtenRank`)  | built, measured: no reference scene has few movers among many placements | the poll 0.55 → 0.001 ms with one mover of 10 000; the bench within noise on the dense scene and `long-district` |
| TSR, material shading, bloom, two-phase raster   | at Unreal's parity, no exact saving found                                | step 2                                                                                                           |

**Leads the kept change opened, each built, measured, and under 3 % on the reference scenes:**

- _The poll reads only the roots written_ (`writtenRank`, which `develop` gained in `f1911f034e` for the distance
  fields): built and measured (`1e33732766`, not kept). A write that names ranks polls the placements of those ranks
  alone (a rank's placements listed when the roots are read as a whole; a write of no rank, one no longer kept, a
  surface, a channel or the rays' mode, or more names than half the placements: all of them); one more test, the
  related ones green. The poll alone, 10 000 placements (`moverbench.ts`, 3 fresh processes a side): one mover an image
  0.55–0.60 → 0.001 ms, ten 0.57–0.61 → 0.014–0.018 ms. But no reference scene has few movers among many placements:
  `ten-thousand-objects` does not move (no poll at all), `long-district` polls 310. The bench, one round each against
  the kept change: `ten-thousand-objects` −0.6 / −0.7 / −12.8 % (the poll does not run: noise), `long-district` +2.1 /
  +5.8 / +8.6 % (played second), the GPU within 1.4 %, the images within the base's spread. Under 3 % on the reference
  scenes: reverted. Worth taking up with a scene where a few objects move among thousands.
- _The poll reads only the placements wearing a written surface_: built and measured (`3f33b93709`, not kept). The
  placements wearing each surface are listed when the roots are read as a whole; where surfaces are all that was
  written since the last poll, only their wearers are polled. One more test, the related ones green. The poll alone,
  10 000 placements each wearing its own surface, one written an image (`surfbench.ts`, 3 fresh processes a side):
  0.56–0.58 → 0.0006–0.0011 ms. But no reference scene writes a surface while it plays: the streamed scenes declare
  theirs once, and `a-first-world` paints its cube once, before its first image, so no measured image takes the new
  path. The bench, one round of every scene against the kept change (17:20–17:50): the post effects' fixed GPU work
  differs by 19–48 % between the two plays in 8 of the 18 segments (`a-first-world`, `ten-thousand-objects`, Emerald:
  another client on the GPU); in the 10 others the frame moves from −26.1 to +15.3 % and the engine CPU from −34.3 to
  +14.0 %, both ways, the spread of a single round. Images within the base's own spread (`ten-thousand-objects` SSIM
  0.99967–0.99987, the streamed scenes 0.89–0.99), `a-first-world`'s rest aside (SSIM 0.9982, in a round sharing the
  GPU): replayed alone (18:38–18:42), identical to the pixel on still, move and rest, its `back` 49 kpx, max 25, SSIM
  0.99999, as between two base plays. Under 3 % on the reference scenes: reverted. Worth taking up with a scene that
  writes a few surfaces among thousands of placements.
- _A card past the law's reach keeps the way back to it as its slack_: built and measured (`54133c07d2`, not kept).
  Its level -1 gave no step, so its mesh cards were asked every image within 1/64 of the distance past the edge; the
  slack is now the distance past the reach, checked by the law as every slack. The update alone, 10 000 boxes in a
  ring across the reach (`edgepair.ts`, base and change in one process): 0.30–0.34 → 0.29–0.30 ms an image (−2.5 to
  −7.1 %), under 0.02 ms saved, 0.1 % of the lightest reference frame. The bench, one round of every scene against the
  previous lead (17:50–18:22, Emerald while another session built the runtime): the frame from −36.2 to +25.3 % and the
  engine CPU from −56.4 to +42.5 % in the segments whose post effects agree, both ways; images within the base's own
  spread (`a-first-world` identical to the pixel but for its `back`, which differs between two base plays too). Under
  3 %: reverted.

### Visual compromises (proposed, not applied)

| #   | proposal                                                                                       | gain expected (M2 Max, Retina)                                                   | expected impact                                      |
| --- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------- |
| P1  | Render scale floor in motion back to 0.25 (`e61665844c`, reverted by the boss in `81e86aec39`) | Chrome then: a-first-world 56.7 → 70.6 FPS, long-district 27.9 → 36.5            | coarser contact shadows and reflections while moving |
| P2  | TSR history below display resolution (Unreal's `r.TSR.History.ScreenPercentage` < 100)         | the update and resolve scale with it: ~1.5–2.5 ms of the 5.5–6.2                 | softer still image                                   |
| P3  | Quality `balanced` or `smooth` instead of `fine`                                               | earlier Chrome measure, a-first-world: fine 57.3, balanced 66.8, smooth 99.8 FPS | fewer rays, coarser shadows and GI                   |
| P4  | Bloom blurred by linear sampling (half the taps) or one level fewer                            | ~0.3–0.4 ms                                                                      | glow's shape and rounding                            |
| P5  | Screen probes: fewer probes or rays (Unreal's `r.Lumen.ScreenProbeGather.*`)                   | 1–2.5 ms of 2.3–5.2                                                              | noisier indirect light                               |
| P6  | VSM soft filter 2×2 instead of 4×4 texels                                                      | ~0.5 ms of `vsm.projection` 1.2–1.5                                              | grazing teeth back at shadow edges                   |
| P7  | The ray file's upload spread over frames                                                       | the 161 ms hitch on Bistro gone                                                  | mirror reflections take the file a few frames later  |
| P8  | Motion blur off                                                                                | 0.47 ms in motion                                                                | no blur                                              |
