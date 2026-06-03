/**
 * ═══════════════════════════════════════════════════════════════
 *  URBANSCAN — Graffiti Detection System · Backend API
 *  Node.js + Express + WebSocket
 *
 *  Run:  node urbanscan_backend.js
 *  Deps: npm install express cors ws uuid
 * ═══════════════════════════════════════════════════════════════
 *
 *  REST Endpoints
 *  ─────────────────────────────────────────────────────────────
 *  GET    /api/incidents              List all (filterable)
 *  GET    /api/incidents/:id          Single incident detail
 *  PATCH  /api/incidents/:id/status   Update status
 *  GET    /api/stats                  Dashboard KPI numbers
 *  GET    /api/analytics              Full analytics payload
 *  GET    /api/districts              All district summaries
 *  GET    /api/districts/:name        Single district detail
 *  GET    /api/export                 Export (CSV/JSON/GeoJSON/PDF)
 *
 *  WebSocket  ws://localhost:3001
 *  ─────────────────────────────────────────────────────────────
 *  Server → Client  { type: "NEW_INCIDENT",  payload: <incident> }
 *  Server → Client  { type: "STATS_UPDATE",  payload: <stats>    }
 *  Server → Client  { type: "PING",          ts: <iso>           }
 */

'use strict';

const express   = require('express');
const cors      = require('cors');
const { WebSocketServer } = require('ws');
const { v4: uuidv4 } = require('uuid');
const http      = require('http');
require('dotenv').config();
const Groq = require('groq-sdk');

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

// ─── Config ────────────────────────────────────────────────────
const PORT      = process.env.PORT || 3001;
const LIVE_INTERVAL_MS = 9000;   // matches frontend's 9 s
const MAX_INCIDENTS    = 48;

// ═══════════════════════════════════════════════════════════════
//  REFERENCE DATA
// ═══════════════════════════════════════════════════════════════
const TN_DISTRICTS = [
  "Chennai","Tiruvallur","Kanchipuram","Chengalpattu","Vellore",
  "Ranipet","Tirupattur","Krishnagiri","Dharmapuri","Salem",
  "Namakkal","Erode","Tiruppur","Coimbatore","The Nilgiris",
  "Tiruvannamalai","Viluppuram","Kallakurichi","Cuddalore",
  "Perambalur","Ariyalur","Thanjavur","Tiruvarur","Nagapattinam",
  "Mayiladuthurai","Tiruchirapalli","Karur","Dindigul","Madurai",
  "Sivaganga","Ramanathapuram","Virudhunagar","Tenkasi",
  "Tirunelveli","Thoothukudi","Kanyakumari","Pudukkottai"
];

const INCIDENT_TYPES = [
  "Repeat Offender Tag","Political Defacement","Large Mural Vandalism",
  "Paint Throw","Gang Territory Mark","Obscene Content",
  "Public Art Damage","Monument Defacement","Commercial Vandalism",
  "Infrastructure Tag"
];

const SURFACES = [
  "Bridge Structure","Public Wall","Metro Station","Bus Stand",
  "Temple Compound","School Boundary","Road Underpass",
  "Railway Overbridge","Market Area","Government Building"
];

const AREAS    = ["Small (<1m²)","Medium (1–5m²)","Large (5–10m²)","Very Large (>10m²)"];
const SEVERITIES = ["low","medium","high","critical"];
const STATUSES   = ["UNASSIGNED","DISPATCHED","RESOLVED","REVIEW"];
const AI_TAGS    = [
  "spray_tag","political_text","mural","throw_up","stencil",
  "marker_tag","gang_symbol","obscenity","faded_old","fresh_wet"
];

