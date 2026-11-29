// Tests for the jesFtp.ts renderer-side JES client.
//
// Lives in component/ rather than unit/ because it needs the jsdom environment
// (setup.ts wires up window.keypunch there). No React rendering is involved.
//
// Primary coverage: every JES operation clears errorMessage on success and
// sets it on failure (PR #60 — "Clear JES error message on successful ops").

import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  setFtpsAllowUnauthorized,
  setFtpsEnabled,
} from '../../app/actions/configForm';
import { refreshJobs } from '../../app/actions/jobs';
import { setErrorMessage, setIsConnected } from '../../app/actions/results';
import { parseJobs } from '../../app/utils/jesParse';

// Build a controlled Redux store that jesFtp.ts's `import { store }` resolves
// to. vi.mock is hoisted before static imports, so the mocked store is in
// place when jesFtp.ts is first evaluated.
vi.mock('../../app/index', async () => {
  const { combineReducers, configureStore } = await import('@reduxjs/toolkit');
  const { default: editor } = await import('../../app/reducers/editor');
  const { default: explorer } = await import('../../app/reducers/explorer');
  const { default: config } = await import('../../app/reducers/config');
  const { default: results } = await import('../../app/reducers/results');
  const { default: uiStyle } = await import('../../app/reducers/uiStyle');
  const { default: jobs } = await import('../../app/reducers/jobs');
  const { default: datasets } = await import('../../app/reducers/datasets');
  const rootReducer = combineReducers({
    editor,
    explorer,
    config,
    results,
    uiStyle,
    jobs,
    datasets,
  });
  return {
    store: configureStore({
      reducer: rootReducer,
      middleware: (gDM) =>
        gDM({ immutableCheck: false, serializableCheck: false }),
    }),
  };
});

// Import the mocked store (resolved from vi.mock above) and the module under test.
import { store } from '../../app/index';
import jes from '../../app/utils/jesFtp';

// ── Helpers ───────────────────────────────────────────────────────────────────

const PRIOR_ERROR = 'JES error: connect ECONNREFUSED 127.0.0.1:1';

/** Seed a stale error into the store before each operation test. */
function seedError() {
  store.dispatch(setErrorMessage(PRIOR_ERROR));
  expect(store.getState().results.errorMessage).toBe(PRIOR_ERROR);
}

function errorMessage() {
  return store.getState().results.errorMessage;
}

// ── Success path — error cleared ──────────────────────────────────────────────

// The fixture data below satisfies the parsers that run on the bridge's return
// value. parseJobs([]) throws, so pollJobs must return the known empty-queue
// sentinel; parseDatasets([]) throws, so listDatasetsWithMembers must return at
// least a header row. The setup.ts stubs use [] / {} which don't parse cleanly.
const EMPTY_JES_QUEUE = ['No jobs found on Held queue'];
const DATASETS_HEADER = [
  'Volume  Unit    Referred Ext Used Recfm Lrecl Blksz Dsorg  Dsname',
];

describe('jesFtp — errorMessage cleared on success', () => {
  beforeEach(() => {
    seedError();
    // Override the two stubs whose default return values fail the parsers.
    vi.mocked(window.keypunch.jes.pollJobs).mockResolvedValue(EMPTY_JES_QUEUE);
    vi.mocked(window.keypunch.jes.listDatasetsWithMembers).mockResolvedValue({
      datasetRows: DATASETS_HEADER,
      memberRowsByDs: {},
    });
  });

  it('connect() clears errorMessage after successful connect', async () => {
    await jes.connect();
    expect(errorMessage()).toBe('');
  });

  it('pollJobStatus() clears errorMessage after successful poll', async () => {
    await jes.pollJobStatus();
    expect(errorMessage()).toBe('');
  });

  it('submitJob() clears errorMessage after successful submit', async () => {
    await jes.submitJob('//IBMUSER JOB\n// EXEC PGM=IEFBR14\n');
    expect(errorMessage()).toBe('');
  });

  it('deleteJob() clears errorMessage after successful delete', async () => {
    await jes.deleteJob('JOB00045');
    expect(errorMessage()).toBe('');
  });

  it('retrieveJob() clears errorMessage after successful retrieve', async () => {
    await jes.retrieveJob('JOB00045');
    expect(errorMessage()).toBe('');
  });

  it('listDatasets() clears errorMessage after successful listing', async () => {
    await jes.listDatasets();
    expect(errorMessage()).toBe('');
  });

  it('retrieveMember() clears errorMessage after successful member fetch', async () => {
    await jes.retrieveMember('IBMUSER.SOURCE', 'HELLO');
    expect(errorMessage()).toBe('');
  });
});

