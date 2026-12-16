// Chữ tìm là từ tính cách mà không font nào trùng tên: chỉ đường sang gợi ý thay vì "không có kết quả".
import { applyPersonaWord } from '../../features/personality/applyWord';
import { dimName } from '../../features/personality/personality';
import { matchPersonalityWords } from '../../features/personality/words';
import { t } from '../../i18n';
import { usePersonalityDims } from '../../store/personality';

export function PersonaEmpty({ query, fallback }: { query: string; fallback: React.ReactNode }): React.ReactNode {
  const dims = usePersonalityDims(s => s.dims);
  const words = matchPersonalityWords(query, dims.map(d => d.dim));
  if (!words.length) return fallback;
  return (
    <div className="fa-persona-empty" data-testid="zero-state">
      {words.map(w => (
        <button key={w.dim} type="button" data-testid={`persona-empty-${w.dim}`} onClick={() => applyPersonaWord(w.dim)}>
          <span>→ {dimName(w.dim)} · {t('per.beta')}</span><small>{t(w.exact ? 'per.word.hint.enter' : 'per.word.hint')}</small>
        </button>
      ))}
    </div>
  );
}
