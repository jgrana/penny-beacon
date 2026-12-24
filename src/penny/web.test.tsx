import { render, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Hass } from './useParentHass';
import { backToPenny, inUse, useBackForPopups, useNoTitleBar, webUrl, WebLink } from './web';

const popup = (at: string) => ({ states: { 'script.penny_popup': { attributes: { last_triggered: at } } } }) as unknown as Hass;

describe('links to the web', () => {
  it('links only web addresses', () => {
    expect(webUrl('https://a.com/x')).toBe('https://a.com/x');
    for (const bad of ['javascript:alert(1)', 'file:///etc/passwd', 'penny-home:', '', undefined]) expect(webUrl(bad)).toBeNull();
    const { container } = render(<><WebLink url="https://a.com/x">A</WebLink><WebLink url="javascript:alert(1)">B</WebLink></>);
    expect(container.querySelectorAll('a')).toHaveLength(1);
    expect(container.querySelector('a')).toMatchObject({ target: '_blank', rel: 'noopener noreferrer' });
  });
  it('comes back when Penny shows something, but not for what was shown before', () => {
    const back = vi.fn();
    const { rerender } = renderHook(({ h }) => useBackForPopups(h, true, back), { initialProps: { h: popup('1') } });
    rerender({ h: popup('1') });
    expect(back).not.toHaveBeenCalled();
    rerender({ h: popup('2') });
    expect(back).toHaveBeenCalledTimes(1);
  });
  it('asks the kiosk through an address it catches', () => {
    backToPenny(document);
    expect(document.querySelector('iframe')!.getAttribute('src')).toBe('penny-home:');
  });
});

describe('the reload waits while the wall is in use', () => {
  const now = 1e12;
  const min = 60000;
  const s = { now, touched: now - 10 * min, view: 'dashboard', dialog: false, covered: false, popupAt: 0, talking: false };
  it('reloads an untouched dashboard', () => expect(inUse(s)).toBe(false));
  it('waits for a recipe, a panel, a web page, a popup and Penny talking', () => {
    for (const x of [{ view: 'recipes' }, { dialog: true }, { covered: true }, { popupAt: now - min }, { talking: true }, { touched: now - min }]) expect(inUse({ ...s, ...x })).toBe(true);
  });
  it('gives up after an hour and a half', () => expect(inUse({ ...s, view: 'recipes', touched: now - 91 * min })).toBe(false));
});

it('hides the title bar on the wall only, once', () => {
  const root = document.createElement('div').attachShadow({ mode: 'open' });
  const frame = root.appendChild(document.createElement('iframe'));
  renderHook(() => useNoTitleBar(false, frame));
  expect(root.querySelector('style')).toBeNull();
  renderHook(() => useNoTitleBar(true, frame));
  renderHook(() => useNoTitleBar(true, frame));
  expect(root.querySelectorAll('#penny-full')).toHaveLength(1);
});
