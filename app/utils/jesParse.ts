// Pure parsers for z/OS FTP (JES / MVS) `LIST` output.
//
// Extracted verbatim from the inline parsing that used to live inside the
// `JES` class methods in `jesFtp.js`, so the exact same column-splitting and
// edge-case handling can be unit-tested without an FTP connection or the Redux
// store. `jesFtp.js` now imports these so there is a single source of truth.
//
// The mainframe returns space-delimited rows; the first row of a dataset/member
// listing is a header that must be dropped. A JESINTERFACELEVEL=1 job queue has
// no header. Level 2 starts with a JOBNAME/JOBID/OWNER/STATUS header. Both emit
// informational strings (e.g. an empty-queue message) that are not jobs.

// A single job parsed out of the JES held-queue listing.
export interface Job {
  owner: string;
  status: string;
  // The "N Spool Files" count, or null when the line carries no spool info.
  numberOfSpoolFiles: string | null;
  jobID: string;
  fullString: string;
}

// Jobs keyed by job ID, as returned by parseJobs.
export type JobMap = Record<string, Job>;

// Column attributes of a dataset row.
export interface DatasetAttributes {
  volume: string;
  unit: string;
  referred: string;
  ext: string;
  used: string;
  recfm: string;
  lrecl: string;
  blksz: string;
  dsorg: string;
  dsname: string;
}

// A dataset tree node (shaped for react-treebeard).
export interface Dataset {
  name: string;
  toggled: boolean;
  children: Member[];
  attributes: DatasetAttributes;
}

// Column attributes of a member row, tagged with its owning dataset.
export interface MemberAttributes {
  name: string;
  vvmm: string;
  created: string;
  changed: string;
  size: string;
  init: string;
  mod: string;
  id: string;
  dsorg: string;
  dsname: string;
}

// A member child-node belonging to a dataset.
export interface Member {
  name: string;
  attributes: MemberAttributes;
}

// Informational string the mainframe returns when the held queue is empty.
export const NO_JOBS_MESSAGE = 'No jobs found on Held queue';

// Parse the output of `LIST ''` while in FILETYPE=JES mode into a map keyed by
// job ID. Throws when the queue could not be read at all (mirrors the original
// behaviour, which treated an empty array as an error). Returns {} for the
// known empty-queue informational message.
//
// Level 1 rows are `owner jobID status [n Spool Files]`.
// Level 2 rows are `jobname jobID owner status class ...` under a header:
//   JOBNAME  JOBID    OWNER    STATUS CLASS
const JES_LEVEL2_HEADER = /^JOBNAME\s+JOBID\s+OWNER\s+STATUS\b/i;

function spoolFileCount(
  line: string,
  columns: string[],
  level2: boolean
): string | null {
  if (level2) {
    const match = /(\d+)\s+spool files/i.exec(line);
    return match?.[1] ?? null;
  }
  if (!line.includes('Spool Files')) return null;
  return columns[3] ?? null;
}

export function parseJobs(results: string[] | null | undefined): JobMap {
  if (!results || results.length === 0) {
    throw new Error('Unable to retrieve jobs from the mainframe JES Queue.');
  }
  if (results[0] === NO_JOBS_MESSAGE) {
    return {};
  }
  const firstLine = results[0] ?? '';
  const level2 = JES_LEVEL2_HEADER.test(firstLine.trim());
  const rows = level2 ? results.slice(1) : results;
  const jobs: JobMap = {};
  for (const job of rows) {
    const trimmed = job.trim();
    const jobSplit = trimmed.split(/ +/);
    const jobID = jobSplit[1] ?? '';
    jobs[jobID] = {
      owner: level2 ? (jobSplit[2] ?? '') : (jobSplit[0] ?? ''),
      status: level2 ? (jobSplit[3] ?? '') : (jobSplit[2] ?? ''),
      numberOfSpoolFiles: spoolFileCount(trimmed, jobSplit, level2),
      jobID,
      fullString: trimmed,
    };
  }
  return jobs;
}

// Parse the output of `LIST ''` while in FILETYPE=SEQ mode at the home
// qualifier into an array of dataset nodes (tree-ready for react-treebeard).
// The first row is a column header and is discarded. Throws when nothing came
// back at all (mirrors the original).
export function parseDatasets(results: string[] | null | undefined): Dataset[] {
  if (!results || results.length === 0) {
    throw new Error('Unable to list datasets.');
  }
  const rows = results.slice(1); // drop the header row
  return rows.map(datasetFromRow);
}

// A migrated or VSAM catalog row keeps the dataset name, but the volume
// marker replaces the usual ten columns, so a positional split lands the
// name in an earlier field. The member walk and the tree both use this.
function relocatedDatasetName(columns: string[]): string | null {
  const head = columns[0] ?? '';
  if (!/^migrated$/i.test(head) && head !== '*VSAM*') return null;
  const last = columns.length > 1 ? (columns[columns.length - 1] ?? '') : '';
  return last === head ? '' : last;
}

function datasetFromRow(row: string): Dataset {
  const columns = row.trim().split(/ +/);
  const relocated = relocatedDatasetName(columns);
  if (relocated !== null) {
    const volume = columns[0] ?? '';
    return {
      name: relocated,
      toggled: false,
      children: [],
      attributes: {
        volume,
        unit: '',
        referred: '',
        ext: '',
        used: '',
        recfm: '',
        lrecl: '',
        blksz: '',
        dsorg: '',
        dsname: relocated,
      },
    };
  }
  // Destructuring defaults cover short/ragged rows (mirrors parseMembers' `|| ''`).
  const [
    volume = '',
    unit = '',
    referred = '',
    ext = '',
    used = '',
    recfm = '',
    lrecl = '',
    blksz = '',
    dsorg = '',
    dsname = '',
  ] = columns;
  return {
    name: dsname,
    toggled: false,
    children: [],
    attributes: {
      volume,
      unit,
      referred,
      ext,
      used,
      recfm,
      lrecl,
      blksz,
      dsorg,
      dsname,
    },
  };
}

// Parse the output of `LIST ''` inside a partitioned dataset into an array of
// member child-nodes belonging to `dsname`. The first row is a header and is
// discarded. Missing columns default to '' exactly as the original did.
// The Changed column is a date, or a date plus a time. A time is its own
// whitespace token and would otherwise shift Size, Init, Mod, and Id.
const CHANGED_TIME = /^\d{1,2}:\d{2}(?::\d{2})?$/;

export function parseMembers(
  results: string[] | null | undefined,
  dsname: string
): Member[] {
  const rows = (results || []).slice(1); // drop the header row
  return rows.map((member) => {
    const memberSplit = member.trim().split(/ +/);
    const name = memberSplit[0] || '';
    const vvmm = memberSplit[1] || '';
    const created = memberSplit[2] || '';
    let cursor = 3;
    let changed = memberSplit[cursor] || '';
    cursor += 1;
    const maybeTime = memberSplit[cursor] || '';
    if (CHANGED_TIME.test(maybeTime)) {
      changed = `${changed} ${maybeTime}`;
      cursor += 1;
    }
    const size = memberSplit[cursor] || '';
    const init = memberSplit[cursor + 1] || '';
    const mod = memberSplit[cursor + 2] || '';
    const id = memberSplit[cursor + 3] || '';
    const dsorg = memberSplit[cursor + 4] || '';
    return {
      name,
      attributes: {
        name,
        vvmm,
        created,
        changed,
        size,
        init,
        mod,
        id,
        dsorg,
        dsname,
      },
    };
  });
}
