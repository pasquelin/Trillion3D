# Entry points

`trillion3d` 1.0.0 has one specifier with three environment branches, plus the LLM kit subpath and one prebuilt module:

| Import | Resolver context | Source | Surface |
| - | - | - | - |
| `trillion3d` | Node ESM, `node` condition | `packages/sdk/node.mts` | common and native compilation; Node types, no DOM or WebGPU |
| `trillion3d` | browser bundler, `browser` condition | `packages/sdk/browser.ts` | common and browser rendering; no `node:*` module reachable |
| `trillion3d` | worker, common code, any other resolver | `packages/sdk/index.ts` | common maths and contracts; no DOM, WebGPU, filesystem or process API |
| `trillion3d/llm` | any resolver | `packages/sdk/llm.ts` | the LLM kit: tool definitions, option schemas and prompts for agents (`getTrillion3dTools`, `toMcpTool`, `TRILLION3D_SYSTEM_PROMPT`, ...), the options a world takes (`WORLD_OPTIONS_SCHEMA`: the explorer's but the manifest, scope, imported lights, replicas and clear colour of its one scene), the sky module's fields part by part (`SKY_SCHEMA`), the world's settings registry by name, each setting's family, quality group, meaning and unit, and the module through which alone its family acts (`WORLD_SETTINGS_SCHEMA`, the unit inside its property, `module` where one does: an editor hides the setting while that module is off), and the default and the schema of every field a form draws of a material (its kinds' parameters too: every field `fields()` reads and writes by name), a light, a camera, a mesh, a spline mesh, a physics body, the physics world, the running physics' fields by name (`PhysicsFields`), a sound and its settings, an audio volume, the listener, a sound class's mix, a character's body, head and spring arm and each effect pass (a bloom, a depth of field, a motion blur, an outline), per kind, as a fresh object holds it and its declaration types it, each number's bounds the rules the engine's checks read and its unit (`unit`, `SettingUnit`, Unreal's `EUnit`, in every schema a form reads; a tool's parameters plain), the physics' budget whole, each envelope bounded (`OBJECT_DEFAULTS_SCHEMA`), what each kind of material reads of those fields and its maps, and what its shading model, its blend — named by `materialBlend` —, both and a worn graph leave unread, as Unreal greys out an inactive input (`MATERIAL_READS`, `OBJECT_DEFAULTS_SCHEMA.reads.Material`), where each world option is written — the family of `Fields.settings`, a world member (`world.budget.geometryPool`), or read once when the world is made (`WORLD_OPTION_PLACES`) —, a ragdoll's asset and controls with the check of an asset (`RAGDOLL_SCHEMA`, `checkRagdollAsset`), and the spring arm a camera stands on, its fields at Unreal's defaults — a pawn's — and the character's (`SPRING_ARM_SCHEMA`); left out of the main entries and the CDN module |
| `trillion3d/module` | a page without a bundler, a CDN | `dist/trillion3d.module.js` | the browser branch built as one module, its workers, WebAssembly and chunks beside it ([README](../../README.md#public-sdk)); browser declarations |

`browser` precedes `node`, and the final default is the common branch: a resolver ignoring `browser`
or with no platform condition gets the safe common facade. SSR resolves the Node branch. Importing
any branch creates no renderer, worker, DOM object, GPU object or compiler process.

The measurement entry point (`packages/sdk-browser/src/measurement/measurement.ts`: the browser
branch plus the measured world, the backend factories and choice) has no subpath in `exports`, so it
never reaches a package consumer; `bench/witnesses/measurement.ts` adds the witness entry.

`apiInventory()` (`scripts/sdkApi/sdk-api-inventory.ts`) lists, with the TypeScript checker, every
entry point and binding the facades expose.
