# Requirements Document

## Introduction

UrbanScan.AI is a full-stack urban security and incident-monitoring application focused on Tamil Nadu, India. The system enables real-time detection of a broad range of urban issues — spanning infrastructure damage, environmental hazards, public safety threats, and criminal activity — using a simulated YOLOv8 AI object-detection pipeline fed by camera streams. Authenticated operators can view a live incident feed mapped across all 37 Tamil Nadu districts, drill into incident details, update workflow statuses, submit manual reports, export data, and view analytics dashboards. Incidents are classified into structured categories: Infrastructure Issues (e.g., graffiti, potholes, broken streetlights), Environmental Issues (e.g., illegal dumping, drainage problems), Public Safety Issues (e.g., obstructed roads, unsafe areas), and Criminal Issues (e.g., crime, murder, rape — treated as CRITICAL severity by default). A Future Expansion category documents planned capabilities not active in the current release. The backend is a Node.js/Express/WebSocket server backed by MongoDB Atlas for persistence, with Supabase providing operator authentication. The frontend is a React + Vite SPA styled as a dark tactical operations interface.

---

## Glossary

- **System**: The full UrbanScan.AI application comprising the Frontend SPA and the Backend API.
- **Frontend**: The React + Vite single-page application rendered in the browser.
- **Backend**: The Node.js/Express/WebSocket server at `http://localhost:3001`.
- **Operator**: An authenticated user (urban-security personnel) who accesses the Portal.
- **Incident**: A detected or reported urban-security event with metadata including severity, status, district, surface type, AI confidence, and detection tags.
- **YOLO_Analyzer**: The client-side YOLOv8 simulation service (`yoloService.js`) that runs object-detection inference on camera frame data.
- **Auth_Service**: Supabase authentication, providing JWT-based login/signup for operators.
- **MongoDB_Store**: The MongoDB Atlas collection storing persistent incident records.
- **WebSocket_Server**: The real-time bidirectional channel over `ws://localhost:3001` for live incident broadcasting.
- **TN_Map**: The Leaflet.js interactive map component displaying Tamil Nadu district boundaries and incident markers.
- **Severity**: One of four ordered levels — `low`, `medium`, `high`, `critical`.
- **Status**: One of four workflow states — `UNASSIGNED`, `DISPATCHED`, `REVIEW`, `RESOLVED`.
- **District**: Any of the 37 official Tamil Nadu administrative districts.
- **AI_Tag**: A YOLO detection label (e.g., `spray_tag`, `graffiti`, `weapon`) associated with an incident.
- **Confidence**: A numeric percentage (0–100) representing the YOLO_Analyzer's certainty for a detection.
- **Live_Mode**: The operational state in which the Frontend subscribes to real-time incident updates via WebSocket_Server.
- **Issue_Category**: A top-level grouping of incident types used to classify urban problems. Active categories are: Infrastructure, Environmental, Public Safety, and Criminal. Future Expansion is a planned category not active in the current release.
- **Infrastructure_Issue**: An incident type representing damage or degradation to physical urban infrastructure. Includes: Graffiti Vandalism, Public Property Damage, Broken Streetlights, Damaged Signboards, Damaged Traffic Signals, Road Cracks, Potholes.
- **Environmental_Issue**: An incident type representing environmental hazards or unsanitary conditions in public spaces. Includes: Illegal Dumping, Overflowing Dustbins, Waste Accumulation, Water Leakage, Drainage Problems.
- **Public_Safety_Issue**: An incident type representing conditions that pose a risk to the safety of people in public areas. Includes: Obstructed Roads, Infrastructure Hazards, Unsafe Public Areas.
- **Criminal_Issue**: An incident type representing criminal activity. All Criminal_Issue incidents are assigned CRITICAL severity by default and trigger immediate alert protocols. Includes: Crime (General), Murder, Rape.
- **Future_Expansion_Issue**: A planned incident type documented for roadmap purposes but NOT active in the current release. Includes: Flood Monitoring, Encroachment Detection, Parking Violations, Smart Traffic Monitoring, Urban Green Cover Analysis.

