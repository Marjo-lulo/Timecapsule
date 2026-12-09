import { useEffect, useState } from "react";
import MapView from "./MapView";
import { api } from "./api";

type User = { id: string; email: string; display_name: string };

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api<User>("/me")
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  async function handleLogin(e: React.SyntheticEvent) {
    e.preventDefault();
    setError("");
    try {
      setUser(await api<User>("/auth/login", { email, password }));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (loading) return <p>Loading...</p>;

  if (!user) {
    return (
      <form onSubmit={handleLogin} style={{ maxWidth: 320, margin: "4rem auto", display: "grid", gap: 8 }}>
        <h1>Time Capsule Map</h1>
        <input placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input placeholder="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <button type="submit">Log in</button>
        {error && <p style={{ color: "crimson" }}>{error}</p>}
      </form>
    );
  }

  return <MapView />;
}