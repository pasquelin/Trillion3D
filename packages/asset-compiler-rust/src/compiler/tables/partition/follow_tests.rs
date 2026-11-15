//! What the row of an object that moves stands on in every HLOD actor of its chain
//! (`Candidate::follow`): where its cell row hangs, as `Candidate::entry` writes it.
use super::candidates::{Candidate, Row};
use super::*;
use trillion3d_math::matrix::IDENTITY;

/// A candidate of node `node` drawn as `row`, that moves.
fn moving(node: usize, row: Row) -> Candidate {
    Candidate {
        node,
        mesh: 0,
        row,
        world: EMPTY_FLAT,
        local: EMPTY_FLAT,
        still: false,
        batch: node,
        grid: 0,
        draw_distance: None,
        far_field: false,
    }
}

// Behaviour: a posed object follows its core parent at its declared pose; an animated object the
// core keeps follows its own node, drawn from that node's host mesh; an instanced skinned one
// follows its skin's frame, playing its item; one kept for the nodes under it follows its own node.
#[test]
fn a_moving_object_s_row_hangs_where_its_cell_row_does() {
    // Node 0 the core keeps, at rank 0; node 1 under it, posed 2 m up, placed by its cell.
    let table = [
        json!({"mesh": 0}),
        json!({"mesh": 0, "translation": [0.0, 2.0, 0.0]}),
    ];
    let (parent, rank) = ([None, Some(0)], [Some(0), None]);
    let follow = |node, row| {
        (moving(node, row))
            .follow(&table, &parent, &rank)
            .expect("its row")
    };
    let posed = follow(1, Row::Posed);
    assert_eq!(
        (posed.parent, posed.source, posed.track),
        (Some(0), false, None)
    );
    assert_eq!(
        posed.local[13], 2.0,
        "its declared pose under its core parent"
    );
    let at = |parent, source, track| Follow {
        parent,
        local: IDENTITY,
        source,
        track,
    };
    assert_eq!(follow(0, Row::Source), at(Some(0), true, None));
    assert_eq!(follow(0, Row::Own), at(Some(0), false, None));
    let skinned = Row::Track {
        item: 4,
        frame: Some(0),
    };
    assert_eq!(follow(1, skinned), at(Some(0), false, Some(4)));
}
