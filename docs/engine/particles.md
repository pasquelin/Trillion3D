# Particles

A pool is a ring of slots on the GPU; the processor counts births and time, never a particle. The
pools live in arenas (`modules/particles/gpu/arena.ts`, `arenas.ts`): one state buffer an arena — a window
for each of up to 1,024 members, then the slots of every member, a pool's a run of them rounded to a
workgroup's 64 —, beside its members' modules' words, their curves' and meshes' rows in one table
buffer, their partial windows and their dispatches; a pool joins the first arena with a member and
room for it, an arena growing up to what one storage binding holds, and leaves it at its end, an
arena left by its last pool given back. One compute pass steps the pools
(`modules/particles/gpu/webgpuParticles.ts`), every pool of one arena and one set of modules at once, as
Niagara's GPU dispatch steps the instances of one emitter script: each arena's round lays its sets'
live windows one after the other in workgroups (`planWgsl.ts`, from the windows its last `bound`
wrote, on the GPU), then each set's windows step in one dispatch — its workgroups the plan's, read
by the GPU —, then each set's births in one, then one `bound` folds every pool's into the window the
draw reads its indirect arguments from: four dispatches a round for an arena of one set, whatever
its pools. A birth is drawn on the GPU (`modules/particles/gpu/spawnWgsl.ts`): the engine's integer hash
(`mixWord`) of its birth number and the pool's seed gives every draw — its place in the shape (a
mesh's triangle picked by area through an alias table, `meshShape.ts`), its cone and outward speed,
its lifetime and look —, and a moving emitter's births are spread along the way it went, each
moving what is left of the step. A live particle then moves exactly under its acceleration and,
where its emitter has one, a linear drag toward the wind's velocity (the exponential integrated in
closed form), the curl of three gradient noises, an attractor's pull, a vortex's turn and pull, its
speed over life, and dies in a kill volume (`modules/particles/gpu/forcesWgsl.ts`).

The particles are the module `particles` ([Modules](modules.md)): its folders are
`modules/particles/` in both packages, reached through their doors; off, no pool is attached and
the renderer's particles are given back (`releaseParticles`), the one place beside a session's
close where they go.

The processor counts what the page asks of a pool — bursts, the world's time times the pool's
`timeScale`, time asked ahead (`advance`, `warmup`), restarts — and the renderer turns it into the
image's steps (`modules/particles/gpu/poolStep.ts`): the rate's births counted at each, one step a frame, or
as many steps of a fifteenth as time asked ahead needs (64 an image at most, Niagara's seek spread
over images), the seconds that leave nothing alive skipped and their births numbered without a step,
the pool's window emptied and its slots cleared ahead of the pass: births that wrap over the slots
of before the skip find them dead, as stepping through those seconds leaves them. The ring's slots,
birth numbers and clock are the renderer's: a restart numbers the births from 0 again and empties
the pool's window by the queue, so a restart and an advance replay the same effect. Every step's
words are an entry of one buffer written once an image, a round's sets' heads then their entries
bound from a set's first at a dynamic offset (`stepSlots.ts`, `roundLayout.ts`); the steps go round
after round in the one pass, an arena's rounds after one another (`stepEncode.ts`). A paused pool is
drawn as it stands and neither steps nor keeps the image from being held.

