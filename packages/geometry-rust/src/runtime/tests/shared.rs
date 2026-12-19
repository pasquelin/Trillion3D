//! A cut whose groups several threads reduce (`SharedCut`) is the cut one thread makes, to the bit.
use super::*;
use crate::testing::{cylinder, sphere};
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

/// The cut of `positions` and `indices` carrying `attributes`, by `cut` on one thread.
fn alone(positions: &[f32], indices: &[u32], attributes: &[Attribute]) -> Cut {
    let deformation = Deformation::default();
    let drawn = Drawn {
        indices,
        positions,
        attributes,
        deformation: &deformation,
        ordered: false,
        levels: true,
    };
    cut(&drawn).expect("cut")
}

/// The same cut shared by `threads` climbers, the groups of each level dealt round, each reduced
/// by one climber and every climber taking every level whole; the last one finishes.
fn shared(positions: &[f32], indices: &[u32], attributes: &[Attribute], threads: usize) -> Cut {
    let begin = || SharedCut::begin(indices, positions.to_vec(), attributes.to_vec());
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
    assert!(levels > 1, "{levels} levels");
    climbers.pop().expect("one").finish().expect("finish")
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
    let mut cut = SharedCut::begin(&indices, positions, Vec::new()).expect("begin");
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
