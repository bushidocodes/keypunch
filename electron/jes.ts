// FTP/JES client used by the Electron main process.
//
// Each high-level op runs the full command chain and returns raw results
// (LIST -> string[], RETR -> string) or throws. The renderer still parses
// those rows for the UI. The dataset member walk uses parseDatasets so its
// keys match the tree. Public methods are called through the serial IPC
// queue in main.ts, so only one operation runs at a time.

import { type AccessOptions, Client, type FileInfo } from 'basic-ftp';
import { PassThrough, Writable } from 'stream';
import type { FtpConfig } from '../app/keypunch';
import { parseDatasets } from '../app/utils/jesParse';

// Identity of the socket we opened. Host, port, user, and TLS settings are
// applied only by access(), so a later change has to open a new socket.
interface FtpSessionKey {
  host: string;
  port: number;
  user: string;
  secure: boolean;
  rejectUnauthorized: boolean;
}

// z/OS answers this when a PDS has nothing in it. Other 550s (permission,
// missing dataset) are real failures and must not be reported as "no members".
const EMPTY_MEMBER_LIST = /no members found/i;

// basic-ftp's own default is also 30s. Pass it explicitly so a stalled LIST
// on the shared queue cannot leave the status lights blinking until restart.
export const FTP_TIMEOUT_MS = 30_000;

export function createFtpClient(): Client {
  return new Client(FTP_TIMEOUT_MS);
}

function isUnlistedVolume(volume: string): boolean {
  // Migrated and VSAM entries are not partitioned datasets. CWD into them
  // fails the whole listing (and a migrated CWD can recall the dataset).
  return /^migrated$/i.test(volume) || volume === '*VSAM*';
}

export function ftpAccessOptions(
  config: FtpConfig,
  username: string,
  password: string
): AccessOptions {
  // Certificate checks stay on unless the user opted in. The flag does
  // nothing for a cleartext session.
  const trustPrivateCa = config.ftpsEnabled && config.ftpsAllowUnauthorized;
  return {
    host: config.hostName,
    port: Number(config.ftpPort),
    user: username,
    password,
    secure: config.ftpsEnabled,
    ...(trustPrivateCa ? { secureOptions: { rejectUnauthorized: false } } : {}),
  };
}

function sessionKey(config: FtpConfig, username: string): FtpSessionKey {
  const secure = config.ftpsEnabled;
  return {
    host: config.hostName,
    port: Number(config.ftpPort),
    user: username,
    secure,
    rejectUnauthorized: !(secure && config.ftpsAllowUnauthorized),
  };
}

function sameSession(prev: FtpSessionKey | null, next: FtpSessionKey): boolean {
  if (!prev) return false;
  return (
    prev.host === next.host &&
    prev.port === next.port &&
    prev.user === next.user &&
    prev.secure === next.secure &&
    prev.rejectUnauthorized === next.rejectUnauthorized
  );
}

function isEmptyMemberList(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return EMPTY_MEMBER_LIST.test(message);
}

export class JES {
  private ftp: Client;
  // Credentials are stored here after the renderer calls jes:setCredentials.
  // They are intentionally NOT carried in FtpConfig (the per-call IPC payload)
  // so the password is not re-transmitted on every pollJobs / listDatasets call.
  private _username = '';
  private _password = '';
  private _session: FtpSessionKey | null = null;
  // Directory from PWD just after login. z/OS rejects a literal CWD ~, so
  // this is the path we CWD back to after listing a dataset.
  private _homePath: string | null = null;

  constructor() {
    this.ftp = createFtpClient();
  }

  private _dropClient(): void {
    try {
      this.ftp.close();
    } catch {
      /* socket already gone */
    }
    this.ftp = createFtpClient();
    this._session = null;
    this._homePath = null;
  }

