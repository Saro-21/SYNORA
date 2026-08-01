import React, { useState, useEffect, useRef } from 'react';
import { Doughnut, Bar } from 'react-chartjs-2';
import {
  Chart as ChartJS,
  ArcElement,
  Tooltip,
  Legend,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  PointElement,
  LineElement
} from 'chart.js';
import { TN_DISTRICTS_MAP, TN_DISTRICT_NAMES, SEV_COLORS, SEV_LABELS } from './districtsData';
import TamilNaduMap from './TamilNaduMap';
import { runYOLODetection } from './yoloService';
import { supabase, supabaseConfigured } from './supabaseClient';

ChartJS.register(
  ArcElement,
  Tooltip,
  Legend,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  PointElement,
  LineElement
);

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:3001/api';
const WS_URL   = import.meta.env.VITE_WS_URL   || 'ws://localhost:3001';

// Full issue taxonomy — grouped for the Report Incident dropdown
const ISSUE_CATEGORIES = {
  'Infrastructure Issues': [
    'Graffiti Vandalism',
    'Public Property Damage',
    'Broken Streetlights',
    'Damaged Signboards',
    'Damaged Traffic Signals',
    'Road Cracks',
    'Potholes',
  ],
  'Environmental Issues': [
    'Illegal Dumping',
    'Overflowing Dustbins',
    'Waste Accumulation',
    'Water Leakage',
    'Drainage Problems',
  ],
  'Public Safety Issues': [
    'Obstructed Roads',
    'Infrastructure Hazards',
    'Unsafe Public Areas',
  ],
  'Criminal Issues': [
    'Crime (General)',
    'Murder',
    'Rape',
  ],
};

const CRIMINAL_TYPES = ISSUE_CATEGORIES['Criminal Issues'];

// Helper: fetch with Supabase JWT attached automatically
async function authFetch(url, options = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  return fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
}

