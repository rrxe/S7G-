import './polyfills';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { TonConnectUIProvider } from '@tonconnect/ui-react';
import App from './App';
import BrandEmblem from './components/BrandEmblem';
import './app.css';

const manifestUrl = import.meta.env.VITE_TONCONNECT_MANIFEST_URL || `${window.location.origin}/tonconnect-manifest.json`;

class StartupErrorBoundary extends React.Component<React.PropsWithChildren, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) { return { error }; }

  componentDidCatch(error: Error) {
    console.error('[S7G] Mini App render failed:', error);
  }

  render() {
    if (this.state.error) {
      return (
        <main className="boot boot-error" style={{ minHeight: '100svh' }}>
          <div className="brand-mark"><BrandEmblem /></div>
          <div className="boot-title">S7G MINING</div>
          <h2>App startup error</h2>
          <p>{this.state.error.message || 'The application could not start.'}</p>
          <button className="primary-btn" onClick={() => window.location.reload()}>Reload app</button>
          <small className="boot-foot">SEND THIS ERROR TO S7G SUPPORT</small>
        </main>
      );
    }
    return this.props.children;
  }
}

window.addEventListener('error', event => console.error('[S7G] Browser error:', event.message, event.filename, event.lineno));
window.addEventListener('unhandledrejection', event => console.error('[S7G] Unhandled promise:', event.reason));

ReactDOM.createRoot(document.getElementById('root')!).render(
  <StartupErrorBoundary>
    <TonConnectUIProvider manifestUrl={manifestUrl}>
      <App />
    </TonConnectUIProvider>
  </StartupErrorBoundary>
);
