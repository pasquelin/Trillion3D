//! Which parts are twins: a part of a side and the part of its role on the other side that its
//! bone's name reads alike once the side's word is taken out — the pairs the body's facing reads.
use super::names::{unsided, Role};
use super::select::Part;
use super::skinned::Bone;
use std::collections::HashMap;

/// Whether each part has a twin: a part of its role on the other side whose bone's name reads the
/// same once the side's word is taken out (`names::unsided`: `calf_l`, `calf_r`), the k-th of a
/// side read so beside the k-th of the other. A part one side keeps alone — a paw kept by the prop
/// it holds where its twin merged, a prop, the arm of a one-armed body — has none and shifts no
/// other part's twin, wherever it lies among the parts.
pub(super) fn twins(bones: &[Bone], parts: &[Part], roles: &[Role]) -> Vec<bool> {
    let names: Vec<String> = (parts.iter())
        .map(|part| unsided(&bones[part.bone].name))
        .collect();
    let key = |at: usize| (parts[at].side, roles[at], names[at].as_str());
    // Each part's rank among its side's parts read alike, and how many each side holds of each.
    let mut held: HashMap<(i8, Role, &str), usize> = HashMap::new();
    let ranks: Vec<usize> = (0..parts.len())
        .map(|at| {
            let count = held.entry(key(at)).or_default();
            *count += 1;
            *count - 1
        })
        .collect();
    (0..parts.len())
        .map(|at| {
            let (side, role, name) = key(at);
            side != 0 && ranks[at] < held.get(&(-side, role, name)).copied().unwrap_or(0)
        })
        .collect()
}
