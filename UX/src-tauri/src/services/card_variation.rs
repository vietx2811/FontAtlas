//! Toạ độ trục biến cho từng style trên thẻ họ: giao diện tween bằng `font-variation-settings`.
//! Font tĩnh không có gì để tween: `coords` và `instances` rỗng.
use crate::dto::library::{AxisCoordDto, InstanceDto};

/// Trần số instance gửi kèm một style.
pub(crate) const MAX_INSTANCES: usize = 32;

#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Axis {
    pub tag: String,
    pub min: f32,
    pub default: f32,
    pub max: f32,
}

/// Dữ liệu `fvar` của một face (trục và named instance theo đúng thứ tự trong file).
#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct Variation {
    pub axes: Vec<Axis>,
    pub instances: Vec<InstanceDto>,
}

/// Trục chỉ đổi đậm/nghiêng: instance giữ mọi trục KHÁC ở mặc định là phần "dải weight" cần giữ trọn.
const WEIGHT_LIKE: [&str; 3] = ["wght", "ital", "slnt"];

impl Variation {
    /// Từ `$.axes` và `$.named_instance_coords` của `analyses.metadata_json`.
    pub(crate) fn parse(axes: Option<&str>, instances: Option<&str>) -> Variation {
        let array = |j: Option<&str>| j.and_then(|j| serde_json::from_str::<Vec<serde_json::Value>>(j).ok()).unwrap_or_default();
        let axes = array(axes)
            .iter()
            .filter_map(|a| {
                let num = |k: &str| a.get(k).and_then(serde_json::Value::as_f64).map(|v| v as f32);
                Some(Axis { tag: a.get("tag")?.as_str()?.to_string(), min: num("min")?, default: num("default")?, max: num("max")? })
            })
            .collect();
        let instances = array(instances)
            .iter()
            .map(|i| InstanceDto {
                name: i.get("name").and_then(|n| n.as_str()).unwrap_or_default().to_string(),
                coords: i
                    .get("coords")
                    .and_then(|c| c.as_array())
                    .map(|c| {
                        c.iter()
                            .filter_map(|p| Some(AxisCoordDto { tag: p.get(0)?.as_str()?.to_string(), value: p.get(1)?.as_f64()? as f32 }))
                            .collect()
                    })
                    .unwrap_or_default(),
            })
            .collect();
        Variation { axes, instances }
    }

    /// Giá trị mặc định của mọi trục.
    pub(crate) fn default_coords(&self) -> Vec<AxisCoordDto> {
        self.axes.iter().map(|a| AxisCoordDto { tag: a.tag.clone(), value: a.default }).collect()
    }

    /// Mọi trục không thuộc nhóm đậm/nghiêng đang ở mặc định.
    fn others_default(&self, i: &InstanceDto) -> bool {
        i.coords.iter().filter(|c| !WEIGHT_LIKE.contains(&c.tag.as_str())).all(|c| {
            self.axes.iter().any(|a| a.tag == c.tag && (a.default - c.value).abs() < 0.01)
        })
    }

    /// Tối đa `MAX_INSTANCES`, trả theo thứ tự `fvar`; khi phải cắt thì giữ trước các instance của dải weight.
    pub(crate) fn capped_instances(&self) -> Vec<InstanceDto> {
        if self.instances.len() <= MAX_INSTANCES {
            return self.instances.clone();
        }
        let mut order: Vec<usize> = (0..self.instances.len()).collect();
        order.sort_by_key(|&i| !self.others_default(&self.instances[i])); // sắp xếp ổn định: giữ thứ tự fvar trong nhóm
        order.truncate(MAX_INSTANCES);
        order.sort_unstable();
        order.into_iter().map(|i| self.instances[i].clone()).collect()
    }

    /// Toạ độ của một style (weight, nghiêng) dựng từ face biến này: named instance khớp, không có thì mặc định
    /// các trục với `wght`/`ital` đặt theo style.
    pub(crate) fn style_coords(&self, weight: u16, italic: bool) -> Vec<AxisCoordDto> {
        if self.axes.is_empty() {
            return Vec::new();
        }
        let slanted = |i: &InstanceDto| {
            i.coords.iter().any(|c| (c.tag == "ital" && c.value >= 0.5) || (c.tag == "slnt" && c.value != 0.0))
                || i.name.to_lowercase().contains("italic")
        };
        // face nghiêng riêng (không trục ital/slnt, tên instance không ghi Italic) thì không lọc theo nghiêng
        let by_slant = self.instances.iter().any(slanted);
        let hit = self.instances.iter().find(|i| {
            i.coords.iter().any(|c| c.tag == "wght" && (c.value - f32::from(weight)).abs() < 0.5)
                && (!by_slant || slanted(i) == italic)
                && self.others_default(i)
        });
        if let Some(i) = hit {
            return i.coords.clone();
        }
        let mut out = self.default_coords();
        for (c, a) in out.iter_mut().zip(&self.axes) {
            match c.tag.as_str() {
                "wght" => c.value = f32::from(weight).clamp(a.min, a.max.max(a.min)),
                "ital" => c.value = if italic { a.max } else { a.min },
                _ => {}
            }
        }
        out
    }
}

