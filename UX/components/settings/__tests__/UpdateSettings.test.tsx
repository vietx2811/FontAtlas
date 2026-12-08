import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from '../../../api/mock';
import { resetUpdate } from '../../../store/update';
import { UpdateSettings } from '../UpdateSettings';

beforeEach(() => resetUpdate());
const setup = (update: Parameters<typeof createMockApi>[0] extends infer O ? O extends { update?: infer U } ? U : never : never, onToggle = vi.fn()) => {
  const api = createMockApi({ update });
  render(<UpdateSettings api={api} checkOnLaunch onCheckOnLaunch={onToggle} />);
  return { api, onToggle };
};

describe('Settings → Updates', () => {
  it('shows the current version and a switch for checking on launch', async () => {
    const { onToggle } = setup({});
    await screen.findByText(/Đang dùng bản/);
    fireEvent.click(screen.getByRole('switch', { name: 'Kiểm bản mới mỗi lần mở app' }));
    expect(onToggle).toHaveBeenCalledWith(false);
  });

  it('check now → up to date', async () => {
    setup({});
    fireEvent.click(await screen.findByRole('button', { name: 'Kiểm tra ngay' }));
    await screen.findByText('Bạn đang dùng bản mới nhất.');
  });

  it('check now → a new version offers update and restart', async () => {
    const { api } = setup({ version: '0.9.1' });
    const install = vi.spyOn(api, 'updateInstall');
    fireEvent.click(await screen.findByRole('button', { name: 'Kiểm tra ngay' }));
    await screen.findByText('Có bản 0.9.1.');
    fireEvent.click(screen.getByRole('button', { name: 'Cập nhật & mở lại' }));
    await waitFor(() => expect(install).toHaveBeenCalled());
  });

  it('a failed manual check says why', async () => {
    setup({ checkError: 'update_network' });
    fireEvent.click(await screen.findByRole('button', { name: 'Kiểm tra ngay' }));
    await screen.findByRole('alert');
    expect(screen.getByRole('alert').textContent).toContain('Không kết nối được máy chủ cập nhật');
  });

  it('a build that cannot update itself says so and offers no check', async () => {
    setup({ disabled: true });
    await screen.findByText(/không tự cập nhật được/);
    expect(screen.queryByRole('button', { name: 'Kiểm tra ngay' })).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
  });
});
