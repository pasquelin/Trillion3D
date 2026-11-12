//! THE RAGDOLL OF A SKINNED MODEL, fitted at compile time to its skin: Unreal's "Create Physics
//! Asset" (`FPhysicsAssetUtils::CreateFromSkeletalMesh`, `PhysicsAssetUtils.cpp`) run by the
//! compiler, written into the scene tables as `ragdoll` and read by the runtime as
//! `model.skeleton.ragdoll` (`RagdollAsset`, `sdk-core/src/physics/ragdoll/ragdollAsset.ts`).
//!
//! 1. The skin at rest (`skinned.rs`): one skeleton, the one whose published skinned meshes hold
//!    the most vertices (`skeleton.rs`), each mesh read once by each skin bending it however many
//!    nodes place it; each vertex, skinned by the joints' rest poses, counts for the bone of its
//!    largest weight (`vertexWeight` `any`: every bone weighting it), as Unreal's
//!    `CalcBoneVertInfos`.
//! 2. The bones that make a part (`select.rs`): a finger, a toe, an eye, the jaw, a clavicle or a
//!    helper — by its name (`names.rs`) —, or a bone below a head, a hand or a foot, gives its
//!    vertices to the nearest part above that is no neck; then, from the leaves
//!    up, Unreal's merge: a bone whose size — the half diagonal of the box around its vertices in
//!    its frame, its merged children's sizes added — is under `minBoneSize`, or which holds fewer
//!    than `minVertices` vertices, joins its parent; one under `minWeldSize` is passed over; no
//!    bone large enough, the merge is tried again at 1 cm, as Unreal's retry, the bones asked kept
//!    whatever it finds. Several roots are held by the bone above them all, its own vertices kept,
//!    as Unreal forces the root body. A part named as its parent part is (a twist bone, a second
//!    neck bone) joins it; of a hand's or a foot's siblings of its role (an ankle helper beside a
//!    foot) the larger stays.
//! 3. Roles and sides (`roles.rs`): by the bones' names (Mixamo, Unreal's mannequin, Blender,
//!    Character Creator, VRM, Biped), else by the tree: the pelvis is where the longest chains
//!    meet, the chain going up ends at the head, the legs reach lowest, the arms farthest across,
//!    their segments by length; human roles only for a body standing as one (`topology.rs`);
//!    sided by their rest position across the model's facing (glTF faces `+Z`, its left `+X`).
//! 4. A capsule a part (`capsule.rs`), in its bone's frame at rest as the runtime builds it
//!    (`frames.rs`), its scale left out: a limb's along its bone, a trunk part's across the body,
//!    another's along the bone toward its child where the vertices lie that way, else their
//!    principal axis; its radius the `radiusPercentile` share of their distances to the axis; its
//!    length what the same share of the vertices within that radius needs to lie in it.
//! 5. A swing-twist joint to its parent part (`joints.rs`), at the bone's origin, twisting along
//!    the bone, its limits a human's ranges of motion (`anatomy.rs`) placed from the body's frame,
//!    the same for a T- or an A-pose; a twist part kept apart turns about its bone alone. Every
//!    angle in fdlibm's arithmetic (`angles.rs`), the same bits native and in WebAssembly.
//! 6. Masses (`mass.rs`): a human body `h` metres tall — its human parts' height — weighs
//!    `mass × h³ / 1.8³`, shared by its segments as a human's is; any other body its capsules'
//!    volume at a human's density.
//!
//! `null` for a model with no skin, no bone worth a part, or a body of a single part; every cost is
//! paid here, once: one pass over the skinned vertices, then a few over each part's vertices
//! (folding, sizing, its mean, its capsule's fit) and over the bones.
use super::*;
use crate::compiler::args::RagdollSettings;
use crate::compiler::source::node_transform::Mat4;

pub(crate) mod abi;
mod anatomy;
mod angles;
mod capsule;
mod frames;
mod joints;
mod mass;
mod names;
mod roles;
mod select;
mod skeleton;
mod skinned;
#[cfg(test)]
mod tests;
mod write;

/// The fewest parts a ragdoll holds: a single body is a rigid body, not a ragdoll.
const MIN_PARTS: usize = 2;

/// The ragdoll of the input scene `g` (its binary `bin`), fitted with `settings` to the skinned
/// meshes the job publishes, `placed` giving their published ranks (`mesh_map`) and each node's
/// world at rest (`world`); `null` when the job asks for none or the scene holds no body worth
/// one. `Err` only when the skin's data does not read.
pub(crate) fn ragdoll_table(
    source: (&Value, &[u8]),
    placed: (&BTreeMap<usize, usize>, &[Mat4]),
    settings: Option<&RagdollSettings>,
) -> Result<Value> {
    fitted_table(source, placed, settings, &[])
}

/// `ragdoll_table`'s ragdoll, the bones of the nodes `forced` made parts whatever their name or
/// their size, each holding a vertex — Unreal's editor adding a body to a bone (`MakeNewBody`) —:
/// the one fit a compile and a host's fit (`--fit-ragdoll`, `build/fitting.rs`) run.
pub(crate) fn fitted_table(
    source: (&Value, &[u8]),
    placed: (&BTreeMap<usize, usize>, &[Mat4]),
    settings: Option<&RagdollSettings>,
    forced: &[usize],
) -> Result<Value> {
    let Some(settings) = settings else {
        return Ok(Value::Null);
    };
    let mut bones = skinned::read(source, placed, settings.any_weight)?;
    let parts = select::select(&mut bones, settings, forced);
    if parts.len() < MIN_PARTS {
        return Ok(Value::Null);
    }
    let (parts, body) = roles::assign(&bones, parts, settings.body_for_all);
    Ok(write::table(&bones, &parts, &body, settings))
}
