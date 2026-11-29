// Component tests for Results.
//
// Results renders two panes: a job list on the left and job details / spool
// output on the right.  These tests verify:
//   • empty-state messages (disconnected vs connected)
//   • job IDs appearing in the list
//   • the first job is auto-selected and its properties shown
//   • clicking a different job ID shows that job's properties
//   • a job with downloaded results shows the AceEditor shim
//   • Refresh polls the queue from the empty state and from a job list

import { fireEvent, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it, vi } from 'vitest';
import Results from '../../app/components/Results';
import { pollJobStatus } from '../../app/utils/jesFtp';
import {
  createTestStore,
  type PreloadedTestState,
  renderWithStore,
} from './testUtils';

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

// Stub jesFtp so the pollJobStatus() useEffect doesn't try a real FTP poll.
vi.mock('../../app/utils/jesFtp', () => ({
  default: {
    deleteJob: vi.fn(() => Promise.resolve()),
    retrieveJob: vi.fn(() => Promise.resolve()),
    pollJobStatus: vi.fn(() => Promise.resolve()),
    connect: vi.fn(() => Promise.resolve()),
    disconnect: vi.fn(() => Promise.resolve()),
    listDatasets: vi.fn(() => Promise.resolve()),
    retrieveMember: vi.fn(() => Promise.resolve()),
    submitJob: vi.fn(() => Promise.resolve()),
  },
  pollJobStatus: vi.fn(),
  listDatasets: vi.fn(),
}));

// ── Fixtures ──────────────────────────────────────────────────────────────────

const JOB_ALPHA = {
  jobID: 'JOB00001',
  owner: 'IBMUSER',
  status: 'OUTPUT',
  numberOfSpoolFiles: '3',
};
const JOB_BETA = {
  jobID: 'JOB00002',
  owner: 'IBMUSER',
  status: 'ACTIVE',
  numberOfSpoolFiles: '0',
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function renderResults(stateOverrides: PreloadedTestState = {}) {
  const store = createTestStore(stateOverrides);
  return { ...renderWithStore(<Results />, { store }), store };
}

// The real stylesheet. Light theme paints `.app-content` white, while `body`
// and `.results-empty` set white text, so the empty state and job properties
// disappear. Loading the file (instead of re-stating the rules) keeps this
// check tied to the CSS users actually get.
const APP_GLOBAL_CSS = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../../app/app.global.css'),
  'utf8'
);

function installAppStyles() {
  if (document.head.querySelector('style[data-app-global-css]')) return;
  const style = document.createElement('style');
  style.setAttribute('data-app-global-css', 'true');
  style.textContent = APP_GLOBAL_CSS;
  document.head.appendChild(style);
}

