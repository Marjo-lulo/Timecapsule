import { useEffect, useRef, useState } from "react";
import * as L from "leaflet";
import "leaflet/dist/leaflet.css";
import { api } from "./api";

type Capsule = {
  id: string;
  title: string;
  lat: number;
  lng: number;
  distance_m: number;
  unlock_at: string | null;
};

type Position = { lat: number; lng: number };

export default function MapView() {
  const container = useRef<HTMLDivElement>(null);
  const positionRef = useRef<Position | null>(null);
  const map = useRef<L.Map | null>(null);
  const meMarker = useRef<L.CircleMarker | null>(null);
  const capsuleLayer = useRef<L.LayerGroup | null>(null);
  const centered = useRef(false);

  const [position, setPosition] = useState<Position | null>(null);
  const [capsules, setCapsules] = useState<Capsule[]>([]);
  const [status, setStatus] = useState("Waiting for location...");

  useEffect(() => {
    if (!container.current) return;
    const m = L.map(container.current).setView([41.3275, 19.8187], 16);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(m);
    capsuleLayer.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
      meMarker.current = null;
      capsuleLayer.current = null;
      centered.current = false;
    };
  }, []);

  useEffect(() => {
    if (!navigator.geolocation) {
      setStatus("Geolocation is not supported");
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        positionRef.current = p;
        setPosition(p);
        setStatus("Location found");
      },
      (err) => setStatus(`Location error: ${err.message}`),
      { enableHighAccuracy: true }
    );
    return () => navigator.geolocation.clearWatch(id);
  }, []);

  useEffect(() => {
    if (!position || !map.current) return;
    const latlng: L.LatLngExpression = [position.lat, position.lng];
    if (!meMarker.current) {
      meMarker.current = L.circleMarker(latlng, {
        radius: 9,
        color: "#ffffff",
        weight: 3,
        fillColor: "#2563eb",
        fillOpacity: 1,
      }).addTo(map.current);
    } else {
      meMarker.current.setLatLng(latlng);
    }
    if (!centered.current) {
      map.current.setView(latlng, 16);
      centered.current = true;
    }
  }, [position]);

  useEffect(() => {
    if (!position) return;
    api<Capsule[]>(`/capsules/nearby?lat=${position.lat}&lng=${position.lng}&radius=2000`)
      .then(setCapsules)
      .catch(() => setStatus("Could not load capsules"));
  }, [position?.lat, position?.lng]);

  useEffect(() => {
  const layer = capsuleLayer.current;
  if (!layer) return;
  layer.clearLayers();

  capsules.forEach((c) => {
    const box = document.createElement("div");

    const title = document.createElement("strong");
    title.textContent = c.title;

    const info = document.createElement("div");
    info.textContent = `${Math.round(c.distance_m)} m away`;

    const result = document.createElement("div");
    result.style.marginTop = "6px";

    const button = document.createElement("button");
    button.textContent = "Open";
    button.style.marginTop = "6px";
    button.onclick = async () => {
      const pos = positionRef.current;
      if (!pos) {
        result.textContent = "No location yet";
        return;
      }
      button.disabled = true;
      result.textContent = "Opening...";
      try {
        const data = await api<{ title: string; message: string }>(
          `/capsules/${c.id}/open`,
          { lat: pos.lat, lng: pos.lng }
        );
        result.textContent = data.message || "(empty capsule)";
      } catch (err) {
        result.textContent = (err as Error).message;
      } finally {
        button.disabled = false;
      }
    };

    box.append(title, info, button, result);

    L.circleMarker([c.lat, c.lng], {
      radius: 10,
      color: "#ffffff",
      weight: 3,
      fillColor: "#dc2626",
      fillOpacity: 1,
    })
      .bindPopup(box)
      .addTo(layer);
  });
}, [capsules]);

  return (
    <div style={{ position: "relative", height: "100vh" }}>
    <div ref={container} style={{ height: "100%", width: "100%" }} />
      <div
        style={{
          position: "absolute",
          top: 8,
          right: 8,
          zIndex: 1000,
          background: "white",
          color: "black",
          padding: "4px 8px",
          borderRadius: 4,
        }}
      >
        {status} · {capsules.length} capsules nearby
      </div>
    </div>
  );
}