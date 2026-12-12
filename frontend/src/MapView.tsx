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

function distanceM(a: Position, b: Position): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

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

  const [refresh, setRefresh] = useState(0);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [unlockAt, setUnlockAt] = useState("");
  const [formMsg, setFormMsg] = useState("");
  const [burying, setBurying] = useState(false);

  const lastFetch = useRef<{ pos: Position; refresh: number } | null>(null);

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
  const last = lastFetch.current;
  if (last && last.refresh === refresh && distanceM(last.pos, position) < 25) {
    return;
  }
  lastFetch.current = { pos: position, refresh };
  api<Capsule[]>(`/capsules/nearby?lat=${position.lat}&lng=${position.lng}&radius=2000`)
    .then(setCapsules)
    .catch(() => setStatus("Could not load capsules"));
}, [position, refresh]);

  useEffect(() => {
  const layer = capsuleLayer.current;
  if (!layer) return;
  layer.clearLayers();

  capsules.forEach((c) => {
    const box = document.createElement("div");

    const titleEl = document.createElement("strong");
    titleEl.textContent = c.title;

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

    box.append(titleEl, info, button, result);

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

async function bury() {
  const pos = positionRef.current;
  if (!pos) {
    setFormMsg("No location yet");
    return;
  }
  setBurying(true);
  setFormMsg("");
  try {
    await api("/capsules", {
      title,
      message,
      latitude: pos.lat,
      longitude: pos.lng,
      ...(unlockAt ? { unlockAt: new Date(unlockAt).toISOString() } : {}),
    });
    setTitle("");
    setMessage("");
    setUnlockAt("");
    setFormMsg("Buried!");
    setRefresh((r) => r + 1);
  } catch (err) {
    setFormMsg((err as Error).message);
  } finally {
    setBurying(false);
  }
}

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
        <div
          ref={(el) => {
            if (el) L.DomEvent.disableClickPropagation(el);
          }}
          style={{
            position: "absolute",
            bottom: 16,
            left: 8,
            zIndex: 1000,
            background: "white",
            color: "black",
            padding: 8,
            borderRadius: 4,
            display: "grid",
            gap: 6,
            width: 240,
          }}
        >
          <strong>Bury a capsule here</strong>
          <input placeholder="Title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          <textarea placeholder="Message" value={message} maxLength={5000} onChange={(e) => setMessage(e.target.value)} />
          <label style={{ fontSize: 12 }}>
            Unlocks at (optional)
            <input type="datetime-local" value={unlockAt} onChange={(e) => setUnlockAt(e.target.value)} />
          </label>
          <button onClick={bury} disabled={burying || !title}>
            {burying ? "Burying..." : "Bury"}
          </button>
          {formMsg && <div>{formMsg}</div>}
        </div>
    </div>
  );
}