// ── Failure path — error set, not cleared ────────────────────────────────────

describe('jesFtp — errorMessage set on failure', () => {
  beforeEach(() => {
    // Start with a clean slate for failure tests.
    store.dispatch(setErrorMessage(''));
  });

  it('connect() sets errorMessage when the bridge throws', async () => {
    vi.mocked(window.keypunch.jes.connect).mockRejectedValueOnce(
      new Error('ECONNREFUSED 127.0.0.1:1')
    );
    await jes.connect();
    expect(errorMessage()).toMatch(/JES error:/);
    expect(errorMessage()).toContain('ECONNREFUSED');
  });

  it('pollJobStatus() sets errorMessage when the bridge throws', async () => {
    store.dispatch(setIsConnected(true));
    vi.mocked(window.keypunch.jes.pollJobs).mockRejectedValueOnce(
      new Error('timeout')
    );
    await jes.pollJobStatus();
    expect(errorMessage()).toMatch(/JES error:.*timeout/);
    // A failed poll used to leave the status bar on INTERRUPT.
    expect(store.getState().results.isConnected).toBe(false);
  });

  it('submitJob() sets errorMessage when the bridge throws', async () => {
    vi.mocked(window.keypunch.jes.submitJob).mockRejectedValueOnce(
      new Error('not connected')
    );
    await jes.submitJob('//JCL');
    expect(errorMessage()).toMatch(/JES error:/);
  });

  it('deleteJob() sets errorMessage when the bridge throws', async () => {
    vi.mocked(window.keypunch.jes.deleteJob).mockRejectedValueOnce(
      new Error('job not found')
    );
    await jes.deleteJob('JOB99999');
    expect(errorMessage()).toMatch(/JES error:/);
  });

  it('retrieveJob() sets errorMessage when the bridge throws', async () => {
    vi.mocked(window.keypunch.jes.retrieveJob).mockRejectedValueOnce(
      new Error('spool missing')
    );
    await jes.retrieveJob('JOB00045');
    expect(errorMessage()).toMatch(/JES error:/);
  });

  it('listDatasets() sets errorMessage when the bridge throws', async () => {
    vi.mocked(
      window.keypunch.jes.listDatasetsWithMembers
    ).mockRejectedValueOnce(new Error('session expired'));
    await jes.listDatasets();
    expect(errorMessage()).toMatch(/JES error:/);
  });

  it('retrieveMember() sets errorMessage when the bridge throws', async () => {
    vi.mocked(window.keypunch.jes.retrieveMember).mockRejectedValueOnce(
      new Error('member not found')
    );
    await jes.retrieveMember('IBMUSER.SOURCE', 'MISSING');
    expect(errorMessage()).toMatch(/JES error:/);
  });
});

// Submit and delete used to return without reloading the queue, so Results
// kept showing the list from its mount-time poll.
const HELD_JOB = 'IBMUSER JOB00045 OUTPUT 3 Spool Files';
const SUBMITTED_JOB = 'IBMUSER JOB00100 OUTPUT 1 Spool Files';

