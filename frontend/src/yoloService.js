/**
 * YOLO Detection Service
 * Simulates YOLOv8 Object Detection on simulated live feed frames.
 * Can detect: "graffiti", "vandal", "spray_can", "weapon", "suspicious_activity"
 */

const DETECTABLE_CLASSES = [
  { name: 'graffiti', category: 'vandalism', baseConfidence: 0.85 },
  { name: 'spray_can', category: 'tool', baseConfidence: 0.92 },
  { name: 'marker', category: 'tool', baseConfidence: 0.78 },
  { name: 'crowbar', category: 'tool', baseConfidence: 0.65 },
  { name: 'weapon', category: 'crime_weapon', baseConfidence: 0.88 },
  { name: 'mask', category: 'disguise', baseConfidence: 0.72 }
];

export function runYOLODetection(imageSrc) {
  // Simulate processing time
  const numObjects = Math.floor(Math.random() * 3); // 0 to 2 objects found
  const detections = [];

  for (let i = 0; i < numObjects; i++) {
    const target = DETECTABLE_CLASSES[Math.floor(Math.random() * DETECTABLE_CLASSES.length)];
    const confidence = parseFloat((target.baseConfidence + (Math.random() * 0.1 - 0.05)).toFixed(2)) * 100;
    
    // Generate bounding box [x, y, width, height] in percentages
    const w = Math.floor(Math.random() * 30) + 15;
    const h = Math.floor(Math.random() * 40) + 20;
    const x = Math.floor(Math.random() * (100 - w));
    const y = Math.floor(Math.random() * (100 - h));

    detections.push({
      class: target.name,
      category: target.category,
      confidence: Math.min(confidence, 100),
      bbox: [x, y, w, h], // coordinates in percentage of frame
      crimeDetected: target.category === 'vandalism' || target.category === 'crime_weapon'
    });
  }

  const isCrime = detections.some(d => d.crimeDetected);

  return {
    timestamp: new Date().toISOString(),
    detections,
    summary: isCrime ? 'CRIME DETECTED: Vandalism / Security Alert' : 'NO ACTIVE THREAT',
    status: isCrime ? 'ALERT' : 'SECURE'
  };
}
