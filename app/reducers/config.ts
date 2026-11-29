import type { ConfigFormAction } from '../actions/configForm';
import {
  SET_FTP_PASSWORD,
  SET_FTP_PORT,
  SET_FTP_USER_NAME,
  SET_FTPS_ALLOW_UNAUTHORIZED,
  SET_FTPS_ENABLED,
  SET_HOST_NAME,
} from '../constants';

export interface ConfigState {
  hostName: string;
  ftpPort: string;
  ftpUserName: string;
  /** Held in Redux for the controlled password input only.
   *  NOT included in FtpConfig IPC payloads — the actual credential used
   *  for FTP connections is stored in the main process via jes:setCredentials.
   */
  ftpPassword: string;
  /** When true, the FTP connection uses explicit FTPS (AUTH TLS). */
  ftpsEnabled: boolean;
  /**
   * When true with ftpsEnabled, skip TLS certificate verification.
   * Stays false unless the user opts in.
   */
  ftpsAllowUnauthorized: boolean;
}

const initialConfigState: ConfigState = {
  hostName: '',
  ftpPort: '21',
  ftpUserName: '',
  ftpPassword: '',
  ftpsEnabled: false,
  ftpsAllowUnauthorized: false,
};

export default function config(
  state: ConfigState = initialConfigState,
  action: ConfigFormAction
): ConfigState {
  const newState = { ...state };

  switch (action.type) {
    case SET_HOST_NAME:
      newState.hostName = action.hostName;
      break;
    case SET_FTP_PORT:
      newState.ftpPort = action.ftpPort;
      break;
    case SET_FTP_USER_NAME:
      newState.ftpUserName = action.ftpUserName;
      break;
    case SET_FTP_PASSWORD:
      newState.ftpPassword = action.ftpPassword;
      break;
    case SET_FTPS_ENABLED:
      newState.ftpsEnabled = action.ftpsEnabled;
      break;
    case SET_FTPS_ALLOW_UNAUTHORIZED:
      newState.ftpsAllowUnauthorized = action.ftpsAllowUnauthorized;
      break;
    default:
      return state;
  }
  return newState;
}
