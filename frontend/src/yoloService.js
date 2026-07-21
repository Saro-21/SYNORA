/**
 * YOLO Detection Service
 * Simulates YOLOv8 Object Detection for UrbanScan.AI.
 * Covers all active issue categories: Infrastructure, Environmental, Public Safety, Criminal.
 */

const DETECTABLE_CLASSES = [
  // ── Infrastructure Issues ──
  { name: 'graffiti_vandalism',     category: 'infrastructure', issueType: 'Graffiti Vandalism',       baseConfidence: 0.87 },
  { name: 'property_damage',        category: 'infrastructure', issueType: 'Public Property Damage',    baseConfidence: 0.80 },
  { name: 'broken_streetlight',     category: 'infrastructure', issueType: 'Broken Streetlights',       baseConfidence: 0.82 },
  { name: 'damaged_signboard',      category: 'infrastructure', issueType: 'Damaged Signboards',        baseConfidence: 0.78 },
  { name: 'damaged_traffic_signal', category: 'infrastructure', issueType: 'Damaged Traffic Signals',   baseConfidence: 0.84 },
  { name: 'road_crack',             category: 'infrastructure', issueType: 'Road Cracks',               baseConfidence: 0.76 },
  { name: 'pothole',                category: 'infrastructure', issueType: 'Potholes',                  baseConfidence: 0.89 },
  // ── Environmental Issues ──
  { name: 'illegal_dumping',        category: 'environmental',  issueType: 'Illegal Dumping',           baseConfidence: 0.83 },
  { name: 'overflowing_dustbin',    category: 'environmental',  issueType: 'Overflowing Dustbins',      baseConfidence: 0.90 },
  { name: 'waste_accumulation',     category: 'environmental',  issueType: 'Waste Accumulation',        baseConfidence: 0.85 },
  { name: 'water_leakage',          category: 'environmental',  issueType: 'Water Leakage',             baseConfidence: 0.79 },
  { name: 'drainage_problem',       category: 'environmental',  issueType: 'Drainage Problems',         baseConfidence: 0.77 },
  // ── Public Safety Issues ──
  { name: 'obstructed_road',        category: 'public_safety',  issueType: 'Obstructed Roads',          baseConfidence: 0.86 },
  { name: 'infrastructure_hazard',  category: 'public_safety',  issueType: 'Infrastructure Hazards',    baseConfidence: 0.81 },
  { name: 'unsafe_area',            category: 'public_safety',  issueType: 'Unsafe Public Areas',       baseConfidence: 0.74 },
  // ── Criminal Issues (always crimeDetected = true) ──
  { name: 'crime_general',          category: 'criminal',       issueType: 'Crime (General)',            baseConfidence: 0.88 },
  { name: 'murder',                 category: 'criminal',       issueType: 'Murder',                    baseConfidence: 0.92 },
  { name: 'rape',                   category: 'criminal',       issueType: 'Rape',                      baseConfidence: 0.91 },
];

export function runYOLODetection(imageSrc) {
  const numObjects = Math.floor(Math.random() * 3); // 0–2 detections
  const detections = [];

  for (let i = 0; i < numObjects; i++) {
    const target = DETECTABLE_CLASSES[Math.floor(Math.random() * DETECTABLE_CLASSES.length)];
    const confidence = parseFloat(
      (target.baseConfidence + (Math.random() * 0.1 - 0.05)).toFixed(2)
    ) * 100;

    // Bounding box [x, y, width, height] as percentages of frame
    const w = Math.floor(Math.random() * 30) + 15;
    const h = Math.floor(Math.random() * 40) + 20;
    const x = Math.floor(Math.random() * (100 - w));
    const y = Math.floor(Math.random() * (100 - h));

    const crimeDetected = target.category === 'criminal';

    detections.push({
      class: target.name,
      issueType: target.issueType,
      category: target.category,
      confidence: Math.min(confidence, 100),
      bbox: [x, y, w, h],
      crimeDetected,
    });
  }

  const isCrime = detections.some(d => d.crimeDetected);

  return {
    timestamp: new Date().toISOString(),
    detections,
    summary: isCrime
      ? '⚠️ CRIMINAL ACTIVITY DETECTED — ALERT PROTOCOL ACTIVE'
      : 'NO ACTIVE THREAT DETECTED',
    status: isCrime ? 'ALERT' : 'SECURE',
  };
}
