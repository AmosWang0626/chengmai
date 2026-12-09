import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { ElderModeProvider, ELDER_SCALE, useElderMode } from '../hooks/useElderMode';

function Probe() {
  const { elder, scale, toggle } = useElderMode();
  return (
    <div>
      <span data-testid="state">{elder ? 'on' : 'off'}:{scale}</span>
      <button onClick={toggle}>切换</button>
    </div>
  );
}

describe('useElderMode', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove('elder');
  });

  it('defaults to standard scale and toggles html class plus storage', () => {
    render(<ElderModeProvider><Probe /></ElderModeProvider>);
    expect(screen.getByTestId('state')).toHaveTextContent('off:1');
    fireEvent.click(screen.getByRole('button', { name: '切换' }));
    expect(screen.getByTestId('state')).toHaveTextContent(`on:${ELDER_SCALE}`);
    expect(document.documentElement.classList.contains('elder')).toBe(true);
    expect(localStorage.getItem('ui.elderMode')).toBe('1');
  });

  it('restores the persisted preference on mount', () => {
    localStorage.setItem('ui.elderMode', '1');
    render(<ElderModeProvider><Probe /></ElderModeProvider>);
    expect(screen.getByTestId('state')).toHaveTextContent(`on:${ELDER_SCALE}`);
    expect(document.documentElement.classList.contains('elder')).toBe(true);
  });
});