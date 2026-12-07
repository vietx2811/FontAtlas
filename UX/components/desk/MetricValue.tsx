import { studioMetric } from '../detail/tabs/measurements';
import { Tooltip } from '../ui/Tooltip';

/** Số đo trong bảng của Studio; số đã đổi dạng thì rê chuột/Tab vào xem số em gốc. */
export function MetricValue({ metric, value, unit }: { metric: string; value: number; unit: string | null }): React.JSX.Element {
  const m = studioMetric(metric, value, unit);
  if (m.raw) return <Tooltip label={m.raw}><b tabIndex={0}>{m.value}</b></Tooltip>;
  return <><b>{m.value}</b><u>{m.unit}</u></>;
}
