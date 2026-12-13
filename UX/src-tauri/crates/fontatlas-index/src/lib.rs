//! fontatlas-index: hồ sơ trục chuẩn hoá theo thư viện tham chiếu, Similar, Pairing.
mod embed_index;
mod explain;
mod index;
mod pair_axes;
mod pairing;
mod profile;
mod reference;
mod shape_reference;
mod similar;
mod superfamily;

pub use pair_axes::{AxisGroup, AxisLabel, PairAxis, Relation, Thresholds, label_axes, same_size};
pub use profile::{AxisId, FaceKey, FaceProfile, Q, Reading, Role};
pub use reference::{AxisQuantiles, IndexError, MIN_SAMPLES, ReferenceTable};
pub use shape_reference::{ShapeQuantiles, ShapeReference};

pub const SCORER_VERSION: &str = "pair-0.1.0";
pub use embed_index::{ExactEmbeddings, RERANK_CANDIDATES};
pub use explain::{
    Lang, all_templates, axis_name, explain_pair, explain_similar, fmt_num, pair_axis_name,
    summarize_face,
};
pub use index::Index;
pub use pairing::{
    Block, BodyWarning, ClashKind, FamilyFacts, Gate, PairAssessment, PairContext, RankKey, Side,
    assess, global_distance, rank_key,
};
pub use similar::{
    EMBED_WEIGHT, ExtraKind, FamilyGroup, Group, GroupWeights, MAX_EMBED_WEIGHT, MIN_SHAPE_DIMS,
    MIN_SHARED_DIMS, SimilarHit, SimilarMode, SimilarOptions, SimilarSource, Tier, TierParams,
    TierParts, axis_distance, combine, embed_cos, extra_term, merge_terms, regularity,
    tier_axis_distance, tiered_score,
};
pub use superfamily::{
    PREFIX_STOP_ALWAYS, PREFIX_STOP_UNLESS_SAME_MANUFACTURER, SuperfamilyTable, same_designer,
};