// ─── Approximate geo-centres for each district ─────────────────
const DISTRICT_COORDS = {
  "Chennai":[80.2707,13.0827],"Tiruvallur":[79.9158,13.1429],
  "Kanchipuram":[79.7036,12.8333],"Chengalpattu":[79.9751,12.6921],
  "Vellore":[79.1324,12.9165],"Ranipet":[79.3323,12.9229],
  "Tirupattur":[78.5727,12.4957],"Krishnagiri":[78.2137,12.5264],
  "Dharmapuri":[78.1582,12.1272],"Salem":[78.1460,11.6643],
  "Namakkal":[77.8253,11.2189],"Erode":[77.7274,11.3410],
  "Tiruppur":[77.3411,11.1085],"Coimbatore":[76.9558,11.0168],
  "The Nilgiris":[76.7337,11.4916],"Tiruvannamalai":[79.0747,12.2253],
  "Viluppuram":[79.4898,11.9401],"Kallakurichi":[79.0053,11.7384],
  "Cuddalore":[79.7682,11.7447],"Perambalur":[78.8801,11.2338],
  "Ariyalur":[79.0768,11.1435],"Thanjavur":[79.1378,10.7870],
  "Tiruvarur":[79.6362,10.7726],"Nagapattinam":[79.8445,10.7667],
  "Mayiladuthurai":[79.6514,11.1011],"Tiruchirapalli":[78.7047,10.7905],
  "Karur":[78.0800,10.9601],"Dindigul":[77.9803,10.3673],
  "Madurai":[78.1198,9.9252],"Sivaganga":[78.4816,9.8472],
  "Ramanathapuram":[78.8308,9.3639],"Virudhunagar":[77.9620,9.5851],
  "Tenkasi":[77.3152,8.9592],"Tirunelveli":[77.7567,8.7139],
  "Thoothukudi":[78.1348,8.7642],"Kanyakumari":[77.5385,8.0883],
  "Pudukkottai":[78.8000,10.3833]
};

// ═══════════════════════════════════════════════════════════════
//  HELPERS
// ═══════════════════════════════════════════════════════════════
const ri    = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
const ch    = arr => arr[ri(0, arr.length - 1)];
const padN  = n => String(n).padStart(2, '0');
const nowTs = () => new Date().toTimeString().slice(0, 8);

function timeAgoStr(secsAgo) {
  if (secsAgo < 60)  return secsAgo + 's ago';
  if (secsAgo < 3600) return Math.floor(secsAgo / 60) + 'm ago';
  return Math.floor(secsAgo / 3600) + 'h ago';
}

let _incCounter = 1000;
function generateIncident(opts = {}) {
  _incCounter++;
  const district = opts.district || ch(TN_DISTRICTS);
  const sev      = opts.severity || (opts.isNew ? ch(["high","critical"]) : ch(SEVERITIES));
  const secsAgo  = opts.isNew ? ri(5, 60) : ri(30, 10800);
  const coords   = DISTRICT_COORDS[district] || [78.65, 11.12];
  const jitter   = () => (Math.random() - 0.5) * 0.5;
  const tags     = [...AI_TAGS].sort(() => Math.random() - 0.5).slice(0, ri(2, 4));

  return {
    id:         `INC-${_incCounter}`,
    cam:        `CAM-${padN(padN(ri(1, 15)))}`,
    type:       ch(INCIDENT_TYPES),
    district,
    severity:   sev,
    status:     opts.isNew ? "UNASSIGNED" : ch(STATUSES),
    timeAgo:    opts.isNew ? "just now" : timeAgoStr(secsAgo),
    createdAt:  new Date(Date.now() - secsAgo * 1000).toISOString(),
    confidence: ri(72, 98),
    surface:    ch(SURFACES),
    area:       ch(AREAS),
    detectedAt: `${padN(ri(6,23))}:${padN(ri(0,59))}:${padN(ri(0,59))}`,
    daysAgo:    ri(0, 6),
    tags,
    coordinates: [
      parseFloat((coords[0] + jitter()).toFixed(4)),
      parseFloat((coords[1] + jitter()).toFixed(4))
    ]
  };
}

// ─── Seed initial incidents ────────────────────────────────────
let incidents = [];
for (let i = 0; i < 38; i++) incidents.push(generateIncident());
incidents.sort((a, b) => {
  const order = { critical:0, high:1, medium:2, low:3 };
  return order[a.severity] - order[b.severity];
});

