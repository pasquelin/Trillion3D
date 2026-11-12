//! THE RAGDOLL OF A SKINNED MODEL, fitted at compile time to its skin: Unreal's "Create Physics
//! Asset" (`FPhysicsAssetUtils::CreateFromSkeletalMesh`, `PhysicsAssetUtils.cpp`) run by the
//! compiler, written into the scene tables as `ragdoll` and read by the runtime as
//! `model.skeleton.ragdoll` (`RagdollAsset`, `sdk-core/src/physics/ragdoll/ragdollAsset.ts`).
//!
//! Each step's law is stated in its modules, every number of it a setting of the job's `ragdoll`
//! (`args/ragdoll.rs`, `ragdollAbi.ts`):
//!
//! 1. The skin at rest: `skinned.rs`, `skeleton.rs`, `frames.rs`.
//! 2. The bones that make a part: `select.rs`, `names.rs`.
//! 3. Roles and sides: `roles.rs`, `topology.rs`, `animal.rs`, `tree.rs`.
//! 4. Capsules: `capsule.rs`, `write.rs`.
//! 5. Joints: `joints.rs`, `anatomy.rs`, `hinges.rs`, `angles.rs`.
//! 6. Masses: `mass.rs`.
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
mod hinges;
mod joints;
mod mass;
mod names;
mod roles;
mod select;
mod skeleton;
mod skinned;
#[cfg(test)]
mod tests;
mod tree;
mod twins;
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
    let (parts, body) = roles::assign(&bones, parts, settings);
    Ok(write::table(&bones, &parts, &body, settings))
}