  // A failed command can leave the control connection mid-dataset or half
  // closed. Drop it so the next call logs in again instead of reusing it.
  private async _guard<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      this._dropClient();
      throw err;
    }
  }

  private async _ensureConnected(config: FtpConfig): Promise<void> {
    const next = sessionKey(config, this._username);
    if (!this.ftp.closed && sameSession(this._session, next)) return;

    if (!this.ftp.closed) this.ftp.close();
    this.ftp = createFtpClient();
    this._session = null;
    this._homePath = null;
    await this.ftp.access(
      ftpAccessOptions(config, this._username, this._password)
    );
    this._homePath = await this.ftp.pwd();
    this._session = next;
  }

  private async _returnHome(): Promise<void> {
    if (this.ftp.closed) return;
    if (!this._homePath) {
      throw new Error('FTP session has no saved home path.');
    }
    await this.ftp.cd(this._homePath);
  }

  private async _setEncoding(type: string): Promise<void> {
    if (type === 'ascii') await this.ftp.send('TYPE A');
  }

  private async _setFiletype(filetype: string): Promise<void> {
    if (filetype === 'jes' || filetype === 'seq') {
      await this.ftp.send('SITE FILETYPE=' + filetype.toUpperCase());
    }
  }

  // basic-ftp parses LIST into FileInfo objects, but the renderer parsers
  // (jesParse.ts) expect raw z/OS MVS listing strings.  Override parseList
  // temporarily so list() collects the raw text instead of parsing it.
  private async _rawList(): Promise<string[]> {
    let rawLines: string[] = [];
    const saved = this.ftp.parseList;
    this.ftp.parseList = (raw: string): FileInfo[] => {
      rawLines = raw.split(/\r?\n/).filter(Boolean);
      return [];
    };
    try {
      await this.ftp.list();
    } finally {
      this.ftp.parseList = saved;
    }
    return rawLines;
  }

  private async _downloadToString(remotePath: string): Promise<string> {
    const chunks: Buffer[] = [];
    const dest = new Writable({
      write(chunk: Buffer, _enc: string, cb: () => void) {
        chunks.push(chunk);
        cb();
      },
    });
    await this.ftp.downloadTo(dest, remotePath);
    return Buffer.concat(chunks).toString();
  }

  // CWD into a dataset and LIST it. An empty PDS is an empty member list.
  // Any other failure propagates. Always CWD back to the login directory.
  private async _listMembersOf(dsname: string): Promise<string[]> {
    try {
      await this.ftp.cd(dsname);
      return await this._rawList();
    } catch (err) {
      if (!isEmptyMemberList(err)) throw err;
      return [];
    } finally {
      await this._returnHome();
    }
  }

  setCredentials(username: string, password: string): void {
    this._username = username;
    this._password = password;
  }

  async connect(config: FtpConfig): Promise<string> {
    return this._guard(async () => {
      await this._ensureConnected(config);
      return 'connected';
    });
  }

  async disconnect(): Promise<string> {
    if (this.ftp.closed && !this._session) return 'disconnected';
    this._dropClient();
    return 'disconnected';
  }

  async pollJobs(config: FtpConfig): Promise<string[]> {
    return this._guard(async () => {
      await this._ensureConnected(config);
      await this._setEncoding('ascii');
      await this._setFiletype('jes');
      return this._rawList();
    });
  }

  async submitJob(config: FtpConfig, contentString: string): Promise<string> {
    return this._guard(async () => {
      await this._ensureConnected(config);
      await this._setEncoding('ascii');
      await this._setFiletype('jes');
      const src = new PassThrough();
      src.end(Buffer.from(contentString));
      await this.ftp.uploadFrom(src, '/');
      return 'submitted';
    });
  }

  async retrieveJob(config: FtpConfig, jobID: string): Promise<string> {
    return this._guard(async () => {
      await this._ensureConnected(config);
      await this._setEncoding('ascii');
      await this._setFiletype('jes');
      return this._downloadToString(jobID + '.x');
    });
  }

  async deleteJob(config: FtpConfig, jobID: string): Promise<string> {
    return this._guard(async () => {
      await this._ensureConnected(config);
      await this._setEncoding('ascii');
      await this._setFiletype('jes');
      await this.ftp.remove(jobID);
      return 'deleted';
    });
  }

  async listDatasets(config: FtpConfig): Promise<string[]> {
    return this._guard(async () => {
      await this._ensureConnected(config);
      await this._setEncoding('ascii');
      await this._setFiletype('seq');
      await this._returnHome();
      return this._rawList();
    });
  }

  async listMembers(config: FtpConfig, dsname: string): Promise<string[]> {
    return this._guard(async () => {
      await this._ensureConnected(config);
      await this._setEncoding('ascii');
      await this._setFiletype('seq');
      return this._listMembersOf(dsname);
    });
  }

  async retrieveMember(
    config: FtpConfig,
    dsname: string,
    member: string
  ): Promise<string> {
    return this._guard(async () => {
      await this._ensureConnected(config);
      await this._setEncoding('ascii');
      await this._setFiletype('seq');
      try {
        await this._returnHome();
        await this.ftp.cd(dsname);
        return await this._downloadToString(member);
      } finally {
        await this._returnHome();
      }
    });
  }

  async listDatasetsWithMembers(config: FtpConfig): Promise<{
    datasetRows: string[];
    memberRowsByDs: Record<string, string[]>;
  }> {
    return this._guard(async () => {
      await this._ensureConnected(config);
      await this._setEncoding('ascii');
      await this._setFiletype('seq');
      await this._returnHome();

      const datasetRows = await this._rawList();

      // Same names the tree will show. A migrated or *VSAM* row does not
      // have the dsname in whitespace column 9.
      const datasets =
        datasetRows.length === 0 ? [] : parseDatasets(datasetRows);
      const memberRowsByDs: Record<string, string[]> = {};
      for (const dataset of datasets) {
        const dsname = dataset.attributes.dsname;
        if (!dsname) continue;
        memberRowsByDs[dsname] = isUnlistedVolume(dataset.attributes.volume)
          ? []
          : await this._listMembersOf(dsname);
      }

      return { datasetRows, memberRowsByDs };
    });
  }
}