A pool is reshaped while it lives (`modules/particles/gpu/poolReshape.ts`, as Niagara reallocates an
emitter's data in place): another capacity takes a room of that size in its arena — in another
where its own cannot grow so far, its modules written there anew —, its newest live particles
carried to the slots their birth numbers name, out of the old room into a buffer of the image, the
new room cleared, then into it, so a room given back and taken again in one image loses nothing;
other births an image take nothing, an arena's partial windows holding a pool's births up to its
capacity; another space re-expresses every live particle in the new frame by one dispatch over its
window, first in the pass. A capacity past what one arena binds refuses the pool by name
(`PARTICLE_CAPACITY`), its place kept. An image that reshapes nothing makes nothing, and one that
changes nothing allocates nothing on the processor, whatever its pools: sorted, colliding, local,
counted, in one arena or several.

Before its steps a pool is culled against the image's main view, as Niagara's scalability culls a
system (`modules/particles/gpu/poolCull.ts`): past its `cull.distance` from the eye, or its sphere of
`cull.radius` out of the frustum's planes for `cull.outsideView` seconds of the world's clock.
Culled, its rate spawns nothing (the ring's share), and its reaction clears it, lets its particles
live out, or holds its clock; else it spawns its share of the rate at the world's effects quality
(`modules/particles/gpu/qualityShare.ts`, Niagara's spawn count scale by quality level), the level the world
writes on each pool at its frames (`ParticlePool.effects`), the shares checked at the image so the
core adds nothing for them. A pool the page counts (`handle.alive`) is counted by its last step of
the image as it steps, each workgroup adding its live slots into the pool's word of one counts
buffer, no dispatch of its own (`modules/particles/gpu/poolCount.ts`), the words cleared ahead of the pass
and copied after it into a staging buffer of the engine's readback ring, mapped once the image is
submitted: no image waits, and a count taken before a restart is dropped.

A pool with a `collision` collides with the image's opaque depth as Unreal's GPU particles do
(`modules/particles/gpu/collisionWgsl.ts`, `ParticleSimulationShader.usf`'s `CollideWithDepthBuffer`). The
step runs once the opaque scene is drawn, before the transparents; its program binds the depth in a
second group, beside its set's sights, each pool's the view's clip matrix from its frame and its
inverse (`poolClip`, the draw's). The depth is read one radius ahead along the move, compared
along the view within `depthBounds`, as are its right and lower neighbours (a silhouette's edge is
no plane, the sky lies past every bound); the plane through the three points, facing the view, is
met by the sphere within the step as Unreal solves it — times of the front and back of the
sphere —, the velocity reflected at the restitution and the friction, the particle moved to the
contact then on, killed there for `'kill'`; one crossing from behind dies. Until an image has a
depth, the pool waits.

The step and the draw are compiled for the modules an emitter uses (`modules/particles/gpu/moduleSet.ts`),
once a set of modules, every emitter of that set sharing them: a module no emitter uses is in no
program. A pool's modules are written once a change (`modules/particles/gpu/poolModules.ts`): their words at
its member of its arena's, the curves baked into a table of 128 samples (`curveTable.ts`, as Niagara
bakes its curves) and a mesh's triangles, each in rows of its arena's tables taken the first time
and given back once unused; an image writes the step's words alone, and makes nothing.

One instanced draw a pool — its window its member's of its arena's state, its slots from its
first — puts its particles over the lit image after the transparents
(`modules/particles/gpu/webgpuParticleDraw.ts`), or over the display colour of an image drawn without the
visibility buffer; it fades each disc on the opaque depth, never hard-edged: by the difference of the
two depths along the view, over the pool's `softness`. A disc lies across the view, its axes the
camera's right and up, and turns by its rotation and spin; its size and colour are its own at birth,
multiplied by their curves over its life, or its colour by the pool's `fade`. A flipbook's sprite
shows a frame of its picture's grid (`modules/particles/gpu/flipbookWgsl.ts`, Niagara's sub-image index):
from its share of its life, its age times a rate, or a draw at birth — its birth number the last the
ring's slots took before the pool's next (`draw.born`), hashed with the seed as its newborn was —,
blended into the next frame where it says so; the texel's colour multiplies the particle's and its
opacity takes the disc's place. One texture a picture, its mip levels drawn by passes of their own
ahead of the draw's the first time, every pool of it binding it (`modules/particles/gpu/pictures.ts`). The
pools draw by their sort priority, the lower first, then far to near by their origin, those alike
as they came (`modules/particles/drawOrder.ts`, as Unreal orders its translucent primitives by their sort
priority then their distance): a merge sort through lists kept from image to image.

A sorted pool (`modules/particles/gpu/poolSort.ts`, as Niagara's `NiagaraSortKeyGen.usf` keys a GPU
emitter) is sorted at every image it draws, stepped or not, after the image's steps, its words a slot
of the step slots — the eye and the view's axis turned into the pool's frame, its capacity: one
dispatch over its live window folds its keys' range — the depth along the view or the distance from
the eye, 0 behind it —, a workgroup's least and most through its memory, then the engine's pool sort
(`gpu/sort/sortWgsl.ts`, `modules/particles/gpu/depthSortWgsl.ts`) ranks each live slot by its key's share
of the range in 1,024 steps and lists them, the farthest first, a rank's slots in slot order, the
dead never. The total is the draw's instances, the slots the particles it reads; the places empty the
range for the next image. A ribbon (`modules/particles/gpu/ribbonWgsl.ts`, Niagara's ribbon renderer) is
ordered the same way by birth, no range taken: the slots from the ring's next on were born a turn
before those under it, so rank higher; its list's head is two vertices a particle and one instance.
Its vertex stage reads vertex `v` as side `v & 1` of the list's particle `v / 2`, the band across the
line from the particle before it to the one after and the view's axis, its half width the particle's
size; a picture's U runs along it by segment from the newest or by age, its V across. A mesh a
particle (`modules/particles/gpu/meshDrawWgsl.ts`, `meshDraw.ts`, Niagara's mesh renderer) is one instanced
draw of the mesh's corners, three a triangle, read by the vertex index from rows of its arena's
tables uploaded once a mesh: its window's head — and its sorted list's — holds those corners for a
disc's four, so the draw takes its window as instances with no dispatch of its own. Each corner is
scaled by the particle's size, its height by its aspect, and turned: about an axis its birth number
draws by its rotation and spin, or from x onto its velocity then about it; its triangles a list,
the faces turned away culled. A world-space pool is drawn from its anchor, a local-space pool from
its emitter's place and turn now, the view's axes and clip plane turned into its frame.
