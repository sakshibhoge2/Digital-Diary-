import { Component, type ErrorInfo, type ReactNode } from 'react';

type Props = { children: ReactNode; onError?: () => void };
type State = { failed: boolean };

export class WebGLErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('The 3D diary scene could not be rendered.', error, info.componentStack);
    this.props.onError?.();
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="webgl-fallback" role="status">
          <div className="fallback-diary" aria-hidden="true">D</div>
          <p className="eyebrow">A little note</p>
          <h2>Your diary is still here.</h2>
          <p>This browser could not start the 3D scene. Try enabling hardware acceleration or opening Dear Diary in a browser with WebGL support.</p>
        </div>
      );
    }
    return this.props.children;
  }
}
