/**
 * SYNORA Frontend — YOLO v11 Computer Vision API Client
 */

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';

export async function runYoloDetection(imagePayload, district = "Chennai", camera_id = "CAM-01") {
  try {
    const res = await fetch(`${API_BASE}/detect/image`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        image: imagePayload,
        district,
        camera_id
      })
    });
    return await res.json();
  } catch (err) {
    console.error("YOLO Detection API Error:", err);
    return { success: false, error: err.message };
  }
}

export async function fetchDetections() {
  try {
    const res = await fetch(`${API_BASE}/detections`);
    return await res.json();
  } catch (err) {
    console.error("Fetch Detections Error:", err);
    return { success: false, detections: [] };
  }
}

export async function updateIncidentStatus(id, status) {
  try {
    const res = await fetch(`${API_BASE}/incident/status`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, status })
    });
    return await res.json();
  } catch (err) {
    console.error("Update Status Error:", err);
    return { success: false, error: err.message };
  }
}
