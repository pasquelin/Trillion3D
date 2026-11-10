//! THE RAGDOLL OF A SKINNED MODEL, fitted at compile time to its skin: Unreal's "Create Physics
//! Asset" (`FPhysicsAssetUtils::CreateFromSkeletalMesh`, `PhysicsAssetUtils.cpp`) run by the
//! compiler, written into the scene tables as `ragdoll` and read by the runtime as
//! `model.skeleton.ragdoll` (`RagdollAsset`, `sdk-core/src/physics/ragdoll/ragdollAsset.ts`).
//!
//! 1. The skin at rest (`skinned.rs`): every vertex of the published skinned meshes, skinned by
//!    the joints' rest poses, counts for the bone of its largest weight (`vertexWeight` `any`:
//!    every bone weighting it), as Unreal's `CalcBoneVertInfos`.
//! 2. The bones that make a part (`select.rs`): a finger, a toe, an eye, the jaw, a clavicle or a
//!    helper — by its name (`names.rs`) — gives its vertices to its parent; then, from the leaves
//!    up, Unreal's merge: a bone whose size — the half diagonal of the box around its vertices in
//!    its frame, its merged children's sizes added — is under `minBoneSize`, or which holds fewer
//!    than `minVertices` vertices, joins its parent; one under `minWeldSize` is passed over; no
//!    bone large enough, the merge is tried again at 1 cm, as Unreal's retry. A part named as its
//!    parent part is (a twist bone, a second neck bone) joins it. Several roots are joined under
//!    the bone above them all, or the largest body alone is kept.
//! 3. Roles and sides (`roles.rs`): by the bones' names (Mixamo, Unreal's mannequin, Blender,
//!    Character Creator, VRM, Biped), else by the tree: the pelvis is where the longest chains
//!    meet, the chain going up ends at the head, the paired ones are arms and legs; sided by
//!    their rest position across the model's facing (glTF faces `+Z`, its left `+X`).
//! 4. A capsule a part (`capsule.rs`), in its bone's frame at rest, its scale left out: along the
//!    bone toward its child where the vertices lie that way, else their principal axis; its radius
//!    the `radiusPercentile` share of their distances to the axis; its length what the same share
//!    of the vertices within that radius needs to lie in it, centred on their extent along it.
//! 5. A swing-twist joint to its parent part (`joints.rs`), at the bone's origin, twisting along
//!    the bone, its limits by role.
//! 6. Masses (`write.rs`): a body `h` metres tall weighs `mass × (h / 1.8)³` — 75 kg at 1.8 m by
//!    default —, its parts sharing it in proportion to their capsules' volumes: one density, as
//!    Unreal weighs a body by its volume at its material's density.
//!
//! `null` for a model with no skin, no bone worth a part, or a body of a single part; every cost is
//! paid here, once: one pass over the skinned vertices, then a few over the bones.
use super::*;
use crate::compiler::args::RagdollSettings;

pub(crate) mod abi;
mod capsule;
mod joints;
mod names;
mod roles;
mod select;
mod skinned;
mod write;

/// The fewest parts a ragdoll holds: a single body is a rigid body, not a ragdoll.
const MIN_PARTS: usize = 2;

/// The ragdoll of the input scene `g` (its binary `bin`), fitted to the skinned meshes the job
/// publishes (`mesh_map`), with `settings`; `null` when the job asks for none or the scene holds
/// no body worth one. `Err` only when the skin's data does not read.
pub(crate) fn ragdoll_table(
    source: (&Value, &[u8]),
    mesh_map: &BTreeMap<usize, usize>,
    settings: Option<&RagdollSettings>,
) -> Result<Value> {
    fitted_table(source, mesh_map, settings, &[])
}

/// `ragdoll_table`'s ragdoll, the bones of the nodes `forced` made parts whatever their name or
/// their size, each holding a vertex — Unreal's editor adding a body to a bone (`MakeNewBody`) —:
/// the one fit a compile and a host's fit (`--fit-ragdoll`, `build/fitting.rs`) run.
pub(crate) fn fitted_table(
    (g, bin): (&Value, &[u8]),
    mesh_map: &BTreeMap<usize, usize>,
    settings: Option<&RagdollSettings>,
    forced: &[usize],
) -> Result<Value> {
    let Some(settings) = settings else {
        return Ok(Value::Null);
    };
    let mut bones = skinned::read((g, bin), mesh_map, settings.any_weight)?;
    let parts = select::select(&mut bones, settings, forced);
    if parts.len() < MIN_PARTS {
        return Ok(Value::Null);
    }
    let body = roles::assign(&bones, &parts);
    Ok(write::table(&bones, &parts, &body, settings))
}
