import { useContext } from 'react';
import { ConsoleContext, type ConsoleState } from './ConsoleContext';

export function useConsole(): ConsoleState {
  const state = useContext(ConsoleContext);
  if (!state) throw new Error('useConsole outside ConsoleProvider');
  return state;
}
