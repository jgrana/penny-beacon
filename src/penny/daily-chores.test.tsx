// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Leaderboard } from '../components/Leaderboard';
import type { Chore, FamilyMember } from '../types/family';
import { DailyChores, feedingChore, findFeeding } from './DailyChores';
import { countTodos, readDoneTodos } from './scores';
import type { Hass } from './useParentHass';

const member = (id: string, name: string, avatar = '🙂'): FamilyMember => ({ id, name, avatar, color: '#3b82f6', role: 'parent' });
const members = [member('a', 'Ann'), member('b', 'Ben'), member('d', 'Rex', '🐶')];
const hass = { states: {}, connection: { subscribeEvents: async () => () => undefined } } as unknown as Hass;
const show = () => render(createElement(DailyChores, { hass, members, people: ['Ann', 'Ben'], face: (m: FamilyMember) => m.avatar }));
const completions = () => JSON.parse(localStorage.getItem('beacon_completions') || '[]');

beforeEach(() => { localStorage.clear(); localStorage.setItem('beacon_family_members', JSON.stringify(members)); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('feeding the dog', () => {
  it('marks one meal done for whoever fed the dog, leaves the other, and can be undone', async () => {
    show();
    fireEvent.click(screen.getByLabelText('Feed the dog, morning: not done yet'));
    expect(completions()).toHaveLength(0); // the tap asks first
    fireEvent.click(screen.getByText('Ben'));
    await screen.findByLabelText('Feed the dog, morning: done');
    screen.getByLabelText('Feed the dog, night: not done yet');
    await waitFor(() => expect(completions()).toMatchObject([{ chore_id: 'penny-feed-dog-morning', member_id: 'b' }]));
    expect(JSON.parse(localStorage.getItem('beacon_chores')!)).toHaveLength(1);

    await new Promise((r) => { setTimeout(r, 1700); }); // the saved state takes over from the tap
    fireEvent.click(screen.getByLabelText('Feed the dog, morning: done'));
    fireEvent.click(screen.getByText('Not fed yet', { selector: '.opts button' }));
    await screen.findByLabelText('Feed the dog, morning: not done yet');
    await waitFor(() => expect(completions()).toHaveLength(0));
  });
  it('gives nobody the credit when someone else did it', async () => {
    show();
    fireEvent.click(screen.getByLabelText('Feed the dog, night: not done yet'));
    fireEvent.click(screen.getByText('Someone else'));
    await waitFor(() => expect(completions()).toMatchObject([{ chore_id: 'penny-feed-dog-night', member_id: '' }]));
  });
  it('starts over the next day', () => {
    const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
    localStorage.setItem('beacon_chores', JSON.stringify([feedingChore('morning')]));
    localStorage.setItem('beacon_completions', JSON.stringify([{ chore_id: 'penny-feed-dog-morning', member_id: 'a', completed_at: yesterday.toISOString() }]));
    show();
    screen.getByLabelText('Feed the dog, morning: not done yet');
  });
  it('uses a feeding chore that is already there', () => {
    const c = (name: string): Chore => ({ ...feedingChore('night'), id: name, name });
    const list = [c('Feed the cat - morning'), c('Feed the dog - morning'), c('Feed Rex dinner')];
    expect(findFeeding(list, 'morning')?.id).toBe('Feed the dog - morning');
    expect(findFeeding(list, 'night', ['Rex'])?.id).toBe('Feed Rex dinner');
    expect(findFeeding(list, 'night')).toBeUndefined();
  });
});

describe('other daily chores', () => {
  const chore = (id: string, name: string, more: Partial<Chore> = {}): Chore => ({ id, name, assigned_to: [], frequency: 'daily', value_cents: 0, ...more });
  it('stand beside the dog’s meals, without weekly ones or ones for another day', () => {
    const other = (new Date().getDay() + 3) % 7;
    localStorage.setItem('beacon_chores', JSON.stringify([feedingChore('night'), chore('t', 'Empty the dishwasher'), chore('w', 'Mop', { frequency: 'weekly' }), chore('o', 'Bins', { daysOfWeek: [other] })]));
    const { container } = show();
    expect([...container.querySelectorAll('.ph-feed b')].map((b) => b.textContent)).toEqual(['🐶 Morning', '🐶 Night', 'Empty the dishwasher']);
  });
  it('is done when everybody it is for has done it, and only they can be picked', async () => {
    localStorage.setItem('beacon_chores', JSON.stringify([chore('t', 'Make the bed', { assigned_to: ['a', 'b'] })]));
    show();
    fireEvent.click(screen.getByLabelText('Make the bed: not done yet'));
    expect(screen.queryByText('Someone else')).toBeNull();
    fireEvent.click(screen.getByText('Ann'));
    await waitFor(() => expect(completions()).toHaveLength(1));
    await new Promise((r) => { setTimeout(r, 1700); });
    fireEvent.click(screen.getByLabelText('Make the bed: not done yet'));
    expect(screen.queryByText('Ann')).toBeNull();
    fireEvent.click(screen.getByText('Ben'));
    await screen.findByLabelText('Make the bed: done');
    await waitFor(() => expect(completions()).toHaveLength(2));
  });
});

describe('the leaderboard', () => {
  it('reads finished to-dos with the time they were ticked', async () => {
    const callWS = vi.fn(async (m: any) => ({ response: { [m.service_data.entity_id]: { items: [{ completed: '2027-01-01T12:00:00+00:00' }, { completed: null }] } } }));
    const h = { states: { 'todo.a': {} }, callWS } as unknown as Hass;
    expect(await readDoneTodos(h, [{ title: 'A', entity: 'todo.a', member: 'Ann' }, { title: 'B', entity: 'todo.gone', member: 'Ben' }]))
      .toEqual([{ member: 'Ann', at: '2027-01-01T12:00:00+00:00' }]);
  });
  it('counts only the days asked for', () => {
    const t = (d: number) => ({ member: 'Ann', at: new Date(2027, 0, d, 12).toISOString() });
    expect(countTodos([t(1), t(2), t(3), t(5)], '2027-01-02', '2027-01-03').get('Ann')).toBe(2);
  });
  it('adds to-dos and feedings up, including what was done after the page loaded', async () => {
    const at = new Date().toISOString();
    const todos = [{ member: 'Ann', at }];
    const view = render(createElement(Leaderboard, { open: false, onClose: () => undefined, todos }));
    localStorage.setItem('beacon_chores', JSON.stringify([feedingChore('morning'), feedingChore('night')]));
    localStorage.setItem('beacon_completions', JSON.stringify(['morning', 'night'].map((s) => ({ chore_id: `penny-feed-dog-${s}`, member_id: 'b', completed_at: at }))));
    view.rerender(createElement(Leaderboard, { open: true, onClose: () => undefined, todos }));
    await screen.findByText(/2 chores · 0 to-dos/);
    screen.getByText(/0 chores · 1 to-do$/);
    expect([...document.querySelectorAll('.lb-name')].map((e) => e.textContent).slice(0, 2)).toEqual(['Ben', 'Ann']);
  });
});
