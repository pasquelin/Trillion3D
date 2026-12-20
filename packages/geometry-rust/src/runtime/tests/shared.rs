//! A cut whose groups several threads reduce (`SharedCut`) is the cut one thread makes, to the bit:
//! a level's groups with its levels, its spatial parts in one level.
use super::*;
use crate::testing::{cylinder, grid, sphere};
use trillion3d_page_codec::FLAG_NORMAL;

/// Everything a cut says, as text that writes every float to its last bit.
fn said(cut: &Cut) -> String {
    let pages: Vec<_> = (cut.pages.iter())
        .map(|p| (&p.cluster, &p.page.bytes, &p.page.header, p.start))
        .collect();
    format!(
        "{pages:?} {:?} {:?} {:?}",
        cut.groups, cut.culling, cut.cover
    )
}

/// The cut of `positions` and `indices` carrying `attributes`, by `cut` on one thread, with its
/// levels.
fn alone(positions: &[f32], indices: &[u32], attributes: &[Attribute]) -> Cut {
    alone_as(positions, indices, attributes, true)
}

/// `alone`, with its `levels` or in one level.
fn alone_as(positions: &[f32], indices: &[u32], attributes: &[Attribute], levels: bool) -> Cut {
    let deformation = Deformation::default();
    let drawn = Drawn {
        indices,
        positions,
        attributes,
        deformation: &deformation,
        ordered: false,
        levels,
    };
    cut(&drawn).expect("cut")
}

/// The same cut shared by `threads` climbers, the groups of each level dealt round, each reduced
/// by one climber and every climber taking every level whole; the last one finishes.
fn shared(positions: &[f32], indices: &[u32], attributes: &[Attribute], threads: usize) -> Cut {
    let (cut, levels) = shared_as(positions, indices, attributes, threads, true);
    assert!(levels > 1, "{levels} levels");
    cut
}

/// `shared`, with its levels or in one level (`with_levels`): the cut and the levels climbed.
fn shared_as(
    positions: &[f32],
    indices: &[u32],
    attributes: &[Attribute],
    threads: usize,
    with_levels: bool,
) -> (Cut, usize) {
    let begin = || {
        SharedCut::begin(
            indices,
            positions.to_vec(),
            attributes.to_vec(),
            with_levels,
        )
    };
    let mut climbers: Vec<SharedCut> = (0..threads).map(|_| begin().expect("begin")).collect();
    let mut levels = 0;
    loop {
        let counts: Vec<usize> = climbers
            .iter_mut()
            .map(|c| c.plan().expect("plan"))
            .collect();
        assert!(counts.windows(2).all(|w| w[0] == w[1]), "{counts:?}");
        if counts[0] == 0 {
            break;
        }
        levels += 1;
        let written: Vec<u8> = (0..counts[0])
            .flat_map(|g| climbers[g % threads].reduce(&[g]).expect("reduce"))
            .collect();
        for climber in &mut climbers {
            climber.take(&written).expect("take");
        }
    }
    let cut = climbers.pop().expect("one").finish().expect("finish");
    (cut, levels)
}

#[test]
fn a_cut_shared_by_threads_is_the_cut_of_one_to_the_bit() {
    let (positions, indices) = sphere(48, 3.0);
    let normals: Vec<f32> = (positions.as_chunks::<3>().0.iter())
        .flat_map(|p| {
            let l = (p[0] * p[0] + p[1] * p[1] + p[2] * p[2]).sqrt().max(1e-6);
            [p[0] / l, p[1] / l, p[2] / l]
        })
        .collect();
    let attributes = [Attribute {
        flag: FLAG_NORMAL,
        width: 3,
        values: normals,
    }];
    let one = said(&alone(&positions, &indices, &attributes));
    for threads in [1, 3] {
        assert_eq!(
            said(&shared(&positions, &indices, &attributes, threads)),
            one
        );
    }
    let (positions, indices) = cylinder(40);
    let one = said(&alone(&positions, &indices, &[]));
    assert_eq!(said(&shared(&positions, &indices, &[], 2)), one);
}

#[test]
fn a_level_is_taken_whole_and_finished_once_climbed() {
    let (positions, indices) = cylinder(64);
    let mut cut = SharedCut::begin(&indices, positions, Vec::new(), true).expect("begin");
    let groups = cut.plan().expect("plan");
    assert!(groups > 1);
    let first = cut.reduce(&[0]).expect("reduce");
    assert!(
        cut.take(&first).is_err(),
        "a level taken from one group of {groups}"
    );
    assert!(
        cut.take(&first[..first.len() - 1]).is_err(),
        "a reduction cut short"
    );
    assert!(cut.finish().is_err(), "a cut finished before it climbed");
}

/// Every triangle of `indices`, its corners turned to start at the least, in order: the same set
/// whatever the order of the triangles or the corner each starts at.
fn triangle_set(indices: &[u32]) -> Vec<[u32; 3]> {
    let mut set: Vec<[u32; 3]> = (indices.as_chunks::<3>().0.iter())
        .map(|&[a, b, c]| match a.min(b).min(c) {
            m if m == a => [a, b, c],
            m if m == b => [b, c, a],
            _ => [c, a, b],
        })
        .collect();
    set.sort_unstable();
    set
}

#[test]
fn a_large_cut_in_one_level_is_spread_over_threads_and_keeps_its_triangles() {
    // Over `SPREAD_TRIANGLES` (32 768): two spatial parts, each clustered alone.
    let (positions, indices) = grid(130);
    let one = alone_as(&positions, &indices, &[], false);
    let (cut, levels) = shared_as(&positions, &indices, &[], 2, false);
    assert_eq!(levels, 1, "one level, its parts the groups");
    assert_eq!(said(&cut), said(&one), "the cut of one thread, to the bit");
    let mut planned =
        SharedCut::begin(&indices, positions.clone(), Vec::new(), false).expect("begin");
    assert_eq!(planned.plan().expect("plan"), 2, "two parts, one a thread");
    let drawn: Vec<u32> = (one.pages.iter())
        .flat_map(|page| page.cluster.indices.iter().copied())
        .collect();
    assert_eq!(
        triangle_set(&drawn),
        triangle_set(&indices),
        "every triangle, once"
    );
    for page in &one.pages {
        assert!(page.cluster.indices.len() <= 3 * DAG_CLUSTER_TRIANGLES);
        assert!(page.cluster.is_root());
    }
}

#[test]
fn a_part_of_a_level_cut_short_or_past_its_parts_is_refused() {
    let (positions, indices) = grid(130);
    let mut cut = SharedCut::begin(&indices, positions, Vec::new(), false).expect("begin");
    assert!(cut.reduce(&[0]).is_err(), "reduced before it is planned");
    let parts = cut.plan().expect("plan");
    let written: Vec<u8> = (0..parts)
        .flat_map(|g| cut.reduce(&[g]).expect("reduce"))
        .collect();
    assert!(
        cut.take(&written[..written.len() - 4]).is_err(),
        "a part cut short"
    );
    let mut more = written.clone();
    more.extend_from_slice(&[0; 8]);
    assert!(cut.take(&more).is_err(), "a part past the level's");
    cut.take(&written).expect("take");
    assert_eq!(cut.plan().expect("plan"), 0, "one level");
    assert!(cut.finish().is_ok());
}
