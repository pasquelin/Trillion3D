//! What a level's reductions leave (`levels.rs`): the groups kept, the clusters they made, and the
//! next level laid from those and the clusters a stalled group passed up as they are.
use super::super::grown::Placed;
use super::*;

/// A cluster a level's reductions made, before it is laid: its identity, its triangles, its
/// external edges, its group and the group's earliest source triangle.
pub(super) struct Made {
    identity: u64,
    indices: Vec<u32>,
    outer: Vec<u8>,
    group: usize,
    source_rank: u32,
}

/// Keeps the `reductions` of the level `level`'s `groups`, slots of the clusters `current` names
/// among `dag`: a stalled one recorded among `stalls`, its children passed up; any other its
/// vertices placed (`place`, `Grown::place`), its children told their parent, its group laid among
/// `kept` and its clusters made. The level's tally, the clusters made and the slots passed up.
pub(super) fn keep(
    (level, groups, reductions): (usize, &[Vec<usize>], Vec<GroupReduction>),
    (dag, current): (&mut [DagCluster], &[usize]),
    (kept, stalls): (&mut Vec<DagGroup>, &mut Vec<DagStall>),
    mut place: impl FnMut(Placed, &mut [Vec<u32>]),
) -> (GroupTally, Vec<Made>, Vec<usize>) {
    let mut tally = GroupTally::default();
    let mut made: Vec<Made> = Vec::new();
    let mut passed: Vec<usize> = Vec::new();
    for (group, reduction) in groups.iter().zip(reductions) {
        let GroupReduction {
            error,
            sphere,
            mut clusters,
            outer,
            identities,
            source_rank,
            placed,
            stall,
        } = reduction;
        if let Some(outcome) = stall {
            tally.record(outcome.cause);
            stalls.push(DagStall { level, outcome });
            passed.extend(group);
            continue;
        }
        tally.reduced += 1;
        place(placed, &mut clusters[..]);
        let group_index = kept.len();
        let mut children = Vec::with_capacity(group.len());
        for &slot in group {
            let id = current[slot];
            dag[id].parent_error = error;
            dag[id].parent_sphere = sphere;
            dag[id].group = Some(group_index);
            children.push(id);
        }
        let outputs = (identities.into_iter().zip(clusters)).zip(outer);
        made.extend(outputs.map(|((identity, indices), outer)| Made {
            identity,
            indices,
            outer,
            group: group_index,
            source_rank,
        }));
        kept.push(DagGroup {
            level,
            error,
            sphere,
            children,
            outputs: Vec::new(),
        });
    }
    (tally, made, passed)
}

/// The next level's clusters, each with its external edges: those the level `level` made, `made`
/// — laid into `dag` after its clusters, their identities among `identities`, each among its
/// group's outputs (`kept`) —, and those it `passed` up as they are, slots of `current` that keep
/// their `outer` edges; in the order of their identities when the level holds several groups, as
/// made when it is one (`one_group`).
pub(super) fn lay(
    (mut made, passed, one_group): (Vec<Made>, Vec<usize>, bool),
    (current, outer, level): (&[usize], &mut [Vec<u8>], usize),
    (dag, identities, kept): (&mut Vec<DagCluster>, &mut Vec<u64>, &mut [DagGroup]),
) -> (Vec<usize>, Vec<Vec<u8>>) {
    if !one_group {
        made.sort_by_key(|made| made.identity);
    }
    let mut next: Vec<(usize, Vec<u8>)> = (passed.into_iter())
        .map(|slot| (current[slot], std::mem::take(&mut outer[slot])))
        .collect();
    for cluster in made {
        let group = &mut kept[cluster.group];
        group.outputs.push(dag.len());
        next.push((dag.len(), cluster.outer));
        identities.push(cluster.identity);
        dag.push(DagCluster {
            indices: cluster.indices,
            level,
            lod_error: group.error,
            parent_error: f64::INFINITY,
            sphere: group.sphere,
            whole_box: None,
            parent_sphere: group.sphere,
            source_rank: cluster.source_rank,
            group: None,
            source: Some(cluster.group),
        });
    }
    // Passed up among those made in the order of their identities, as a level of several groups
    // lays its clusters; a level of one group passes none up.
    if !one_group {
        next.sort_by_key(|&(id, _)| identities[id]);
    }
    next.into_iter().unzip()
}
