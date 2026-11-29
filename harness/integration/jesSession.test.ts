// Session behaviour of the main-process JES client against the mock z/OS FTP
// server: saved PWD instead of CWD ~, reconnect when host/user/TLS changes,
// and drop the socket after a failed command.

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import type { FtpConfig } from '../../app/keypunch';
import { parseDatasets } from '../../app/utils/jesParse';
import { JES } from '../../electron/jes';
import { createMockJesServer } from '../mock-server';

const srv = createMockJesServer();
let port: number;
let jes: JES;

beforeAll(async () => {
  port = await srv.listen();
});
afterAll(async () => {
  await srv.close();
});
beforeEach(() => {
  srv.reseed();
  jes = new JES();
  jes.setCredentials('IBMUSER', 'secret');
});
afterEach(async () => {
  await jes.disconnect();
});

function cfg(overrides: Partial<FtpConfig> = {}): FtpConfig {
  return {
    hostName: '127.0.0.1',
    ftpPort: String(port),
    ftpUserName: 'IBMUSER',
    ftpsEnabled: false,
    ftpsAllowUnauthorized: false,
    ...overrides,
  };
}

describe('JES FTP session', () => {
  it('reuses one socket when host, port, user, and TLS do not change', async () => {
    const before = srv.connections();
    await jes.pollJobs(cfg());
    await jes.pollJobs(cfg());
    expect(srv.connections() - before).toBe(1);
  });

  it('reconnects when the port changes', async () => {
    await jes.pollJobs(cfg());
    const other = createMockJesServer();
    const otherPort = await other.listen();
    try {
      await jes.pollJobs(cfg({ ftpPort: String(otherPort) }));
      expect(other.connections()).toBe(1);
    } finally {
      // close() waits until the control connection ends.
      await jes.disconnect();
      await other.close();
    }
  });

  it('reconnects when the logged-in user changes', async () => {
    const before = srv.connections();
    await jes.pollJobs(cfg());
    jes.setCredentials('OTHER', 'secret');
    await jes.pollJobs(cfg());
    expect(srv.connections() - before).toBe(2);
  });

  it('opens a new socket when FTPS is turned on instead of keeping cleartext', async () => {
    await jes.pollJobs(cfg());
    const before = srv.connections();
    await expect(jes.pollJobs(cfg({ ftpsEnabled: true }))).rejects.toThrow();
    expect(srv.connections()).toBeGreaterThan(before);
  });

  it('logs in again after a failed command', async () => {
    const before = srv.connections();
    await jes.pollJobs(cfg());
    await expect(jes.deleteJob(cfg(), 'NOPE')).rejects.toThrow(/not found/);
    await jes.pollJobs(cfg());
    expect(srv.connections() - before).toBe(2);
  });

  it('returns to the login directory after listing datasets, and only swallows an empty PDS', async () => {
    const listed = await jes.listDatasetsWithMembers(cfg());
    expect(listed.memberRowsByDs['IBMUSER.SOURCE']?.join('\n')).toContain(
      'HELLO'
    );
    expect(listed.memberRowsByDs['IBMUSER.JCL']).toEqual([]);

    // A second listing must still be the dataset index. CWD ~ used to fail
    // and leave the session inside the last PDS, so this came back empty.
    const rows = await jes.listDatasets(cfg());
    expect(rows.some((row) => row.includes('IBMUSER.SOURCE'))).toBe(true);
    expect(rows.some((row) => row.includes('IBMUSER.JCL'))).toBe(true);

    await expect(jes.listMembers(cfg(), 'IBMUSER.DENIED')).rejects.toThrow(
      /Permission denied/
    );
  });

  it('walks members under the name parseDatasets gives migrated and VSAM rows', async () => {
    const state = srv.state();
    state.datasets.push('Migrated IBMUSER.MIGRAT');
    state.datasets.push('*VSAM* IBMUSER.VSAM.CLUSTER');
    const listed = await jes.listDatasetsWithMembers(cfg());
    const names = parseDatasets(listed.datasetRows)
      .map((dataset) => dataset.attributes.dsname)
      .filter((name) => name.length > 0);
    expect(names).toEqual(
      expect.arrayContaining([
        'IBMUSER.SOURCE',
        'IBMUSER.JCL',
        'IBMUSER.MIGRAT',
        'IBMUSER.VSAM.CLUSTER',
      ])
    );
    expect(Object.keys(listed.memberRowsByDs)).toEqual(
      expect.arrayContaining(names)
    );
    expect(listed.memberRowsByDs['IBMUSER.MIGRAT']).toEqual([]);
    expect(listed.memberRowsByDs['IBMUSER.VSAM.CLUSTER']).toEqual([]);
    expect(listed.memberRowsByDs['IBMUSER.SOURCE']?.join('\n')).toContain(
      'HELLO'
    );
  });
});
