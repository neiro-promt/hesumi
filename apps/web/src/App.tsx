import { useEffect, useState } from "react";
import WebApp from "@twa-dev/sdk";
import PetScene from "./PetScene";

type ApiStatus = "checking" | "ready" | "unavailable";

export default function App() {
  const [apiStatus, setApiStatus] = useState<ApiStatus>("checking");
  const [message, setMessage] = useState("Connecting your little world…");

  useEffect(() => {
    const base = import.meta.env.VITE_API_BASE_URL ?? "";
    fetch(`${base}/api/health`)
      .then((response) => {
        if (!response.ok) throw new Error("API unavailable");
        return response.json() as Promise<{ service: string }>;
      })
      .then(() => {
        setApiStatus("ready");
        setMessage("Your shared world is ready to begin.");
      })
      .catch(() => {
        setApiStatus("unavailable");
        setMessage("The game server is not connected yet.");
      });
  }, []);

  const startAuth = async () => {
    const initData = WebApp.initData;
    if (!initData) {
      setMessage("Open Hesumi inside Telegram to sign in. Browser preview is not authenticated.");
      return;
    }
    try {
      const base = import.meta.env.VITE_API_BASE_URL ?? "";
      const response = await fetch(`${base}/api/auth/telegram`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ initData })
      });
      if (!response.ok) throw new Error("Authentication failed");
      setMessage("Telegram identity verified. Pair onboarding is the next milestone.");
    } catch {
      setMessage("Could not verify this Telegram session. Please try again.");
    }
  };

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="wordmark">hesumi<span>✦</span></div>
        <div className="status"><i className={apiStatus === "ready" ? "online" : ""} />{apiStatus === "ready" ? "WORLD ONLINE" : apiStatus === "checking" ? "CONNECTING" : "PREVIEW"}</div>
      </header>
      <section className="hero">
        <p className="eyebrow">A LITTLE WORLD FOR TWO</p>
        <h1>Grow closer,<br /><em>one day at a time.</em></h1>
        <p className="intro">Two people. One tiny companion. A world you build together.</p>
      </section>
      <section className="pet-card" aria-label="Your companion">
        <div className="scene-label"><span>YOUR LITTLE FRIEND</span><span>LV. 01</span></div>
        <PetScene />
        <div className="pet-name">Mochi <span>♡</span></div>
        <p className="pet-caption">A new story is waiting to hatch.</p>
      </section>
      <section className="action-panel">
        <button className="primary-button" onClick={startAuth}>ENTER OUR WORLD <span>↗</span></button>
        <p className="status-message" role="status">{message}</p>
      </section>
      <footer>MADE FOR TWO <span>·</span> HESUMI 2026</footer>
    </main>
  );
}
