import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { FamilyMember } from '../types';
import SiblingOrderControl from '../components/SiblingOrderControl';
import SiblingOrderDialog from '../components/SiblingOrderDialog';
import { intersectsViewport, viewportBounds } from '../pages/tree/shared';
import { useTreeUrlState } from '../pages/tree/urlState';

const member = (id: number, parentId: number | null, siblingRank: number): FamilyMember => ({
  id,
  name: `成员${id}`,
  gender: id % 2 ? 'male' : 'female',
  parent_id: parentId,
  family_rank: siblingRank,
  sibling_rank: siblingRank,
  generation: 2,
  generation_char: null,
  spouse_name: null,
} as FamilyMember);

describe('SiblingOrderControl', () => {
  it('submits gender groups separately across different parents', async () => {
    const onReorder = vi.fn().mockResolvedValue([]);
    const otherGeneration = { ...member(5, null, 1), generation: 3 };
    render(<SiblingOrderControl generation={2} onReorder={onReorder} members={[
      member(3, 11, 2), member(1, null, 1), member(2, 10, 1), member(4, 10, 2), otherGeneration,
    ]} />);

    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByRole('button', { name: '下移 成员3' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '上移 成员2' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '上移 成员4' }));
    expect(onReorder).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '保存顺序' }));

    await waitFor(() => expect(onReorder).toHaveBeenCalledWith(2, [1, 3, 4, 2]));
    expect(screen.getAllByRole('listitem').map(item => item.textContent)).toEqual([
      '1. 成员1', '2. 成员3', '1. 成员4', '2. 成员2',
    ]);
  });

  it('restores the previous order and shows an error when saving fails', async () => {
    const onReorder = vi.fn().mockRejectedValue(new Error('排序保存失败'));
    render(<SiblingOrderControl generation={2} onReorder={onReorder} members={[
      member(1, 10, 1), member(3, 10, 2),
    ]} />);

    fireEvent.click(screen.getByRole('button', { name: '下移 成员1' }));
    fireEvent.click(screen.getByRole('button', { name: '保存顺序' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('排序保存失败');
    expect(screen.getAllByRole('listitem').map(item => item.textContent)).toEqual([
      '1. 成员1', '2. 成员3',
    ]);
  });

  it('supports drag and drop reordering within a gender group', async () => {
    const onReorder = vi.fn().mockResolvedValue([]);
    render(<SiblingOrderControl generation={2} onReorder={onReorder} members={[
      member(1, 10, 1), member(3, 11, 2), member(5, 10, 3),
    ]} />);
    const items = screen.getAllByRole('listitem');

    fireEvent.dragStart(items[0]);
    fireEvent.dragOver(items[2]);
    fireEvent.drop(items[2]);
    fireEvent.click(screen.getByRole('button', { name: '保存顺序' }));

    await waitFor(() => expect(onReorder).toHaveBeenCalledWith(2, [3, 5, 1]));
  });

  it('sorts by converted birthday within each gender group and only persists after manual save', async () => {
    const onReorder = vi.fn().mockResolvedValue([]);
    render(<SiblingOrderControl generation={2} onReorder={onReorder} members={[
      { ...member(1, 10, 1), birth_date: '1900-02-01', birth_calendar: 'solar' },
      { ...member(3, 10, 2), birth_date: '1900-01-01', birth_calendar: 'lunar' },
      member(2, 10, 1),
    ]} />);

    fireEvent.click(screen.getByRole('button', { name: '按生日排序' }));
    expect(onReorder).not.toHaveBeenCalled();
    expect(screen.getAllByRole('listitem').map(item => item.textContent)).toEqual([
      '1. 成员3', '2. 成员1', '1. 成员2',
    ]);
    fireEvent.click(screen.getByRole('button', { name: '保存顺序' }));

    await waitFor(() => expect(onReorder).toHaveBeenCalledWith(2, [3, 1, 2]));
  });

  it('hides controls when no gender group has at least two members', () => {
    const { rerender } = render(<SiblingOrderControl generation={2} onReorder={vi.fn()} members={[member(1, 10, 1)]} />);
    expect(screen.queryByRole('heading', { name: '同性别排行' })).not.toBeInTheDocument();

    rerender(<SiblingOrderControl generation={2} onReorder={vi.fn()} members={[member(1, 10, 1), member(2, 10, 1)]} />);
    expect(screen.queryByRole('heading', { name: '同性别排行' })).not.toBeInTheDocument();
  });

  it('groups dialog options by generation and skips generations without same-gender pairs', () => {
    render(<SiblingOrderDialog open onClose={vi.fn()} onReorder={vi.fn()} members={[
      member(1, 10, 1), member(3, 11, 2), { ...member(2, 10, 1), generation: 3 },
    ]} />);

    expect(screen.getByRole('option', { name: '第2世（2 人）' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /第3世/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });
});

describe('tree URL state', () => {
  it('removes stale root and focus parameters when their state is cleared', async () => {
    const Location = () => {
      const location = useLocation();
      const [selection, setSelection] = useState({ rootId: 1 as number | null, focusId: 2 as number | null });
      useTreeUrlState({ ...selection, collapsed: new Set<number>(), term: '' });
      return <>
        <output data-testid="search">{location.search}</output>
        <button onClick={() => setSelection({ rootId: null, focusId: null })}>清空状态</button>
      </>;
    };
    render(<MemoryRouter initialEntries={['/tree?root=1&focus=2']}><Location /></MemoryRouter>);

    fireEvent.click(screen.getByRole('button', { name: '清空状态' }));

    await waitFor(() => expect(screen.getByTestId('search')).toBeEmptyDOMElement());
    expect(screen.getByTestId('search').textContent).not.toContain('root=');
    expect(screen.getByTestId('search').textContent).not.toContain('focus=');
  });
});

describe('tree viewport culling', () => {
  const view = { x: -100, y: -50, s: 2 };
  const size = { w: 800, h: 600 };

  it('maps the visible screen area back to world coordinates', () => {
    expect(viewportBounds(view, size, 20)).toEqual({
      left: 40, top: 15, right: 460, bottom: 335,
    });
  });

  it('keeps intersecting boxes and excludes distant boxes', () => {
    const bounds = viewportBounds(view, size);
    expect(intersectsViewport({ left: 50, top: 20, right: 120, bottom: 80 }, bounds)).toBe(true);
    expect(intersectsViewport({ left: 50, top: 400, right: 120, bottom: 480 }, bounds)).toBe(false);
    expect(intersectsViewport({ left: 600, top: 20, right: 680, bottom: 80 }, bounds)).toBe(false);
  });
});
