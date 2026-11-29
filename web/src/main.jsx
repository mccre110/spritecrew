import { Component } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

// If something goes wrong while drawing the app, say so and offer a reload instead of a blank page.
class Boundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="center-card" role="alert">
        <h1>Something went wrong on this page</h1>
        <p className="muted">Your teammates and messages are safe on the server. Reloading usually fixes it.</p>
        <p className="muted small">
          <code>{String(this.state.error.message || this.state.error)}</code>
        </p>
        <button className="primary" onClick={() => location.reload()}>
          Reload
        </button>
      </div>
    );
  }
}

createRoot(document.getElementById('root')).render(
  <Boundary>
    <App />
  </Boundary>,
);