// ═══════════════════════════════════════════════════════════════
//  STATS HELPER
// ═══════════════════════════════════════════════════════════════
function computeStats() {
  const total      = incidents.length;
  const unassigned = incidents.filter(i => i.status === 'UNASSIGNED').length;
  const highCrit   = incidents.filter(i => i.severity === 'high' || i.severity === 'critical').length;
  const resolved   = incidents.filter(i => i.status === 'RESOLVED').length;
  const rate       = total > 0 ? Math.round(((total - unassigned) / total) * 100) : 0;
  const avgConf    = total > 0 ? Math.round(incidents.reduce((s,i) => s + i.confidence, 0) / total) : 0;
  const critical   = incidents.filter(i => i.severity === 'critical' && i.status !== 'RESOLVED').length;
  return { total, unassigned, highCrit, resolved, rate, avgConf, critical };
}

// ═══════════════════════════════════════════════════════════════
//  EXPRESS APP
// ═══════════════════════════════════════════════════════════════
const app    = express();
const server = http.createServer(app);

app.use(cors());
app.use(express.json());

// Serve frontend
app.get('/', (req, res) => {
  res.sendFile(__dirname + '/urbanscan_frontend.html');
});

// ── Request logger ──────────────────────────────────────────────
app.use((req, _res, next) => {
  console.log(`[${nowTs()}] ${req.method} ${req.path}`);
  next();
});

// ────────────────────────────────────────────────────────────────
//  GET /api/incidents
//  Query params: severity, status, district, limit, offset, sort
// ────────────────────────────────────────────────────────────────
app.get('/api/incidents', (req, res) => {
  const { severity, status, district, limit = 100, offset = 0, sort = 'severity' } = req.query;
  const order = { critical:0, high:1, medium:2, low:3 };

  let filtered = [...incidents];
  if (severity && severity !== 'all') filtered = filtered.filter(i => i.severity === severity);
  if (status   && status   !== 'all') filtered = filtered.filter(i => i.status   === status);
  if (district && district !== 'all') filtered = filtered.filter(i => i.district === district);

  if (sort === 'severity') filtered.sort((a,b) => order[a.severity] - order[b.severity]);
  else if (sort === 'date') filtered.sort((a,b) => new Date(b.createdAt) - new Date(a.createdAt));

  const total  = filtered.length;
  const paged  = filtered.slice(Number(offset), Number(offset) + Number(limit));
  res.json({ total, offset: Number(offset), limit: Number(limit), incidents: paged });
});

// ────────────────────────────────────────────────────────────────
//  GET /api/incidents/:id
// ────────────────────────────────────────────────────────────────
app.get('/api/incidents/:id', (req, res) => {
  const inc = incidents.find(i => i.id === req.params.id);
  if (!inc) return res.status(404).json({ error: 'Incident not found' });
  res.json(inc);
});

// ────────────────────────────────────────────────────────────────
//  PATCH /api/incidents/:id/status
//  Body: { status: "RESOLVED" | "DISPATCHED" | "REVIEW" | "UNASSIGNED" }
// ────────────────────────────────────────────────────────────────
app.patch('/api/incidents/:id/status', (req, res) => {
  const inc = incidents.find(i => i.id === req.params.id);
  if (!inc) return res.status(404).json({ error: 'Incident not found' });

  const { status } = req.body;
  if (!STATUSES.includes(status))
    return res.status(400).json({ error: `Invalid status. Must be one of: ${STATUSES.join(', ')}` });

  inc.status = status;
  inc.updatedAt = new Date().toISOString();

  // Broadcast stats change to all WS clients
  broadcast({ type: 'STATS_UPDATE', payload: computeStats() });
  res.json({ success: true, incident: inc });
});

// ────────────────────────────────────────────────────────────────
//  GET /api/stats
// ────────────────────────────────────────────────────────────────
app.get('/api/stats', (_req, res) => {
  res.json({ ...computeStats(), timestamp: new Date().toISOString() });
});

