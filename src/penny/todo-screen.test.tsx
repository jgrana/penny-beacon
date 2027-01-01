import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PENNY_DEFAULTS } from './config';
import { groupTodos, mergeTodos, recentlyDone } from './todos';
import { TodoScreen } from './TodoScreen';
import type { Hass } from './useParentHass';

const [A, B, FAM] = PENNY_DEFAULTS.tasks.filter((t) => t.member);
const NOW = new Date(2027, 0, 6, 12);
const open = (uid: string, summary: string, due?: string) => ({ uid, summary, status: 'needs_action', due: due ?? null });
function home() {
  const data: Record<string, any[]> = {
    [A.entity]: [open('a1', 'Fix the shelf', '2027-01-04'), open('a2', 'Call the bank', '2027-01-06T15:00:00')],
    [B.entity]: [open('b1', 'Book a haircut', '2027-01-20'), { uid: 'b9', summary: 'Old one', status: 'completed', completed: '2027-01-05T10:00:00' }],
    [FAM.entity]: [open('f1', 'Water the plants')],
  };
  const calls: any[] = [];
  const hass = {
    states: Object.fromEntries(Object.keys(data).map((id) => [id, { entity_id: id, state: '1', attributes: {}, last_changed: '', last_updated: '1' }])),
    callWS: async (m: any) => ({ items: data[m.entity_id] }),
    callService: vi.fn(async (_d: string, service: string, d: any, t: any) => {
      calls.push([service, t.entity_id, d]);
      const i = data[t.entity_id].find((x) => x.uid === d.item);
      if (service === 'update_item' && d.status) { i.status = d.status; i.completed = d.status === 'completed' ? NOW.toISOString() : null; }
    }),
  } as unknown as Hass;
  return { hass, calls };
}
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('grouping', () => {
  it('goes by due date and leaves empty groups out', () => {
    const t = mergeTodos([A, B, FAM], { [A.entity]: [open('1', 'x', '2027-01-07'), open('2', 'x', '2027-01-06T08:00:00')], [B.entity]: [open('3', 'x')], [FAM.entity]: null });
    expect(groupTodos(t, NOW).map((g) => `${g.title}:${g.items.map((i) => i.uid)}`)).toEqual(['Today:2', 'This week:1', 'Any time:3']);
  });
  it('calls the next six days this week, and puts what is overdue on top of today', () => {
    const t = mergeTodos([A], { [A.entity]: [open('week', 'x', '2027-01-12'), open('later', 'x', '2027-01-13'), open('now', 'x', '2027-01-06'), open('late', 'x', '2026-12-30')] });
    expect(groupTodos(t, NOW).map((g) => `${g.title}:${g.items.map((i) => i.uid)}`)).toEqual(['Today:late,now', 'This week:week', 'Later:later']);
  });
  it('remembers two weeks, newest first', () => {
    const c = (uid: string, completed?: string) => ({ uid, summary: uid, status: 'completed', completed });
    expect(recentlyDone([A], { [A.entity]: [c('old', '2026-12-01T10:00:00'), c('x', '2027-01-02T10:00:00'), c('y', '2027-01-05T10:00:00'), c('none')] }, NOW).map((i) => i.uid)).toEqual(['y', 'x']);
  });
});

