import type { Reducer } from '@reduxjs/toolkit';
import { describe, expect, it } from 'vitest';
import {
  setIsConnected,
  setIsConnecting,
  setIsDisconnected,
} from '../../app/actions/results';
import resultsReducer from '../../app/reducers/results';

const reducer = resultsReducer as Reducer<ReturnType<typeof resultsReducer>>;

describe('results reducer', () => {
  it('has the expected initial state', () => {
    const state = reducer(undefined, { type: '@@INIT' });
    expect(state).toMatchObject({
      isConnected: false,
      isConnecting: false,
      isDisconnected: false,
      isSubmitting: false,
      isRetrieving: false,
    });
  });

  it('flips a single connection flag without disturbing the rest', () => {
    const start = reducer(undefined, { type: '@@INIT' });
    const next = reducer(start, setIsConnected(true));
    expect(next.isConnected).toBe(true);
    expect(next.isConnecting).toBe(false);
    // does not mutate the previous state object
    expect(start.isConnected).toBe(false);
  });

  it('turns the disconnected flag on without mutating prior state', () => {
    const start = reducer(undefined, { type: '@@INIT' });
    const next = reducer(start, setIsDisconnected(true));
    expect(next.isDisconnected).toBe(true);
    expect(start.isDisconnected).toBe(false);
  });

  it('returns the same state reference for unknown actions', () => {
    const state = reducer(undefined, { type: '@@INIT' });
    expect(reducer(state, { type: 'NOT_A_REAL_ACTION' })).toBe(state);
  });

  it('action creators produce the documented shape', () => {
    expect(setIsConnecting(true)).toEqual({
      type: 'SET_IS_CONNECTING',
      isConnecting: true,
    });
  });
});
