//! The ragdoll a job's source is fitted with (`--fit-ragdoll`), compiling nothing else: the scene
//! opened and picked as the compile opens and picks it (`scene.rs`) — its source converted by its
//! driver, its grooms taken out, its identical meshes shared, the nodes it publishes chosen —, then
//! the compile's own fit (`tables/ragdoll.rs`) with the job's `ragdoll` settings, the bones of the
//! nodes `forced` made parts too, as Unreal's editor adds a body to a bone (`MakeNewBody`). One fit,
//! the compile's: what a host asks of it at run time — the Physics Asset editor's re-generation of
//! its bodies and its new body on a bone — is the part the compile gives, never a second rule.
//! Proven against the compile's tables in `tests/scene/ragdoll/fit.rs`.
use super::progress::with_ratio;
use super::scene::{open, pick, Opened};
use crate::compiler::tables::ragdoll::fitted_table;
use crate::*;

/// The ragdoll the compile of `o` fits to its source's skin, the bones of the nodes `forced` made
/// parts too (`fitted_table`), its conversion told to `progress` as a compile tells it:
/// `{ "status": "ready", "ragdoll": … }`, `null` for none — no skin, no body worth one, or a job
/// asking none. `Err` as the compile's opening refuses the source or its skin does not read.
pub fn fit_ragdoll(
    o: &Options,
    forced: &[usize],
    progress: impl Fn(Value) + Sync,
) -> Result<Value> {
    // The cache held, and a converted source's folder kept, until the fit ends.
    let Opened {
        _lock,
        routed: _routed,
        o: moved,
        mut loaded,
        ..
    } = open(o, &with_ratio(progress, false))?;
    let o = &*moved;
    let bin = loaded.binary.bytes();
    // The grooms leave the scene before anything reads its accessors, as a compile takes them out.
    let strands = crate::hair_strands::take(&mut loaded.g, bin)?;
    let picked = pick(o, &mut loaded.g, bin, &strands)?;
    let settings = o.ragdoll()?.settings();
    let world = crate::compiler::source::node_transform::world_matrices(&loaded.g)?;
    let placed = (&picked.mesh_map, world.as_slice());
    let ragdoll = fitted_table((&loaded.g, bin), placed, settings, forced)?;
    Ok(json!({"status": "ready", "ragdoll": ragdoll}))
}
