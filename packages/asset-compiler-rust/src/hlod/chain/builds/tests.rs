//! The side a cell's actor's atlas is baked at, as its bytes allow, and the admission's estimate:
//! the estimate reads the side the actor is baked at, a small cell is sized as its layer asks, and
//! the cells whose atlas was lowered are gathered for the report.
use super::actors::{merged_bytes, merged_side, merged_sides, simplified_bytes};
use super::measures::gathered;
use super::*;
use crate::hlod::chain::tests::{built, merged_covers, world};
use crate::hlod::flatten::merge::{self, MAX_HLOD_ATLAS_BYTES};
use crate::hlod::flatten::{captured_sides, Sides};

/// The layer `top` reads as above an instanced HLOD 0, streamed on no grid.
fn top(layer: Value) -> crate::HlodLayer {
    let mut layer = layer;
    layer["name"] = json!("top");
    layer["spatiallyLoaded"] = json!(false);
    let chain = json!({
        "layers": [{"name": "hlod0", "builder": "instanced", "parent": "top"}, layer],
        "default": "hlod0"
    });
    let hlod = crate::Hlod::read(Some(&chain)).expect("the chain reads");
    hlod.layers
        .into_iter()
        .find(|l| l.name == "top")
        .expect("the layer")
}

/// A merged layer merging its materials into an atlas of the base colour alone, sized as `sizing`
/// adds.
fn merged(sizing: Value) -> crate::HlodLayer {
    let mut layer = json!({"builder": "merge", "mergeMaterials": true, "maps": {"normal": false}});
    (layer.as_object_mut().expect("an object")).extend(sizing.as_object().expect("one").clone());
    top(layer)
}

// Behaviour: a merged atlas named past what an atlas may hold is baked at the side that holds it,
// and the admission's estimate is that actor's bytes at that very side; an automatic one is
// estimated at 1024, the side its density reaches.
#[test]
fn the_estimate_reads_the_side_the_merged_actor_is_baked_at() {
    let covers = merged_covers();
    let instances = world(&covers, 1);
    let members: Vec<usize> = (0..instances.len()).collect();
    built(&instances, |builder| {
        let families = builder.o.texture_formats.len();
        let sides = |layer: &crate::HlodLayer| {
            let cut = (layer.lod_selection, layer.merging.lod_screen_size);
            let parts = merge::merged(&instances, &members, (cut, None));
            merged_sides(
                &parts,
                ((&instances[..], &members[..]), 1.0),
                (layer, families),
            )
        };
        let named = merged(json!({"textureSize": 8192}));
        let baked = sides(&named);
        assert_eq!((baked.asked, baked.side), (8192, 4096));
        assert_eq!(merged_side(&named, families), baked.side);
        let cut = (named.lod_selection, named.merging.lod_screen_size);
        let pieces = merge::cut_counts(&instances, &members, Some(cut));
        let flattened = merge::Flattened {
            side: baked.side,
            families,
            maps: named.merging.maps,
            behind: false,
        };
        let library = builder.library;
        let estimate = merged_bytes(&instances, (&named, families, library), &members);
        assert_eq!(estimate, merge::working_bytes(pieces, Some(flattened)));
        let dense = merged(json!({"textureSizing": "texelDensity", "texelsPerMetre": 1024}));
        assert_eq!(
            (sides(&dense).side, merged_side(&dense, families)),
            (1024, 1024)
        );
    });
}

// Behaviour: a small cell's atlas is sized exactly as its layer names it, nothing lowered: the
// sides the sizing gave before any cap.
#[test]
fn a_small_cell_is_sized_as_its_layer_asks() {
    let covers = merged_covers();
    let instances = world(&covers, 1);
    let members: Vec<usize> = (0..instances.len()).collect();
    built(&instances, |builder| {
        let layer = merged(json!({"textureSize": 256}));
        let cut = (layer.lod_selection, layer.merging.lod_screen_size);
        let parts = merge::merged(&instances, &members, (cut, None));
        let families = builder.o.texture_formats.len();
        let sides = merged_sides(
            &parts,
            ((&instances[..], &members[..]), 1.0),
            (&layer, families),
        );
        let asked = merge::AtlasSides {
            asked: 256,
            side: 256,
            sides: Sides::uniform(256),
        };
        assert_eq!((sides, sides.lowered()), (asked, None));
    });
}

// Behaviour: an approximated atlas named past the cap loses its supersampling first, then its
// side; a simplified one its side; each estimate is the one of the side it is lowered to.
#[test]
fn approximated_and_simplified_atlases_are_estimated_at_their_lowered_sides() {
    let shell = |side: usize, multisampling: usize| {
        let capture = json!({"multiSampling": multisampling});
        top(json!({"builder": "approximate", "textureSize": side, "approximation": capture}))
    };
    // The fixtures' one block family.
    assert_eq!(
        captured_sides(&shell(1024, 2), 1024, 1),
        (1024, [2048, 2048])
    );
    let (side, [wanted, captured]) = captured_sides(&shell(8192, 2), 8192, 1);
    assert_eq!((wanted, captured, side), (16384, 4096, 4096));
    let estimate = |layer| {
        crate::hlod::flatten::working_bytes((1000, 10.0), ([0.0; 3], [1.0; 3]), (&layer, 1))
    };
    assert_eq!(estimate(shell(8192, 2)), estimate(shell(4096, 0)));
    let simplified = |side: usize| top(json!({"builder": "simplify", "textureSize": side}));
    let covers = merged_covers();
    let instances = world(&covers, 1);
    let members: Vec<usize> = (0..instances.len()).collect();
    let bytes = |side| simplified_bytes(&instances, (&simplified(side), 1), &members);
    let lowered = merge::bounded(8192, |side| {
        crate::hlod::flatten::simplified_atlas_bytes(side, 1)
    });
    assert!(lowered < 8192);
    assert!(crate::hlod::flatten::simplified_atlas_bytes(lowered, 1) <= MAX_HLOD_ATLAS_BYTES);
    assert_eq!(bytes(8192), bytes(lowered));
}

// Behaviour: each job whose atlas its bytes lowered is gathered with its level, its cell and both
// sides, in the jobs' order; a job lowered nothing is not.
#[test]
fn the_cells_whose_atlas_was_lowered_are_gathered() {
    let job = |lowered| Job {
        made: Ok(Vec::new()),
        spent: Spent {
            lowered,
            ..Spent::default()
        },
    };
    let made = vec![job(None), job(Some([8192, 4096])), job(Some([2048, 1024]))];
    let (_, _, measures) = gathered(made, 2, &|job| (job + 5, job % 2));
    assert_eq!(
        measures.lowered,
        [(1, 6, [8192, 4096]), (0, 7, [2048, 1024])]
    );
}
