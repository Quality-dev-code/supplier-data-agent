import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './style.css';

class AppErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.error('Supplier Data Agent render error:', error, info); }
  render() {
    if (this.state.error) return <main style={{minHeight:'100vh',display:'grid',placeItems:'center',padding:24,background:'#f4f6f3',fontFamily:'Arial,sans-serif'}}>
      <section style={{maxWidth:620,background:'#fff',padding:28,borderRadius:14,border:'1px solid #e5ebe5'}}>
        <h1 style={{color:'#14251f'}}>Supplier Data Agent could not load</h1>
        <p style={{color:'#526159'}}>The website is published, but the app encountered a browser-side error.</p>
        <pre style={{whiteSpace:'pre-wrap',background:'#f1f4f0',padding:14,borderRadius:8,color:'#8b3328'}}>{String(this.state.error?.message || this.state.error)}</pre>
        <p style={{color:'#7b8982',fontSize:13}}>Please share this error with support so the issue can be fixed.</p>
      </section>
    </main>;
    return this.props.children;
  }
}

const rootElement = document.getElementById('root');
if (rootElement) {
  rootElement.innerHTML = '<div style="min-height:100vh;display:grid;place-items:center;font:14px Arial,sans-serif;color:#526159;background:#f4f6f3">Loading Supplier Data Agent…</div>';
  createRoot(rootElement).render(
    <AppErrorBoundary><React.StrictMode><App /></React.StrictMode></AppErrorBoundary>
  );
} else {
  document.body.innerHTML = '<p style="font:16px Arial;padding:30px">Application root element was not found. Please contact support.</p>';
}