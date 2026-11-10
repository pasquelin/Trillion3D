# Ragdoll

A skinned model gets the ragdoll fitted to its skin at compile time: Unreal's Create Physics Asset
(`FPhysicsAssetUtils::CreateFromSkeletalMesh`) run by the compiler. It is written into
[`scene-tables.json`](../format/prepared-scene-tables.md#prepared-scene-tables) as `ragdoll` and read
as `model.skeleton.ragdoll` (`RagdollAsset`, `core/physics/ragdoll/ragdollAsset.ts`): a capsule for
each bone that counts, the swing-twist joint to its parent part, its mass and its role in the body.
`null` for a model with no skin, no body worth one (fewer than two parts), or a job naming
`ragdoll: false` (`rust/compiler/tables/ragdoll.rs`). Each part names its bone by its node's rank
(`bone`) and its name (`boneName`, none for an unnamed node): the runtime binds a part by its bone's
name on any skeleton, as Unreal's body names its bone, a file saved again ranking its nodes anew. Every cost is paid at compile time: one pass
over the skinned vertices, then a few over the bones; the runtime reads it once, O(parts).

1. **The skin at rest.** One skeleton is fitted: the joints of the published skins make trees, each
   joint under the nearest joint above it, and the tree whose skinned meshes hold the most vertices
   is read (the first by depth, then node, of those holding as many), as Unreal fits a skeletal
   mesh's one reference skeleton; each mesh is read once by each skin bending it, however many nodes
   place it, so a crowd costs one model. Each vertex is skinned by the joints' rest poses
   (`Σ wᵢ · world(jointᵢ) · inverseBindᵢ · v`) and counts for the bone of its largest weight
   (`vertexWeight: "any"`: every bone weighting it), as Unreal's `CalcBoneVertInfos`. No published
   node skinned: nothing is read or walked.
2. **The bones that make a part.**
   - By its name, a finger, a thumb, a toe, an eye, the jaw, a clavicle or shoulder, a helper (IK,
     pole, end, socket, weapon) gives its vertices to its parent.
   - Then Unreal's merge, from the leaves up: a bone whose size — the half diagonal of the box
     around its vertices in its frame, its merged children's sizes added — is under `minBoneSize`,
     or that holds fewer than `minVertices` vertices, joins its parent; one under `minWeldSize` is
     passed over. When no bone is large enough, the merge is tried again at 1 cm, as Unreal does.
     A part named as its parent part is, on its side (a twist bone, a second neck bone), joins it.
     `bodyForAll` keeps every bone with a vertex.
   - Several roots are held by the bone above them all, as Unreal forces the root body, its body
     built from its own vertices and those that joined it, even where it had joined its parent.
3. **Roles and sides.** By the names first (Mixamo `mixamorig:LeftForeArm`, the mannequin's
   `lowerarm_l`, Blender `forearm.L`, Character Creator, VRM, Biped, Daz); they hold when they name a
   pelvis, a head, and an upper arm and a thigh each side, the chest being the spine part the upper
   arms hang from. Else the tree: the pelvis is where three chains or more meet nearest the root, the
   chain reaching highest goes up through the spine to the chest and on to the head, the pelvis's two
   chains reaching down are the legs, the chest's two reaching farthest across the arms. Anything else
   is `other`. A part off the middle takes the side its name says, else the side its rest position
   lies on across the model's facing (glTF faces `+Z`, its left `+X`; the named sides or the feet
   give it).
4. **Capsules**, in the bone's frame at rest, its scale left out, in metres: along the bone toward its
   child where the vertices' principal axis lies within 30° of it, else that principal axis; radius
   the `radiusPercentile` share of the vertices' distances to the axis; centred on their extent
   along it (first to ninety-ninth percentile); its cylinder as long as the same share of the
   vertices within the radius needs to lie in it, so a rounded head or a tapered end ends near the
   skin.
5. **Joints** at the bone's origin, twisting along the bone (toward its child's joint; at a chain's
   end toward the mean of its vertices, the bone's direction as its skin gives it, where Unreal
   twists about the bone's own axis, which a glTF bone's frame does not give), bending about
   `twist × facing` (the body's left where the bone points along the facing). Limits by role, in
   degrees (`rust/compiler/tables/ragdoll/joints.rs`):

   | Role | Twist ± | Plane (bend) | Normal (sideways) |
   | - | - | - | - |
   | spine, chest | 10 | 20 | 15 |
   | neck | 30 | 30 | 30 |
   | head | 30 | 30 | 20 |
   | upper arm | 45 | 80 | 80 |
   | lower arm, calf | 5 | 70 | 0 |
   | hand | 10 | 40 | 25 |
   | thigh | 20 | 60 | 40 |
   | foot | 10 | 35 | 20 |
   | other | 15 | 30 | 30 |

   From Unreal's default constraint (45° twist and cones, `ConstraintTypes.cpp`), Jolt's human
   ragdoll (`RagdollLoader.cpp`) and the body's ranges of motion: the mannequin's Physics Asset keeps
   its own values in a binary asset no source file prints. A cone is centred on the rest pose: an
   elbow's or a knee's 0 to 140° is ±70° about the straight limb until the contract carries a cone's
   offset.
6. **Masses.** A body `h` metres tall (its vertices' extent along `+Y`) weighs `mass × (h / 1.8)³`
   kilograms, its parts sharing it in proportion to their capsules' volumes, one density for the body,
   as Unreal weighs a body by its volume at its material's density.

| Setting | Meaning | Default |
| - | - | - |
| `minBoneSize` | 0 to 10: the size, metres, under which a bone joins its parent (Unreal's `MinBoneSize`, 20 cm) | `0.07` |
| `minWeldSize` | 0 to 10: the size, metres, under which a bone is passed over (`MinWeldSize`) | `0.000001` |
| `minVertices` | Whole 1 to 1000000: the fewest vertices a part holds | `8` |
| `vertexWeight` | `dominant` or `any`: the bones a vertex counts for (`VertWeight`) | `dominant` |
| `bodyForAll` | Every bone with a vertex makes a part (`bBodyForAll`) | `false` |
| `radiusPercentile` | 0.5 to 1: the share of a part's vertices its radius reaches | `0.9` |
| `mass` | 0.001 to 100000: the kilograms of a body 1.8 m tall | `75` |

A job naming `ragdoll` as `true`, none or the defaults keeps its cache key; `false` or other settings
change it.

## Fit at run time

The Physics Asset editor regenerates its bodies with other settings, or adds a body to a bone, by
this very fit, never a second: `--fit-ragdoll` ([Invocation](invocation.md#invocation),
`rust/compiler/build/fitting.rs`) opens and picks the source as a compile does and answers its
`ragdoll`, compiling nothing else; `--fit-ragdoll=[ranks]` makes the bones of those node ranks parts
too (`forced`: never folded by their name, never joined to their parent, kept whatever their size
while they hold a vertex — their own or the bones' that join them —, as Unreal's `MakeNewBody` with
`bIncludeChildBones`), the merge's retry asking about the other bones alone. In the page,
`await ragdoll.refit(model, { source, ragdoll })` runs it in the compiler's module
([In a browser](in-a-browser.md#in-a-browser)) and checks the bones against the model;
`await ragdoll.fitPart(model, bone, { source, asset })` takes the part on `bone`, its `parent`
ranked in `asset` ([Ragdolls](../PHYSICS.md#ragdolls)).