export default function App() {
  // Supabase session — null until the auth state resolves
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false); // prevents flash of auth screen
  const [authMode, setAuthMode] = useState('login'); // 'login' or 'signup'
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authInfo, setAuthInfo] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Listen for Supabase auth state changes (login, logout, token refresh)
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      setAuthReady(true);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);

  // Manual Report form state
  const [reportName, setReportName] = useState('');
  const [reportPlace, setReportPlace] = useState('Chennai');
  const [reportPhone, setReportPhone] = useState('');
  const [reportDescription, setReportDescription] = useState('');
  const [reportSeverity, setReportSeverity] = useState('medium');
  const [reportType, setReportType] = useState('Graffiti Vandalism');
  const [reportPhoto, setReportPhoto] = useState(null);
  const [reportPhotoPreview, setReportPhotoPreview] = useState(null);
  const [reportSubmitting, setReportSubmitting] = useState(false);

  const [view, setView] = useState('incidents');
  const [incidents, setIncidents] = useState([]);
  const [stats, setStats] = useState({
    total: 0,
    unassigned: 0,
    highCrit: 0,
    resolved: 0,
    rate: 0,
    avgConf: 0,
    critical: 0
  });
  const [activeFilter, setActiveFilter] = useState('all');
  const [activeIncidentId, setActiveIncidentId] = useState(null);
  const [activeDistrict, setActiveDistrict] = useState(null);
  const [districtSearch, setDistrictSearch] = useState('');
  const [districtData, setDistrictData] = useState(null);
  const [districtsList, setDistrictsList] = useState([]);
  
  // Realtime clock & sync
  const [syncTime, setSyncTime] = useState('--:--:--');
  const [gridRef, setGridRef] = useState('11.12°N / 78.65°E');
  const [isLive, setIsLive] = useState(true);

  // Export state
  const [exportOpen, setExportOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState('csv');
  const [exportSeverity, setExportSeverity] = useState('all');
  const [exportStatus, setExportStatus] = useState('all');
  const [exportDistrict, setExportDistrict] = useState('all');
  const [exportPreviewCount, setExportPreviewCount] = useState(0);
  const [exportPreviewText, setExportPreviewText] = useState('');
  const [toastMessage, setToastMessage] = useState('');
  const [newFlashId, setNewFlashId] = useState(null);

  // Map tooltip state
  const [mapTooltip, setMapTooltip] = useState({ show: false, x: 0, y: 0, district: '', count: 0, severity: '' });

  // Analytics view state
  const [analyticsData, setAnalyticsData] = useState(null);
  const [yoloResult, setYoloResult] = useState(null);

  // Camera access state
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [cameraStream, setCameraStream] = useState(null);
  const videoRef = useRef(null);
  const [criticalAlert, setCriticalAlert] = useState(null); // { id, type, district, timestamp }

  const socketRef = useRef(null);

  // --- Clock Tick ---
  useEffect(() => {
    const timer = setInterval(() => {
      const t = new Date().toTimeString().slice(0, 8);
      setSyncTime(t);
      const lat = (11.12 + Math.random() * 0.01 - 0.005).toFixed(2);
      const lng = (78.65 + Math.random() * 0.01 - 0.005).toFixed(2);
      setGridRef(`${lat}°N / ${lng}°E`);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // --- WebSocket Connection ---
  useEffect(() => {
    const connectWS = () => {
      const ws = new WebSocket(WS_URL);
      socketRef.current = ws;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          
          if (msg.type === 'INIT') {
            setIncidents(msg.payload.incidents);
            setStats(msg.payload.stats);
            if (msg.payload.incidents.length > 0 && !activeIncidentId) {
              setActiveIncidentId(msg.payload.incidents[0].id);
            }
          } else if (msg.type === 'NEW_INCIDENT') {
            if (isLive) {
              setIncidents((prev) => {
                const next = [msg.payload, ...prev];
                if (next.length > 48) next.pop();
                return next;
              });
              setNewFlashId(msg.payload.id);
              setTimeout(() => setNewFlashId(null), 1500);
              // If criminal incident, trigger critical alert banner
              if (['Crime (General)', 'Murder', 'Rape'].includes(msg.payload?.type) || msg.payload?.severity === 'critical') {
                setCriticalAlert({
                  id: msg.payload.id,
                  type: msg.payload.type,
                  district: msg.payload.district,
                  timestamp: new Date().toLocaleTimeString(),
                });
              }
            }
          } else if (msg.type === 'STATS_UPDATE') {
            setStats(msg.payload);
          } else if (msg.type === 'STATUS_CHANGED') {
            setIncidents((prev) =>
              prev.map((i) => (i.id === msg.payload.id ? { ...i, status: msg.payload.status } : i))
            );
          }
        } catch (err) {
          console.error('Error handling WebSocket message:', err);
        }
      };

      ws.onclose = () => {
        console.log('WS closed. Reconnecting in 3s...');
        setTimeout(connectWS, 3000);
      };
    };

    connectWS();
    return () => {
      if (socketRef.current) socketRef.current.close();
    };
  }, [isLive]);

  // --- Fetch Initial Data / Update view dependencies ---
  const fetchIncidents = async () => {
    try {
      const res = await authFetch(`${API_BASE}/incidents`);
      const data = await res.json();
      setIncidents(data.incidents || []);
      if (data.incidents?.length > 0 && !activeIncidentId) {
        setActiveIncidentId(data.incidents[0].id);
      }
    } catch (e) {
      console.error('Failed to fetch incidents', e);
    }
  };

  useEffect(() => {
    fetchIncidents();
  }, []);

  // Fetch districts list for search page
  const fetchDistricts = async (search = '') => {
    try {
      const res = await authFetch(`${API_BASE}/districts?search=${encodeURIComponent(search)}`);
      const data = await res.json();
      setDistrictsList(data.districts || []);
    } catch (e) {
      console.error('Failed to fetch districts', e);
    }
  };

  useEffect(() => {
    if (view === 'districts') {
      fetchDistricts(districtSearch);
    }
  }, [view, districtSearch, incidents]);

  // Fetch single district detail when activeDistrict changes
  useEffect(() => {
    const fetchDistrictDetail = async () => {
      if (!activeDistrict) return;
      try {
        const res = await authFetch(`${API_BASE}/districts/${encodeURIComponent(activeDistrict)}`);
        const data = await res.json();
        setDistrictData(data);
      } catch (e) {
        console.error('Failed to fetch district detail', e);
      }
    };
    fetchDistrictDetail();
  }, [activeDistrict, incidents]);

  // Fetch analytics payload
  useEffect(() => {
    const fetchAnalytics = async () => {
      if (view !== 'analytics') return;
      try {
        const res = await authFetch(`${API_BASE}/analytics`);
        const data = await res.json();
        setAnalyticsData(data);
      } catch (e) {
        console.error('Failed to fetch analytics', e);
      }
    };
    fetchAnalytics();
  }, [view, incidents]);

  // Run YOLO Object Detection on active incident camera stream
  useEffect(() => {
    if (activeIncidentId) {
      // Simulate detection call
      const res = runYOLODetection();
      setYoloResult(res);
    } else {
      setYoloResult(null);
    }
  }, [activeIncidentId]);

  // Clean up camera stream when component unmounts or camera is deactivated
  useEffect(() => {
    return () => {
      if (cameraStream) {
        cameraStream.getTracks().forEach(track => track.stop());
      }
    };
  }, [cameraStream]);

  // --- Status Update Handler ---
  const handleStatusChange = async (incId, newStatus) => {
    try {
      const res = await authFetch(`${API_BASE}/incidents/${incId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: newStatus })
      });
      const data = await res.json();
      if (data.success) {
        setIncidents((prev) =>
          prev.map((i) => (i.id === incId ? { ...i, status: newStatus } : i))
        );
        // WS will trigger stats update, but let's refresh list
        fetchIncidents();
      }
    } catch (e) {
      console.error('Failed to update status', e);
    }
  };

  // --- Map logic ---
  const districtCounts = React.useMemo(() => {
    const counts = {};
    incidents.forEach((i) => {
      counts[i.district] = (counts[i.district] || 0) + 1;
    });
    return counts;
  }, [incidents]);

  const activeIncident = incidents.find((i) => i.id === activeIncidentId);

  // --- Filter Feed ---
  const filteredIncidents = React.useMemo(() => {
    const order = { critical: 0, high: 1, medium: 2, low: 3 };
    let list = [...incidents];
    if (activeFilter === 'unresolved') {
      list = list.filter((i) => i.status !== 'RESOLVED');
    } else if (activeFilter !== 'all') {
      list = list.filter((i) => i.severity === activeFilter);
    }
    return list.sort((a, b) => order[a.severity] - order[b.severity]);
  }, [incidents, activeFilter]);

  // --- Export modal updates ---
  const fetchExportPreview = async () => {
    try {
      const params = new URLSearchParams({
        format: exportFormat,
        severity: exportSeverity,
        status: exportStatus,
        district: exportDistrict
      });
      const res = await authFetch(`${API_BASE}/export?${params.toString()}`);
      if (exportFormat === 'csv') {
        const text = await res.text();
        const lines = text.split('\n');
        setExportPreviewText(lines.slice(0, 6).join('\n'));
        setExportPreviewCount(lines.length - 2); // Exclude header & empty final line
      } else {
        const json = await res.json();
        if (exportFormat === 'geojson') {
          setExportPreviewCount(json.features?.length || 0);
          setExportPreviewText(JSON.stringify(json, null, 2).slice(0, 600) + '\n...');
        } else {
          setExportPreviewCount(json.length || 0);
          setExportPreviewText(JSON.stringify(json, null, 2).slice(0, 600) + '\n...');
        }
      }
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    if (exportOpen) {
      fetchExportPreview();
    }
  }, [exportOpen, exportFormat, exportSeverity, exportStatus, exportDistrict]);

  const triggerDownload = async () => {
    const params = new URLSearchParams({
      format: exportFormat,
      severity: exportSeverity,
      status: exportStatus,
      district: exportDistrict
    });
    try {
      const res = await authFetch(`${API_BASE}/export?${params.toString()}`);
      const blob = await res.blob();
      const ext = exportFormat === 'geojson' ? 'geojson' : exportFormat === 'json' ? 'json' : 'csv';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `synora_incidents.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast('⚠️ Export failed. Please try again.');
      return;
    }
    setExportOpen(false);
    showToast(`✓ Export initiated for ${exportFormat.toUpperCase()}`);
  };

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    if (!authEmail || !authPassword) {
      setAuthError('Please fill in all fields');
      return;
    }
    if (authPassword.length < 6) {
      setAuthError('Passcode must be at least 6 characters');
      return;
    }
    setAuthError('');
    setAuthLoading(true);
    try {
      if (authMode === 'login') {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: authEmail,
          password: authPassword,
        });

        if (error) {
          // Friendly messages for common Supabase error codes
          if (error.message.toLowerCase().includes('email not confirmed')) {
            setAuthError('');
            setAuthInfo('Your email is not confirmed yet. Check your inbox for a confirmation link, or resend it below.');
          } else if (error.message.toLowerCase().includes('invalid login credentials') || error.message.toLowerCase().includes('invalid credentials')) {
            setAuthError('Incorrect email or passcode. Please try again.');
          } else {
            setAuthError(error.message);
          }
        }
        // on success onAuthStateChange fires and sets user automatically
      } else {
        // SIGN UP
        const { data, error } = await supabase.auth.signUp({
          email: authEmail,
          password: authPassword,
        });

        if (error) {
          if (error.message.toLowerCase().includes('security purposes') || error.message.toLowerCase().includes('after')) {
            // Rate limit — user already signed up, just need to confirm email
            setAuthError('');
            setAuthInfo('Account already created. Check your email inbox for the confirmation link, then log in.');
            setAuthMode('login');
          } else if (error.message.toLowerCase().includes('already registered') || error.message.toLowerCase().includes('user already')) {
            setAuthError('');
            setAuthInfo('This email is already registered. Please log in instead.');
            setAuthMode('login');
          } else {
            setAuthError(error.message);
          }
        } else if (data?.user && !data?.session) {
          // Supabase email confirmation required
          setAuthError('');
          setAuthInfo('Account created! Check your email inbox for a confirmation link before logging in.');
          setAuthMode('login');
        } else if (data?.session) {
          // Email confirmation disabled in Supabase — logged in immediately
          showToast('✓ Account created and logged in successfully!');
        }
      }
    } catch (err) {
      setAuthError('Unexpected error. Please try again.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleResendConfirmation = async () => {
    if (!authEmail) {
      setAuthError('Enter your email address above first.');
      return;
    }
    setAuthLoading(true);
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: authEmail,
      });
      if (error) {
        setAuthError(error.message);
      } else {
        setAuthInfo('Confirmation email resent! Check your inbox (and spam folder).');
      }
    } catch {
      setAuthError('Failed to resend. Please try again.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    // onAuthStateChange sets user to null automatically
  };

  const handlePhotoChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      setReportPhoto(file);
      const reader = new FileReader();
      reader.onloadend = () => {
        setReportPhotoPreview(reader.result);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleReportSubmit = async (e) => {
    e.preventDefault();
    if (!reportName || !reportPhone || !reportDescription) {
      showToast('⚠️ Please fill out all required fields');
      return;
    }
    setReportSubmitting(true);
    try {
      const res = await authFetch(`${API_BASE}/incidents`, {
        method: 'POST',
        body: JSON.stringify({
          name: reportName,
          place: reportPlace,
          phone: reportPhone,
          description: reportDescription,
          severity: reportSeverity,
          type: reportType
        })
      });
      const data = await res.json();
      if (data.success) {
        showToast('✓ Incident reported successfully!');
        if (CRIMINAL_TYPES.includes(reportType)) {
          setCriticalAlert({
            id: data.incident?.id || 'NEW',
            type: reportType,
            district: reportPlace,
            timestamp: new Date().toLocaleTimeString(),
          });
        }
        // Reset form
        setReportName('');
        setReportPhone('');
        setReportDescription('');
        setReportPhoto(null);
        setReportPhotoPreview(null);
        // Switch view to incidents list
        setView('incidents');
      } else {
        showToast(`⚠️ ${data.error || 'Failed to submit report'}`);
      }
    } catch (err) {
      showToast('⚠️ Connection failed. Please try again.');
    } finally {
      setReportSubmitting(false);
    }
  };

  const toggleCamera = async () => {
    if (cameraActive) {
      // Stop the stream
      if (cameraStream) {
        cameraStream.getTracks().forEach(track => track.stop());
        setCameraStream(null);
      }
      setCameraActive(false);
      setCameraError('');
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        setCameraStream(stream);
        setCameraActive(true);
        setCameraError('');
        // Attach stream to video element after render
        setTimeout(() => {
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            videoRef.current.play().catch(() => {});
          }
        }, 100);
      } catch (err) {
        setCameraError(
          err.name === 'NotAllowedError'
            ? 'Camera access denied. Please allow camera permissions in your browser.'
            : err.name === 'NotFoundError'
            ? 'No camera device found on this device.'
            : `Camera error: ${err.message}`
        );
      }
    }
  };

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), 3000);
  };

  if (!authReady) {
    // Briefly hold rendering until Supabase resolves the existing session
    return (
      <div className="auth-container">
        <div className="auth-background-glow"></div>
        <div className="auth-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '200px' }}>
          <span style={{ color: 'var(--text3)', fontFamily: "'Share Tech Mono', monospace", fontSize: '13px' }}>INITIALIZING SECURE SESSION...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="auth-container">
        <div className="auth-background-glow"></div>
        <div className="auth-card">
          {!supabaseConfigured && (
            <div style={{
              background: 'rgba(255,170,0,0.1)',
              border: '1px solid rgba(255,170,0,0.4)',
              borderRadius: '6px',
              padding: '10px 14px',
              marginBottom: '16px',
              fontSize: '11px',
              fontFamily: "'Share Tech Mono', monospace",
              color: '#ffaa00',
              lineHeight: '1.7',
            }}>
              ⚠️ CONFIGURATION ERROR<br/>
              VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY is not set.<br/>
              Add these environment variables in your Vercel / Render dashboard and redeploy.
            </div>
          )}
          <div className="auth-header">
            <div className="auth-logo">
              <svg viewBox="0 0 20 20" fill="none" width="40" height="40">
                <rect x="2" y="2" width="7" height="7" rx="1" stroke="#00d4ff" strokeWidth="1.5" />
                <rect x="11" y="2" width="7" height="7" rx="1" stroke="#00d4ff" strokeWidth="1.5" opacity=".5" />
                <rect x="2" y="11" width="7" height="7" rx="1" stroke="#00d4ff" strokeWidth="1.5" opacity=".5" />
                <rect x="11" y="11" width="7" height="7" rx="1" stroke="#00d4ff" strokeWidth="1.5" />
                <circle cx="10" cy="10" r="2.5" fill="#00d4ff" />
              </svg>
            </div>
            <h1>SYNORA</h1>
            <p>TAMIL NADU URBAN SECURITY & MONITORING PORTAL</p>
          </div>

          <div className="auth-tabs">
            <button 
              className={authMode === 'login' ? 'active' : ''} 
              onClick={() => { setAuthMode('login'); setAuthError(''); setAuthInfo(''); }}
            >
              LOG IN
            </button>
            <button 
              className={authMode === 'signup' ? 'active' : ''} 
              onClick={() => { setAuthMode('signup'); setAuthError(''); setAuthInfo(''); }}
            >
              SIGN UP
            </button>
          </div>

          <form onSubmit={handleAuthSubmit} className="auth-form">
            {authError && (
              <div className="auth-error-msg">⚠️ {authError}</div>
            )}
            {authInfo && (
              <div style={{
                background: 'rgba(0,212,255,0.08)',
                border: '1px solid rgba(0,212,255,0.25)',
                color: 'var(--cyan)',
                borderRadius: '4px',
                padding: '9px 12px',
                fontSize: '12px',
                fontFamily: "'Share Tech Mono', monospace",
                marginBottom: '15px',
                lineHeight: '1.6',
              }}>
                ℹ️ {authInfo}
                {authInfo.toLowerCase().includes('confirmation') && (
                  <div style={{ marginTop: '8px' }}>
                    <button
                      type="button"
                      onClick={handleResendConfirmation}
                      disabled={authLoading}
                      style={{
                        background: 'transparent',
                        border: '1px solid rgba(0,212,255,0.4)',
                        color: 'var(--cyan)',
                        fontFamily: "'Rajdhani', sans-serif",
                        fontWeight: '600',
                        fontSize: '11px',
                        letterSpacing: '1px',
                        padding: '4px 12px',
                        borderRadius: '3px',
                        cursor: 'pointer',
                      }}
                    >
                      RESEND CONFIRMATION EMAIL
                    </button>
                  </div>
                )}
              </div>
            )}
            
            <div className="auth-input-group">
              <label>OPERATOR EMAIL</label>
              <input 
                type="email" 
                placeholder="Enter operator email address"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                required
              />
            </div>

            <div className="auth-input-group">
              <label>PORTAL PASSCODE</label>
              <input 
                type="password" 
                placeholder="Enter passcode"
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                required
              />
            </div>

            <button type="submit" className="auth-submit-btn" disabled={authLoading}>
              {authLoading ? 'AUTHORIZING...' : authMode === 'login' ? 'SECURE LOGIN' : 'CREATE OPERATOR ACCOUNT'}
            </button>
          </form>

          <div className="auth-footer">
            <span>SECURE SYSTEM // RESTRICTED ACCESS ONLY</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* ══ TOP BAR ══ */}
      <div className="topbar">
        <div className="logo">
          <div className="logo-icon">
            <svg viewBox="0 0 20 20" fill="none">
              <rect x="2" y="2" width="7" height="7" rx="1" stroke="#00d4ff" strokeWidth="1.2" />
              <rect x="11" y="2" width="7" height="7" rx="1" stroke="#00d4ff" strokeWidth="1.2" opacity=".5" />
              <rect x="2" y="11" width="7" height="7" rx="1" stroke="#00d4ff" strokeWidth="1.2" opacity=".5" />
              <rect x="11" y="11" width="7" height="7" rx="1" stroke="#00d4ff" strokeWidth="1.2" />
              <circle cx="10" cy="10" r="2" fill="#00d4ff" />
            </svg>
          </div>
          <div>
            <div className="logo-text">SYNORA</div>
            <div className="logo-sub">URBAN SECURITY MONITORING · TAMIL NADU</div>
          </div>
        </div>

        <div className="nav-tabs">
          <button className={`tb-btn ${view === 'incidents' ? 'active' : ''}`} onClick={() => setView('incidents')}>
            <span className="tb-icon">📋</span>Incidents
          </button>
          <button className={`tb-btn ${view === 'yolo' ? 'active' : ''}`} onClick={() => setView('yolo')}>
            <span className="tb-icon">👁️</span>Live YOLO Detection
          </button>
          <button className={`tb-btn ${view === 'analytics' ? 'active' : ''}`} onClick={() => setView('analytics')}>
            <span className="tb-icon">📊</span>Analytics
          </button>
          <button className={`tb-btn ${view === 'districts' ? 'active' : ''}`} onClick={() => setView('districts')}>
            <span className="tb-icon">🗺</span>Districts
          </button>
          <button className={`tb-btn ${view === 'report' ? 'active' : ''}`} onClick={() => setView('report')}>
            <span className="tb-icon">📤</span>Report Incident
          </button>
          <button className="tb-btn" onClick={() => setExportOpen(true)}>
            <span className="tb-icon">⬇</span>Export
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
          <div className="operator-profile">
            <span className="op-status"></span>
            <span className="op-name">{(user.email || 'OPERATOR').split('@')[0].toUpperCase()}</span>
          </div>
          <button className="logout-btn" onClick={handleLogout} title="Log Out from Portal">
            ✕
          </button>
          <div className={`live-btn ${!isLive ? 'paused' : ''}`} onClick={() => setIsLive(!isLive)}>
            <div className="live-dot"></div>
            <span>{isLive ? 'LIVE' : 'PAUSED'}</span>
          </div>
        </div>
      </div>

      {/* ══ STATS ROW ══ */}
      <div className="stats-row">
        <div className="stat-cell">
          <div className="stat-num c-cyan">{stats.total}</div>
          <div className="stat-label">Total Incidents</div>
          <div className="stat-sub">All recorded</div>
        </div>
        <div className="stat-cell">
          <div className="stat-num c-red">{stats.unassigned}</div>
          <div className="stat-label">Unassigned</div>
          <div className="stat-sub">Needs attention</div>
        </div>
        <div className="stat-cell">
          <div className="stat-num c-amber">{stats.highCrit}</div>
          <div className="stat-label">High / Critical</div>
          <div className="stat-sub">Priority response</div>
        </div>
        <div className="stat-cell">
          <div className="stat-num c-green">{stats.resolved}</div>
          <div className="stat-label">Resolved</div>
          <div className="stat-sub">Closed incidents</div>
        </div>
        <div className="stat-cell">
          <div className="stat-num c-purple">
            {stats.rate}
            <span style={{ fontSize: '15px' }}>%</span>
          </div>
          <div className="stat-label">Response Rate</div>
          <div className="stat-sub">Non-unassigned</div>
        </div>
      </div>

      {/* ══════════ VIEWS ══════════ */}
      
      {/* VIEW 1: INCIDENTS */}
      <div className={`view ${view === 'incidents' ? 'active' : ''}`}>
        <div className="inc-layout">
          {/* LEFT: Incident Feed */}
          <div className="left-panel">
            <div className="panel-header">
              <div className="panel-title">Incident Feed</div>
              <div className="count-badge">{filteredIncidents.length} incidents</div>
            </div>
            <div className="filter-row">
              {['all', 'unresolved', 'low', 'medium', 'high', 'critical'].map((f) => (
                <div
                  key={f}
                  className={`filt ${activeFilter === f ? 'active' : ''}`}
                  onClick={() => setActiveFilter(f)}
                >
                  {f.charAt(0).toUpperCase() + f.slice(1)}
                </div>
              ))}
            </div>
            <div className="incident-list">
              {filteredIncidents.map((inc) => {
                const sc = { critical: 'sev-critical', high: 'sev-high', medium: 'sev-medium', low: 'sev-low' }[inc.severity];
                const stc = { UNASSIGNED: 'st-unassigned', REVIEW: 'st-review', DISPATCHED: 'st-dispatched', RESOLVED: 'st-resolved' }[inc.status];
                return (
                  <div
                    key={inc.id}
                    className={`inc-item ${inc.id === activeIncidentId ? 'active' : ''} ${newFlashId === inc.id ? 'new-flash' : ''}`}
                    onClick={() => setActiveIncidentId(inc.id)}
                  >
                    <div className="inc-top">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                        <span className="inc-id">{inc.id}</span>
                        <span className={`severity-tag ${sc}`}>{inc.severity}</span>
                      </div>
                      <span className="inc-time">{inc.timeAgo}</span>
                    </div>
                    <div className="inc-title">{inc.type}</div>
                    <div className="inc-meta">
                      {inc.cam} · {inc.district}
                      <span className={`status-tag ${stc}`}>{inc.status}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* CENTER: TN Map */}
          <div className="center-panel">
            <div className="map-header">
              <div className="map-meta">
                <div>ZONE: <span>TAMIL NADU STATE</span> &nbsp;|&nbsp; DISTRICTS: <span>37 ACTIVE</span></div>
                <div>GRID REF: <span>{gridRef}</span></div>
              </div>
              <div className="map-meta" style={{ textAlign: 'right' }}>
                <div>CAM NODES: <span>37 ACTIVE</span></div>
                <div>LAST SYNC: <span>{syncTime}</span></div>
              </div>
            </div>
            <div className="map-container" style={{ height: '520px', position: 'relative', overflow: 'hidden' }}>
              <TamilNaduMap
                incidents={incidents}
                districtCounts={districtCounts}
                onDistrictClick={(name) => {
                  setView('districts');
                  setActiveDistrict(name);
                }}
                onIncidentClick={(id) => {
                  setActiveIncidentId(id);
                }}
              />
            </div>
          </div>

          {/* RIGHT: Incident Detail */}
          <div className="right-panel">
            {activeIncident ? (
              <>
                <div className="detail-header">
                  <div className="detail-inc-id">{activeIncident.id} · {activeIncident.cam}</div>
                  <div className="detail-title">{activeIncident.type}</div>
                  <div className="detail-loc">📍 {activeIncident.district} District</div>
                </div>
                <div className="detail-body">
                  <div className="conf-bar-wrap">
                    <div className="conf-label">
                      <span>AI CONFIDENCE</span>
                      <span>{activeIncident.confidence}%</span>
                    </div>
                    <div className="conf-bar">
                      <div className="conf-fill" style={{ width: `${activeIncident.confidence}%` }}></div>
                    </div>
                  </div>
                  <div className="detail-grid">
                    <div className="dg-cell">
                      <div className="dg-label">SEVERITY</div>
                      <div className="dg-val" style={{ color: SEV_COLORS[activeIncident.severity] }}>
                        {activeIncident.severity.toUpperCase()}
                      </div>
                    </div>
                    <div className="dg-cell">
                      <div className="dg-label">STATUS</div>
                      <div className="dg-val">{activeIncident.status}</div>
                    </div>
                    <div className="dg-cell">
                      <div className="dg-label">SURFACE</div>
                      <div className="dg-val">{activeIncident.surface}</div>
                    </div>
                    <div className="dg-cell">
                      <div className="dg-label">AREA SIZE</div>
                      <div className="dg-val">{activeIncident.area}</div>
                    </div>
                    <div className="dg-cell">
                      <div className="dg-label">DETECTED</div>
                      <div className="dg-val">{activeIncident.detectedAt}</div>
                    </div>
                    <div className="dg-cell">
                      <div className="dg-label">CAMERA</div>
                      <div className="dg-val">{activeIncident.cam}</div>
                    </div>
                  </div>

                  <div className="status-actions">
                    <div className="sa-label">DISPATCH & WORKFLOW ACTIONS</div>
                    <div className="sa-grid">
                      {['UNASSIGNED', 'DISPATCHED', 'REVIEW', 'RESOLVED'].map((st) => (
                        <button
                          key={st}
                          className={`sa-btn ${activeIncident.status === st ? 'active-btn' : ''}`}
                          onClick={() => handleStatusChange(activeIncident.id, st)}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div style={{ marginTop: '14px' }}>
                    <div className="sa-label">AI RECOGNITION TAGS</div>
                    <div id="d-tags" style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                      {activeIncident.tags?.map((t, idx) => (
                        <span
                          key={t}
                          style={{
                            background: 'var(--bg4)',
                            border: '1px solid var(--border2)',
                            borderRadius: '2px',
                            padding: '3px 8px',
                            fontSize: '10px',
                            fontFamily: "'Share Tech Mono', monospace",
                            color: ['var(--cyan)', 'var(--purple)', 'var(--amber)', 'var(--green)'][idx % 4]
                          }}
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="feed-section">
                  <div className="feed-header">
                    <div className="feed-label">CAM LIVE STREAM FEED // YOLOv8 ACTIVE</div>
                    <div className="rec-badge">
                      <span className="rec-dot"></span>REC
                    </div>
                  </div>
                  {/* Camera controls */}
                  <div style={{ display: 'flex', gap: '6px', marginBottom: '6px', alignItems: 'center' }}>
                    <button
                      onClick={toggleCamera}
                      style={{
                        background: cameraActive ? 'rgba(255,51,68,0.15)' : 'rgba(0,212,255,0.1)',
                        border: `1px solid ${cameraActive ? 'var(--red)' : 'var(--cyan)'}`,
                        color: cameraActive ? 'var(--red)' : 'var(--cyan)',
                        borderRadius: '3px',
                        padding: '3px 10px',
                        fontSize: '10px',
                        fontFamily: "'Share Tech Mono', monospace",
                        cursor: 'pointer',
                        letterSpacing: '1px',
                      }}
                    >
                      {cameraActive ? '⏹ STOP CAM' : '📷 LIVE CAM'}
                    </button>
                    {cameraError && (
                      <span style={{ fontSize: '9px', color: 'var(--red)', fontFamily: "'Share Tech Mono', monospace" }}>
                        {cameraError}
                      </span>
                    )}
                  </div>

                  <div className="feed-box" style={{ position: 'relative', overflow: 'hidden', height: '180px', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', padding: '10px', background: cameraActive ? '#000' : '#050709' }}>
                    {/* Live camera video element */}
                    {cameraActive && (
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: 0.85 }}
                      />
                    )}
                    {!cameraActive && (
                      <>
                        <div className="feed-scan"></div>
                        <div className="feed-noise"></div>
                      </>
                    )}

                    {/* YOLO Bounding Box Overlays */}
                    {yoloResult?.detections?.map((d, idx) => (
                      <div
                        key={idx}
                        className="yolo-bbox"
                        style={{
                          position: 'absolute',
                          left: `${d.bbox[0]}%`,
                          top: `${d.bbox[1]}%`,
                          width: `${d.bbox[2]}%`,
                          height: `${d.bbox[3]}%`,
                          border: d.crimeDetected ? '2px solid #ff3344' : '2px solid #00ff88',
                          boxShadow: d.crimeDetected ? '0 0 10px rgba(255,51,68,0.4)' : '0 0 10px rgba(0,255,136,0.4)',
                          zIndex: 15,
                        }}
                      >
                        <span
                          className="yolo-label"
                          style={{
                            position: 'absolute',
                            top: '-18px',
                            left: '-2px',
                            background: d.crimeDetected ? '#ff3344' : '#00ff88',
                            color: '#06090e',
                            fontSize: '9px',
                            fontFamily: "'Share Tech Mono', monospace",
                            padding: '1px 5px',
                            fontWeight: 'bold',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {d.issueType || d.class.toUpperCase()} [{Math.round(d.confidence)}%]
                        </span>
                      </div>
                    ))}

                    <div style={{ zIndex: 10, fontFamily: 'monospace', fontSize: '9px', opacity: 0.8, textShadow: '0 1px 4px #000', position: 'relative' }}>
                      NODE ID: {activeIncident.cam} <br />
                      LAT: {activeIncident.coordinates?.[1] || '13.08'} / LNG: {activeIncident.coordinates?.[0] || '80.27'} <br />
                      {cameraActive ? '📷 LIVE CAM ACTIVE' : 'SIMULATED FEED'} | YOLO: {yoloResult?.summary}
                    </div>
                  </div>

                  {/* YOLO Metrics Panel */}
                  <div className="yolo-metrics-panel" style={{ marginTop: '10px', background: 'rgba(26, 32, 48, 0.4)', border: '1px solid var(--border2)', borderRadius: '4px', padding: '8px 10px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', fontFamily: "'Share Tech Mono', monospace", color: 'var(--text3)', marginBottom: '5px' }}>
                      <span>MODEL FRAME RATE</span>
                      <span style={{ color: 'var(--green)' }}>32.4 FPS</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', fontFamily: "'Share Tech Mono', monospace", color: 'var(--text3)' }}>
                      <span>ANALYSER STATUS</span>
                      <span style={{ color: yoloResult?.status === 'ALERT' ? '#ff3344' : 'var(--cyan)', fontWeight: 'bold' }}>
                        {yoloResult?.status === 'ALERT' ? '⚠️ CRIME DETECTED' : '✓ SECURE'}
                      </span>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="no-sel">
                <div className="no-sel-icon">📋</div>
                <div className="no-sel-txt">Select an incident to view details</div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* VIEW: REPORT INCIDENT */}
      <div className={`view ${view === 'report' ? 'active' : ''}`} style={{ display: view === 'report' ? 'flex' : 'none', justifyContent: 'center', padding: '30px 15px' }}>
        <div className="report-card" style={{ maxWidth: '600px', width: '100%', background: 'rgba(17, 22, 34, 0.75)', border: '1px solid var(--border)', borderRadius: '8px', padding: '25px', color: '#fff' }}>
          <div className="report-header" style={{ borderBottom: '1px solid var(--border)', paddingBottom: '15px', marginBottom: '20px' }}>
            <h2 style={{ fontSize: '22px', fontWeight: 'bold', margin: '0 0 5px 0', letterSpacing: '1px' }}>📤 MANUAL INCIDENT REPORT</h2>
            <p style={{ fontSize: '12px', color: 'var(--text3)', margin: 0 }}>SUBMIT LIVE CITIZEN OR CAM INCIDENT REPORTS TO DATABASE</p>
          </div>

          <form onSubmit={handleReportSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '11px', color: 'var(--text3)', marginBottom: '5px', letterSpacing: '1px' }}>REPORTER NAME</label>
                <input 
                  type="text" 
                  value={reportName} 
                  onChange={(e) => setReportName(e.target.value)} 
                  placeholder="Enter reporter full name"
                  style={{ width: '100%', boxSizing: 'border-box', background: 'rgba(10, 15, 24, 0.8)', border: '1px solid var(--border2)', borderRadius: '4px', padding: '8px 12px', color: '#fff', fontSize: '13px' }}
                  required
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '11px', color: 'var(--text3)', marginBottom: '5px', letterSpacing: '1px' }}>CONTACT PHONE NUMBER</label>
                <input 
                  type="tel" 
                  value={reportPhone} 
                  onChange={(e) => setReportPhone(e.target.value)} 
                  placeholder="Enter phone number"
                  style={{ width: '100%', boxSizing: 'border-box', background: 'rgba(10, 15, 24, 0.8)', border: '1px solid var(--border2)', borderRadius: '4px', padding: '8px 12px', color: '#fff', fontSize: '13px' }}
                  required
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '11px', color: 'var(--text3)', marginBottom: '5px', letterSpacing: '1px' }}>INCIDENT PLACE / DISTRICT</label>
                <select 
                  value={reportPlace} 
                  onChange={(e) => setReportPlace(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box', background: 'rgba(10, 15, 24, 0.8)', border: '1px solid var(--border2)', borderRadius: '4px', padding: '8px 12px', color: '#fff', fontSize: '13px' }}
                >
                  {TN_DISTRICT_NAMES.map(name => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '11px', color: 'var(--text3)', marginBottom: '5px', letterSpacing: '1px' }}>
                  INCIDENT TYPE
                </label>
                <select
                  value={reportType}
                  onChange={(e) => {
                    const selected = e.target.value;
                    setReportType(selected);
                    if (CRIMINAL_TYPES.includes(selected)) {
                      setReportSeverity('critical');
                    }
                  }}
                  style={{ width: '100%', boxSizing: 'border-box', background: 'rgba(10, 15, 24, 0.8)', border: `1px solid ${CRIMINAL_TYPES.includes(reportType) ? 'var(--red)' : 'var(--border2)'}`, borderRadius: '4px', padding: '8px 12px', color: '#fff', fontSize: '13px' }}
                >
                  {Object.entries(ISSUE_CATEGORIES).map(([group, types]) => (
                    <optgroup key={group} label={group}>
                      {types.map(t => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                {CRIMINAL_TYPES.includes(reportType) && (
                  <div style={{ marginTop: '5px', fontSize: '10px', color: 'var(--red)', fontFamily: "'Share Tech Mono', monospace", background: 'rgba(255,51,68,0.08)', border: '1px solid rgba(255,51,68,0.25)', borderRadius: '3px', padding: '4px 8px' }}>
                    ⚠️ CRIMINAL ISSUE — SEVERITY AUTO-SET TO CRITICAL. IMMEDIATE ALERT PROTOCOL WILL TRIGGER.
                  </div>
                )}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '11px', color: 'var(--text3)', marginBottom: '5px', letterSpacing: '1px' }}>SEVERITY LEVEL</label>
                <select 
                  value={reportSeverity} 
                  onChange={(e) => setReportSeverity(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box', background: 'rgba(10, 15, 24, 0.8)', border: '1px solid var(--border2)', borderRadius: '4px', padding: '8px 12px', color: '#fff', fontSize: '13px' }}
                >
                  <option value="low">LOW</option>
                  <option value="medium">MEDIUM</option>
                  <option value="high">HIGH</option>
                  <option value="critical">CRITICAL</option>
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '11px', color: 'var(--text3)', marginBottom: '5px', letterSpacing: '1px' }}>ATTACH INCIDENT PHOTO</label>
                <input 
                  type="file" 
                  accept="image/*" 
                  onChange={handlePhotoChange}
                  style={{ fontSize: '11px', color: 'var(--text2)' }}
                />
              </div>
            </div>

            {reportPhotoPreview && (
              <div style={{ marginTop: '5px', border: '1px solid var(--border2)', padding: '5px', borderRadius: '4px', background: '#0a0f18' }}>
                <div style={{ fontSize: '10px', color: 'var(--text3)', marginBottom: '5px' }}>PHOTO PREVIEW</div>
                <img src={reportPhotoPreview} alt="Preview" style={{ maxWidth: '100%', maxHeight: '150px', objectFit: 'contain', display: 'block', margin: '0 auto' }} />
              </div>
            )}

            <div>
              <label style={{ display: 'block', fontSize: '11px', color: 'var(--text3)', marginBottom: '5px', letterSpacing: '1px' }}>INCIDENT DESCRIPTION</label>
              <textarea 
                rows="3" 
                value={reportDescription} 
                onChange={(e) => setReportDescription(e.target.value)} 
                placeholder="Describe details of the crime or vandalism seen..."
                style={{ width: '100%', boxSizing: 'border-box', background: 'rgba(10, 15, 24, 0.8)', border: '1px solid var(--border2)', borderRadius: '4px', padding: '8px 12px', color: '#fff', fontSize: '13px', fontFamily: 'sans-serif', resize: 'vertical' }}
                required
              />
            </div>

            <button 
              type="submit" 
              disabled={reportSubmitting}
              style={{ background: 'linear-gradient(90deg, #00b4d8, #00d4ff)', border: 'none', borderRadius: '4px', color: '#06090e', fontFamily: 'sans-serif', fontWeight: 'bold', padding: '12px 0', fontSize: '13px', cursor: 'pointer', transition: 'all 0.2s', marginTop: '10px' }}
            >
              {reportSubmitting ? 'SUBMITTING REPORT...' : 'SUBMIT SECURITY REPORT'}
            </button>
          </form>
        </div>
      </div>

      {/* VIEW 2: ANALYTICS */}
      <div className={`view ${view === 'analytics' ? 'active' : ''}`} style={{ display: view === 'analytics' ? 'flex' : 'none' }}>
        {analyticsData ? (
          <div className="analytics-view">
            {/* Severity Doughnut */}
            <div className="a-card">
              <div className="a-card-title">Severity Breakdown</div>
              <div className="chart-wrap" style={{ minHeight: '170px' }}>
                <Doughnut
                  data={{
                    labels: ['Critical', 'High', 'Medium', 'Low'],
                    datasets: [
                      {
                        data: [
                          analyticsData.bySeverity.critical,
                          analyticsData.bySeverity.high,
                          analyticsData.bySeverity.medium,
                          analyticsData.bySeverity.low
                        ],
                        backgroundColor: ['#ff3344', '#ffaa00', '#aa55ff', '#00ff88'],
                        borderWidth: 0
                      }
                    ]
                  }}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } }
                  }}
                />
              </div>
            </div>

            {/* Status Doughnut */}
            <div className="a-card">
              <div className="a-card-title">Status Distribution</div>
              <div className="chart-wrap" style={{ minHeight: '170px' }}>
                <Doughnut
                  data={{
                    labels: ['Unassigned', 'Dispatched', 'Review', 'Resolved'],
                    datasets: [
                      {
                        data: [
                          analyticsData.byStatus.UNASSIGNED,
                          analyticsData.byStatus.DISPATCHED,
                          analyticsData.byStatus.REVIEW,
                          analyticsData.byStatus.RESOLVED
                        ],
                        backgroundColor: ['#ff3344', '#00d4ff', '#ffaa00', '#00ff88'],
                        borderWidth: 0
                      }
                    ]
                  }}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } }
                  }}
                />
              </div>
            </div>

            {/* Top Districts */}
            <div className="a-card">
              <div className="a-card-title">Top Districts</div>
              <div className="top-dists" style={{ marginTop: '10px' }}>
                {analyticsData.topDistricts?.map((d, index) => {
                  const max = analyticsData.topDistricts[0]?.count || 1;
                  return (
                    <div key={d.name} className="dist-row-a">
                      <div className="dist-name-a" title={d.name}>{d.name}</div>
                      <div className="dist-bar-bg">
                        <div className="dist-bar-fill" style={{ width: `${Math.round((d.count / max) * 100)}%` }}></div>
                      </div>
                      <div className="dist-count-a">{d.count}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Timeline */}
            <div className="a-card wide">
              <div className="a-card-title">24H Timeline Activity</div>
              <div className="chart-wrap" style={{ minHeight: '170px' }}>
                <Bar
                  data={{
                    labels: analyticsData.timeline?.map(t => t.label) || [],
                    datasets: [
                      {
                        label: 'Incidents',
                        data: analyticsData.timeline?.map(t => t.count) || [],
                        backgroundColor: '#00d4ff',
                        borderRadius: 2
                      }
                    ]
                  }}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                      x: { grid: { color: '#1e2840' }, ticks: { color: '#4a5570' } },
                      y: { grid: { color: '#1e2840' }, ticks: { color: '#4a5570' } }
                    }
                  }}
                />
              </div>
            </div>

            {/* Surface breakdown */}
            <div className="a-card">
              <div className="a-card-title">Surface Types Affected</div>
              <div className="chart-wrap" style={{ minHeight: '170px' }}>
                <Bar
                  data={{
                    labels: analyticsData.surfaceAnalysis?.map(s => s.surface) || [],
                    datasets: [
                      {
                        data: analyticsData.surfaceAnalysis?.map(s => s.count) || [],
                        backgroundColor: 'rgba(0, 212, 255, .3)',
                        borderColor: '#00d4ff',
                        borderWidth: 1,
                        borderRadius: 2
                      }
                    ]
                  }}
                  options={{
                    indexAxis: 'y',
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                      x: { grid: { color: '#1e2840' }, ticks: { color: '#4a5570' } },
                      y: { grid: { display: false }, ticks: { color: '#7a8aaa' } }
                    }
                  }}
                />
              </div>
            </div>

            {/* Incident type frequency */}
            <div className="a-card full">
              <div className="a-card-title">Incident Type Frequencies</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', marginTop: '10px' }}>
                {analyticsData.typeFrequency?.map((tf) => {
                  const max = analyticsData.typeFrequency[0]?.count || 1;
                  return (
                    <div key={tf.type} className="trend-row" style={{ border: 'none' }}>
                      <div className="trend-type" style={{ width: '160px' }}>{tf.type}</div>
                      <div className="trend-bar-bg" style={{ flex: 1 }}>
                        <div className="trend-bar-fill" style={{ width: `${Math.round((tf.count / max) * 100)}%`, backgroundColor: 'var(--cyan)' }}></div>
                      </div>
                      <div className="trend-count" style={{ marginLeft: '10px' }}>{tf.count}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div className="no-sel">Loading Analytics...</div>
        )}
      </div>

      {/* VIEW 3: DISTRICT SEARCH */}
      <div className={`view ${view === 'districts' ? 'active' : ''}`}>
        <div className="dist-layout">
          <div className="dist-left">
            <div className="search-box">
              <input
                type="text"
                className="search-input"
                placeholder="Search district..."
                value={districtSearch}
                onChange={(e) => setDistrictSearch(e.target.value)}
              />
            </div>
            <div className="district-list">
              {districtsList.map((d) => {
                const dpCls = d.maxSeverity === 'critical' ? 'dp-c' : d.maxSeverity === 'high' ? 'dp-h' : d.maxSeverity === 'medium' ? 'dp-m' : d.maxSeverity === 'low' ? 'dp-l' : 'dp-n';
                return (
                  <div
                    key={d.name}
                    className={`d-item ${activeDistrict === d.name ? 'active' : ''}`}
                    onClick={() => setActiveDistrict(d.name)}
                  >
                    <div>
                      <div className="d-name">{d.name}</div>
                      <div className="d-meta">{d.total} incident{d.total !== 1 ? 's' : ''} · {d.unassigned} unassigned</div>
                    </div>
                    <div className="d-badges">
                      <span className={`d-pill ${dpCls}`}>{SEV_LABELS[d.maxSeverity] || 'CLEAR'}</span>
                      {d.unassigned > 0 && <span style={{ color: 'var(--red)', fontWeight: 'bold' }}>{d.unassigned}⚠</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="dist-right">
            <div className="dist-right-hdr">
              <div className="breadcrumb">
                TN STATE &rsaquo; <span>{activeDistrict ? activeDistrict.toUpperCase() : 'SELECT A DISTRICT'}</span>
              </div>
              {activeDistrict && (
                <button className="clear-btn" style={{ display: 'block' }} onClick={() => { setActiveDistrict(null); setDistrictData(null); }}>
                  Clear Selection
                </button>
              )}
            </div>
            {districtData ? (
              <div className="dist-detail show">
                <div className="dist-hdr">
                  <div>
                    <div className="dist-title">{districtData.name}</div>
                    <div className="dist-subtitle">
                      Tamil Nadu · CAM Network Active · {districtData.total} incident{districtData.total !== 1 ? 's' : ''} total
                    </div>
                  </div>
                  <span className="dist-sev-badge" style={{ backgroundColor: SEV_COLORS[districtData.maxSeverity], color: '#fff' }}>
                    {SEV_LABELS[districtData.maxSeverity]}
                  </span>
                </div>

                <div className="kpi-grid">
                  <div className="kpi">
                    <div className="kpi-num" style={{ color: 'var(--cyan)' }}>{districtData.total}</div>
                    <div className="kpi-lbl">Total</div>
                  </div>
                  <div className="kpi">
                    <div className="kpi-num" style={{ color: 'var(--red)' }}>{districtData.unassigned}</div>
                    <div className="kpi-lbl">Unassigned</div>
                  </div>
                  <div className="kpi">
                    <div className="kpi-num" style={{ color: 'var(--green)' }}>{districtData.responseRate}%</div>
                    <div className="kpi-lbl">Response Rate</div>
                  </div>
                  <div className="kpi">
                    <div className="kpi-num" style={{ color: 'var(--amber)' }}>{districtData.avgConfidence}%</div>
                    <div className="kpi-lbl">Avg Confidence</div>
                  </div>
                </div>

                {districtData.total === 0 ? (
                  <div className="no-data">No incidents recorded in {districtData.name} district</div>
                ) : (
                  <>
                    <div className="d-charts-grid">
                      {/* Severity Breakdown */}
                      <div className="d-card">
                        <div className="d-card-title">Severity Breakdown</div>
                        <div className="donut-wrap">
                          <Doughnut
                            data={{
                              labels: ['Critical', 'High', 'Medium', 'Low'],
                              datasets: [
                                {
                                  data: [
                                    districtData.bySeverity.critical,
                                    districtData.bySeverity.high,
                                    districtData.bySeverity.medium,
                                    districtData.bySeverity.low
                                  ],
                                  backgroundColor: ['#ff3344', '#ffaa00', '#aa55ff', '#00ff88'],
                                  borderWidth: 0
                                }
                              ]
                            }}
                            options={{
                              responsive: true,
                              maintainAspectRatio: false,
                              plugins: { legend: { display: false } }
                            }}
                          />
                        </div>
                      </div>

                      {/* Status distribution */}
                      <div className="d-card">
                        <div className="d-card-title">Status Distribution</div>
                        <div className="donut-wrap">
                          <Doughnut
                            data={{
                              labels: ['Unassigned', 'Dispatched', 'Review', 'Resolved'],
                              datasets: [
                                {
                                  data: [
                                    districtData.byStatus.UNASSIGNED || 0,
                                    districtData.byStatus.DISPATCHED || 0,
                                    districtData.byStatus.REVIEW || 0,
                                    districtData.byStatus.RESOLVED || 0
                                  ],
                                  backgroundColor: ['#ff3344', '#00d4ff', '#ffaa00', '#00ff88'],
                                  borderWidth: 0
                                }
                              ]
                            }}
                            options={{
                              responsive: true,
                              maintainAspectRatio: false,
                              plugins: { legend: { display: false } }
                            }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Recent incidents list */}
                    <div className="d-card" style={{ marginBottom: '14px' }}>
                      <div className="d-card-title">Recent Incidents — {districtData.name}</div>
                      <table className="inc-table">
                        <thead>
                          <tr>
                            <th>ID</th>
                            <th>Type</th>
                            <th>Severity</th>
                            <th>Status</th>
                            <th>Conf.</th>
                            <th>Detected</th>
                          </tr>
                        </thead>
                        <tbody>
                          {districtData.recentIncidents?.map((i) => (
                            <tr
                              key={i.id}
                              style={{ cursor: 'pointer' }}
                              onClick={() => {
                                setView('incidents');
                                setActiveIncidentId(i.id);
                              }}
                            >
                              <td style={{ fontFamily: 'monospace', color: 'var(--text2)' }}>{i.id}</td>
                              <td>{i.type}</td>
                              <td>
                                <span className="sev-dot" style={{ backgroundColor: SEV_COLORS[i.severity] }}></span>
                                {i.severity}
                              </td>
                              <td style={{ fontSize: '10px', color: 'var(--text2)' }}>{i.status}</td>
                              <td style={{ color: 'var(--amber)' }}>{i.confidence}%</td>
                              <td style={{ fontFamily: 'monospace', color: 'var(--text3)' }}>{i.detectedAt}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="no-sel">
                <div className="no-sel-icon">🗺</div>
                <div className="no-sel-txt">Select a district from the sidebar to inspect activity</div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ══ LIVE YOLO DETECTION VIEW ══ */}
      {view === 'yolo' && (
        <div style={{ padding: '20px', maxWidth: '1400px', margin: '0 auto' }}>
          <div className="d-card" style={{ marginBottom: '20px' }}>
            <div className="d-card-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>👁️ YOLOv11 Computer Vision Live Feed & Inspection Engine</span>
              <span className="live-badge" style={{ background: 'var(--cyan)', color: '#000', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 'bold' }}>GPU / CUDA ACCELERATED</span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 350px', gap: '20px', marginTop: '15px' }}>
              {/* Camera & Detection Viewport */}
              <div>
                <div style={{ position: 'relative', width: '100%', height: '420px', background: '#080d14', border: '1px solid var(--border)', borderRadius: '8px', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {cameraActive ? (
                    <>
                      <video ref={videoRef} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      <canvas 
                        id="yolo-canvas"
                        style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
                      />
                    </>
                  ) : (
                    <div style={{ textAlign: 'center', color: 'var(--text3)' }}>
                      <div style={{ fontSize: '48px', marginBottom: '10px' }}>📹</div>
                      <p style={{ fontFamily: 'monospace', fontSize: '14px' }}>CAMERA FEED INACTIVE</p>
                      <p style={{ fontSize: '12px', opacity: 0.7 }}>Click "Activate Camera Feed" to initiate YOLO live stream analysis</p>
                    </div>
                  )}

                  {/* Bounding Box HUD Overlay Mockup for active detection */}
                  {cameraActive && (
                    <div style={{ position: 'absolute', top: '20%', left: '25%', width: '45%', height: '50%', border: '2px dashed var(--cyan)', borderRadius: '4px', boxShadow: '0 0 15px rgba(0,212,255,0.4)', pointerEvents: 'none' }}>
                      <span style={{ background: 'var(--cyan)', color: '#000', fontSize: '10px', fontWeight: 'bold', padding: '2px 6px', position: 'absolute', top: '-18px', left: '-2px', fontFamily: 'monospace' }}>
                        GRAFFTI VANDALISM (94.2%)
                      </span>
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '10px', marginTop: '15px' }}>
                  <button className="auth-submit-btn" style={{ flex: 1, padding: '10px' }} onClick={toggleCamera}>
                    {cameraActive ? '⏹ Deactivate Camera' : '▶ Activate Live Camera Feed'}
                  </button>
                  <button 
                    className="auth-submit-btn" 
                    style={{ flex: 1, padding: '10px', background: 'rgba(0,212,255,0.15)', color: 'var(--cyan)', border: '1px solid var(--cyan)' }}
                    onClick={async () => {
                      showToast('⚡ Running YOLOv11 Analysis...');
                      const res = await runYOLODetection(null, 'Chennai', 'CAM-01');
                      if (res.success) {
                        showToast(`✅ YOLO Detected ${res.detections?.length || 1} Infrastructure Issues!`);
                        fetchIncidents();
                      } else {
                        showToast('⚠️ Detection process completed.');
                      }
                    }}
                  >
                    🔍 Trigger Manual YOLO Scan
                  </button>
                </div>
              </div>

              {/* YOLO Diagnostics & Settings */}
              <div style={{ background: 'rgba(255,255,255,0.02)', padding: '15px', borderRadius: '8px', border: '1px solid var(--border)' }}>
                <h4 style={{ color: 'var(--cyan)', fontFamily: 'monospace', marginBottom: '12px' }}>ENGINE DIAGNOSTICS</h4>
                
                <div style={{ fontSize: '12px', color: 'var(--text2)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Model Architecture:</span>
                    <strong style={{ color: '#fff' }}>YOLOv11 (Ultralytics)</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Inference Speed:</span>
                    <strong style={{ color: 'var(--green)' }}>&lt; 45 ms / frame</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Target Hardware:</span>
                    <strong style={{ color: 'var(--purple)' }}>PyTorch CUDA / CPU</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Active Categories:</span>
                    <strong style={{ color: 'var(--amber)' }}>10 Civic Classes</strong>
                  </div>
                </div>

                <hr style={{ borderColor: 'var(--border)', margin: '15px 0' }} />

                <h4 style={{ color: 'var(--cyan)', fontFamily: 'monospace', marginBottom: '10px' }}>TARGET CLASSES</h4>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {['Graffiti', 'Wall Damage', 'Cracks', 'Potholes', 'Broken Streetlights', 'Garbage Overflow', 'Illegal Posters', 'Signboards', 'Road Damage', 'Vandalism'].map((cls, idx) => (
                    <span key={idx} style={{ background: 'rgba(0,212,255,0.1)', color: 'var(--cyan)', border: '1px solid rgba(0,212,255,0.3)', padding: '3px 8px', borderRadius: '4px', fontSize: '10px', fontFamily: 'monospace' }}>
                      {cls}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* EXPORT MODAL */}
      {exportOpen && (
        <div className="modal-overlay open">
          <div className="modal">
            <div className="modal-header">
              <div className="modal-title">EXPORT DATASET</div>
              <button className="modal-close" onClick={() => setExportOpen(false)}>×</button>
            </div>
            <div className="modal-body">
              <div className="export-section">
                <div className="export-section-title">Format</div>
                <div className="export-options">
                  <div className={`export-opt ${exportFormat === 'csv' ? 'selected' : ''}`} onClick={() => setExportFormat('csv')}>
                    <div className="export-opt-icon" style={{ background: 'rgba(0,212,255,.1)', color: 'var(--cyan)' }}>⊞</div>
                    <div>
                      <div className="export-opt-label">CSV</div>
                      <div className="export-opt-desc">Spreadsheet compatible</div>
                    </div>
                  </div>
                  <div className={`export-opt ${exportFormat === 'json' ? 'selected' : ''}`} onClick={() => setExportFormat('json')}>
                    <div className="export-opt-icon" style={{ background: 'rgba(170,85,255,.1)', color: 'var(--purple)' }}>{`{}`}</div>
                    <div>
                      <div className="export-opt-label">JSON</div>
                      <div className="export-opt-desc">Raw structured data</div>
                    </div>
                  </div>
                  <div className={`export-opt ${exportFormat === 'pdf' ? 'selected' : ''}`} onClick={() => setExportFormat('pdf')}>
                    <div className="export-opt-icon" style={{ background: 'rgba(255,51,68,.1)', color: 'var(--red)' }}>⬡</div>
                    <div>
                      <div className="export-opt-label">PDF Report</div>
                      <div className="export-opt-desc">Formatted summary</div>
                    </div>
                  </div>
                  <div className={`export-opt ${exportFormat === 'geojson' ? 'selected' : ''}`} onClick={() => setExportFormat('geojson')}>
                    <div className="export-opt-icon" style={{ background: 'rgba(0,255,136,.1)', color: 'var(--green)' }}>◉</div>
                    <div>
                      <div className="export-opt-label">GeoJSON</div>
                      <div className="export-opt-desc">Map / GIS systems</div>
                    </div>
                  </div>
                </div>
              </div>
              <div className="export-section">
                <div className="export-section-title">Filters</div>
                <div className="export-filter-row">
                  <select className="export-select" value={exportSeverity} onChange={(e) => setExportSeverity(e.target.value)}>
                    <option value="all">All Severities</option>
                    <option value="critical">Critical only</option>
                    <option value="high">High only</option>
                    <option value="medium">Medium only</option>
                    <option value="low">Low only</option>
                  </select>
                  <select className="export-select" value={exportStatus} onChange={(e) => setExportStatus(e.target.value)}>
                    <option value="all">All Statuses</option>
                    <option value="UNASSIGNED">Unassigned</option>
                    <option value="DISPATCHED">Dispatched</option>
                    <option value="REVIEW">Review</option>
                    <option value="RESOLVED">Resolved</option>
                  </select>
                  <select className="export-select" value={exportDistrict} onChange={(e) => setExportDistrict(e.target.value)}>
                    <option value="all">All Districts</option>
                    {TN_DISTRICT_NAMES.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
                <div style={{ fontSize: '10px', color: 'var(--text2)', marginBottom: '8px', fontFamily: "'Share Tech Mono', monospace" }}>
                  Records matching filter: <span style={{ color: 'var(--cyan)' }}>{exportPreviewCount}</span>
                </div>
              </div>
              <div className="export-section">
                <div className="export-section-title">Preview (first few lines)</div>
                <pre className="export-preview">{exportPreviewText}</pre>
              </div>
            </div>
            <div className="modal-footer">
              <div className="modal-footer-info">{exportPreviewCount} records · {exportFormat.toUpperCase()} format</div>
              <div style={{ display: 'flex', gap: '7px' }}>
                <button className="btn-cancel" onClick={() => setExportOpen(false)}>Cancel</button>
                <button className="btn-export" onClick={triggerDownload}>⬇ Download</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ══ CRITICAL ALERT BANNER ══ */}
      {criticalAlert && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 5000,
            background: 'rgba(0,0,0,0.85)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backdropFilter: 'blur(6px)',
          }}
          role="alertdialog"
          aria-modal="true"
          aria-label="Critical incident alert"
        >
          <div
            style={{
              background: 'rgba(20,8,10,0.97)',
              border: '2px solid var(--red)',
              borderRadius: '10px',
              padding: '36px 40px',
              maxWidth: '500px',
              width: '90%',
              textAlign: 'center',
              boxShadow: '0 0 60px rgba(255,51,68,0.4)',
            }}
          >
            <div style={{ fontSize: '40px', marginBottom: '12px' }}>🚨</div>
            <div
              style={{
                fontFamily: "'Rajdhani', sans-serif",
                fontSize: '22px',
                fontWeight: '800',
                color: 'var(--red)',
                letterSpacing: '3px',
                marginBottom: '8px',
                animation: 'blink 1s infinite',
              }}
            >
              ⚠️ CRIMINAL INCIDENT DETECTED
            </div>
            <div style={{ fontSize: '13px', color: 'var(--text2)', fontFamily: "'Share Tech Mono', monospace", marginBottom: '16px', lineHeight: '1.7' }}>
              <div>TYPE: <span style={{ color: 'var(--red)' }}>{criticalAlert.type}</span></div>
              <div>DISTRICT: <span style={{ color: '#fff' }}>{criticalAlert.district}</span></div>
              <div>INCIDENT ID: <span style={{ color: 'var(--cyan)' }}>{criticalAlert.id}</span></div>
              <div>TIME: <span style={{ color: 'var(--amber)' }}>{criticalAlert.timestamp}</span></div>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text3)', fontFamily: "'Share Tech Mono', monospace", marginBottom: '20px' }}>
              IMMEDIATE ALERT PROTOCOL ACTIVE — EMERGENCY RESPONSE REQUIRED
            </div>
            <button
              onClick={() => setCriticalAlert(null)}
              style={{
                background: 'rgba(255,51,68,0.15)',
                border: '1px solid var(--red)',
                color: 'var(--red)',
                fontFamily: "'Rajdhani', sans-serif",
                fontWeight: '700',
                fontSize: '13px',
                letterSpacing: '2px',
                padding: '10px 28px',
                borderRadius: '5px',
                cursor: 'pointer',
                textTransform: 'uppercase',
              }}
            >
              ACKNOWLEDGE & DISMISS
            </button>
          </div>
        </div>
      )}

      {/* Toast notifications */}
      <div className={`export-toast ${toastMessage ? 'show' : ''}`}>{toastMessage}</div>
    </>
  );
}
