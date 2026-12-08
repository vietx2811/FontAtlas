import { useRef, useState } from 'react';
import type { CaseDto, ComboDto } from '../../bindings';
import { t } from '../../i18n';
import { Menu, type MenuAnchor, type MenuEntry } from '../ui/Menu';
import { NamePrompt } from '../ui/NamePrompt';
import { Tooltip } from '../ui/Tooltip';
import { TEMPLATES, type TemplateId } from './roleTemplates';

type Ops = { create(): void; duplicate(): void; rename(name: string): void; makeMain(): void; remove(): void; go(id: number): void; template(id: TemplateId): void };

/** `‹ Combo n/m ▾ ›` (06 §1): bước giữa các Combo của Case, menu tạo/nhân bản/đổi tên/đặt chính/xoá. `[` `]` bước, xử lý ở Desk. */
export function ComboStepper({ data, combo, ops }: { data: CaseDto; combo: ComboDto; ops: Ops }): React.JSX.Element {
  const btn = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const [rename, setRename] = useState<MenuAnchor | null>(null);
  const list = data.combos; const i = list.findIndex(c => c.id === combo.id);
  const rect = () => btn.current!.getBoundingClientRect();
  // Nhiều Combo: chọn thẳng một Combo trong danh sách (dropdown), không phải bước từng cái bằng ‹ ›.
  const pick: MenuEntry[] = list.length > 1 ? [
    { type: 'label', text: t('combo.pickList') },
    ...list.map((c, n): MenuEntry => ({ id: `go-${c.id}`, label: `${c.isMain ? '★ ' : ''}${c.name && c.name !== `Combo ${c.idx}` ? c.name : `${t('combo.label')} ${n + 1}`}`, checked: c.id === combo.id, onSelect: () => ops.go(c.id) })),
    { type: 'sep' },
  ] : [];
  const entries: MenuEntry[] = [
    ...pick,
    { type: 'label', text: t('combo.template') },
    ...(Object.keys(TEMPLATES) as TemplateId[]).map((id): MenuEntry => ({ id: `tpl-${id}`, label: t(`combo.template.${id}` as 'combo.template.ui'), onSelect: () => ops.template(id) })),
    { type: 'sep' },
    { id: 'new', label: t('combo.new'), onSelect: ops.create },
    { id: 'dup', label: t('combo.duplicate'), onSelect: ops.duplicate },
    { id: 'rename', label: t('combo.rename'), onSelect: () => setRename({ rect: rect() }) },
    { id: 'main', label: t('combo.makeMain'), disabled: combo.isMain, reason: t('combo.isMain'), onSelect: ops.makeMain },
    { type: 'sep' },
    { id: 'del', label: t('combo.delete'), danger: true, disabled: list.length < 2, reason: t('combo.lastOne'), onSelect: ops.remove },
  ];
  return (
    <span className="fa-combo" data-testid="combo-stepper">
      <Tooltip label={t('combo.prev')} shortcut="["><button type="button" data-testid="combo-prev" disabled={i <= 0} onClick={() => ops.go(list[i - 1].id)}>‹</button></Tooltip>
      <button ref={btn} type="button" className="fa-combo-label" data-testid="combo-label" aria-haspopup="menu" onClick={() => setMenu({ rect: rect() })}>
        {combo.isMain ? '★ ' : ''}{t('combo.label')} {i + 1}/{list.length}{combo.name && combo.name !== `Combo ${combo.idx}` ? ` · ${combo.name}` : ''} ▾
      </button>
      <Tooltip label={t('combo.next')} shortcut="]"><button type="button" data-testid="combo-next" disabled={i >= list.length - 1} onClick={() => ops.go(list[i + 1].id)}>›</button></Tooltip>
      {menu && <Menu entries={entries} anchor={menu} onClose={() => setMenu(null)} label={t('combo.label')} returnFocus={btn.current} />}
      {rename && <NamePrompt label={t('combo.rename')} initial={combo.name ?? ''} submitLabel={t('combo.save')} cancelLabel={t('combo.cancel')} anchor={rename} onCancel={() => { setRename(null); btn.current?.focus(); }} onSubmit={n => { setRename(null); btn.current?.focus(); ops.rename(n); }} />}
    </span>
  );
}
