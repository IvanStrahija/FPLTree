import { useEffect, useState } from "react";

export default function App() {
  const [status, setStatus] = useState("checking…");

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json() as Promise<{ ok: boolean }>)
      .then((d) => setStatus(d.ok ? "API ok" : "API not ok"))
      .catch(() => setStatus("API unreachable"));
  }, []);

  return (
    <main>
      <h1>FPLTree</h1>
      <p>See your Fantasy Premier League season as a tree.</p>
      <small>Status: {status}</small>
    </main>
  );
}
