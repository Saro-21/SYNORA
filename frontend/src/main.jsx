import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

const rootEl = document.getElementById('root');

try {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
} catch (err) {
  console.error('[UrbanScan] Fatal render error:', err);
  rootEl.innerHTML = `
    <div style="
      background:#06090e;
      color:#ff3344;
      font-family:'Courier New',monospace;
      padding:40px;
      min-height:100vh;
      display:flex;
      flex-direction:column;
      align-items:center;
      justify-content:center;
      gap:16px;
    ">
      <div style="font-size:32px">⚠️</div>
      <div style="font-size:18px;font-weight:bold;letter-spacing:2px">URBANSCAN.AI — STARTUP ERROR</div>
      <div style="font-size:13px;color:#ffaa00;max-width:600px;text-align:center;line-height:1.8">
        The application failed to start. This is usually caused by missing environment variables.<br/>
        Check that VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set in your Vercel/Render dashboard.
      </div>
      <pre style="font-size:11px;color:#7a8aaa;background:#0f1318;padding:16px;border-radius:6px;max-width:700px;overflow:auto">${err?.message || String(err)}</pre>
    </div>
  `;
}
