//! Tính cách Aaker: chấm điểm nền (head trên vector ảnh), thông tin chiều và đếm facet. Nhãn Claude cho họ Google
//! Fonts được ghi cùng lượt khớp tag (`gf_tags::sync`).
use std::sync::Arc;
use std::sync::atomic::Ordering;

use fontatlas_core::personality::{DIMS, GfLabels, Model};

use crate::dto::library::FaceQueryDto;
use crate::dto::personality::{PersonalityDimDto, PersonalityDimInfoDto, PersonalityFacetDto, PersonalityInfoDto};
use crate::error::CmdError;
use crate::services::activity::LowPriority;
use crate::services::library::{scope_of, to_store_query};
use crate::state::AppState;

/// Số face mỗi lần giữ khoá Store.
const BATCH: usize = 256;

/// Chiều được hiển thị: ít nhất một nguồn hiển thị nó.
pub fn shown_dims() -> Vec<PersonalityDimDto> {
    let (m, g) = (Model::bundled(), GfLabels::bundled());
    DIMS.iter()
        .filter(|d| m.shown_dims().contains(d) || g.shown_dims().contains(d))
        .filter_map(|d| PersonalityDimDto::from_key(d))
        .collect()
}

/// Ghi nhãn Claude (qua khớp Google Fonts) rồi chấm mọi face còn lại đã có vector. Trả số face chấm bằng head.
pub fn run(state: &AppState) -> Result<usize, CmdError> {
    // Không gọi gf_tags::sync ở đây: lượt này chạy lúc khởi động và sync đọc `gf.net()` (OnceLock) trước khi test gọi `use_net`,
    // nên đóng băng cấu hình mạng mặc định (gốc lỗi 17 bài online_sources). Nhãn Claude ghi sau khi danh mục làm mới / khi truy vấn.
    let model = Model::bundled();
    let raw = fontatlas_embed::raw_version(&state.deps.manifest.sha256);
    if model.embedding_version != raw {
        log::warn!("personality: mô hình học trên '{}', app dùng '{raw}'", model.embedding_version);
        return Ok(0);
    }
    let mut total = 0;
    loop {
        let n = state.with_store(|s| Ok(s.personality_step(&raw, model, BATCH)?))?;
        if n == 0 {
            return Ok(total);
        }
        total += n;
    }
}

/// Chạy `run` trên luồng nền ưu tiên thấp; đang chạy thì bỏ qua (lượt đang chạy lấy tới hết hàng đợi).
pub fn spawn(state: &Arc<AppState>) {
    if state.personality_running.swap(true, Ordering::SeqCst) {
        return;
    }
    let st = Arc::clone(state);
    let started = std::thread::Builder::new().name("fontatlas-personality".into()).spawn(move || {
        let _low = LowPriority::enter();
        if let Err(e) = run(&st) {
            log::warn!("personality: {e:?}");
        }
        st.personality_running.store(false, Ordering::SeqCst);
    });
    if started.is_err() {
        state.personality_running.store(false, Ordering::SeqCst);
    }
}

pub fn info(state: &AppState) -> Result<PersonalityInfoDto, CmdError> {
    let (m, g) = (Model::bundled(), GfLabels::bundled());
    let dims = shown_dims()
        .into_iter()
        .map(|d| PersonalityDimInfoDto { dim: d, validated: m.validated_dims().contains(&d.key()) && g.validated_dims().contains(&d.key()) })
        .collect();
    let (scored, total) = state.with_store(|s| Ok(s.personality_counts()?))?;
    Ok(PersonalityInfoDto { model_version: m.model_version.clone(), dims, scored, total })
}

/// Với mỗi chiều hiển thị: số kiểu / họ còn lại nếu chọn thêm chiều đó.
pub fn facets(state: &AppState, q: &FaceQueryDto) -> Result<Vec<PersonalityFacetDto>, CmdError> {
    crate::services::gf_tags::sync(state)?;
    let scope = scope_of(state, q)?;
    let mut out = Vec::new();
    for dim in shown_dims() {
        let mut q = q.clone();
        let mut chosen = q.personality.clone().unwrap_or_default();
        chosen.push(dim);
        q.personality = Some(chosen);
        let sq = to_store_query(&q);
        let (faces, families) = state.with_store(|s| {
            let ids = s.face_ids_matching(&sq, scope.as_deref())?.into_iter().collect::<std::collections::HashSet<_>>();
            Ok((ids.len() as u32, s.count_families(&ids)?))
        })?;
        out.push(PersonalityFacetDto { dim, faces, families });
    }
    Ok(out)
}