function srgbLuminance(color: string): number {
  const match = color.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
  if (!match) {
    throw new Error(`Could not parse computed color "${color}"`);
  }
  const linear = [match[1], match[2], match[3]].map((channel) => {
    const value = Number(channel) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(foreground: string, background: string): number {
  const fg = srgbLuminance(foreground);
  const bg = srgbLuminance(background);
  const lighter = Math.max(fg, bg);
  const darker = Math.min(fg, bg);
  return (lighter + 0.05) / (darker + 0.05);
}

function requireEl(container: HTMLElement, selector: string): Element {
  const el = container.querySelector(selector);
  if (!el) throw new Error(`Missing ${selector}`);
  return el;
}

// Theme class lives on `.app-root` in the real shell. Wrap the same way so
// `.theme-light` rules apply to the rendered Results markup.
function renderThemedResults(
  theme: 'light' | 'dark',
  stateOverrides: PreloadedTestState = {}
) {
  installAppStyles();
  const store = createTestStore(stateOverrides);
  const ui = (
    <div className={`app-root theme-${theme}`}>
      <main className="app-content">
        <Results />
      </main>
    </div>
  );
  return renderWithStore(ui, { store });
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('Results', () => {
  describe('empty state', () => {
    it('shows a "Connect and Refresh" prompt when disconnected with no jobs', () => {
      renderResults();
      expect(
        screen.getByText('Connect and Refresh to see results!')
      ).toBeInTheDocument();
    });

    it('shows a "queue is empty" message when connected but no jobs', () => {
      renderResults({ results: { isConnected: true } });
      expect(
        screen.getByText('Connected, but the Mainframe queue is empty')
      ).toBeInTheDocument();
    });
  });

  describe('job list', () => {
    it('renders job IDs in the list', () => {
      renderResults({ jobs: { [JOB_ALPHA.jobID]: JOB_ALPHA } });
      expect(screen.getByText('JOB00001')).toBeInTheDocument();
    });

    it('renders multiple job IDs', () => {
      renderResults({
        jobs: {
          [JOB_ALPHA.jobID]: JOB_ALPHA,
          [JOB_BETA.jobID]: JOB_BETA,
        },
      });
      expect(screen.getByText('JOB00001')).toBeInTheDocument();
      expect(screen.getByText('JOB00002')).toBeInTheDocument();
    });
  });

  describe('job detail panel', () => {
    it("auto-selects and shows the first job's properties", () => {
      renderResults({ jobs: { [JOB_ALPHA.jobID]: JOB_ALPHA } });
      expect(screen.getByText(/Job ID:.*JOB00001/)).toBeInTheDocument();
      expect(screen.getByText(/Owner:.*IBMUSER/)).toBeInTheDocument();
      expect(screen.getByText(/Status:.*OUTPUT/)).toBeInTheDocument();
      expect(screen.getByText(/# Files:.*3/)).toBeInTheDocument();
    });

    it('switches detail to the clicked job', () => {
      renderResults({
        jobs: {
          [JOB_ALPHA.jobID]: JOB_ALPHA,
          [JOB_BETA.jobID]: JOB_BETA,
        },
      });
      // Click the second job in the list
      fireEvent.click(screen.getByText('JOB00002'));
      expect(screen.getByText(/Status:.*ACTIVE/)).toBeInTheDocument();
      expect(screen.queryByText(/Status:.*OUTPUT/)).not.toBeInTheDocument();
    });

    it('renders a Delete button for jobs with spool files', () => {
      renderResults({ jobs: { [JOB_ALPHA.jobID]: JOB_ALPHA } });
      expect(
        screen.getByRole('button', { name: /Delete/i })
      ).toBeInTheDocument();
    });

    it('asks to delete the job from the mainframe job entry subsystem', async () => {
      renderResults({ jobs: { [JOB_ALPHA.jobID]: JOB_ALPHA } });
      fireEvent.click(screen.getByRole('button', { name: /Delete/i }));
      await waitFor(() => {
        expect(window.keypunch.confirm).toHaveBeenCalledWith(
          expect.objectContaining({
            message:
              "Are you sure that you want to delete JOB00001 from the mainframe's job entry subsystem? This is irreversible.",
          })
        );
      });
    });

    it('renders a Download button only for jobs with spool files', () => {
      // JOB_ALPHA has 3 spool files → Download button visible
      renderResults({ jobs: { [JOB_ALPHA.jobID]: JOB_ALPHA } });
      expect(
        screen.getByRole('button', { name: /Download/i })
      ).toBeInTheDocument();
    });

    it('omits the Download button for jobs with 0 spool files', () => {
      renderResults({ jobs: { [JOB_BETA.jobID]: JOB_BETA } });
      expect(
        screen.queryByRole('button', { name: /Download/i })
      ).not.toBeInTheDocument();
    });

    it('offers Download for an OUTPUT job that has no spool count', () => {
      // JESINTERFACELEVEL=2 has no "N Spool Files" column.
      renderResults({
        jobs: {
          JOB01234: {
            jobID: 'JOB01234',
            owner: 'IBMUSER',
            status: 'OUTPUT',
            numberOfSpoolFiles: null,
          },
        },
      });
      expect(
        screen.getByRole('button', { name: /Download/i })
      ).toBeInTheDocument();
    });

    it('omits Download for an ACTIVE job that has no spool count', () => {
      renderResults({
        jobs: {
          JOB01235: {
            jobID: 'JOB01235',
            owner: 'OTHERUSR',
            status: 'ACTIVE',
            numberOfSpoolFiles: null,
          },
        },
      });
      expect(
        screen.queryByRole('button', { name: /Download/i })
      ).not.toBeInTheDocument();
    });
  });

  describe('refresh', () => {
    it('polls the queue when Refresh is clicked on an empty list', () => {
      renderResults();
      vi.mocked(pollJobStatus).mockClear();
      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
      expect(pollJobStatus).toHaveBeenCalledTimes(1);
    });

    it('polls the queue when Refresh is clicked with jobs listed', () => {
      renderResults({ jobs: { [JOB_ALPHA.jobID]: JOB_ALPHA } });
      vi.mocked(pollJobStatus).mockClear();
      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
      expect(pollJobStatus).toHaveBeenCalledTimes(1);
    });
  });

  describe('downloaded results', () => {
    it('shows the AceEditor shim with spool output when results are present', () => {
      const jobWithResults = {
        ...JOB_ALPHA,
        results: '//STEP001 RC=0000\nHELLO MAINFRAME',
      };
      renderResults({ jobs: { JOB00001: jobWithResults } });
      // The AceEditor mock renders a <textarea data-testid="ace-editor-RESULTS">
      const editor = screen.getByTestId(
        'ace-editor-RESULTS'
      ) as HTMLTextAreaElement;
      expect(editor).toBeInTheDocument();
      expect(editor.value).toContain('HELLO MAINFRAME');
    });
  });

  describe('light theme contrast', () => {
    // WCAG AA for normal text. White-on-white is 1:1 and fails this.
    const MIN_CONTRAST = 4.5;

    it('keeps the empty state readable on the white content pane', () => {
      const { container } = renderThemedResults('light');
      const pane = requireEl(container, '.app-content');
      const empty = requireEl(container, '.results-empty');
      const background = getComputedStyle(pane).backgroundColor;
      const text = getComputedStyle(empty).color;

      expect(srgbLuminance(background)).toBeGreaterThan(0.8);
      expect(contrastRatio(text, background)).toBeGreaterThanOrEqual(
        MIN_CONTRAST
      );
    });

    it('keeps job properties readable on the white content pane', () => {
      const { container } = renderThemedResults('light', {
        jobs: { [JOB_ALPHA.jobID]: JOB_ALPHA },
      });
      const pane = requireEl(container, '.app-content');
      const jobId = requireEl(container, '.results-properties p');
      const background = getComputedStyle(pane).backgroundColor;
      const text = getComputedStyle(jobId).color;

      expect(contrastRatio(text, background)).toBeGreaterThanOrEqual(
        MIN_CONTRAST
      );
      expect(screen.getByText(/Job ID:.*JOB00001/)).toBeInTheDocument();
      expect(screen.getByText(/Owner:.*IBMUSER/)).toBeInTheDocument();
      expect(screen.getByText(/Status:.*OUTPUT/)).toBeInTheDocument();
      expect(screen.getByText(/# Files:.*3/)).toBeInTheDocument();
    });
  });
});