// ────────────────────────────────────────────────────────────────
//  GET /api/analytics
//  Returns the full payload the Analytics view needs in one call
// ────────────────────────────────────────────────────────────────
app.get('/api/analytics', (_req, res) => {
  const stats = computeStats();

  // Severity breakdown
  const bySeverity = { critical:0, high:0, medium:0, low:0 };
  incidents.forEach(i => bySeverity[i.severity]++);

  // Status distribution
  const byStatus = { UNASSIGNED:0, DISPATCHED:0, REVIEW:0, RESOLVED:0 };
  incidents.forEach(i => { byStatus[i.status] = (byStatus[i.status]||0) + 1; });

  // Top districts
  const distCounts = {};
  incidents.forEach(i => { distCounts[i.district] = (distCounts[i.district]||0) + 1; });
  const topDistricts = Object.entries(distCounts)
    .sort((a,b) => b[1]-a[1]).slice(0,8)
    .map(([name,count]) => ({ name, count }));

  // Incident type frequencies
  const typeCounts = {};
  incidents.forEach(i => { typeCounts[i.type] = (typeCounts[i.type]||0) + 1; });
  const typeFrequency = Object.entries(typeCounts)
    .sort((a,b) => b[1]-a[1])
    .map(([type,count]) => ({ type, count }));

  // Surface analysis
  const surfCounts = {};
  incidents.forEach(i => { surfCounts[i.surface] = (surfCounts[i.surface]||0) + 1; });
  const surfaceAnalysis = Object.entries(surfCounts)
    .sort((a,b) => b[1]-a[1]).slice(0,7)
    .map(([surface,count]) => ({ surface, count }));

  // Timeline (last 24 h, one bucket per hour)
  const now    = Date.now();
  const hourMs = 3600000;
  const timeline = Array.from({ length: 24 }, (_, h) => {
    const from = now - (24 - h) * hourMs;
    const to   = from + hourMs;
    const label = `${padN(new Date(from).getHours())}:00`;
    const count = incidents.filter(i => {
      const t = new Date(i.createdAt).getTime();
      return t >= from && t < to;
    }).length;
    return { hour: h, label, count };
  });

  // Hourly heatmap (today only, by hour-of-day bucket)
  const heatmap = Array.from({ length: 24 }, (_, h) => {
    const count = incidents.filter(i => new Date(i.createdAt).getHours() === h).length;
    return { hour: h, label: padN(h), count };
  });

  res.json({
    timestamp: new Date().toISOString(),
    stats,
    bySeverity,
    byStatus,
    topDistricts,
    typeFrequency,
    surfaceAnalysis,
    timeline,
    heatmap
  });
});

// ────────────────────────────────────────────────────────────────
//  GET /api/districts
//  Returns summary for all 37 districts, sorted by incident count
// ────────────────────────────────────────────────────────────────
app.get('/api/districts', (req, res) => {
  const { search } = req.query;
  let names = TN_DISTRICTS;
  if (search) names = names.filter(n => n.toLowerCase().includes(search.toLowerCase()));

  const result = names.map(name => districtSummary(name))
    .sort((a,b) => b.total - a.total);

  res.json({ count: result.length, districts: result });
});

