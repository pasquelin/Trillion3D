//! A merged cell whose layer names an atlas past what an atlas may hold: baked at the side that
//! holds it, told in the world's report with its cell and both sides, the job going on; the cells
//! below baked as their layers ask.
use super::*;
use crate::hlod::flatten::bake::Maps;
use crate::hlod::flatten::merge::{atlas_bytes, MAX_HLOD_ATLAS_BYTES};

/// A chain of three merged levels over HLOD 0, each merging its materials into an atlas of the
/// base colour alone, `sides` texels a side, level by level.
fn merged_chain(sides: [usize; 3]) -> crate::Hlod {
    let merged = |level: usize| {
        let mut layer = json!({"name": format!("hlod{level}"), "builder": "merge",
            "mergeMaterials": true, "textureSize": sides[level - 1], "maps": {"normal": false}});
        match level {
            3 => layer["spatiallyLoaded"] = json!(false),
            _ => layer["parent"] = json!(format!("hlod{}", level + 1)),
        }
        layer
    };
    let chain = json!({
        "layers": [{"name": "hlod0", "builder": "instanced", "parent": "hlod1"},
            merged(1), merged(2), merged(3)],
        "default": "hlod0"
    });
    crate::Hlod::read(Some(&chain)).expect("the chain reads")
}

/// The report and each cell's atlas side of the world of one tile under `merged_chain(sides)`.
fn cooked_sides(sides: [usize; 3]) -> (Value, [u32; 3]) {
    let covers = merged_covers();
    let instances = world(&covers, 1);
    let chain = tree(1);
    let objects = ChainObjects::of(&instances, chain.len(), &[]);
    let (cooked, actors) = built_with(&instances, merged_chain(sides), |builder| {
        cook(&instances, (&chain, &objects), (builder, &[]))
    })
    .expect("the world cooks");
    let side = |cell: usize| {
        let actor = actors.iter().find(|a| a.cell == cell).expect("its actor");
        actor.images()[0].previews[0].width
    };
    (cooked.report, [0, 1, 2].map(side))
}

// Behaviour: the top's atlas named at 8192 would hold more than an atlas may, at 4096 it holds
// less: it is baked at 4096, its cell and both sides told under the catalogued code, no cell
// failing; the levels below, named small, are baked as named and told nothing.
#[test]
fn a_merged_atlas_past_the_cap_is_baked_lower_and_told() {
    let base = Maps {
        normal: false,
        ..Maps::default()
    };
    // The fixtures' one block family.
    assert!(atlas_bytes(8192, (1, base)) > MAX_HLOD_ATLAS_BYTES);
    assert!(atlas_bytes(4096, (1, base)) <= MAX_HLOD_ATLAS_BYTES);
    let (report, sides) = cooked_sides([16, 32, 8192]);
    assert_eq!(report["actorFailures"], json!([]));
    let told = json!([{"code": "hlod-atlas-lowered", "layer": 3, "cell": 2, "asked": 8192,
        "baked": 4096}]);
    assert_eq!(report["atlasLowered"], told);
    assert_eq!(sides, [16, 32, 4096]);
}
