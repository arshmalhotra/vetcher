// Maps on the details sheet: a Leaflet dot map (OpenStreetMap tiles), and embedded Google driving directions.
import { h } from '../core/dom.js';
import { regionBy } from '../core/store.js';
import { linkChip } from './detail-parts.js';

// One dot per venue. points = [{ lat, lng, label, hub }]; the hub is the bigger red dot.
export function dotMap(points) {
  points = points.filter((p) => p.lat != null);
  if (!points.length || !window.L) return null;
  const el = h('div', { class: 'map' });
  // Leaflet needs the element on the page (and sized) before it can draw, so wait a beat.
  setTimeout(() => {
    const map = L.map(el, { scrollWheelZoom: false });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
    for (const p of points) {
      L.circleMarker([p.lat, p.lng], { radius: p.hub ? 10 : 7, color: '#fff', weight: 2, fillColor: p.hub ? '#c2553f' : '#2f6f9e', fillOpacity: 1 }).addTo(map).bindTooltip(p.label, { permanent: points.length <= 6, direction: 'top', offset: [0, -8] });
    }
    map.fitBounds(L.latLngBounds(points.map((p) => [p.lat, p.lng])).pad(0.25), { maxZoom: 16 });
  }, 60);
  return el;
}

// Google Maps driving directions from the airport, embedded, with a link to open them in the app.
export function directionsMap(v, airport) {
  const dest = encodeURIComponent(v.lat != null ? `${v.name}, ${v.city || regionBy[v.regionKey].place}` : v.geocodeQuery || v.name);
  const from = airport ? encodeURIComponent(`${airport.code} airport`) : null;
  return [
    h('iframe', { class: 'map', loading: 'lazy', referrerpolicy: 'no-referrer', title: 'Map', src: from ? `https://www.google.com/maps?saddr=${from}&daddr=${dest}&output=embed` : `https://www.google.com/maps?q=${dest}&output=embed` }),
    h('div', { class: 'map-row' }, linkChip('Open in Google Maps', from ? `https://www.google.com/maps/dir/?api=1&origin=${from}&destination=${dest}&travelmode=driving` : `https://www.google.com/maps/search/?api=1&query=${dest}`)),
  ];
}
