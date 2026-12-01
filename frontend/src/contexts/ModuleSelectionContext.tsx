import { createContext, useContext, useRef, useState, type ReactNode, type Dispatch, type SetStateAction } from 'react';

const ModuleSelectionContext = createContext<Map<string, unknown> | null>(null);

// Lives above the date-keyed report: selections survive date changes, report data does not.
export function ModuleSelectionProvider({ children }: { children: ReactNode }) {
  const selections = useRef(new Map<string, unknown>());
  return <ModuleSelectionContext.Provider value={selections.current}>{children}</ModuleSelectionContext.Provider>;
}

export function useModuleSelection<T>(key: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const selections = useContext(ModuleSelectionContext);
  const [value, setValue] = useState<T>(() => selections?.has(key) ? selections.get(key) as T : initial);
  const update: Dispatch<SetStateAction<T>> = next => {
    const previous = selections?.has(key) ? selections.get(key) as T : value;
    const resolved = typeof next === 'function' ? (next as (previous: T) => T)(previous) : next;
    selections?.set(key, resolved);
    setValue(resolved);
  };
  return [value, update];
}