/// Họ chưa tải: chỉ biết trục của danh mục và weight/nghiêng của style.
pub(crate) fn catalogue_coords(axes: &[(String, f64, f64)], weight: u16, italic: bool) -> Vec<AxisCoordDto> {
    axes.iter()
        .filter_map(|(tag, min, max)| {
            let value = match tag.as_str() {
                "wght" => f64::from(weight).clamp(*min, max.max(*min)),
                "ital" => {
                    if italic {
                        *max
                    } else {
                        *min
                    }
                }
                _ => return None,
            };
            Some(AxisCoordDto { tag: tag.clone(), value: value as f32 })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn axis(tag: &str, min: f32, default: f32, max: f32) -> Axis {
        Axis { tag: tag.into(), min, default, max }
    }

    fn inst(name: &str, coords: &[(&str, f32)]) -> InstanceDto {
        InstanceDto { name: name.into(), coords: coords.iter().map(|(t, v)| AxisCoordDto { tag: (*t).into(), value: *v }).collect() }
    }

    fn pairs(c: &[AxisCoordDto]) -> Vec<(&str, f32)> {
        c.iter().map(|c| (c.tag.as_str(), c.value)).collect()
    }

    fn wdth_wght() -> Variation {
        // 5 bề ngang × 9 weight = 45 instance, bề ngang mặc định (100) nằm giữa danh sách fvar
        let instances = [62.5f32, 75.0, 100.0, 112.5, 125.0]
            .iter()
            .flat_map(|w| (1..=9).map(move |k| inst(&format!("{w}-{k}"), &[("wdth", *w), ("wght", 100.0 * k as f32)])))
            .collect();
        Variation { axes: vec![axis("wdth", 62.5, 100.0, 125.0), axis("wght", 100.0, 400.0, 900.0)], instances }
    }

    #[test]
    fn capping_keeps_the_whole_default_weight_range_in_fvar_order() {
        let v = wdth_wght();
        let kept = v.capped_instances();
        assert_eq!(kept.len(), MAX_INSTANCES);
        let defaults = kept.iter().filter(|i| i.coords[0].value == 100.0).count();
        assert_eq!(defaults, 9, "đủ 9 weight ở bề ngang mặc định");
        let at: Vec<usize> = kept.iter().map(|k| v.instances.iter().position(|i| i == k).unwrap()).collect();
        assert!(at.windows(2).all(|w| w[0] < w[1]), "giữ thứ tự fvar: {at:?}");
    }

    #[test]
    fn style_coords_prefer_the_named_instance_with_other_axes_default() {
        let v = wdth_wght();
        assert_eq!(pairs(&v.style_coords(700, false)), [("wdth", 100.0), ("wght", 700.0)]);
        // không có instance 950: mặc định, wght kẹp trong trục
        assert_eq!(pairs(&v.style_coords(950, false)), [("wdth", 100.0), ("wght", 900.0)]);
        assert!(Variation::default().style_coords(400, false).is_empty(), "font tĩnh");
    }

    #[test]
    fn style_coords_follow_italic_when_the_face_has_both() {
        let v = Variation {
            axes: vec![axis("wght", 100.0, 400.0, 900.0), axis("ital", 0.0, 0.0, 1.0)],
            instances: vec![inst("Regular", &[("wght", 400.0), ("ital", 0.0)]), inst("Italic", &[("wght", 400.0), ("ital", 1.0)])],
        };
        assert_eq!(pairs(&v.style_coords(400, true)), [("wght", 400.0), ("ital", 1.0)]);
        assert_eq!(pairs(&v.style_coords(400, false)), [("wght", 400.0), ("ital", 0.0)]);
    }

    #[test]
    fn catalogue_coords_only_state_weight_and_italic() {
        let axes = [("opsz".to_string(), 8.0, 144.0), ("wght".to_string(), 200.0, 800.0)];
        assert_eq!(pairs(&catalogue_coords(&axes, 100, true)), [("wght", 200.0)]);
        assert!(catalogue_coords(&[], 400, false).is_empty());
    }
}