describe('jesFtp — submit and delete refresh the job list', () => {
  beforeEach(() => {
    store.dispatch(refreshJobs(parseJobs([HELD_JOB])));
  });

  it('submitJob() polls the queue and stores the new job id', async () => {
    vi.mocked(window.keypunch.jes.pollJobs).mockResolvedValue([
      HELD_JOB,
      SUBMITTED_JOB,
    ]);

    await jes.submitJob('//IBMUSER JOB\n// EXEC PGM=IEFBR14\n');

    expect(window.keypunch.jes.submitJob).toHaveBeenCalledTimes(1);
    expect(window.keypunch.jes.pollJobs).toHaveBeenCalledTimes(1);
    expect(Object.keys(store.getState().jobs).sort()).toEqual([
      'JOB00045',
      'JOB00100',
    ]);
  });

  it('deleteJob() polls the queue and drops the deleted job', async () => {
    vi.mocked(window.keypunch.jes.pollJobs).mockResolvedValue([SUBMITTED_JOB]);

    await jes.deleteJob('JOB00045');

    expect(window.keypunch.jes.deleteJob).toHaveBeenCalledTimes(1);
    expect(window.keypunch.jes.pollJobs).toHaveBeenCalledTimes(1);
    expect(Object.keys(store.getState().jobs)).toEqual(['JOB00100']);
  });

  it('submitJob() leaves the list unchanged when submit fails', async () => {
    vi.mocked(window.keypunch.jes.submitJob).mockRejectedValueOnce(
      new Error('not connected')
    );
    vi.mocked(window.keypunch.jes.pollJobs).mockResolvedValue([SUBMITTED_JOB]);

    await jes.submitJob('//JCL');

    expect(window.keypunch.jes.pollJobs).not.toHaveBeenCalled();
    expect(Object.keys(store.getState().jobs)).toEqual(['JOB00045']);
  });

  it('deleteJob() leaves the list unchanged when delete fails', async () => {
    vi.mocked(window.keypunch.jes.deleteJob).mockRejectedValueOnce(
      new Error('job not found')
    );
    vi.mocked(window.keypunch.jes.pollJobs).mockResolvedValue([SUBMITTED_JOB]);

    await jes.deleteJob('JOB00045');

    expect(window.keypunch.jes.pollJobs).not.toHaveBeenCalled();
    expect(Object.keys(store.getState().jobs)).toEqual(['JOB00045']);
  });
});

// ── Probe: failure does NOT clear a prior error ───────────────────────────────

describe('jesFtp — FTPS config is sent with each call', () => {
  it('includes the private-CA opt-in and leaves it off by default', async () => {
    vi.mocked(window.keypunch.jes.pollJobs).mockResolvedValue(EMPTY_JES_QUEUE);
    await jes.pollJobStatus();
    expect(window.keypunch.jes.pollJobs).toHaveBeenCalledWith(
      expect.objectContaining({
        ftpsEnabled: false,
        ftpsAllowUnauthorized: false,
      })
    );

    store.dispatch(setFtpsEnabled(true));
    store.dispatch(setFtpsAllowUnauthorized(true));
    await jes.pollJobStatus();
    expect(window.keypunch.jes.pollJobs).toHaveBeenLastCalledWith(
      expect.objectContaining({
        ftpsEnabled: true,
        ftpsAllowUnauthorized: true,
      })
    );
  });
});

describe('jesFtp — failure preserves prior error context', () => {
  it('a failed op overwrites (not clears) the previous error', async () => {
    store.dispatch(setErrorMessage('first error'));
    vi.mocked(window.keypunch.jes.connect).mockRejectedValueOnce(
      new Error('second error')
    );
    await jes.connect();
    expect(errorMessage()).toMatch(/second error/);
    expect(errorMessage()).not.toBe('');
  });
});

describe('jesFtp — DISC indicator', () => {
  it('leaves DISC lit after a successful disconnect', async () => {
    await jes.disconnect();
    const { results } = store.getState();
    expect(results.isDisconnected).toBe(true);
    expect(results.isDisconnecting).toBe(false);
    expect(results.isConnected).toBe(false);
  });

  it('does not light DISC when disconnect fails', async () => {
    vi.mocked(window.keypunch.jes.disconnect).mockRejectedValueOnce(
      new Error('reset failed')
    );
    await jes.disconnect();
    const { results } = store.getState();
    expect(results.isDisconnected).toBe(false);
    expect(results.isDisconnecting).toBe(false);
    expect(errorMessage()).toMatch(/reset failed/);
  });
});
