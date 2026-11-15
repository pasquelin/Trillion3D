# Trillion3D Documentation

The one index of the repository's documentation.

Start with [Create a world](sdk/create-a-world.md#create-a-world): `createWorld(canvasOrId)` owns the
scene, the camera, the renderer and the loop.

| Document | Role |
| - | - |
| [SDK guide](SDK.md) | Public API, each entry once: principles, entry points, a world, its families, the loop, lights, the sky module (air, sun, sky light, height fog, clouds), budgets, integration, current limits |
| [Maths](MATHS.md) | Batch and unit maths for hosts: conventions, layouts, the batch functions and their witness ratios |
| [Physics](PHYSICS.md) | Jolt in the world: bodies, joints, vehicles, soft bodies, budgets, compiled colliders, exact raycast |
| [Engine internals](ENGINE.md) | Map of the engine: the session, the frame's stages and the files that own them, rules across files |
| [Residency](RESIDENCY.md) | What stays in memory: the cut rule, the geometry pool, out-of-memory answers, coverage counters, virtual textures |
| [Shadows](SHADOWS.md) | Virtual shadow maps: page pool, memory, one frame's passes, local lights' gates, far casters, how a pass reads the shadow, metrics |
| [Native compiler](COMPILER.md) | `trillion3d-compiler`: arguments, events, pointer, batch mode, cancellation, imports, input formats, adding a format |
| [Cache format](FORMAT.md) | Pointer, `clusters.json` and its pages, cluster DAG, pages, textures, prepared scene tables |
| [Package architecture](../packages/README.md) | What each package owns, the native library, release work still required |
| [Tests and benchmarks](TESTS.md) | Test layout, a headless world (no GPU), GPU proofs, performance benchmarks, quality gates |
| [Performance audit](AUDIT-PERF.md) | The lossless frame-rate audit of #1339: method, reference, the leads measured, kept and rejected |
| [Format fixtures](../tests/fixtures/formats/README.md) | The compiler's test inputs, one section per format: content, provenance, licence |
| [Measurement harness](../bench/runner/README.md) | The bench, its options, the witnesses, the reports |
| [Contributing](../CONTRIBUTING.md) | Engineering rules, measurement rules, the contribution workflow |

SDK, Engine internals, Shadows, Native compiler and Cache format are indexes: one file per section
under `docs/<doc>/`; open the one section you need.

Anything not described here is not part of the release. Open tasks are the
[GitHub issues](https://github.com/pasquelin/Trillion3D/issues).