---

## Requirements

### Requirement 1: Operator Authentication

**User Story:** As an operator, I want to securely log in and sign up using my email and password, so that only authorized personnel can access the UrbanScan.AI Portal.

#### Acceptance Criteria

1. WHEN an operator submits valid email and password credentials, THE Auth_Service SHALL authenticate the operator and establish an active session within 5 seconds.
2. WHEN an operator submits a sign-up form with a new email and password, THE Auth_Service SHALL create a new operator account and send a confirmation email.
3. WHEN an operator's session token expires or is absent, THE Frontend SHALL redirect the operator to the login screen before rendering any protected view.
4. WHEN an operator clicks the logout button, THE Auth_Service SHALL invalidate the current session and THE Frontend SHALL display the login screen.
5. IF an operator submits incorrect credentials, THEN THE Auth_Service SHALL return an error message describing the failure, and THE Frontend SHALL display that message to the operator.
6. IF either the VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY environment variable is absent, THEN THE Frontend SHALL throw a configuration error at startup and halt initialisation.
7. WHILE the Frontend is resolving an existing Supabase session on load, THE Frontend SHALL display an "INITIALIZING SECURE SESSION" placeholder and SHALL NOT render the main application or login form until the session state is known.

---

### Requirement 2: Backend API Authentication Enforcement

**User Story:** As a system administrator, I want every protected API endpoint to validate the operator's JWT, so that unauthenticated requests cannot read or modify incident data.

#### Acceptance Criteria

1. WHEN a request arrives at any `/api/*` endpoint other than `/api/health`, THE Backend SHALL validate the `Authorization: Bearer <token>` header using the Auth_Service before processing the request.
2. IF the `Authorization` header is missing or the token is invalid, THEN THE Backend SHALL respond with HTTP 401 and a JSON error payload.
3. THE `/api/health` endpoint SHALL remain publicly accessible without authentication so that health-check probes function correctly.
4. IF the SUPABASE_URL or SUPABASE_ANON_KEY environment variables are absent at Backend startup, THEN THE Backend SHALL log a warning and THE auth middleware SHALL respond with HTTP 503 for all protected routes.

---

### Requirement 3: Incident Management — Read and Filter

**User Story:** As an operator, I want to view, filter, and sort the live incident feed, so that I can prioritise the highest-severity threats requiring immediate response.

#### Acceptance Criteria

1. THE Backend SHALL expose `GET /api/incidents` returning a paginated list of incidents sorted by severity (critical → high → medium → low) by default.
2. WHEN a query parameter `severity`, `status`, or `district` is provided, THE Backend SHALL return only incidents matching all supplied filter values.
3. WHEN the Frontend connects, THE Frontend SHALL display the incident feed sorted with critical incidents first.
4. WHEN an operator selects a filter (All, Active, Low, Medium, High, Critical), THE Frontend SHALL re-render the incident list showing only matching incidents within 200 ms.
5. THE Backend SHALL support query parameters `limit` and `offset` for pagination of the incidents list.
6. WHEN an operator clicks an incident in the feed, THE Frontend SHALL display the full incident detail panel including ID, type, district, camera ID, surface, area size, detection time, severity, status, AI confidence bar, and AI recognition tags.

---

### Requirement 4: Incident Status Workflow

**User Story:** As an operator, I want to update the status of any incident (Unassigned, Dispatched, Review, Resolved), so that the team can track the response lifecycle.

#### Acceptance Criteria

