import { describe, expect, it } from 'vitest';
import type { FtpConfig } from '../../app/keypunch';
import { createFtpClient, ftpAccessOptions } from '../../electron/jes';

function config(overrides: Partial<FtpConfig> = {}): FtpConfig {
  return {
    hostName: 'mainframe.example.com',
    ftpPort: '21',
    ftpUserName: 'IBMUSER',
    ftpsEnabled: false,
    ftpsAllowUnauthorized: false,
    ...overrides,
  };
}

describe('ftpAccessOptions', () => {
  it('keeps TLS and certificate checks off for a cleartext session', () => {
    const options = ftpAccessOptions(config(), 'IBMUSER', 'secret');
    expect(options.secure).toBe(false);
    expect(options.secureOptions).toBeUndefined();
  });

  it('does not disable verification when FTPS is on and the user has not opted in', () => {
    const options = ftpAccessOptions(
      config({ ftpsEnabled: true, ftpsAllowUnauthorized: false }),
      'IBMUSER',
      'secret'
    );
    expect(options.secure).toBe(true);
    expect(options.secureOptions).toBeUndefined();
  });

  it('disables verification only when FTPS is on and the user opts in', () => {
    const optedIn = ftpAccessOptions(
      config({ ftpsEnabled: true, ftpsAllowUnauthorized: true }),
      'IBMUSER',
      'secret'
    );
    expect(optedIn.secureOptions).toEqual({ rejectUnauthorized: false });

    // The checkbox alone must not turn verification off for plain FTP.
    const plain = ftpAccessOptions(
      config({ ftpsEnabled: false, ftpsAllowUnauthorized: true }),
      'IBMUSER',
      'secret'
    );
    expect(plain.secure).toBe(false);
    expect(plain.secureOptions).toBeUndefined();
  });
});

describe('FTP client timeout', () => {
  it('gives every client a 30 second timeout', () => {
    const client = createFtpClient();
    expect(client.ftp.timeout).toBe(30_000);
    client.close();
  });
});
