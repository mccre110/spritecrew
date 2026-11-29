import { Component } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '@/components/ui/button';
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
      <div className="center-card grid min-h-dvh place-items-center p-6" role="alert">
        <div className="flex max-w-md flex-col gap-3 rounded-xl border bg-card p-6 shadow-sm">
          <h1 className="text-xl font-semibold">Something went wrong on this page</h1>
          <p className="text-muted-foreground">Your teammates and messages are safe on the server. Reloading usually fixes it.</p>
          <p className="text-sm text-muted-foreground">
            <code>{String(this.state.error.message || this.state.error)}</code>
          </p>
          <div>
            <Button onClick={() => location.reload()}>Reload</Button>
          </div>
        </div>
      </div>
    );
  }
}

createRoot(document.getElementById('root')).render(
  <Boundary>
    <App />
  </Boundary>,
);
