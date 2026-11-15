use super::*;
use crate::dag::border::Border;
use trillion3d_page_codec::edges::position_key;
use trillion3d_page_codec::hash::WordSet;

/// The border of the group of `slots` among `clusters`, whose external edges `outer` counts.
fn border_of(
    (positions, weld): (&[f32], &[u32]),
    (clusters, outer): (&[Vec<u32>], &[Vec<u8>]),
    slots: &[usize],
) -> Border {
    let corners: Vec<u32> = (slots.iter())
        .flat_map(|&s| clusters[s].iter().copied())
        .collect();
    let edges: Vec<&[u8]> = slots.iter().map(|&s| &outer[s][..]).collect();
    Border::of(positions, (weld, &WordSet::default()), &corners, &edges)
}

// Behaviour: the border a cut made of the mesh (`cut_border`) is a group's own: a lone group whose
// children share no edge locks every position of the sheet's rim on its box and no other, and
// holds the clusters that rim fills (`cut_clusters`) — a stalled group's report counts them locked
// (`diagnosis.rs`). Mutant: `Border::of` leaving the cut out locks none, and this fails.
#[test]
fn a_lone_group_locks_the_border_a_cut_made() {
    let (positions, indices) = grid(16);
    let cut = cut_border(&positions, &indices, (&[], None));
    assert_eq!(cut.len(), 4 * 16, "the sheet's rim");
    let weld = weld_positions(&positions, &indices);
    let outer = vec![0u8; indices.len()];
    let border = Border::of(&positions, (&weld, &cut), &indices, &[&outer[..]]);
    for &v in &indices {
        let on = cut.contains(&position_key(&positions, v));
        assert_eq!(border.locks(weld[v as usize]), on, "vertex {v}");
    }
    let held = cut.len().div_ceil(DAG_CLUSTER_TRIANGLES - 2);
    assert_eq!(border.holding, held);
}

#[test]
fn group_simplification_locks_shared_vertices_and_frees_the_open_boundary() {
    let Grouped {
        positions,
        indices,
        clusters,
        outer,
        groups,
    } = grouped(64);
    let lists: Vec<&[u32]> = clusters.iter().map(|c| c.as_slice()).collect();
    assert!(
        groups.len() > 1,
        "the test needs at least two groups for a shared seam"
    );
    let weld = weld_positions(&positions, &indices);
    let border = |slots: &[usize]| border_of((&positions, &weld), (&clusters, &outer), slots);
    let first = border(&groups[0][..]);
    assert!(
        (groups[0].iter()).any(|&s| lists[s].iter().any(|&v| first.locks(weld[v as usize]))),
        "neighbouring groups must share vertices"
    );
    // The sheet's own open boundary must stay free: a corner vertex used by one group only.
    let corner = indices[0];
    let mut corner_groups = groups
        .iter()
        .filter(|group| group.iter().any(|&slot| lists[slot].contains(&corner)));
    if let (Some(owner), None) = (corner_groups.next(), corner_groups.next()) {
        assert!(
            !border(&owner[..]).locks(weld[corner as usize]),
            "a vertex owned by a single group must stay free"
        );
    }

    let children: Vec<DagCluster> = clusters
        .iter()
        .enumerate()
        .map(|(i, indices)| {
            DagCluster::leaf(
                indices.clone(),
                0.0,
                bounds::points_ball(&positions, indices),
                i as u32,
            )
        })
        .collect();
    let group: Vec<&DagCluster> = groups[0].iter().map(|&slot| &children[slot]).collect();
    let edges: Vec<&[u8]> = groups[0].iter().map(|&slot| &outer[slot][..]).collect();
    let merged: Vec<u32> = group
        .iter()
        .flat_map(|c| c.indices.iter().copied())
        .collect();
    let attributes = DagAttributes::default();
    let welds = crate::dag::welds::Welds::of(&positions, attributes, &indices, WordSet::default());
    let input = welds.input(&positions, &[], &[], Default::default());
    let reduction = reduce_group(&input, &group, &edges, 0).expect("reduce");
    assert!(reduction.stall.is_none(), "group must simplify");
    assert!(reduction.error > 0.0);
    let produced: usize = reduction.clusters.iter().map(|c| c.len() / 3).sum();
    assert!(produced < merged.len() / 3);
    for cluster in &reduction.clusters {
        assert!(cluster.len() / 3 <= DAG_CLUSTER_TRIANGLES);
    }
}

#[test]
fn an_isolated_sheet_simplifies_its_whole_boundary() {
    // One group covering everything: nothing is shared, so nothing is locked and the outline moves.
    let (positions, indices) = grid(16);
    let Cut { clusters, outer } =
        cluster_triangles(&positions, &indices, DAG_CLUSTER_TRIANGLES, &[]).expect("clusters");
    let slots: Vec<usize> = (0..clusters.len()).collect();
    let weld = weld_positions(&positions, &indices);
    let border = border_of((&positions, &weld), (&clusters, &outer), &slots);
    assert!(
        indices.iter().all(|&v| !border.locks(weld[v as usize])),
        "a single group locks nothing"
    );
    let children: Vec<DagCluster> = clusters
        .iter()
        .map(|indices| {
            let sphere = bounds::points_ball(&positions, indices);
            DagCluster::leaf(indices.clone(), 0.0, sphere, 0)
        })
        .collect();
    let group: Vec<&DagCluster> = children.iter().collect();
    let edges: Vec<&[u8]> = outer.iter().map(|o| &o[..]).collect();
    let attributes = DagAttributes::default();
    let welds = crate::dag::welds::Welds::of(&positions, attributes, &indices, WordSet::default());
    let input = welds.input(&positions, &[], &[], Default::default());
    let reduction = reduce_group(&input, &group, &edges, 0).expect("reduce");
    assert!(reduction.stall.is_none(), "an unlocked sheet must simplify");
    let produced: usize = reduction.clusters.iter().map(|c| c.len() / 3).sum();
    assert!(
        produced <= indices.len() / 6,
        "an unlocked sheet must reach the 50% target, got {produced}"
    );
}
