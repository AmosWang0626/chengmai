import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import ColumnView from '../pages/tree/ColumnView';
import { ElderModeProvider } from '../hooks/useElderMode';

vi.mock('../hooks/useFamilyMembers', () => ({
  useFamilyMembers: () => ({
    members: [
      { id: 1, name: '祖先', gender: 'male', parent_id: null, family_rank: 1, sibling_rank: 1, generation: 1, spouse_name: '李氏' },
      { id: 2, name: '父辈', gender: 'male', parent_id: 1, family_rank: 1, sibling_rank: 1, generation: 2, spouse_name: '张氏' },
      { id: 3, name: '姑辈', gender: 'female', parent_id: 1, family_rank: 2, sibling_rank: 1, generation: 2 },
      { id: 4, name: '孙辈', gender: 'male', parent_id: 2, family_rank: 1, sibling_rank: 1, generation: 3 },
    ],
    loading: false,
    error: null,
    generationChars: [
      { generation: 1, char: '德' },
      { generation: 2, char: '承' },
      { generation: 3, char: '先' },
    ],
    refresh: vi.fn(),
  }),
}));

vi.mock('../hooks/useUserRole', () => ({
  useUserRole: () => ({ canEditContent: false }),
}));

vi.mock('../components/MemberPanel', () => ({
  default: ({ node, isSpouse }: { node: { name: string }; isSpouse: boolean }) => (
    <div data-testid="member-panel">{node.name}{isSpouse ? '-sp' : ''}</div>
  ),
}));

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
      viewportRef: { current: null as HTMLDivElement | null },
      zoomAt: vi.fn(),
      centerOn: vi.fn(),
      fit: vi.fn(),
      onMouseDown: vi.fn(),
    }),
  };
});

const renderView = () => render(
  <MemoryRouter initialEntries={['/graph?style=column']}>
    <ColumnView user={null} />
  </MemoryRouter>,
);

describe('ColumnView layout and interactions', () => {
  it('lays out one column per generation with rank and daughter annotations', () => {
    const { container } = renderView();
    expect([...container.querySelectorAll('.cv-head-gen')].map(e => e.textContent)).toEqual(['一', '二', '三']);
    expect([...container.querySelectorAll('.cv-head-char')].map(e => e.textContent)).toEqual(['德字辈', '承字辈', '先字辈']);
    expect(container.querySelectorAll('.cv-node')).toHaveLength(4);
    expect(screen.getByRole('button', { name: '查看父辈详情' }).textContent).toContain('①');
    expect(screen.getByRole('button', { name: '查看姑辈详情' }).textContent).toBe('姑辈');
    expect(screen.getByRole('button', { name: '查看李氏详情' }).textContent).toContain('(妻) 李氏');
  });

  it('collapses a branch without opening details', async () => {
    renderView();
    fireEvent.click(screen.getAllByTitle('折叠此代')[0]);
    await waitFor(() => expect(screen.getAllByRole('button', { name: /查看.*详情/ })).toHaveLength(2));
    expect(screen.queryByTestId('member-panel')).not.toBeInTheDocument();
  });

  it('opens the spouse panel from the spouse line', async () => {
    renderView();
    fireEvent.click(screen.getByRole('button', { name: '查看李氏详情' }));
    expect(await screen.findByTestId('member-panel')).toHaveTextContent('祖先-sp');
  });

  it('locates a member by search and opens details', async () => {
    renderView();
    fireEvent.change(screen.getByPlaceholderText('搜索姓名，回车定位'), { target: { value: '孙辈' } });
    fireEvent.keyDown(screen.getByPlaceholderText('搜索姓名，回车定位'), { key: 'Enter' });
    expect(await screen.findByTestId('member-panel')).toHaveTextContent('孙辈');
  });

  it('scales column geometry in elder mode', () => {
    localStorage.setItem('ui.elderMode', '1');
    try {
      const { container } = render(
        <MemoryRouter initialEntries={['/graph?style=column']}>
          <ElderModeProvider><ColumnView user={null} /></ElderModeProvider>
        </MemoryRouter>,
      );
      const node = container.querySelector('.cv-node') as HTMLElement;
      expect(parseFloat(node.style.width)).toBeCloseTo(168 * 1.25);
    } finally {
      localStorage.removeItem('ui.elderMode');
      document.documentElement.classList.remove('elder');
    }
  });
});