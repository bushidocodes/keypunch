/// <reference types="vite/client" />
// Single Redux Toolkit store. Action creators return plain objects, and
// reducers return new state, so the immutability dev check stays on.
// redux-logger was dropped in the Phase-4 refresh.
import { configureStore as rtkConfigureStore } from '@reduxjs/toolkit';
import type { RootState } from '../reducers';
import rootReducer from '../reducers';

export default function configureStore(preloadedState?: Partial<RootState>) {
  const store = rtkConfigureStore({
    reducer: rootReducer,
    // RTK collapses each slice's PreloadedState to `never` for these
    // default-param reducers, so it won't accept a typed partial directly. The
    // public param above keeps callers honest; this cast bridges to RTK's type.
    preloadedState: preloadedState as any,
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({
        immutableCheck: true,
        serializableCheck: false,
      }),
    devTools: import.meta.env.DEV,
  });

  if (import.meta.hot) {
    // HMR-only (dev): the new module's default reducer carries a different
    // PreloadedState generic than the store was created with, so `any` is the
    // pragmatic bridge here.
    import.meta.hot.accept('../reducers', (mod: any) => {
      if (mod) store.replaceReducer(mod.default as any);
    });
  }

  return store;
}

export type AppStore = ReturnType<typeof configureStore>;
export type AppDispatch = AppStore['dispatch'];
