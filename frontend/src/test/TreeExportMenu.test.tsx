import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import TreeExportMenu from '../components/TreeExportMenu';
import type { FamilyMember } from '../types';

const members = [
  { id: 1, name: '始祖', gender: 'male', parent_id: null, family_rank: 1, sibling_rank: 1, generation: 1 },
  { id: 2, name: '长子', gender: 'male', parent_id: 1, family_rank: 1, sibling_rank: 1, generation: 2 },
] as FamilyMember[];

const renderMenu = () => render(
  <TreeExportMenu mode="fan" members={members} generationChars={[]}
    rootMemberId={null} collapsedIds={new Set()} showSpouse={false} showNotes={false} />,
);

const exportSvg = async (name?: string) => {
  let filename = '';
  let blob: Blob | null = null;
  vi.mocked(URL.createObjectURL).mockImplementation(value => {
    blob = value as Blob;
    return 'blob:menu';
  });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    filename = this.download;
  });
  renderMenu();
  fireEvent.click(screen.getByText('导出'));
  if (name !== undefined) {
    fireEvent.change(screen.getByPlaceholderText('承脉家谱'), { target: { value: name } });
  }
  fireEvent.click(screen.getByRole('button', { name: 'SVG' }));
  await waitFor(() => expect(filename).not.toBe(''));
  return { filename, svg: await blob!.text() };
};

describe('TreeExportMenu custom name', () => {
  it('uses the custom name for the filename and the svg heading', async () => {
    const { filename, svg } = await exportSvg('王氏谱书');
    expect(filename).toMatch(/^王氏谱书_\d{8}-\d{6}\.svg$/);
    expect(svg).toContain('>王氏谱书</text>');
  });

  it('sanitizes filesystem-unsafe characters in the custom name', async () => {
    const { filename } = await exportSvg('甲/乙:丙*');
    expect(filename).toMatch(/^甲_乙_丙__\d{8}-\d{6}\.svg$/);
  });

  it('falls back to the default name when the input is cleared', async () => {
    const { filename, svg } = await exportSvg('   ');
    expect(filename).toMatch(/^承脉家谱_\d{8}-\d{6}\.svg$/);
    expect(svg).toContain('>承脉家谱</text>');
  });
});