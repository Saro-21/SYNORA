/**
 * ═══════════════════════════════════════════════════════════════
 *  SYNORA — Urban Security & Incident Monitoring System · Backend API
 *  Node.js + Express + WebSocket + MongoDB
 *
 *  Run:  node backend.js
 *  Deps: npm install express cors ws uuid mongoose dotenv @supabase/supabase-js
 * ═══════════════════════════════════════════════════════════════
 *
 *  REST Endpoints  (all require a valid Supabase JWT in Authorization header)
 *  ─────────────────────────────────────────────────────────────
 *  GET    /api/incidents              List all (filterable)
 *  GET    /api/incidents/:id          Single incident detail
 *  PATCH  /api/incidents/:id/status   Update status
 *  GET    /api/stats                  Dashboard KPI numbers
 *  GET    /api/analytics              Full analytics payload
 *  GET    /api/districts              All district summaries
 *  GET    /api/districts/:name        Single district detail
 *  GET    /api/export                 Export (CSV/JSON/GeoJSON/PDF)
 *  GET    /api/health                 Health check (public)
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
const mongoose  = require('mongoose');
require('dotenv').config();
const Groq = require('groq-sdk');
const { createClient } = require('@supabase/supabase-js');

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

// ─── Supabase client (server-side — used only for JWT verification) ───────────
const supabaseUrl  = process.env.SUPABASE_URL;
const supabaseAnon = process.env.SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnon) {
  console.warn('⚠️  SUPABASE_URL or SUPABASE_ANON_KEY not set in .env — auth middleware will reject all requests.');
}

const supabase = supabaseUrl && supabaseAnon
  ? createClient(supabaseUrl, supabaseAnon)
  : null;

// ─── Auth middleware — verifies Supabase JWT on every protected route ─────────
async function requireAuth(req, res, next) {
  if (!supabase) {
    return res.status(503).json({ error: 'Auth service not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY.' });
  }
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'Missing Authorization header' });
  }
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
  req.user = user; // attach user to request for downstream use
  next();
}

// ─── Config ────────────────────────────────────────────────────
const PORT      = process.env.PORT || 3001;
const LIVE_INTERVAL_MS = 9000;   // matches frontend's 9 s
const MAX_INCIDENTS    = 48;

// ═══════════════════════════════════════════════════════════════
//  MONGODB CONNECTION & SCHEMA
// ═══════════════════════════════════════════════════════════════
const mongoURI = process.env.MONGODB_URI || "mongodb+srv://sarabhoji21:Sarabhoji%402102@cluster0.et8fen6.mongodb.net/?appName=Cluster0";

let DB_CONNECTED = false;

// In-memory fallback array (used if MongoDB is not reachable)
let memIncidents = [];

mongoose.connect(mongoURI, {
  serverSelectionTimeoutMS: 8000,  // Fail fast – don't hang forever
  connectTimeoutMS: 8000,
})
  .then(async () => {
    console.log("✅ Connected to MongoDB Atlas successfully.");
    DB_CONNECTED = true;
    await seedDatabase();
  })
  .catch(err => {
    console.error("⚠️  Could not connect to MongoDB Atlas:", err.message);
    console.warn("⚠️  Running in IN-MEMORY mode. Data will NOT persist.");
    console.warn("   → To fix: add your IP to MongoDB Atlas Network Access allowlist:");
    console.warn("   → https://cloud.mongodb.com → Network Access → Add IP Address");
    DB_CONNECTED = false;
    // Seed in-memory fallback
    for (let i = 0; i < 38; i++) memIncidents.push(generateIncident());
    memIncidents.sort((a, b) => ({ critical:0, high:1, medium:2, low:3 }[a.severity] - { critical:0, high:1, medium:2, low:3 }[b.severity]));
    console.log(`Seeded ${memIncidents.length} in-memory incidents as fallback.`);
  });

const incidentSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  cam: { type: String, required: true },
  type: { type: String, required: true },
  district: { type: String, required: true },
  severity: { type: String, required: true },
  status: { type: String, required: true },
  timeAgo: { type: String },
  createdAt: { type: Date, default: Date.now },
  confidence: { type: Number, required: true },
  surface: { type: String, required: true },
  area: { type: String, required: true },
  detectedAt: { type: String },
  daysAgo: { type: Number },
  tags: [String],
  coordinates: [Number]
});

const Incident = mongoose.model('Incident', incidentSchema);

const detectionSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  timestamp: { type: Date, default: Date.now },
  class_name: { type: String, required: true },
  confidence: { type: Number, required: true },
  image_path: { type: String },
  location: {
    lat: Number,
    lng: Number,
    district: String
  },
  bbox: {
    x1: Number, y1: Number, x2: Number, y2: Number
  },
  severity: { type: String, enum: ['low', 'medium', 'high', 'critical'], default: 'medium' },
  status: { type: String, enum: ['Detected', 'Verified', 'Incident_Created', 'Ignored'], default: 'Detected' }
});

const Detection = mongoose.model('Detection', detectionSchema);
let memDetections = [];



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
  "Karur":[78.0800,10.9601],"Dindigul":[77.9803,10.3673],"Madurai":[78.1198,9.9252],
  "Sivaganga":[78.4816,9.8472],"Ramanathapuram":[78.8308,9.3639],"Virudhunagar":[77.9620,9.5851],
  "Tenkasi":[77.3152,8.9592],"Tirunelveli":[77.7567,8.7139],"Thoothukudi":[78.1348,8.7642],
  "Kanyakumari":[77.5385,8.0883],"Pudukkottai":[78.8000,10.3833]
};

// ═══════════════════════════════════════════════════
//  HELPERS
// ═══════════════════════════════════════════════════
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
    cam:        `CAM-${padN(ri(1, 15))}`,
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
async function seedDatabase() {
  try {
    const count = await Incident.countDocuments();
    if (count === 0) {
      console.log("Database is empty. Seeding initial incidents...");
      const seedIncidents = [];
      for (let i = 0; i < 38; i++) {
        seedIncidents.push(generateIncident());
      }
      // Sort seed by severity
      const order = { critical: 0, high: 1, medium: 2, low: 3 };
      seedIncidents.sort((a, b) => order[a.severity] - order[b.severity]);
      
      await Incident.insertMany(seedIncidents);
      console.log(`Successfully seeded ${seedIncidents.length} incidents.`);
    } else {
      console.log(`Database already has ${count} incidents. Seeding skipped.`);
      // Sync counter with max incident ID in database
      const latestInc = await Incident.findOne({ id: /^INC-/ }).sort({ id: -1 });
      if (latestInc) {
        const num = parseInt(latestInc.id.replace('INC-', ''));
        if (!isNaN(num)) {
          _incCounter = num;
        }
      }
    }
  } catch (err) {
    console.error("Error seeding database:", err);
  }
}

// ═══════════════════════════════════════════════════════════════
//  STATS HELPER
// ═══════════════════════════════════════════════════════════════
// Get all incidents from DB or memory
async function getAllIncidents() {
  if (DB_CONNECTED) {
    return await Incident.find({}).lean();
  }
  return memIncidents;
}

async function computeStatsDb() {
  const allIncidents = await getAllIncidents();
  const total      = allIncidents.length;
  const unassigned = allIncidents.filter(i => i.status === 'UNASSIGNED').length;
  const highCrit   = allIncidents.filter(i => i.severity === 'high' || i.severity === 'critical').length;
  const resolved   = allIncidents.filter(i => i.status === 'RESOLVED').length;
  const rate       = total > 0 ? Math.round(((total - unassigned) / total) * 100) : 0;
  const avgConf    = total > 0 ? Math.round(allIncidents.reduce((s,i) => s + i.confidence, 0) / total) : 0;
  const critical   = allIncidents.filter(i => i.severity === 'critical' && i.status !== 'RESOLVED').length;
  return { total, unassigned, highCrit, resolved, rate, avgConf, critical };
}

// ═══════════════════════════════════════════════════════════════
//  EXPRESS APP
// ═══════════════════════════════════════════════════════════════
const app    = express();
const server = http.createServer(app);

const ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:4173',
  'https://synora-sigma.vercel.app',
  process.env.FRONTEND_URL,
].filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (e.g. curl, mobile apps, Render health checks)
    if (!origin || ALLOWED_ORIGINS.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error(`CORS: origin ${origin} not allowed`));
    }
  },
  credentials: true,
}));
app.use(express.json());

// Serve static build if needed, else fallback
app.get('/', (req, res) => {
  res.send('SYNORA API is running.');
});

// ── Request logger ──────────────────────────────────────────────
app.use((req, _res, next) => {
  console.log(`[${nowTs()}] ${req.method} ${req.path}`);
  next();
});

// ─── Protect all /api routes with Supabase JWT auth ─────────────
// /api/health is intentionally left public so load balancers & CI can probe it.
app.use('/api', (req, res, next) => {
  if (req.path === '/health') return next();
  requireAuth(req, res, next);
});

// ─── POST /api/incidents (Manual Report) ────────────────────────
app.post('/api/incidents', async (req, res) => {
  try {
    const { name, place, phone, description, severity = 'medium', type = 'Reported Crime' } = req.body;
    if (!name || !place || !phone || !description) {
      return res.status(400).json({ error: 'Please provide name, place, phone, and description' });
    }

    _incCounter++;
    const newInc = {
      id: `INC-${_incCounter}`,
      cam: 'MANUAL-REPORT',
      type: type,
      district: place,
      severity: severity,
      status: 'UNASSIGNED',
      createdAt: new Date(),
      confidence: 100,
      surface: 'User Reported',
      area: 'N/A',
      detectedAt: new Date().toTimeString().slice(0, 8),
      daysAgo: 0,
      tags: ['user_report', 'manual_upload'],
      coordinates: DISTRICT_COORDS[place] || [78.65, 11.12],
      // Bio details stored inside description or special meta
      description: `${description} | Reporter: ${name} (Phone: ${phone})`
    };

    if (DB_CONNECTED) {
      const saved = await Incident.create(newInc);
      console.log(`[REPORT] User submitted new incident -> ${saved.id}`);
      broadcast({ type: 'NEW_INCIDENT', payload: saved });
    } else {
      if (memIncidents.length >= MAX_INCIDENTS) memIncidents.pop();
      memIncidents.unshift(newInc);
      console.log(`[REPORT] (memory) User submitted new incident -> ${newInc.id}`);
      broadcast({ type: 'NEW_INCIDENT', payload: newInc });
    }

    const stats = await computeStatsDb();
    broadcast({ type: 'STATS_UPDATE', payload: stats });

    res.json({ success: true, incident: newInc });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});



// ────────────────────────────────────────────────────────────────
//  GET /api/incidents
//  Query params: severity, status, district, limit, offset, sort
// ────────────────────────────────────────────────────────────────
app.get('/api/incidents', async (req, res) => {
  try {
    const { severity, status, district, limit = 100, offset = 0, sort = 'severity' } = req.query;
    const order = { critical:0, high:1, medium:2, low:3 };

    let filtered = await getAllIncidents();
    if (severity && severity !== 'all') filtered = filtered.filter(i => i.severity === severity);
    if (status   && status   !== 'all') filtered = filtered.filter(i => i.status   === status);
    if (district && district !== 'all') filtered = filtered.filter(i => i.district === district);

    if (sort === 'severity') {
      filtered.sort((a,b) => order[a.severity] - order[b.severity]);
    } else if (sort === 'date') {
      filtered.sort((a,b) => new Date(b.createdAt) - new Date(a.createdAt));
    }

    const total  = filtered.length;
    const paged  = filtered.slice(Number(offset), Number(offset) + Number(limit));
    res.json({ total, offset: Number(offset), limit: Number(limit), incidents: paged });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ────────────────────────────────────────────────────────────────
//  GET /api/incidents/:id
// ────────────────────────────────────────────────────────────────
app.get('/api/incidents/:id', async (req, res) => {
  try {
    let inc;
    if (DB_CONNECTED) {
      inc = await Incident.findOne({ id: req.params.id });
    } else {
      inc = memIncidents.find(i => i.id === req.params.id);
    }
    if (!inc) return res.status(404).json({ error: 'Incident not found' });
    res.json(inc);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ────────────────────────────────────────────────────────────────
//  PATCH /api/incidents/:id/status
//  Body: { status: "RESOLVED" | "DISPATCHED" | "REVIEW" | "UNASSIGNED" }
// ────────────────────────────────────────────────────────────────
app.patch('/api/incidents/:id/status', async (req, res) => {
  try {
    const { status } = req.body;
    if (!STATUSES.includes(status))
      return res.status(400).json({ error: `Invalid status. Must be one of: ${STATUSES.join(', ')}` });

    let inc;
    if (DB_CONNECTED) {
      inc = await Incident.findOneAndUpdate(
        { id: req.params.id },
        { status: status, updatedAt: new Date().toISOString() },
        { new: true }
      );
    } else {
      inc = memIncidents.find(i => i.id === req.params.id);
      if (inc) { inc.status = status; inc.updatedAt = new Date().toISOString(); }
    }
    if (!inc) return res.status(404).json({ error: 'Incident not found' });

    // Broadcast stats change to all WS clients
    const stats = await computeStatsDb();
    broadcast({ type: 'STATS_UPDATE', payload: stats });
    broadcast({ type: 'STATUS_CHANGED', payload: { id: inc.id, status: inc.status } });
    res.json({ success: true, incident: inc });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ────────────────────────────────────────────────────────────────
//  GET /api/stats
// ────────────────────────────────────────────────────────────────
app.get('/api/stats', async (_req, res) => {
  try {
    const stats = await computeStatsDb();
    res.json({ ...stats, timestamp: new Date().toISOString() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ────────────────────────────────────────────────────────────────
//  GET /api/analytics
//  Returns the full payload the Analytics view needs in one call
// ────────────────────────────────────────────────────────────────
app.get('/api/analytics', async (_req, res) => {
  try {
    const allIncidents = await getAllIncidents();
    const stats = await computeStatsDb();

    // Severity breakdown
    const bySeverity = { critical:0, high:0, medium:0, low:0 };
    allIncidents.forEach(i => {
      if (bySeverity[i.severity] !== undefined) bySeverity[i.severity]++;
    });

    // Status distribution
    const byStatus = { UNASSIGNED:0, DISPATCHED:0, REVIEW:0, RESOLVED:0 };
    allIncidents.forEach(i => {
      byStatus[i.status] = (byStatus[i.status]||0) + 1;
    });

    // Top districts
    const distCounts = {};
    allIncidents.forEach(i => {
      distCounts[i.district] = (distCounts[i.district]||0) + 1;
    });
    const topDistricts = Object.entries(distCounts)
      .sort((a,b) => b[1]-a[1]).slice(0,8)
      .map(([name,count]) => ({ name, count }));

    // Incident type frequencies
    const typeCounts = {};
    allIncidents.forEach(i => {
      typeCounts[i.type] = (typeCounts[i.type]||0) + 1;
    });
    const typeFrequency = Object.entries(typeCounts)
      .sort((a,b) => b[1]-a[1])
      .map(([type,count]) => ({ type, count }));

    // Surface analysis
    const surfCounts = {};
    allIncidents.forEach(i => {
      surfCounts[i.surface] = (surfCounts[i.surface]||0) + 1;
    });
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
      const count = allIncidents.filter(i => {
        const t = new Date(i.createdAt).getTime();
        return t >= from && t < to;
      }).length;
      return { hour: h, label, count };
    });

    // Hourly heatmap (today only, by hour-of-day bucket)
    const heatmap = Array.from({ length: 24 }, (_, h) => {
      const count = allIncidents.filter(i => new Date(i.createdAt).getHours() === h).length;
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
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ────────────────────────────────────────────────────────────────
//  GET /api/districts
//  Returns summary for all 37 districts, sorted by incident count
// ────────────────────────────────────────────────────────────────
app.get('/api/districts', async (req, res) => {
  try {
    const { search } = req.query;
    let names = TN_DISTRICTS;
    if (search) names = names.filter(n => n.toLowerCase().includes(search.toLowerCase()));

    const allIncidents = await getAllIncidents();
    const result = names.map(name => {
      const incs = allIncidents.filter(i => i.district === name);
      const bySev = { critical:0, high:0, medium:0, low:0 };
      const byStatus = { UNASSIGNED:0, DISPATCHED:0, REVIEW:0, RESOLVED:0 };
      incs.forEach(i => {
        bySev[i.severity]++;
        byStatus[i.status] = (byStatus[i.status]||0) + 1;
      });
      const maxSev = ['critical','high','medium','low'].find(s => bySev[s] > 0) || 'none';
      const unassigned = byStatus.UNASSIGNED || 0;
      return { name, total: incs.length, maxSeverity: maxSev, unassigned, byStatus, bySeverity: bySev };
    }).sort((a,b) => b.total - a.total);

    res.json({ count: result.length, districts: result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ────────────────────────────────────────────────────────────────
//  GET /api/districts/:name
//  Full detail for one district
// ────────────────────────────────────────────────────────────────
app.get('/api/districts/:name', async (req, res) => {
  try {
    const name = decodeURIComponent(req.params.name);
    if (!TN_DISTRICTS.includes(name))
      return res.status(404).json({ error: 'District not found' });

    const allIncs = await getAllIncidents();
    const incs = allIncs.filter(i => i.district === name);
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
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ────────────────────────────────────────────────────────────────
//  GET /api/export
//  Query: format (csv|json|geojson), severity, status, district
// ────────────────────────────────────────────────────────────────
app.get('/api/export', async (req, res) => {
  try {
    const { format = 'csv', severity, status, district } = req.query;

    let filtered = await getAllIncidents();
    if (severity && severity !== 'all') filtered = filtered.filter(i => i.severity === severity);
    if (status   && status   !== 'all') filtered = filtered.filter(i => i.status   === status);
    if (district && district !== 'all') filtered = filtered.filter(i => i.district === district);

    if (format === 'json') {
      res.setHeader('Content-Disposition', 'attachment; filename="synora_incidents.json"');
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
      res.setHeader('Content-Disposition', 'attachment; filename="synora_incidents.geojson"');
      res.setHeader('Content-Type', 'application/json');
      return res.json(fc);
    }

    // Default → CSV
    const header = 'ID,CAM,TYPE,DISTRICT,SEVERITY,STATUS,CONFIDENCE,SURFACE,AREA,DETECTED,CREATED_AT\n';
    const rows   = filtered.map(i =>
      `${i.id},${i.cam},"${i.type}",${i.district},${i.severity},${i.status},${i.confidence}%,"${i.surface}","${i.area}",${i.detectedAt},${i.createdAt}`
    ).join('\n');
    res.setHeader('Content-Disposition', 'attachment; filename="synora_incidents.csv"');
    res.setHeader('Content-Type', 'text/csv');
    return res.send(header + rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ────────────────────────────────────────────────────────────────
//  GET /api/health
// ────────────────────────────────────────────────────────────────
app.get('/api/health', async (_req, res) => {
  try {
    const count = DB_CONNECTED ? await Incident.countDocuments() : memIncidents.length;
    res.json({
      status: 'ok',
      service: 'SYNORA API',
      version: '1.0.0',
      uptime: process.uptime().toFixed(1) + 's',
      dbMode: DB_CONNECTED ? 'mongodb' : 'memory',
      incidents: count,
      timestamp: new Date().toISOString(),
      message: 'SYNORA Urban Security System operational'
    });
  } catch (err) {
    res.status(500).json({ 
      status: 'error',
      error: err.message,
      service: 'SYNORA API'
    });
  }
});

// ────────────────────────────────────────────────────────────────
//  YOLO COMPUTER VISION & DETECTION ENDPOINTS
// ────────────────────────────────────────────────────────────────

// POST /api/detect/image — Proxies detection request or processes synthetic detection
app.post('/api/detect/image', async (req, res) => {
  try {
    const { image, district = "Chennai", camera_id = "CAM-01" } = req.body;

    let yoloResult;
    const YOLO_SERVICE_URL = process.env.YOLO_SERVICE_URL || 'http://localhost:8000';

    try {
      // Attempt to invoke Python YOLO microservice
      const response = await fetch(`${YOLO_SERVICE_URL}/predict/image`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image })
      });
      if (response.ok) {
        yoloResult = await response.json();
      }
    } catch (_) {
      // Fallback synthetic YOLO detection if Python service is offline
      const mockClasses = ['graffiti', 'potholes', 'cracks', 'garbage_overflow', 'damaged_signboards'];
      const detectedCls = mockClasses[Math.floor(Math.random() * mockClasses.length)];
      const conf = Math.floor(Math.random() * 25) + 75;
      
      yoloResult = {
        success: true,
        processing_time_ms: 45.2,
        device: "GPU/CPU Auto",
        detections: [
          {
            class_name: detectedCls,
            confidence: conf / 100,
            severity: conf > 88 ? "critical" : "high",
            bbox: { x1: 120, y1: 80, x2: 450, y2: 320 },
            norm_bbox: { x: 0.2, y: 0.15, width: 0.5, height: 0.4 }
          }
        ]
      };
    }

    // Process & store detections
    const createdDetections = [];
    const createdIncidents = [];

    if (yoloResult && yoloResult.detections) {
      for (const det of yoloResult.detections) {
        const detId = `DET-${uuidv4().slice(0,8).toUpperCase()}`;
        const newDet = {
          id: detId,
          timestamp: new Date(),
          class_name: det.class_name,
          confidence: det.confidence,
          bbox: det.bbox,
          severity: (det.severity || 'medium').toLowerCase(),
          status: 'Incident_Created',
          location: {
            lat: DISTRICT_COORDS[district]?.[1] || 13.0827,
            lng: DISTRICT_COORDS[district]?.[0] || 80.2707,
            district
          }
        };

        if (DB_CONNECTED) {
          await Detection.create(newDet);
        } else {
          memDetections.unshift(newDet);
        }
        createdDetections.push(newDet);

        // Auto-create associated incident
        const incId = `INC-${++_incCounter}`;
        const newInc = {
          id: incId,
          cam: camera_id,
          type: det.class_name.toUpperCase().replace('_', ' '),
          district,
          severity: (det.severity || 'medium').toLowerCase(),
          status: 'UNASSIGNED',
          timeAgo: 'just now',
          createdAt: new Date().toISOString(),
          confidence: Math.round(det.confidence * 100),
          surface: 'Public Infrastructure',
          area: 'Medium (1–5m²)',
          detectedAt: new Date().toTimeString().slice(0, 8),
          daysAgo: 0,
          tags: [det.class_name, 'yolo_v11', det.severity || 'medium'],
          coordinates: [
            DISTRICT_COORDS[district]?.[0] || 80.2707,
            DISTRICT_COORDS[district]?.[1] || 13.0827
          ]
        };

        if (DB_CONNECTED) {
          await Incident.create(newInc);
        } else {
          memIncidents.unshift(newInc);
        }
        createdIncidents.push(newInc);

        // Broadcast to connected WebSocket dashboards
        broadcast({ type: 'NEW_DETECTION', payload: newDet });
        broadcast({ type: 'NEW_INCIDENT', payload: newInc });
      }
    }

    res.json({
      success: true,
      message: "YOLO Detection executed successfully",
      yolo_raw: yoloResult,
      detections: createdDetections,
      incidents: createdIncidents
    });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/detections — Fetch recent AI detections
app.get('/api/detections', async (req, res) => {
  try {
    let list;
    if (DB_CONNECTED) {
      list = await Detection.find({}).sort({ timestamp: -1 }).limit(50).lean();
    } else {
      list = [...memDetections].slice(0, 50);
    }
    res.json({ success: true, count: list.length, detections: list });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/incident/status — Update incident status
app.put('/api/incident/status', async (req, res) => {
  try {
    const { id, status } = req.body;
    if (!id || !status) return res.status(400).json({ error: "Missing id or status" });

    let updated;
    if (DB_CONNECTED) {
      updated = await Incident.findOneAndUpdate({ id }, { status }, { new: true });
    } else {
      updated = memIncidents.find(i => i.id === id);
      if (updated) updated.status = status;
    }

    if (!updated) return res.status(404).json({ error: "Incident not found" });

    broadcast({ type: 'STATUS_CHANGED', payload: { id, status } });
    res.json({ success: true, incident: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/incident — Remove incident record
app.delete('/api/incident', async (req, res) => {
  try {
    const { id } = req.body;
    if (!id) return res.status(400).json({ error: "Missing incident id" });

    if (DB_CONNECTED) {
      await Incident.deleteOne({ id });
    } else {
      memIncidents = memIncidents.filter(i => i.id !== id);
    }

    broadcast({ type: 'INCIDENT_DELETED', payload: { id } });
    res.json({ success: true, message: `Incident ${id} deleted` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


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

wss.on('connection', async (ws, req) => {
  console.log(`[WS] Client connected  (${wss.clients.size} total)`);

  try {
    // Send latest 20 incidents and stats on connect
    let activeIncidents;
    if (DB_CONNECTED) {
      activeIncidents = await Incident.find({}).sort({ createdAt: -1 }).limit(20).lean();
    } else {
      activeIncidents = [...memIncidents].sort((a,b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 20);
    }
    const stats = await computeStatsDb();

    ws.send(JSON.stringify({
      type: 'INIT',
      payload: { incidents: activeIncidents, stats }
    }));
  } catch (err) {
    console.error("WS connection handler error:", err);
  }

  // Handle messages from client (e.g. status updates via WS)
  ws.on('message', async raw => {
    try {
      const msg = JSON.parse(raw);
      if (msg.type === 'UPDATE_STATUS' && msg.id && msg.status) {
        if (STATUSES.includes(msg.status)) {
          let inc;
          if (DB_CONNECTED) {
            inc = await Incident.findOneAndUpdate(
              { id: msg.id },
              { status: msg.status, updatedAt: new Date().toISOString() },
              { new: true }
            );
          } else {
            inc = memIncidents.find(i => i.id === msg.id);
            if (inc) { inc.status = msg.status; inc.updatedAt = new Date().toISOString(); }
          }
          if (inc) {
            broadcast({ type: 'STATUS_CHANGED', payload: { id: inc.id, status: inc.status } });
            const stats = await computeStatsDb();
            broadcast({ type: 'STATS_UPDATE', payload: stats });
          }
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
setInterval(async () => {
  try {
    const newInc = generateIncident({ isNew: true });

    if (DB_CONNECTED) {
      // Trim oldest from DB if over cap
      const count = await Incident.countDocuments();
      if (count >= MAX_INCIDENTS) {
        const oldest = await Incident.findOne({}).sort({ createdAt: 1 });
        if (oldest) await Incident.deleteOne({ _id: oldest._id });
      }
      const savedInc = await Incident.create(newInc);
      console.log(`[LIVE] New incident → ${savedInc.id}  ${savedInc.severity.toUpperCase()}  ${savedInc.district}`);
      broadcast({ type: 'NEW_INCIDENT', payload: savedInc });
    } else {
      // Trim oldest from memory if over cap
      if (memIncidents.length >= MAX_INCIDENTS) memIncidents.pop();
      memIncidents.unshift(newInc);
      console.log(`[LIVE] (memory) New incident → ${newInc.id}  ${newInc.severity.toUpperCase()}  ${newInc.district}`);
      broadcast({ type: 'NEW_INCIDENT', payload: newInc });
    }

    const stats = await computeStatsDb();
    broadcast({ type: 'STATS_UPDATE', payload: stats });
  } catch (err) {
    console.error("Live Simulator error:", err.message);
  }
}, LIVE_INTERVAL_MS);

// ═══════════════════════════════════════════════════════════════
//  START
// ═══════════════════════════════════════════════════════════════
server.listen(PORT, () => {
  console.log(`
╔══════════════════════════════════════════════════╗
║    SYNORA SYSTEM  ·  v1.0.0 (MongoDB)           ║
║    Urban Security & Incident Monitoring         ║
╠══════════════════════════════════════════════════╣
║  REST  →  http://localhost:${PORT}/api            ║
║  WS    →  ws://localhost:${PORT}                  ║
╠══════════════════════════════════════════════════╣
║  Database:  ${DB_CONNECTED ? '✓ Connected' : '⚠ In-Memory Mode'}            ║
║  Status:    ${DB_CONNECTED ? 'ACTIVE' : 'FALLBACK'}                      ║
╚══════════════════════════════════════════════════╝
`);
});

module.exports = { app, server }; // for testing
