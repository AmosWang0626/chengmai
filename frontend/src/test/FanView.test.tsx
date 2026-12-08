import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import FanView from '../pages/tree/FanView';

vi.mock('../hooks/useFamilyMembers', () => ({
  useFamilyMembers: () => ({
    members: [
      { id: 1, name: '始祖', gender: 'male', parent_id: null, family_rank: 1, sibling_rank: 1, generation: 1 },
      { id: 2, name: '男丁', gender: 'male', parent_id: 1, family_rank: 2, sibling_rank: 2, generation: 2 },
      { id: 3, name: '女丁', gender: 'female', parent_id: 1, family_rank: 3, sibling_rank: 1, generation: 2 },
      { id: 4, name: '六字男性名字', gender: 'male', parent_id: 1, family_rank: 4, sibling_rank: 3, generation: 2 },
    ],
    loading: false,
    error: null,
    generationChars: [],
    refresh: vi.fn(),
  }),
}));

vi.mock('../hooks/useUserRole', () => ({
  useUserRole: () => ({ canEditContent: false }),
}));

vi.mock('../components/MemberPanel', () => ({ default: () => null }));
vi.mock('../components/TreeExportMenu', () => ({ default: () => null }));

vi.mock('../pages/tree/shared', async importOriginal => {
  const actual = await importOriginal<typeof import('../pages/tree/shared')>();
  return {
    ...actual,
    usePanZoom: () => ({
      view: { x: 0, y: 0, s: 1 },
      setView: vi.fn(),
      viewportSize: { w: 1200, h: 900 },
      anim: false,
      dragging: false,
      viewportRef: { current: null },
      zoomAt: vi.fn(),
      centerOn: vi.fn(),
      fit: vi.fn(),
      onMouseDown: vi.fn(),
    }),
  };
});

describe('FanView male rank labels', () => {
  it('shows sibling rank for male members only', () => {
    render(
      <MemoryRouter initialEntries={['/graph']}>
        <FanView user={null} />
      </MemoryRouter>,
    );

    expect(screen.getByText('男丁')).toBeInTheDocument();
    expect(screen.getByText('行2')).toBeInTheDocument();
    expect(screen.getByText('女丁')).toBeInTheDocument();
    expect(screen.queryByText('行1')).not.toBeInTheDocument();
    expect(screen.getByText('六字男性名字 · 行3')).toBeInTheDocument();
  });
});