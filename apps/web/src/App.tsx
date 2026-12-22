import { lazy, Suspense, useEffect, useState } from "react";
import WebApp from "@twa-dev/sdk";
const PetScene = lazy(() => import("./PetScene"));

type ApiStatus = "checking" | "ready" | "unavailable";
type Pair = {
  id: string;
  status: "pending" | "active";
  pet_name?: string;
  pet_stage?: string;
  pet_level?: number;
  pet_xp?: number;
  hunger?: number;
  happiness?: number;
  energy?: number;
  coins?: number;
};
type Member = { first_name: string; username: string | null; role: string };
type Quest = { id: string; code: string; title: string; description: string; reward_xp: number; reward_coins: number; completed: number; ready: number };

const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";

export default function App() {
  const [apiStatus, setApiStatus] = useState<ApiStatus>("checking");
  const [message, setMessage] = useState("Connecting your little world…");
  const [token, setToken] = useState<string | null>(null);
  const [firstName, setFirstName] = useState("");
  const [pair, setPair] = useState<Pair | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [quests, setQuests] = useState<Quest[]>([]);
  const [inviteCode, setInviteCode] = useState("");
  const [inviteInput, setInviteInput] = useState("");
  const [busy, setBusy] = useState(false);

  const loadQuests = async (sessionToken: string) => {
    try {
      const response = await fetch(`${apiBase}/api/quests`, { headers: { authorization: `Bearer ${sessionToken}` } });
      if (!response.ok) {
        setQuests([]);
        return;
      }
      const data = await response.json() as { quests: Quest[] };
      setQuests(data.quests);
    } catch {
      setQuests([]);
    }
  };

  const loadPair = async (sessionToken: string) => {
    const response = await fetch(`${apiBase}/api/pairs/me`, {
      headers: { authorization: `Bearer ${sessionToken}` }
    });
    if (!response.ok) throw new Error("Could not load pair");
    const data = await response.json() as { pair: Pair | null; members?: Member[] };
    setPair(data.pair);
    setMembers(data.members ?? []);
    if (data.pair?.status === "active") await loadQuests(sessionToken);
    else setQuests([]);
  };

  const startAuth = async () => {
    const initData = WebApp.initData;
    if (!initData) {
      setMessage("Open Hesumi inside Telegram to sign in. Browser preview is not authenticated.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`${apiBase}/api/auth/telegram`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ initData })
      });
      if (!response.ok) throw new Error("Authentication failed");
      const data = await response.json() as { token: string; user: { firstName: string } };
      setToken(data.token);
      setFirstName(data.user.firstName);
      try {
        sessionStorage.setItem("hesumi_session", data.token);
        sessionStorage.setItem("hesumi_first_name", data.user.firstName);
      } catch {
        // The in-memory session still works if browser storage is unavailable.
      }
      await loadPair(data.token);
      setMessage("Welcome in. Your shared story starts here.");
    } catch {
      setMessage("Could not verify this Telegram session. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    WebApp.ready();
    WebApp.expand();

    const bootstrap = async () => {
      try {
        const health = await fetch(`${apiBase}/api/health`);
        if (!health.ok) throw new Error("API unavailable");
        if (mounted) setApiStatus("ready");
      } catch {
        if (mounted) {
          setApiStatus("unavailable");
          setMessage("The game server is not connected yet.");
        }
        return;
      }

      let savedToken: string | null = null;
      let savedName = "";
      try {
        savedToken = sessionStorage.getItem("hesumi_session");
        savedName = sessionStorage.getItem("hesumi_first_name") ?? "";
      } catch {
        savedToken = null;
      }

      if (savedToken) {
        try {
          setToken(savedToken);
          setFirstName(savedName);
          await loadPair(savedToken);
          if (mounted) setMessage(savedName ? `Welcome back, ${savedName}.` : "Welcome back to your shared world.");
          return;
        } catch {
          try {
            sessionStorage.removeItem("hesumi_session");
            sessionStorage.removeItem("hesumi_first_name");
          } catch {
            // Ignore storage failures and fall back to Telegram auth.
          }
          setToken(null);
          setPair(null);
          setMembers([]);
          setQuests([]);
        }
      }

      if (WebApp.initData) {
        await startAuth();
      } else if (mounted) {
        setMessage("Open Hesumi inside Telegram to sign in. Browser preview is not authenticated.");
      }
    };

    void bootstrap();
    return () => { mounted = false; };
  }, []);

  const createPair = async () => {
    if (!token) return;
    setBusy(true);
    try {
      const response = await fetch(`${apiBase}/api/pairs`, { method: "POST", headers: { authorization: `Bearer ${token}` } });
      const data = await response.json() as { inviteCode?: string; error?: string };
      if (!response.ok || !data.inviteCode) throw new Error(data.error ?? "Could not create pair");
      setInviteCode(data.inviteCode);
      await loadPair(token);
      setMessage("Your pair is ready. Share this invite code with one person.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not create pair.");
    } finally {
      setBusy(false);
    }
  };

  const renewInvite = async () => {
    if (!token) return;
    setBusy(true);
    try {
      const response = await fetch(`${apiBase}/api/pairs/invite`, { method: "POST", headers: { authorization: `Bearer ${token}` } });
      const data = await response.json() as { inviteCode?: string; error?: string };
      if (!response.ok || !data.inviteCode) throw new Error(data.error ?? "Could not renew invitation");
      setInviteCode(data.inviteCode);
      setMessage("A fresh invitation code is ready. The previous code is no longer valid.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not renew invitation.");
    } finally {
      setBusy(false);
    }
  };

  const acceptInvite = async () => {
    if (!token || !inviteInput.trim()) return;
    setBusy(true);
    try {
      const response = await fetch(`${apiBase}/api/pairs/accept`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ inviteCode: inviteInput.trim() })
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Could not accept invitation");
      setInviteInput("");
      setInviteCode("");
      await loadPair(token);
      setMessage("You joined the pair. Your companion belongs to both of you now.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not accept invitation.");
    } finally {
      setBusy(false);
    }
  };


  const careForPet = async (action: "feed" | "play" | "rest") => {
    if (!token) return;
    setBusy(true);
    try {
      const response = await fetch(apiBase + "/api/pet/care", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ action, idempotencyKey: crypto.randomUUID() })
      });
      const data = await response.json() as { pet?: Record<string, unknown>; error?: string };
      if (!response.ok || !data.pet) throw new Error(data.error ?? "Could not care for your companion");
      setPair((current) => current ? { ...current, ...data.pet } as Pair : current);
      await loadQuests(token);
      setMessage(action === "feed" ? "Mochi enjoyed a little snack. +1 coin, +3 XP." : action === "play" ? "A little playtime! Mochi is happier. +1 coin, +4 XP." : "Mochi is resting peacefully. +1 coin, +2 XP.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not complete that action.");
    } finally {
      setBusy(false);
    }
  };


  const completeQuest = async (code: string) => {
    if (!token) return;
    setBusy(true);
    try {
      const response = await fetch(apiBase + "/api/quests/complete", {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ code })
      });
      const data = await response.json() as { state?: Record<string, unknown>; error?: string; rewards?: { xp: number; coins: number } };
      if (!response.ok || !data.state) throw new Error(data.error ?? "Could not claim quest");
      setPair((current) => current ? { ...current, ...data.state } as Pair : current);
      await loadQuests(token);
      setMessage("Quest complete! +" + data.rewards?.xp + " XP and +" + data.rewards?.coins + " coins.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not claim quest.");
      await loadQuests(token);
    } finally {
      setBusy(false);
    }
  };

  const copyInvite = async () => {
    if (!inviteCode) return;
    try {
      await navigator.clipboard.writeText(inviteCode);
      setMessage("Invitation code copied.");
    } catch {
      setMessage("Copy is unavailable here. Select and copy the code manually.");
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
        <div className="scene-label"><span>YOUR LITTLE FRIEND</span><span>LV. {pair?.pet_level ?? "01"}</span></div>
        <Suspense fallback={<div className="pet-scene-loading">WAKING UP YOUR COMPANION…</div>}><PetScene /></Suspense>
        <div className="pet-name">{pair?.pet_name ?? "Mochi"} <span>♡</span></div>
        <p className="pet-caption">{pair?.status === "active" ? "Growing together, one little moment at a time." : "A new story is waiting to hatch."}</p>
      </section>
      <section className="action-panel">
        {!token ? (
          <button className="primary-button" onClick={startAuth} disabled={busy || apiStatus !== "ready"}>ENTER OUR WORLD <span>↗</span></button>
        ) : !pair ? (
          <div className="pair-panel">
            <p className="panel-title">HELLO, {firstName.toUpperCase()}</p>
            <p className="panel-copy">Start a new shared world, or join someone who has invited you.</p>
            <button className="primary-button" onClick={createPair} disabled={busy}>CREATE OUR PAIR <span>✦</span></button>
            <div className="or-divider"><span>OR JOIN WITH A CODE</span></div>
            <input aria-label="Invitation code" value={inviteInput} onChange={(event) => setInviteInput(event.target.value)} placeholder="Paste 32-character invite code" maxLength={32} />
            <button className="secondary-button" onClick={acceptInvite} disabled={busy || inviteInput.trim().length !== 32}>JOIN THE PAIR ↗</button>
          </div>
        ) : pair.status === "pending" ? (
          <div className="pair-panel">
            <p className="panel-title">YOUR PAIR IS WAITING</p>
            <p className="panel-copy">Invite one person to join. Your shared companion will be waiting for both of you.</p>
            {inviteCode ? <><div className="invite-code">{inviteCode}</div><button className="primary-button" onClick={copyInvite}>COPY INVITE CODE <span>↗</span></button></> : <button className="primary-button" onClick={renewInvite} disabled={busy}>GENERATE INVITE CODE <span>↗</span></button>}
          </div>
        ) : (
          <div className="pair-panel">
            <p className="panel-title">YOUR LITTLE TEAM</p>
            <div className="member-list">{members.map((member) => <div className="member" key={member.role}><span className="member-dot">✦</span><span>{member.first_name}</span><small>{member.role === "owner" ? "CREATOR" : "PARTNER"}</small></div>)}</div>

            <div className="pet-stats">
              <div><span>HUNGER</span><strong>{pair.hunger ?? 20}%</strong><i><b style={{ width: (pair.hunger ?? 20) + "%" }} /></i></div>
              <div><span>HAPPINESS</span><strong>{pair.happiness ?? 80}%</strong><i><b style={{ width: (pair.happiness ?? 80) + "%" }} /></i></div>
              <div><span>ENERGY</span><strong>{pair.energy ?? 80}%</strong><i><b style={{ width: (pair.energy ?? 80) + "%" }} /></i></div>
            </div>
            <div className="coin-line">✦ {pair.coins ?? 0} COINS <span>·</span> {pair.pet_xp ?? 0} XP</div>
            <div className="care-actions">
              <button onClick={() => careForPet("feed")} disabled={busy}>FEED <span>♡</span></button>
              <button onClick={() => careForPet("play")} disabled={busy}>PLAY <span>✦</span></button>
              <button onClick={() => careForPet("rest")} disabled={busy}>REST <span>☾</span></button>
            </div>
            <div className="quest-section">
              <div className="quest-heading"><span>DAILY QUESTS</span><small>UTC RESET</small></div>
              {quests.map((quest) => (
                <div className="quest-row" key={quest.code}>
                  <div className="quest-copy"><strong>{quest.title}</strong><small>{quest.description}</small><em>+{quest.reward_xp} XP · +{quest.reward_coins} COINS</em></div>
                  <button onClick={() => completeQuest(quest.code)} disabled={busy || Boolean(quest.completed) || !quest.ready}>{quest.completed ? "DONE" : quest.ready ? "CLAIM" : "WAIT"}</button>
                </div>
              ))}
            </div>
            <p className="panel-copy">Small acts of care help your companion grow. Each action has a cooldown and daily limit.</p>
          </div>
        )}
        <p className="status-message" role="status">{message}</p>
      </section>
      <footer>MADE FOR TWO <span>·</span> HESUMI 2026</footer>
    </main>
  );
}