// ────────────────────────────────────────────────────────────────
//  GET /api/districts/:name
//  Full detail for one district
// ────────────────────────────────────────────────────────────────
app.get('/api/districts/:name', (req, res) => {
  const name = decodeURIComponent(req.params.name);
  if (!TN_DISTRICTS.includes(name))
    return res.status(404).json({ error: 'District not found' });

  const incs      = incidents.filter(i => i.district === name);
  const bySev     = { critical:0, high:0, medium:0, low:0 };
  const byStatus  = { UNASSIGNED:0, DISPATCHED:0, REVIEW:0, RESOLVED:0 };
  const byType    = {};
  const bySurface = {};
  const byDay     = {};

  incs.forEach(i => {
    bySev[i.severity]++;
    byStatus[i.status] = (byStatus[i.status]||0) + 1;
    byType[i.type]     = (byType[i.type]||0)     + 1;
    bySurface[i.surface] = (bySurface[i.surface]||0) + 1;
    byDay[i.daysAgo]   = (byDay[i.daysAgo]||0)   + 1;
  });

  const maxSev    = ['critical','high','medium','low'].find(s => bySev[s] > 0) || 'none';
  const avgConf   = incs.length > 0 ? Math.round(incs.reduce((s,i) => s+i.confidence, 0) / incs.length) : 0;
  const unassigned = byStatus.UNASSIGNED || 0;
  const resolved  = byStatus.RESOLVED   || 0;
  const resRate   = incs.length > 0 ? Math.round((1 - unassigned / incs.length) * 100) : 100;

  const topTypes   = Object.entries(byType).sort((a,b) => b[1]-a[1]).slice(0,6).map(([t,c]) => ({type:t,count:c}));
  const topSurface = Object.entries(bySurface).sort((a,b) => b[1]-a[1]).slice(0,5).map(([s,c]) => ({surface:s,count:c}));
  const activityLast7 = Array.from({ length:7 }, (_,i) => ({ daysAgo:i, count: byDay[i]||0 }));
  const coordinates = DISTRICT_COORDS[name] || [78.65, 11.12];

  res.json({
    name, coordinates, total: incs.length,
    maxSeverity: maxSev, avgConfidence: avgConf,
    unassigned, resolved, responseRate: resRate,
    bySeverity: bySev, byStatus, topTypes, topSurface,
    activityLast7,
    recentIncidents: incs.slice(0, 10).map(i => ({
      id: i.id, type: i.type, severity: i.severity,
      status: i.status, confidence: i.confidence, detectedAt: i.detectedAt
    })),
    totalCount: incs.length
  });
});

// ────────────────────────────────────────────────────────────────
//  GET /api/export
//  Query: format (csv|json|geojson), severity, status, district
// ────────────────────────────────────────────────────────────────
app.get('/api/export', (req, res) => {
  const { format = 'csv', severity, status, district } = req.query;

  let filtered = [...incidents];
  if (severity && severity !== 'all') filtered = filtered.filter(i => i.severity === severity);
  if (status   && status   !== 'all') filtered = filtered.filter(i => i.status   === status);
  if (district && district !== 'all') filtered = filtered.filter(i => i.district === district);

  if (format === 'json') {
    res.setHeader('Content-Disposition', 'attachment; filename="urbanscan_incidents.json"');
    res.setHeader('Content-Type', 'application/json');
    return res.json(filtered);
  }

  if (format === 'geojson') {
    const fc = {
      type: "FeatureCollection",
      features: filtered.map(i => ({
        type: "Feature",
        properties: {
          id: i.id, cam: i.cam, type: i.type,
          district: i.district, severity: i.severity,
          status: i.status, confidence: i.confidence,
          surface: i.surface, area: i.area, detectedAt: i.detectedAt
        },
        geometry: { type: "Point", coordinates: i.coordinates }
      }))
    };
    res.setHeader('Content-Disposition', 'attachment; filename="urbanscan_incidents.geojson"');
    res.setHeader('Content-Type', 'application/json');
    return res.json(fc);
  }

  // Default → CSV
  const header = 'ID,CAM,TYPE,DISTRICT,SEVERITY,STATUS,CONFIDENCE,SURFACE,AREA,DETECTED,CREATED_AT\n';
  const rows   = filtered.map(i =>
    `${i.id},${i.cam},"${i.type}",${i.district},${i.severity},${i.status},${i.confidence}%,"${i.surface}","${i.area}",${i.detectedAt},${i.createdAt}`
  ).join('\n');
  res.setHeader('Content-Disposition', 'attachment; filename="urbanscan_incidents.csv"');
  res.setHeader('Content-Type', 'text/csv');
  return res.send(header + rows);
});

// ────────────────────────────────────────────────────────────────
//  GET /api/health
// ────────────────────────────────────────────────────────────────
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'URBANSCAN API',
    version: '1.0.0',
    uptime: process.uptime().toFixed(1) + 's',
    incidents: incidents.length,
    timestamp: new Date().toISOString()
  });
});

// ────────────────────────────────────────────────────────────────
//  404 fallback
// ────────────────────────────────────────────────────────────────
app.use((_req, res) => res.status(404).json({ error: 'Not found' }));

