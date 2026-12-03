//! The nodes each cell file places, and what the compile warns of them.

use super::*;

/// What the row of a moving object stands on in every HLOD actor of its chain, as its cell row
/// does (`Candidate::follow`): the core node it hangs under (`None`: the scene root), its pose
/// there, whether that node's own host mesh is its animation source (an animated object the core
/// keeps, `"source"`), and the item of the animation banks it plays. Its row moves as that node does
/// wherever its cell is not shown: what moves is drawn past its cell's range, as it stands now.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Follow {
    pub parent: Option<usize>,
    pub local: Mat4,
    pub source: bool,
    pub track: Option<usize>,
}

/// The published nodes each cell file places, by file rank — an animated object of the core its
/// cell draws among them —; each file's HLOD 0 cell — none for objects in no layer —, and the whole
/// chain of HLOD cells, those first (`hlod/cells.rs`): what the world's HLOD layers are built over
/// (`hlod/chain.rs`). `banked`, the instanced skinned objects the cells place, each with its
/// item and skin frame: their rows play their track; one marked `hlodInstance` stands above. With
/// them, the compile's warnings: each placed node whose mark won over a rule naming another
/// layer — its node, the mark's layer and the rule's (`Assigned`) —; each node marked that no HLOD
/// takes — it is not spatially loaded or in a batch with one that is not, hidden, held whole by no cell below a grid's top, or turned away by its
/// layer's size filter —; each node its settings make an instanced skinned object that stays a
/// plain skinned one, with why (`bank_warnings`: the bake's refusals, `Banks::refused`, then the
/// partition's); and each batch root whose `runtimeGrid` no grid bears (`unknown_grids`).
/// `follows`, each placed object in a layer that moves, itself or through a node above it, with
/// what its row stands on in the actors of its chain (`Follow`).
#[derive(Default)]
pub(crate) struct CellMembers {
    pub nodes: Vec<Vec<usize>>,
    pub hlod: Vec<Option<usize>>,
    pub tree: Vec<HlodNode>,
    pub banked: BTreeMap<usize, (usize, Option<usize>)>,
    pub follows: BTreeMap<usize, Follow>,
    pub overruled: Vec<(usize, usize, usize)>,
    pub unplaced: Vec<usize>,
    pub bank_warnings: Vec<(usize, String)>,
    pub unknown_grids: Vec<(usize, String)>,
}
