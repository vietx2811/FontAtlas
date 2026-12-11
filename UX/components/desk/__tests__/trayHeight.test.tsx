import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { TRAY_DEFAULT, TRAY_MIN, clampTray, useTrayHeight } from '../trayPref';
import { TrayGrabber } from '../TrayGrabber';

function Probe() {
  const [h, setH] = useTrayHeight();
  return <div><span data-testid="h">{h}</span><TrayGrabber height={h} onHeight={setH} max={900} /></div>;
}

describe('tray height', () => {
  beforeEach(() => { localStorage.clear(); if (!('PointerEvent' in window)) (window as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent = MouseEvent; });
  it('clamps to [min, max]', () => {
    expect(clampTray(10, 900)).toBe(TRAY_MIN);
    expect(clampTray(5000, 900)).toBe(900);
    expect(clampTray(400, 900)).toBe(400);
  });
  it('starts at the default, drags with the pointer (up = taller), keys resize, and remembers the height', () => {
    const { unmount } = render(<Probe />);
    expect(screen.getByTestId('h').textContent).toBe(String(TRAY_DEFAULT));
    const g = screen.getByTestId('tray-grabber');
    fireEvent.pointerDown(g, { clientY: 500, pointerId: 1 });
    fireEvent.pointerMove(g, { clientY: 440, pointerId: 1 });
    fireEvent.pointerUp(g, { clientY: 440, pointerId: 1 });
    expect(screen.getByTestId('h').textContent).toBe(String(TRAY_DEFAULT + 60));
    fireEvent.keyDown(g, { key: 'ArrowDown' });
    expect(screen.getByTestId('h').textContent).toBe(String(TRAY_DEFAULT + 60 - 24));
    unmount();
    render(<Probe />);
    expect(screen.getByTestId('h').textContent).toBe(String(TRAY_DEFAULT + 36));
    act(() => { /* flush */ });
  });
});
