import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

// Fix Leaflet default marker icon paths broken by webpack/vite
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

// Severity colour mapping
const SEV_COLORS = {
  critical: '#ff3344',
  high:     '#ffaa00',
  medium:   '#aa55ff',
  low:      '#00ff88',
};

/**
 * TamilNaduMap
 *
 * Props:
 *  incidents       – array of incident objects from the API
 *  districtCounts  – { [districtName]: count }
 *  onDistrictClick – (districtName) => void
 *  onIncidentClick – (incidentId)   => void
 */
export default function TamilNaduMap({ incidents = [], districtCounts = {}, onDistrictClick, onIncidentClick }) {
  const mapContainerRef = useRef(null);
  const mapRef          = useRef(null);
  const geojsonLayerRef = useRef(null);
  const markersLayerRef = useRef(null);

  // ─── Initialise the map once ─────────────────────────────────────────────
  useEffect(() => {
    if (mapRef.current) return; // already initialised

    const bounds = L.latLngBounds([7.8, 75.8], [14.2, 80.6]);

    const map = L.map(mapContainerRef.current, {
      center: [10.8, 78.6],
      zoom: 7.2,
      minZoom: 7,
      maxZoom: 10,
      maxBounds: bounds,
      maxBoundsViscosity: 1.0,
      zoomControl: true,
      attributionControl: true,
      bounceAtZoomLimits: true
    });

    // OpenStreetMap tiles  — matches the screenshot exactly
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);

    mapRef.current = map;

    // GeoJSON layer (empty on first render; updated via the second effect)
    geojsonLayerRef.current = L.geoJSON(null, {
      style: defaultStyle,
      onEachFeature: (feature, layer) => {
        const name = feature.properties?.NAME_2 || feature.properties?.district || '';
        layer.on({
          mouseover: (e) => {
            e.target.setStyle({ weight: 2.5, fillOpacity: 0.35, color: '#ff3344' });
            e.target.openTooltip();
          },
          mouseout: (e) => {
            geojsonLayerRef.current.resetStyle(e.target);
            e.target.closeTooltip();
          },
          click: () => onDistrictClick && onDistrictClick(name),
        });
        const cnt = districtCounts[name] || 0;
        layer.bindTooltip(
          `<div class="lf-tt"><strong>${name}</strong><br/>Incidents: ${cnt}</div>`,
          { className: 'leaflet-tooltip-urbanscan', sticky: true }
        );
      },
    }).addTo(map);

    // Markers layer for incidents
    markersLayerRef.current = L.layerGroup().addTo(map);

    // Load GeoJSON from local public folder
    fetch('/tn_districts.geojson')
      .then((r) => r.json())
      .then((data) => {
        geojsonLayerRef.current.clearLayers();
        geojsonLayerRef.current.addData(data);
        // Fit map to TN bounds
        try { map.fitBounds(geojsonLayerRef.current.getBounds(), { padding: [10, 10] }); } catch {}
      })
      .catch((err) => console.warn('GeoJSON load error:', err));

    return () => {
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ─── Re-style districts when incident counts change ──────────────────────
  useEffect(() => {
    if (!geojsonLayerRef.current) return;
    geojsonLayerRef.current.eachLayer((layer) => {
      const name = layer.feature?.properties?.NAME_2 || layer.feature?.properties?.district || '';
      const cnt  = districtCounts[name] || 0;
      layer.setStyle(styleForCount(cnt));
      // Refresh tooltip
      const tip = `<div class="lf-tt"><strong>${name}</strong><br/>Incidents: ${cnt}</div>`;
      layer.setTooltipContent && layer.setTooltipContent(tip);
    });
  }, [districtCounts]);

  // ─── Update incident markers ─────────────────────────────────────────────
  useEffect(() => {
    if (!markersLayerRef.current || !mapRef.current) return;
    markersLayerRef.current.clearLayers();

    // Group incidents per district → show a single pulsing circle per district
    const byDistrict = {};
    incidents.filter(i => i.status !== 'RESOLVED').forEach(inc => {
      if (!byDistrict[inc.district]) byDistrict[inc.district] = [];
      byDistrict[inc.district].push(inc);
    });

    // Build a name→centroid map from the geojson layer
    const centroids = {};
    geojsonLayerRef.current?.eachLayer(layer => {
      const name = layer.feature?.properties?.NAME_2 || layer.feature?.properties?.district || '';
      try { centroids[name] = layer.getBounds().getCenter(); } catch {}
    });

    Object.entries(byDistrict).forEach(([district, incs]) => {
      const latlng = centroids[district];
      if (!latlng) return;

      // Pick worst severity colour
      const order = ['critical', 'high', 'medium', 'low'];
      const worst = order.find(s => incs.some(i => i.severity === s)) || 'low';
      const color = SEV_COLORS[worst];
      const count = incs.length;

      // Pulsing circle marker via CSS class
      const el = document.createElement('div');
      el.className = 'inc-marker-pulse';
      el.style.setProperty('--mc', color);
      el.innerHTML = `<div class="inc-marker-inner" style="background:${color}">${count > 9 ? '9+' : count}</div>`;

      const marker = L.marker(latlng, {
        icon: L.divIcon({ html: el, className: '', iconSize: [28, 28], iconAnchor: [14, 14] }),
        title: district,
      });
      marker.on('click', () => {
        if (onDistrictClick) onDistrictClick(district);
      });
      markersLayerRef.current.addLayer(marker);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incidents, districtCounts]);

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative' }}>
      <div ref={mapContainerRef} style={{ width: '100%', height: '100%', borderRadius: '4px' }} />
    </div>
  );
}

// ─── Style helpers ────────────────────────────────────────────────────────
function defaultStyle() {
  return {
    weight: 1.5,
    color: '#cc0000',
    fillColor: 'transparent',
    fillOpacity: 0,
    opacity: 0.85,
  };
}

function styleForCount(cnt) {
  if (cnt >= 3) return { weight: 2, color: '#ff3344', fillColor: '#ff3344', fillOpacity: 0.22, opacity: 1 };
  if (cnt === 2) return { weight: 1.8, color: '#ffaa00', fillColor: '#ffaa00', fillOpacity: 0.18, opacity: 1 };
  if (cnt === 1) return { weight: 1.5, color: '#aa55ff', fillColor: '#aa55ff', fillOpacity: 0.14, opacity: 1 };
  return { weight: 1.5, color: '#cc0000', fillColor: 'transparent', fillOpacity: 0, opacity: 0.85 };
}