describe('the To-dos screen', () => {
  it('shows everybody’s by default, by when they are due, and one person’s after a tap', async () => {
    const { container } = render(<TodoScreen hass={home().hass} members={[]} />);
    await screen.findByText('Fix the shelf');
    expect([...container.querySelectorAll('h2')].map((h) => h.textContent)).toEqual(['Today2', 'Later1', 'Any time1']);
    expect(screen.getByText('4 open · 2 due now')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('group', { name: 'Whose' })).getByText(B.title));
    expect(screen.queryByText('Fix the shelf')).toBeNull();
    expect(screen.getByText('Book a haircut')).toBeTruthy();
  });
  it('ticks one, and takes it back with Undo', async () => {
    const { hass, calls } = home();
    render(<TodoScreen hass={hass} members={[]} />);
    fireEvent.click(await screen.findByText('Water the plants'));
    await act(async () => { fireEvent.click(screen.getByText('Undo')); });
    expect(calls).toEqual([['update_item', FAM.entity, { item: 'f1', status: 'completed' }], ['update_item', FAM.entity, { item: 'f1', status: 'needs_action' }]]);
    await waitFor(() => expect(screen.getByText('Water the plants')).toBeTruthy());
  });
  it('adds one for somebody on a day', async () => {
    const { hass, calls } = home();
    render(<TodoScreen hass={hass} members={[]} />);
    fireEvent.click(screen.getByText('Add'));
    const box = within(screen.getByRole('dialog'));
    fireEvent.change(box.getByLabelText('To-do'), { target: { value: ' Buy shoes ' } });
    fireEvent.click(box.getByText(B.title));
    fireEvent.click(box.getByText('7'));
    await act(async () => { fireEvent.click(box.getByText('Add to-do')); });
    expect(calls).toEqual([['add_item', B.entity, { item: 'Buy shoes', due_date: '2027-01-07' }]]);
  });
  it('changes words, day and person, and keeps the time when the day stays', async () => {
    const { hass, calls } = home();
    render(<TodoScreen hass={hass} members={[]} />);
    const edit = async (name: string, steps: (b: ReturnType<typeof within>) => void) => {
      fireEvent.click(await screen.findByLabelText(new RegExp(`Change “${name}`)));
      const b = within(screen.getByRole('dialog'));
      steps(b);
      await act(async () => { fireEvent.click(b.getByText('Save')); });
    };
    await edit('Call the bank', (b) => fireEvent.change(b.getByLabelText('To-do'), { target: { value: 'Call the other bank' } }));
    await edit('Fix the shelf', (b) => fireEvent.click(b.getByText('Any time')));
    await edit('Call the bank', (b) => fireEvent.click(b.getByText(B.title)));
    expect(calls).toEqual([
      ['update_item', A.entity, { item: 'a2', rename: 'Call the other bank' }],
      ['update_item', A.entity, { item: 'a1', due_date: null }],
      ['add_item', B.entity, { item: 'Call the bank', due_datetime: '2027-01-06T15:00:00' }], ['remove_item', A.entity, { item: 'a2' }],
    ]);
  });
  it('deletes only after a second tap', async () => {
    const { hass, calls } = home();
    render(<TodoScreen hass={hass} members={[]} />);
    fireEvent.click(await screen.findByLabelText(/Change “Water/));
    fireEvent.click(screen.getByText('Delete'));
    expect(calls).toEqual([]);
    await act(async () => { fireEvent.click(screen.getByText('Really delete?')); });
    expect(calls).toEqual([['remove_item', FAM.entity, { item: 'f1' }]]);
  });
  it('shows what was finished lately, and puts one back', async () => {
    const { hass, calls } = home();
    render(<TodoScreen hass={hass} members={[]} />);
    fireEvent.click(await screen.findByText('Done in the last two weeks'));
    await act(async () => { fireEvent.click(screen.getByLabelText('Put “Old one” back')); });
    expect(calls).toEqual([['update_item', B.entity, { item: 'b9', status: 'needs_action' }]]);
  });
  it('says when something wasn’t saved', async () => {
    const { hass } = home();
    (hass.callService as any).mockRejectedValue(new Error('x'));
    render(<TodoScreen hass={hass} members={[]} />);
    fireEvent.click(await screen.findByLabelText(/Change “Water/));
    fireEvent.click(screen.getByText('Delete'));
    await act(async () => { fireEvent.click(screen.getByText('Really delete?')); });
    expect(screen.getByRole('status').textContent).toContain('Couldn’t save');
  });
});
