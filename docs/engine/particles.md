# Particles

A pool is a ring of slots on the GPU; the processor counts births and time, never a particle. One
compute pass steps the pools (`particles/gpu/webgpuParticles.ts`): each pool's live window — its
workgroups the dispatch its last `bound` wrote, read by the GPU —, then each pool's births, then each
pool's `bound`, which folds both into the window the draw reads its indirect arguments from. A birth
is drawn on the GPU (`particles/gpu/spawnWgsl.ts`): the engine's integer hash (`mixWord`) of its
birth number and the pool's seed gives every draw — its place in the shape (a mesh's triangle picked
by area through an alias table, `meshShape.ts`), its cone and outward speed, its lifetime and look —,
and a moving emitter's births are spread along the way it went, each moving what is left of the
step. A live particle then moves exactly under its acceleration and, where its emitter has one, a
linear drag toward the wind's velocity (the exponential integrated in closed form), the curl of three
gradient noises, an attractor's pull, a vortex's turn and pull, its speed over life, and dies in a
kill volume (`particles/gpu/forcesWgsl.ts`).

The step and the draw are compiled for the modules an emitter uses (`particles/gpu/moduleSet.ts`),
once a set of modules, every emitter of that set sharing them: a module no emitter uses is in no
program. A pool's modules are written once a change (`particles/gpu/poolModules.ts`): their words, the
curves baked into one table of 128 samples (`curveTable.ts`, as Niagara bakes its curves), a mesh's
triangles; an image writes the step's words alone, and makes nothing.

One instanced draw a pool puts its particles over the lit image after the transparents
(`particles/gpu/webgpuParticleDraw.ts`), or over the display colour of an image drawn without the
visibility buffer; it fades each disc on the opaque depth, never hard-edged: by the difference of the
two depths along the view, over the pool's `softness`. A disc lies across the view, its axes the
camera's right and up, and turns by its rotation and spin; its size and colour are its own at birth,
multiplied by their curves over its life, or its colour by the pool's `fade`. A world-space pool is
drawn from its anchor, a local-space pool from its emitter's place and turn now, the view's axes and
clip plane turned into its frame.
