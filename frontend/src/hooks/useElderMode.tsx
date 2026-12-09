import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const STORAGE_KEY = 'ui.elderMode';
export const ELDER_SCALE = 1.25;

interface ElderModeValue {
  elder: boolean;
  scale: number;
  toggle: () => void;
}

const ElderModeContext = createContext<ElderModeValue>({ elder: false, scale: 1, toggle: () => {} });

export function ElderModeProvider({ children }: { children: React.ReactNode }) {
  const [elder, setElder] = useState(() => localStorage.getItem(STORAGE_KEY) === '1');

  useEffect(() => {
    document.documentElement.classList.toggle('elder', elder);
    localStorage.setItem(STORAGE_KEY, elder ? '1' : '0');
  }, [elder]);

  const toggle = useCallback(() => setElder(value => !value), []);
  const value = useMemo(() => ({ elder, scale: elder ? ELDER_SCALE : 1, toggle }), [elder, toggle]);
  return <ElderModeContext.Provider value={value}>{children}</ElderModeContext.Provider>;
}

export const useElderMode = () => useContext(ElderModeContext);