// ─── District summary helper (used by list endpoint) ───────────
function districtSummary(name) {
  const incs = incidents.filter(i => i.district === name);
  const bySev = { critical:0, high:0, medium:0, low:0 };
  const byStatus = { UNASSIGNED:0, DISPATCHED:0, REVIEW:0, RESOLVED:0 };
  incs.forEach(i => {
    bySev[i.severity]++;
    byStatus[i.status] = (byStatus[i.status]||0) + 1;
  });
  const maxSev = ['critical','high','medium','low'].find(s => bySev[s] > 0) || 'none';
  const unassigned = byStatus.UNASSIGNED || 0;
  return { name, total: incs.length, maxSeverity: maxSev, unassigned, byStatus, bySeverity: bySev };
}

// ═══════════════════════════════════════════════════════════════
//  WEBSOCKET SERVER
// ═══════════════════════════════════════════════════════════════
const wss = new WebSocketServer({ server });

function broadcast(payload) {
  const msg = JSON.stringify(payload);
  wss.clients.forEach(client => {
    if (client.readyState === 1 /* OPEN */) client.send(msg);
  });
}

wss.on('connection', (ws, req) => {
  console.log(`[WS] Client connected  (${wss.clients.size} total)`);

  // Send current state on connect
  ws.send(JSON.stringify({
    type: 'INIT',
    payload: {
      incidents: incidents.slice(0, 20),
      stats: computeStats()
    }
  }));

  // Handle messages from client (e.g. status updates via WS)
  ws.on('message', raw => {
    try {
      const msg = JSON.parse(raw);
      if (msg.type === 'UPDATE_STATUS' && msg.id && msg.status) {
        const inc = incidents.find(i => i.id === msg.id);
        if (inc && STATUSES.includes(msg.status)) {
          inc.status    = msg.status;
          inc.updatedAt = new Date().toISOString();
          broadcast({ type: 'STATUS_CHANGED', payload: { id: inc.id, status: inc.status } });
          broadcast({ type: 'STATS_UPDATE',   payload: computeStats() });
        }
      }
    } catch (_) { /* ignore malformed */ }
  });

  ws.on('close', () => {
    console.log(`[WS] Client disconnected (${wss.clients.size} remaining)`);
  });
});

// ─── Heartbeat ping every 30 s ─────────────────────────────────
setInterval(() => {
  broadcast({ type: 'PING', ts: new Date().toISOString() });
}, 30000);

// ═══════════════════════════════════════════════════════════════
//  LIVE INCIDENT SIMULATOR
//  Every 9 s: generate one new high/critical incident,
//  cap list at MAX_INCIDENTS, broadcast to WS clients
// ═══════════════════════════════════════════════════════════════
setInterval(() => {
  // Trim oldest if over cap
  if (incidents.length >= MAX_INCIDENTS) incidents.pop();

  const newInc = generateIncident({ isNew: true });
  incidents.unshift(newInc);

  console.log(`[LIVE] New incident → ${newInc.id}  ${newInc.severity.toUpperCase()}  ${newInc.district}`);
  broadcast({ type: 'NEW_INCIDENT',  payload: newInc });
  broadcast({ type: 'STATS_UPDATE',  payload: computeStats() });
}, LIVE_INTERVAL_MS);

// ═══════════════════════════════════════════════════════════════
//  START
// ═══════════════════════════════════════════════════════════════
server.listen(PORT, () => {
  console.log(`
╔══════════════════════════════════════════════════╗
║         URBANSCAN API  ·  v1.0.0                ║
╠══════════════════════════════════════════════════╣
║  REST  →  http://localhost:${PORT}/api            ║
║  WS    →  ws://localhost:${PORT}                  ║
╠══════════════════════════════════════════════════╣
║  Endpoints:                                      ║
║   GET  /api/health                               ║
║   GET  /api/stats                                ║
║   GET  /api/incidents                            ║
║   GET  /api/incidents/:id                        ║
║   PATCH /api/incidents/:id/status                ║
║   GET  /api/analytics                            ║
║   GET  /api/districts                            ║
║   GET  /api/districts/:name                      ║
║   GET  /api/export?format=csv|json|geojson       ║
╚══════════════════════════════════════════════════╝
`);
});

module.exports = { app, server }; // for testing
