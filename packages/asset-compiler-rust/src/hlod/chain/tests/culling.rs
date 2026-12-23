//! Each HLOD cell's culling hierarchy in its records: the nodes after the groups, over the ranks its
//! clusters take in its order (`../merge.rs`, `in_culling_order`).
use super::decoded::decoded;
use super::{cooked, covers, merge, refusals, world};
use trillion3d_page_codec::culling::CullingPart;

/// What the refusals read of each cluster of `parts`.
pub(super) fn bounded(parts: &[CullingPart]) -> Vec<refusals::Bounded> {
    (parts.iter())
        .map(|part| refusals::Bounded {
            min: part.min,
            max: part.max,
            sphere: part.sphere,
            min_error: part.min_error,
            parent_error: part.parent_error,
        })
        .collect()
}

/// Each cell's culling nodes, after its groups, name its clusters by their ranks in it: every cluster
/// lies in exactly one leaf, and every node's box holds the boxes of the clusters below it.
#[test]
fn each_cell_carries_a_culling_hierarchy_over_its_ranks() {
    let covers = covers();
    let instances = world(&covers, 2);
    let cooked = cooked(&instances, 4).expect("cooked");
    let table = decoded(&cooked);
    let clusters = table["clusters"].as_array().expect("clusters");
    let mut owned = vec![0usize; clusters.len()];
    let cells = table["culling"].as_array().expect("culling");
    assert!(cells.len() > 1, "a hierarchy a cell");
    for cell in cells {
        let base = cell["cluster"].as_u64().expect("its first cluster") as usize;
        let nodes = cell["nodes"].as_array().expect("nodes");
        for node in nodes {
            let v: Vec<f64> = (node.as_array().expect("a node").iter())
                .map(|v| v.as_f64().expect("finite"))
                .collect();
            assert!(v[12] + v[13] <= nodes.len() as f64);
            let (first, pages) = (base + v[14] as usize, v[15] as usize);
            for rank in first..first + pages {
                owned[rank] += 1;
                let (min, max) = (&clusters[rank]["min"], &clusters[rank]["max"]);
                for a in 0..3 {
                    assert!(min[a].as_f64().unwrap() >= v[a]);
                    assert!(max[a].as_f64().unwrap() <= v[3 + a]);
                }
            }
        }
    }
    assert!(owned.iter().all(|&n| n == 1), "every cluster in one leaf");
}

/// The nodes of a cell of `clusters` clusters in a row, cluster `n` of actor `actor(n)`, once the
/// cook accepts them.
fn nodes_of(clusters: usize, actor: impl Fn(usize) -> usize) -> usize {
    let parts: Vec<CullingPart> = (0..clusters)
        .map(|first| CullingPart {
            min: [first as f64, 0.0, 0.0],
            max: [first as f64 + 1.0, 1.0, 1.0],
            level: 0,
            sphere: [first as f64 + 0.5, 0.5, 0.5, 1.0],
            min_error: 0.0,
            parent_error: f64::INFINITY,
            first,
            count: 1,
        })
        .collect();
    let nodes = merge::actor_subtrees(&parts, &|part| actor(part.first));
    refusals::check_nodes(0, &nodes, &bounded(&parts)).expect("a cell as the cook builds it");
    nodes.len()
}

/// Behaviour: a cell whose actors take turns, one cluster each — a node over every cluster beside
/// the tree above them —, is written, whatever its size; two such clusters reach the bound.
#[test]
fn a_cell_of_actors_in_turn_is_no_fault() {
    for clusters in 1..=130 {
        nodes_of(clusters, |n| n % 2);
        nodes_of(clusters, |n| n / 2);
        nodes_of(clusters, |_| 0);
    }
    assert_eq!(nodes_of(100, |n| n % 2), 233);
    assert_eq!(nodes_of(2, |n| n), 3 * 2 - 1);
}