1. WHEN an operator selects a new status for an incident, THE Frontend SHALL send `PATCH /api/incidents/:id/status` with the new status value.
2. WHEN the Backend processes a valid status update, THE Backend SHALL persist the change to MongoDB_Store, broadcast a `STATUS_CHANGED` WebSocket message to all connected clients, and respond with HTTP 200 and the updated incident object.
3. IF an invalid status value is submitted (not one of UNASSIGNED, DISPATCHED, REVIEW, RESOLVED), THEN THE Backend SHALL respond with HTTP 400 and a descriptive error message.
4. WHEN a `STATUS_CHANGED` WebSocket message is received, THE Frontend SHALL update the incident's status in the UI without requiring a page reload.
5. WHEN an incident status is updated, THE Backend SHALL recompute dashboard statistics and broadcast a `STATS_UPDATE` WebSocket message to all connected clients.

---

### Requirement 5: Manual Incident Reporting

**User Story:** As a citizen or field officer, I want to submit a manual incident report with a name, phone, location, description, severity, and type, so that ground-level observations are captured in the system.

#### Acceptance Criteria

1. THE Frontend SHALL provide a "Report Incident" form view with required fields: reporter name, contact phone number, incident district, incident type, severity level, description, and an optional photo attachment.
2. THE Frontend SHALL populate the incident type dropdown with all active Issue_Category entries and their sub-types, organised as grouped options in the following order: Infrastructure Issues (Graffiti Vandalism, Public Property Damage, Broken Streetlights, Damaged Signboards, Damaged Traffic Signals, Road Cracks, Potholes), Environmental Issues (Illegal Dumping, Overflowing Dustbins, Waste Accumulation, Water Leakage, Drainage Problems), Public Safety Issues (Obstructed Roads, Infrastructure Hazards, Unsafe Public Areas), Criminal Issues (Crime (General), Murder, Rape).
3. WHEN an operator selects a Criminal_Issue type from the incident type dropdown, THE Frontend SHALL automatically set the severity field to "critical" and SHALL display a warning label indicating immediate alert protocol will be triggered.
4. WHEN the operator submits the form with all required fields populated, THE Frontend SHALL send `POST /api/incidents` with the report payload to the Backend.
5. WHEN the Backend receives a valid manual report, THE Backend SHALL create an incident record with `cam: "MANUAL-REPORT"`, `confidence: 100`, and `tags: ["user_report", "manual_upload"]`, persist it to MongoDB_Store, and respond with HTTP 200 and the created incident.
6. IF any required field (name, place, phone, description) is absent in the POST body, THEN THE Backend SHALL respond with HTTP 400 and a descriptive error message.
7. WHEN a manual report is successfully saved, THE Backend SHALL broadcast a `NEW_INCIDENT` WebSocket message so all connected clients receive the new incident in real time.
8. WHEN the form is submitted successfully, THE Frontend SHALL display a success toast notification and navigate the operator to the Incidents view.

---

### Requirement 6: Real-Time Live Incident Feed

**User Story:** As an operator, I want the incident feed to update in real time with newly detected incidents, so that I can respond to emerging threats without manually refreshing.

#### Acceptance Criteria

1. THE Frontend SHALL establish a WebSocket connection to the Backend on application load and maintain it with automatic reconnection on disconnect (retry after 3 seconds).
2. WHEN the WebSocket connection is established, THE Backend SHALL send an `INIT` message containing the most recent 20 incidents and current statistics.
3. WHEN the Backend's live simulator generates a new incident every 9 seconds, THE Backend SHALL broadcast a `NEW_INCIDENT` WebSocket message to all connected clients.
4. WHEN Live_Mode is enabled and the Frontend receives a `NEW_INCIDENT` message, THE Frontend SHALL prepend the new incident to the feed and apply a brief visual flash animation to indicate it is new.
5. WHEN an operator toggles Live_Mode to PAUSED, THE Frontend SHALL stop prepending new incidents to the feed until Live_Mode is re-enabled.
6. THE Backend SHALL cap the total stored incidents at 48, deleting the oldest record when the cap is reached.
7. THE Backend SHALL broadcast a WebSocket heartbeat `PING` message every 30 seconds to keep connections alive.

---

### Requirement 7: TN Map Visualisation

