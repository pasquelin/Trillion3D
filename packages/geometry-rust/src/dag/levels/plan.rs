//! The plan of a level (`levels.rs`): its clusters' boxes grown into the box every level has
//! reached, then joined by their external edges and grouped; and its groups' reductions.
use super::*;
use trillion3d_math::geometry::aabb::extend_aabb_f32;

/// The groups of the level a climb stands at, planned (`Climber::plan`): each one's slots among
/// the level's clusters, and the level's vertex count, which the vertices its reductions place
/// follow; and the triangles the level thins a lone root to (`thin.rs`), none for any other level.
pub(super) struct Planned {
    pub(super) groups: Vec<Vec<usize>>,
    pub(super) base: u32,
    pub(super) one_group: bool,
    pub(super) thin_to: Option<usize>,
}

/// A level's groups, planned over the clusters `current` names among `dag` and their external
/// edges `outer` — which a level of several groups rewrites as it joins them
/// (`cluster_adjacency`) —, the level's `welds` and the vertices `grown` so far over the
/// `source`'s, each cluster's box grown into those every level has `reached`. None for a level of
/// one group whose border a cut made fills as many clusters as it holds: it ends the DAG, its
/// clusters the roots — a coarser one would merge positions of that border, each mesh cut apart
/// its own way, a crack between them (`border::cut_clusters`).
pub(super) fn plan_level(
    (dag, current): (&[DagCluster], &[usize]),
    (outer, welds): (&mut [Vec<u8>], &welds::Welds),
    (grown, source): (&Option<Grown>, (&[f32], DagAttributes)),
    reached: &mut ([f32; 3], [f32; 3]),
) -> Option<Planned> {
    let lists: Vec<&[u32]> = current
        .iter()
        .map(|&id| dag[id].indices.as_slice())
        .collect();
    // The level reads the vertices placed so far; placing its own waits for every reduction.
    let (positions, _) = Grown::level(grown, source.0, source.1);
    let boxes = reach(positions, &lists, reached);
    let one_group = current.len() <= DAG_GROUP_MAX;
    let corners = lists.iter().flat_map(|list| list.iter().copied());
    if one_group && cut_clusters(welds.cut(), positions, corners, |_| ()) >= current.len() {
        return None;
    }
    let adjacency_by_slot = match one_group {
        true => Vec::new(),
        false => {
            let _t = Timer::new(Phase::Adjacency);
            cluster_adjacency(&lists, outer, welds.weld())
        }
    };
    let sources: Vec<Option<usize>> = current.iter().map(|&id| dag[id].source).collect();
    let groups = {
        let _t = Timer::new(Phase::Grouping);
        group_clusters(&boxes, *reached, &sources, &adjacency_by_slot)
    };
    Some(Planned {
        groups,
        base: (positions.len() / 3) as u32,
        one_group,
        thin_to: None,
    })
}

/// The box of each cluster of `lists` over `positions`, each grown into the box every level's
/// clusters have `reached`.
fn reach(
    positions: &[f32],
    lists: &[&[u32]],
    reached: &mut ([f32; 3], [f32; 3]),
) -> Vec<([f32; 3], [f32; 3])> {
    let boxes: Vec<([f32; 3], [f32; 3])> = (lists.par_iter())
        .map(|list| cluster_box(positions, list))
        .collect();
    for &(low, high) in &boxes {
        extend_aabb_f32(&mut reached.0, &mut reached.1, low);
        extend_aabb_f32(&mut reached.0, &mut reached.1, high);
    }
    boxes
}

/// The reductions of `groups` of a level on the pool, each over `input`: per group, the slots of
/// its clusters among those `current` names in `dag`, with their `identities` and their external
/// edges `outer`.
pub(super) fn reduce_groups(
    input: &GroupReductionInput,
    (dag, identities, current): (&[DagCluster], &[u64], &[usize]),
    (groups, outer): (&[&[usize]], &[Vec<u8>]),
    checkpoint: &(dyn Fn() -> Result<()> + Sync),
) -> Result<Vec<GroupReduction>> {
    groups
        .par_iter()
        .map(|group| -> Result<GroupReduction> {
            checkpoint()?;
            let children: Vec<&DagCluster> =
                group.iter().map(|&slot| &dag[current[slot]]).collect();
            let edges: Vec<&[u8]> = group.iter().map(|&slot| &outer[slot][..]).collect();
            let identity = identity::of_group(group.iter().map(|&slot| identities[current[slot]]));
            reduce_group(input, &children, &edges, identity)
        })
        .collect()
}
