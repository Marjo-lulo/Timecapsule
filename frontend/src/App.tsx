import { useEffect, useState } from "react";
import MapView from "./MapView";
import { api } from "./api";

type User = { id: string; email: string; display_name: string };

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api<User>("/me")
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  async function handleSubmit(e: React.SyntheticEvent) {
    e.preventDefault();
    setError("");
    try {
      if (mode === "register") {
        await api("/auth/register", { email, displayName, password });
      }
      setUser(await api<User>("/auth/login", { email, password }));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleLogout() {
    await api("/auth/logout", {});
    setUser(null);
    setPassword("");
  }

  if (loading) return <p>Loading...</p>;

  if (!user) {
    return (
      <form onSubmit={handleSubmit} style={{ maxWidth: 320, margin: "4rem auto", display: "grid", gap: 8 }}>
        <h1>Time Capsule Map</h1>
        {mode === "register" && (
          <input placeholder="Display name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
        )}
        <input placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input placeholder="Password (10+ characters)" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <button type="submit">{mode === "register" ? "Sign up" : "Log in"}</button>
        <button type="button" onClick={() => setMode(mode === "login" ? "register" : "login")}>
          {mode === "login" ? "Need an account? Sign up" : "Have an account? Log in"}
        </button>
        {error && <p style={{ color: "crimson" }}>{error}</p>}
      </form>
    );
  }

  return (
    <>
      <MapView />
      <button
        onClick={handleLogout}
        style={{ position: "fixed", top: 44, right: 8, zIndex: 1000 }}
      >
        Log out
      </button>
    </>
  );
}