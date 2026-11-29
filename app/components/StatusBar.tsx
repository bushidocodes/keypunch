import { connect } from 'react-redux';
import { store } from '../index';
import type { RootState } from '../reducers';
import jes from '../utils/jesFtp';
import { testConnectivity } from '../utils/nativeDialogs';
import Indicator from './Indicator';

function mapStateToProps(state: RootState) {
  return {
    isConnected: state.results.isConnected,
    isConnecting: state.results.isConnecting,
    isSubmitted: state.results.isSubmitted,
    isSubmitting: state.results.isSubmitting,
    isRetrieved: state.results.isRetrieved,
    isRetrieving: state.results.isRetrieving,
    isDisconnected: state.results.isDisconnected,
    isDisconnecting: state.results.isDisconnecting,
    errorMessage: state.results.errorMessage,
  };
}

function mapDispatchToProps() {
  return {
    testConnectivity: (evt: React.MouseEvent) => {
      evt.preventDefault();
      testConnectivity();
    },
    jesConnect: (evt: React.MouseEvent) => {
      evt.preventDefault();
      jes.connect();
    },
    disconnect: (evt: React.MouseEvent) => {
      evt.preventDefault();
      jes.disconnect();
    },
    submitJob: async (evt: React.MouseEvent) => {
      evt.preventDefault();
      const confirmed = await window.keypunch.confirmSubmit();
      if (confirmed) {
        jes.submitJob(store.getState().editor.editorContent);
      }
    },
  };
}

type Props = ReturnType<typeof mapStateToProps> &
  ReturnType<typeof mapDispatchToProps>;

function StatusBar(props: Props) {
  return (
    <div className="status-bar">
      <button className="btn-test" onClick={props.testConnectivity}>
        TEST
      </button>

      {!props.isConnected ? (
        <button className="btn-connect" onClick={props.jesConnect}>
          CONNECT
        </button>
      ) : (
        <button className="btn-interrupt" onClick={props.disconnect}>
          INTERRUPT
        </button>
      )}

      {[
        {
          label: 'CONN',
          isLit: props.isConnected,
          isBlinking: props.isConnecting,
        },
        {
          label: 'SENT',
          isLit: props.isSubmitted,
          isBlinking: props.isSubmitting,
        },
        {
          label: 'RETR',
          isLit: props.isRetrieved,
          isBlinking: props.isRetrieving,
        },
        {
          label: 'DISC',
          isLit: props.isDisconnected,
          isBlinking: props.isDisconnecting,
        },
      ].map(({ label, isLit, isBlinking }) => (
        <div key={label} className="indicator-cell">
          {label}
          <br />
          <div className="indicator-light">
            <Indicator isLit={isLit} isBlinking={isBlinking} />
          </div>
        </div>
      ))}

      <button className="btn-load" onClick={props.submitJob}>
        LOAD
      </button>

      {props.errorMessage && (
        <span className="status-bar-error" title={props.errorMessage}>
          {props.errorMessage}
        </span>
      )}
    </div>
  );
}

export default connect(mapStateToProps, mapDispatchToProps)(StatusBar);
