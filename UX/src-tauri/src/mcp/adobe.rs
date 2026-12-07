//! Họ Adobe "chỉ trong app Adobe" cho `search_families`: chỉ tên họ + tên kiểu lấy từ file siêu dữ liệu của Creative Cloud.
//! Không ref, không file, không đường dẫn. Xếp SAU kết quả thường; tắt khi `open_only` hoặc khi có bộ lọc mà ta không biết dữ liệu.
use std::collections::{BTreeMap, HashSet};

use serde_json::{Map, Value, json};

use super::session::Ready;
use super::tools::ToolError;
use fontatlas_activate::adobe_key;

const SOURCE: &str = "adobe";
const AVAILABILITY: &str = "adobe_apps_only";
/// Bộ lọc mà họ chưa cài không có dữ liệu để trả lời.
const UNKNOWN_FILTERS: [&str; 6] = ["category", "subset", "license", "variable", "vietnamese", "favorite"];

/// Chạy truy vấn thẻ thường rồi nối các họ Adobe vào cuối (phân trang trên danh sách ghép).
pub fn with_apps_only(r: &Ready, args: &Map<String, Value>, base: impl FnOnce(&Map<String, Value>) -> Result<Value, ToolError>) -> Result<Value, ToolError> {
    let mut rest = args.clone();
    // `Some(true)` = người gọi có chọn giá trị của Adobe, `Some(false)` = chỉ chọn giá trị khác, `None` = không lọc
    let mut take = |key: &str, mine: &str| -> (Option<bool>, bool) {
        let Some(list) = rest.get_mut(key).and_then(Value::as_array_mut).filter(|a| !a.is_empty()) else { return (None, false) };
        let before = list.len();
        list.retain(|v| v.as_str() != Some(mine));
        (Some(list.len() != before), list.is_empty())
    };
    let (source, only_adobe_source) = take("source", SOURCE);
    let (availability, only_apps_only) = take("availability", AVAILABILITY);
    let wanted = source != Some(false)
        && availability != Some(false)
        && !r.open_only
        && !UNKNOWN_FILTERS.iter().any(|k| args.get(*k).is_some_and(|v| !v.is_null() && *v != json!(false) && v.as_array().is_none_or(|a| !a.is_empty())));
    // chỉ hỏi giá trị của Adobe → không chạy truy vấn thường (danh sách rỗng ở đó nghĩa là "mọi thứ")
    let mut page = base(&rest)?;
    if only_adobe_source || only_apps_only {
        page["total"] = json!(0);
        page["items"] = json!([]);
    }
    if !wanted {
        return Ok(page);
    }
    let extra = families(r, args.get("query").and_then(Value::as_str))?;
    let base_total = page["total"].as_u64().unwrap_or(0);
    let (offset, limit) = (page["offset"].as_u64().unwrap_or(0), page["limit"].as_u64().unwrap_or(0) as usize);
    page["total"] = json!(base_total + extra.len() as u64);
    if let Some(items) = page["items"].as_array_mut() {
        let skip = offset.saturating_sub(base_total) as usize;
        let room = limit.saturating_sub(items.len());
        items.extend(extra.into_iter().skip(skip).take(room));
    }
    Ok(page)
}

fn families(r: &Ready, query: Option<&str>) -> Result<Vec<Value>, ToolError> {
    let Some(list) = dirs::home_dir().and_then(|h| fontatlas_activate::read_adobe_apps_only(&fontatlas_activate::adobe_manifest_path(&h))) else {
        return Ok(Vec::new());
    };
    // họ đã có bản cài (trong thư viện, hoặc Creative Cloud ghi là đã cài) tính là đã cài, không liệt kê ở đây
    let local: HashSet<String> = r.state.with_store(|s| {
        let read = || -> rusqlite::Result<Vec<Option<String>>> {
            let mut st = s.conn().prepare("SELECT DISTINCT family_name FROM faces")?;
            let rows = st.query_map([], |x| x.get(0))?;
            rows.collect()
        };
        Ok(read().map_err(fontatlas_store::StoreError::from)?.into_iter().flatten().map(|f| fontatlas_gfonts::index::norm(&adobe_key(&f))).collect())
    })?;
    let needle = query.map(adobe_key).unwrap_or_default();
    // khoá chuẩn hoá → (tên hiển thị, khoá kiểu → tên kiểu): một họ một thẻ, kiểu không đếm đôi
    let mut by_family: BTreeMap<String, (String, BTreeMap<String, String>)> = BTreeMap::new();
    for s in list {
        let key = adobe_key(&s.family);
        if !s.family_has_installed && key.contains(&needle) && !local.contains(&fontatlas_gfonts::index::norm(&key)) {
            by_family.entry(key).or_insert_with(|| (s.family, BTreeMap::new())).1.entry(adobe_key(&s.style)).or_insert(s.style);
        }
    }
    // id lấy từ `norm` (bỏ dấu câu): hai tên chỉ khác dấu câu cũng gộp, để id không trùng
    let mut cards: BTreeMap<String, (String, BTreeMap<String, String>)> = BTreeMap::new();
    for (key, (family, styles)) in by_family {
        let card = cards.entry(fontatlas_gfonts::index::norm(&key)).or_insert_with(|| (family, BTreeMap::new()));
        for (k, v) in styles {
            card.1.entry(k).or_insert(v);
        }
    }
    Ok(cards
        .into_iter()
        .map(|(id, (family, styles))| {
            let styles: Vec<Value> = styles.into_values().map(|name| json!({ "name": name, "availability": AVAILABILITY })).collect();
            json!({
                "id": format!("{SOURCE}:{id}"),
                "source": SOURCE,
                "family": family,
                "availability": AVAILABILITY,
                "styleCount": styles.len(),
                "styles": styles,
            })
        })
        .collect())
}
