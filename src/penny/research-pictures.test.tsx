import { fireEvent, render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Pictures } from './ResearchView';

it('shows a photo per page used, and drops the ones that do not load', () => {
  const src = (n: number, image?: string) => ({ n, title: `Page ${n}`, url: `https://www.site${n}.com/x`, image });
  const { container } = render(<Pictures sources={[src(1, 'https://a.com/1.jpg'), src(2), src(3, 'http://a.com/3.jpg'), src(4, 'https://a.com/4.jpg')]} />);
  const shown = () => [...container.querySelectorAll('figure')].map((f) => f.querySelector('i')!.textContent);
  expect(shown()).toEqual(['1', '4']);
  fireEvent.error(container.querySelectorAll('img')[0]);
  expect(shown()).toEqual(['4']);
  fireEvent.error(container.querySelector('img')!);
  expect(container.innerHTML).toBe('');
});