**User Story:** As an operator, I want to see incident locations and density heat-coloured across the Tamil Nadu district map, so that I can identify geographic hotspots at a glance.

#### Acceptance Criteria

1. THE TN_Map SHALL render all 37 Tamil Nadu district boundaries using GeoJSON data loaded from `/tn_districts.geojson`.
2. WHEN a district has 1 incident, THE TN_Map SHALL colour that district boundary and fill with medium-severity purple (#aa55ff).
3. WHEN a district has 2 incidents, THE TN_Map SHALL colour that district boundary and fill with high-severity amber (#ffaa00).
4. WHEN a district has 3 or more incidents, THE TN_Map SHALL colour that district boundary and fill with critical-severity red (#ff3344).
5. WHEN a district has 0 incidents, THE TN_Map SHALL render it with a transparent fill and a default border.
6. THE TN_Map SHALL display a pulsing circle marker at each district that has one or more unresolved incidents, coloured according to the worst severity present.
7. WHEN an operator hovers over a district, THE TN_Map SHALL display a tooltip showing the district name and incident count.
8. WHEN an operator clicks a district on the map, THE Frontend SHALL navigate to the Districts view and select that district for detail display.

---

### Requirement 8: YOLO AI Object Detection

**User Story:** As an operator, I want to see simulated AI object-detection results overlaid on the live camera feed for the selected incident, so that I can understand what the AI has identified at the scene.

#### Acceptance Criteria

1. WHEN an operator selects an incident, THE YOLO_Analyzer SHALL run a detection pass and return bounding boxes with class labels and confidence scores.
2. THE YOLO_Analyzer SHALL produce between 0 and 2 detection objects per call, each containing a class name, Issue_Category, confidence percentage (0–100), and bounding-box coordinates as percentages of the frame.
3. THE YOLO_Analyzer SHALL be capable of detecting AI_Tags mapped to all active issue types across the four categories: Infrastructure Issues (graffiti_vandalism, property_damage, broken_streetlight, damaged_signboard, damaged_traffic_signal, road_crack, pothole), Environmental Issues (illegal_dumping, overflowing_dustbin, waste_accumulation, water_leakage, drainage_problem), Public Safety Issues (obstructed_road, infrastructure_hazard, unsafe_area), and Criminal Issues (crime_general, murder, rape).
4. WHEN the YOLO_Analyzer returns detections, THE Frontend SHALL render bounding-box overlays on the camera feed panel, coloured red (#ff3344) for Criminal_Issue detections and green (#00ff88) for all other detections.
5. THE Frontend SHALL display each detection's class label and confidence score as a label attached to its bounding box.
6. WHEN the YOLO_Analyzer reports at least one Criminal_Issue detection (`crimeDetected: true`), THE Frontend SHALL display the status as "⚠️ CRIME DETECTED" in the YOLO metrics panel.
7. WHEN the YOLO_Analyzer reports no Criminal_Issue detections, THE Frontend SHALL display the status as "✓ SECURE" in the YOLO metrics panel.

---

### Requirement 9: Analytics Dashboard

**User Story:** As a supervisor, I want to view system-wide analytics including severity breakdown, status distribution, top districts, incident timeline, and surface analysis, so that I can make data-driven resource-allocation decisions.

#### Acceptance Criteria

1. THE Backend SHALL expose `GET /api/analytics` returning severity breakdown, status distribution, top 8 districts by count, incident type frequencies, surface analysis, 24-hour timeline, and hourly heatmap in a single response.
2. WHEN an operator opens the Analytics view, THE Frontend SHALL fetch the analytics payload and render Doughnut charts for severity and status distributions, a Bar chart for 24-hour timeline activity, a horizontal Bar chart for surface types, and ranked lists for top districts and incident type frequencies.
3. WHEN the Frontend renders the Analytics view, THE Frontend SHALL display four summary KPI tiles: Total Incidents, Critical Active, Response Rate (%), and Avg AI Confidence (%).
4. THE Analytics payload SHALL include a 24-bucket hourly timeline where each bucket contains a count of incidents whose `createdAt` timestamp falls within that UTC hour.

---

### Requirement 10: District Detail View

**User Story:** As an operator, I want to drill into any of the 37 Tamil Nadu districts to see per-district incident statistics, severity and status breakdowns, top incident types, and recent incidents, so that I can coordinate district-level response.

#### Acceptance Criteria

1. THE Backend SHALL expose `GET /api/districts` returning a summary (name, total, maxSeverity, unassigned count) for all 37 districts, sorted by total incident count descending.
2. WHEN a `search` query parameter is provided to `GET /api/districts`, THE Backend SHALL filter the list to districts whose names contain the search string (case-insensitive).
3. THE Backend SHALL expose `GET /api/districts/:name` returning the full detail for a single district including bySeverity, byStatus, topTypes, topSurface, activityLast7, and the 10 most recent incidents.
4. WHEN an operator selects a district, THE Frontend SHALL display KPI tiles for total incidents, unassigned count, response rate, and average AI confidence for that district.
5. WHEN an operator selects a district, THE Frontend SHALL render Doughnut charts for severity and status distributions, bar charts for incident types and surface types, and a 7-day activity bar chart.
6. WHEN an operator clicks a recent incident row in the district detail view, THE Frontend SHALL navigate to the Incidents view with that incident selected.

---

### Requirement 11: Data Export

**User Story:** As an analyst, I want to export incident data in CSV, JSON, or GeoJSON format with optional filters for severity, status, and district, so that I can perform offline analysis.

#### Acceptance Criteria

1. THE Backend SHALL expose `GET /api/export` accepting `format` (csv | json | geojson), `severity`, `status`, and `district` query parameters and returning the filtered incident dataset in the requested format.
2. WHEN format is `csv`, THE Backend SHALL respond with `Content-Type: text/csv` and a `Content-Disposition: attachment` header containing all incident fields as comma-separated values.
3. WHEN format is `json`, THE Backend SHALL respond with a JSON array of incident objects.
4. WHEN format is `geojson`, THE Backend SHALL respond with a GeoJSON FeatureCollection where each feature's geometry is a Point using the incident's stored coordinates.
5. WHEN an operator opens the Export modal and applies filters, THE Frontend SHALL show a live preview of the first 5 matching records and the total matching count before download.
6. WHEN an operator clicks Download, THE Frontend SHALL request the export endpoint and trigger a browser file download with an appropriate filename and extension.

---

### Requirement 12: MongoDB Persistence and Fallback

**User Story:** As a system operator, I want incidents to persist in MongoDB Atlas so that data survives server restarts, and I want the system to remain functional if the database is temporarily unreachable.

#### Acceptance Criteria

1. WHEN the Backend starts and MongoDB Atlas is reachable, THE Backend SHALL connect to MongoDB_Store within 8 seconds and use it as the primary data store.
2. WHEN the MongoDB Atlas database is empty on first connect, THE Backend SHALL seed 38 randomised incident records sorted by severity descending.
3. IF MongoDB Atlas is unreachable at startup, THEN THE Backend SHALL log a warning, seed 38 in-memory incidents as a fallback, and serve all API endpoints using the in-memory store.
4. WHILE operating in in-memory mode, THE Backend SHALL function identically to MongoDB mode for all read, write, and WebSocket operations, with the exception that data will not persist across server restarts.
5. WHEN MongoDB Atlas becomes reachable and the Backend connects successfully, THE Backend SHALL synchronise the in-memory counter (`_incCounter`) with the highest incident ID found in the database.

---

### Requirement 13: Camera Access and Live Feed Integration

**User Story:** As an operator, I want camera access integrated into the incident detail view so that live or simulated camera streams can be monitored and object detection can run against them.

#### Acceptance Criteria

1. WHEN an operator selects an incident, THE Frontend SHALL display the camera feed panel showing a visual simulation of a live camera stream with a scanline animation and noise overlay.
2. THE Frontend SHALL show the camera node ID (e.g., `CAM-007`), GPS coordinates, and the YOLO_Analyzer summary text inside the camera feed panel.
3. WHERE the operator's device has camera access available, THE Frontend SHALL be capable of requesting `getUserMedia` to access the device camera for live capture integration.
4. WHEN the YOLO_Analyzer produces new detections, THE Frontend SHALL overlay bounding boxes on the camera feed panel with labels and confidence scores updated within 500 ms of detection completion.
5. THE Frontend SHALL display a model frame-rate indicator (e.g., 32.4 FPS) and an analyser status indicator (CRIME DETECTED or SECURE) in the YOLO metrics panel below the camera feed.

---

### Requirement 14: System Health Monitoring

**User Story:** As a DevOps engineer, I want a public health endpoint that reports the server's uptime, database mode, and incident count, so that monitoring tools can verify the service is operational.

#### Acceptance Criteria

1. THE Backend SHALL expose `GET /api/health` as a public endpoint (no authentication required) returning a JSON payload containing `status`, `service`, `version`, `uptime`, `dbMode` (mongodb or memory), `incidents` count, and `timestamp`.
2. WHEN the Backend is operational and the database is connected, THE Backend SHALL return `dbMode: "mongodb"` in the health response.
3. WHEN the Backend is operating in fallback mode, THE Backend SHALL return `dbMode: "memory"` in the health response.
4. THE `/api/health` endpoint SHALL respond within 2 seconds under normal operating conditions.


---

### Requirement 15: Issue Category Classification

**User Story:** As an operator, I want all incidents to be classified into a structured category taxonomy, so that the system can apply consistent severity rules, alert protocols, and reporting across all urban issue types.

#### Acceptance Criteria

1. THE System SHALL classify every incident into exactly one Issue_Category from the following active categories: Infrastructure, Environmental, Public Safety, or Criminal.
2. THE System SHALL support the following issue types under each active category:
   - **Infrastructure Issues**: Graffiti Vandalism, Public Property Damage, Broken Streetlights, Damaged Signboards, Damaged Traffic Signals, Road Cracks, Potholes.
   - **Environmental Issues**: Illegal Dumping, Overflowing Dustbins, Waste Accumulation, Water Leakage, Drainage Problems.
   - **Public Safety Issues**: Obstructed Roads, Infrastructure Hazards, Unsafe Public Areas.
   - **Criminal Issues**: Crime (General), Murder, Rape.
3. WHEN an incident is classified as a Criminal_Issue, THE Backend SHALL automatically assign the severity as `critical`, regardless of any other severity value supplied in the request payload.
4. WHEN an incident is classified as a Criminal_Issue, THE Backend SHALL trigger an immediate alert protocol by broadcasting a `CRITICAL_ALERT` WebSocket message to all connected clients containing the incident ID, type, district, and timestamp.
5. WHEN the Frontend receives a `CRITICAL_ALERT` WebSocket message, THE Frontend SHALL display a persistent full-screen alert banner with the incident details and SHALL emit an audible notification, dismissable only by an authenticated operator.
6. THE Backend SHALL store the Issue_Category and specific issue type as distinct fields on every incident record in MongoDB_Store.
7. THE Backend SHALL expose `GET /api/incidents` filtering by `category` query parameter, returning only incidents belonging to the specified Issue_Category.
8. THE Analytics payload returned by `GET /api/analytics` SHALL include a breakdown of incident counts grouped by Issue_Category alongside the existing severity and status distributions.
9. THE System SHALL document the following as Future_Expansion_Issue types, which are planned for future releases and are NOT active in the current release: Flood Monitoring, Encroachment Detection, Parking Violations, Smart Traffic Monitoring, Urban Green Cover Analysis.
10. IF a request is received to create or classify an incident with a Future_Expansion_Issue type, THEN THE Backend SHALL respond with HTTP 400 and an error message indicating the feature is not yet active.
