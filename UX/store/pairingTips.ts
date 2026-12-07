import { create } from 'zustand';
import type { Api } from '../api';

/** Tip tuần tự của Pairing Studio: xong/bỏ qua thì nhớ vĩnh viễn (setting `ui.tips.pairing_done` = "1"); "?" → xem lại ghi "0". */
export const PAIRING_TIPS_KEY = 'ui.tips.pairing_done';

type State = {
  /** Đã đọc setting xong (chưa đọc thì không hiện tip, tránh chớp). */
  loaded: boolean;
  done: boolean;
  /** Tăng mỗi lần "xem lại": đặt lại bước về 1. */
  run: number;
  hydrate(api: Api): Promise<void>;
  finish(api: Api): void;
  replay(api: Api): void;
};

export const usePairingTips = create<State>()((set, get) => ({
  loaded: false, done: false, run: 0,
  hydrate: async api => {
    if (get().loaded) return;
    let done = false;
    try { done = (await api.getSetting(PAIRING_TIPS_KEY)) === '1'; } catch { done = false; }
    set({ loaded: true, done });
  },
  finish: api => { set({ done: true }); api.setSetting(PAIRING_TIPS_KEY, '1').catch(e => console.warn('set_setting failed', e)); },
  replay: api => { set(s => ({ done: false, run: s.run + 1 })); api.setSetting(PAIRING_TIPS_KEY, '0').catch(e => console.warn('set_setting failed', e)); },
}));
