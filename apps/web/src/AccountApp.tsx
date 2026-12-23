import { useCallback, useEffect, useState } from "react";
import WebApp from "@twa-dev/sdk";

type ApiStatus = "checking" | "ready" | "unavailable";
type Account = {
  telegramId: string;
  firstName: string;
  username: string | null;
  createdAt: string;
  primaryGroupId: string | null;
  totalCountedMessages: number;
  pendingMessages: number;
};
type Character = {
  id: string;
  characterId: string;
  stage: "egg" | "baby" | "child" | "teen" | "adult";
  isActive: boolean;
  createdAt: string;
};
type Group = {
  chatId: string;
  title: string | null;
  type: "group" | "supergroup";
  lastSeenAt: string;
  isPrimary: boolean;
};
type BlockedAccount = {
  telegramId: string;
  firstName: string;
  username: string | null;
  createdAt: string;
};
type AdminAccount = {
  telegram_id: string;
  first_name: string;
  username: string | null;
  is_banned: number;
  is_admin: boolean;
  banned_reason: string | null;
  primary_group_id: string | null;
  total_counted_messages: number;
  pending_messages: number;
  active_character: string | null;
  coin_balance: number | null;
  blocked_accounts: number;
};
type AdminData = { stats: Record<string, number>; accounts: AdminAccount[] };


type AccountData = {
  account: Account;
  groups: Group[];
  blocks: BlockedAccount[];
  characters: Character[];
  wallet: { balance: number } | null;
};

const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";

const characterMeta: Record<string, { name: string; trait: string; emoji: string }> = {
  kitten: { name: "Котёнок", trait: "Любопытный", emoji: "🐱" },
  dog: { name: "Собачка", trait: "Преданная", emoji: "🐶" },
  rabbit: { name: "Заяц", trait: "Застенчивый", emoji: "🐰" },
  dragon: { name: "Дракончик", trait: "Смелый", emoji: "🐉" },
  slime: { name: "Слайм", trait: "Игривый", emoji: "🫧" },
  panda: { name: "Панда", trait: "Спокойная", emoji: "🐼" },
  ghost: { name: "Призрак", trait: "Озорной", emoji: "👻" },
  turtle: { name: "Черепаха", trait: "Мудрая", emoji: "🐢" }
};

const evolutionCosts: Record<Character["stage"], number | null> = {
  egg: 100,
  baby: 250,
  child: 500,
  teen: 1000,
  adult: null
};

const stageLabels: Record<Character["stage"], string> = {
  egg: "Яйцо",
  baby: "Малыш",
  child: "Ребёнок",
  teen: "Подросток",
  adult: "Взрослый"
};

async function fetchAccount(sessionToken: string): Promise<AccountData> {
  const response = await fetch(`${apiBase}/api/account`, {
    headers: { authorization: `Bearer ${sessionToken}` }
  });
  if (!response.ok) throw new Error(response.status === 404
    ? "Профиль аккаунта пока не найден."
    : "Не удалось загрузить аккаунт. Проверь подключение сервера и миграции.");
  return response.json() as Promise<AccountData>;
}

export default function AccountApp() {
  const [apiStatus, setApiStatus] = useState<ApiStatus>("checking");
  const [accountData, setAccountData] = useState<AccountData | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [message, setMessage] = useState("Подключаем твой мир HESUMI…");
  const [busy, setBusy] = useState(false);
  const [blockInput, setBlockInput] = useState("");
  const [adminData, setAdminData] = useState<AdminData | null>(null);
  const [banReason, setBanReason] = useState("");

  const loadAccount = useCallback(async (sessionToken: string) => {
    const data = await fetchAccount(sessionToken);
    setAccountData(data);
    return data;
  }, []);

  const loadAdmin = useCallback(async (sessionToken: string) => {
    try {
      const headers = { authorization: `Bearer ${sessionToken}` };
      const [overviewResponse, accountsResponse] = await Promise.all([
        fetch(`${apiBase}/api/admin/overview`, { headers }),
        fetch(`${apiBase}/api/admin/accounts`, { headers })
      ]);
      if (!overviewResponse.ok || !accountsResponse.ok) {
        setAdminData(null);
        return;
      }
      const overview = await overviewResponse.json() as { stats: Record<string, number> };
      const accounts = await accountsResponse.json() as { accounts: AdminAccount[] };
      setAdminData({ stats: overview.stats, accounts: accounts.accounts });
    } catch {
      setAdminData(null);
    }
  }, []);

  const authenticate = useCallback(async () => {
    const initData = WebApp.initData;
    if (!initData) {
      setMessage("Открой HESUMI внутри Telegram, чтобы войти в свой аккаунт.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`${apiBase}/api/auth/telegram`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ initData })
      });
      if (!response.ok) throw new Error("Telegram authentication failed");
      const data = await response.json() as { token: string; user: { firstName: string } };
      setToken(data.token);
      try {
        sessionStorage.setItem("hesumi_session", data.token);
        sessionStorage.setItem("hesumi_first_name", data.user.firstName);
      } catch {
        // The current in-memory session remains usable.
      }
      await loadAccount(data.token);
      await loadAdmin(data.token);
      setMessage(`Рады видеть тебя, ${data.user.firstName}!`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось войти в HESUMI.");
    } finally {
      setBusy(false);
    }
  }, [loadAccount, loadAdmin]);

  useEffect(() => {
    let mounted = true;
    const bootstrap = async () => {
      try {
        const health = await fetch(`${apiBase}/api/health`);
        if (!health.ok) throw new Error("API unavailable");
        if (mounted) setApiStatus("ready");
      } catch {
        if (mounted) {
          setApiStatus("unavailable");
          setMessage("Сервер HESUMI пока не подключён.");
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
          await loadAccount(savedToken);
          await loadAdmin(savedToken);
          if (mounted) setMessage(savedName ? `С возвращением, ${savedName}!` : "С возвращением в HESUMI!");
          return;
        } catch {
          try {
            sessionStorage.removeItem("hesumi_session");
            sessionStorage.removeItem("hesumi_first_name");
          } catch {
            // Ignore storage failures and request a fresh Telegram session.
          }
          setToken(null);
          setAccountData(null);
        }
      }

      if (WebApp.initData) await authenticate();
      else if (mounted) setMessage("Открой HESUMI внутри Telegram, чтобы войти в свой аккаунт.");
    };

    void bootstrap();
    return () => { mounted = false; };
  }, [authenticate, loadAccount, loadAdmin]);

  const choosePrimaryGroup = async (chatId: string) => {
    if (!token || !chatId) return;
    setBusy(true);
    try {
      const response = await fetch(`${apiBase}/api/account/primary-group`, {
        method: "PUT",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json"
        },
        body: JSON.stringify({ chatId })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Не удалось выбрать основную группу.");
      await loadAccount(token);
      setMessage("Основная группа обновлена. Теперь её сообщения будут использоваться для прогресса, когда подсчёт будет включён.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось обновить основную группу.");
    } finally {
      setBusy(false);
    }
  };

  const activateCharacter = async (characterInstanceId: string) => {
    if (!token) return;
    setBusy(true);
    try {
      const response = await fetch(`${apiBase}/api/characters/active`, {
        method: "PUT",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ characterInstanceId })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Не удалось активировать персонажа.");
      await loadAccount(token);
      setMessage("Этот персонаж теперь активен.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось активировать персонажа.");
    } finally {
      setBusy(false);
    }
  };

  const evolveCharacter = async (characterInstanceId: string) => {
    if (!token) return;
    setBusy(true);
    try {
      const response = await fetch(`${apiBase}/api/characters/evolve`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ characterInstanceId, idempotencyKey: crypto.randomUUID() })
      });
      const result = await response.json() as { error?: string; spentCoins?: number; alreadyProcessed?: boolean };
      if (!response.ok) throw new Error(result.error ?? "Не удалось развить персонажа.");
      await loadAccount(token);
      setMessage(result.alreadyProcessed
        ? "Эта эволюция уже была применена."
        : `Эволюция завершена. Потрачено ${result.spentCoins ?? 0} Coins.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось развить персонажа.");
    } finally {
      setBusy(false);
    }
  };

  const blockAccount = async () => {
    if (!token || !/^\d{1,20}$/.test(blockInput.trim())) {
      setMessage("Введи числовой Telegram ID.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`${apiBase}/api/security/block`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ telegramId: blockInput.trim() })
      });
      const result = await response.json() as { error?: string; alreadyBlocked?: boolean };
      if (!response.ok) throw new Error(result.error ?? "Не удалось заблокировать аккаунт.");
      setBlockInput("");
      await loadAccount(token);
      setMessage(result.alreadyBlocked ? "Этот аккаунт уже находится в блок-листе." : "Аккаунт добавлен в блок-лист.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось заблокировать аккаунт.");
    } finally {
      setBusy(false);
    }
  };

  const unblockAccount = async (telegramId: string) => {
    if (!token) return;
    setBusy(true);
    try {
      const response = await fetch(`${apiBase}/api/security/unblock`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ telegramId })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Не удалось снять блокировку.");
      await loadAccount(token);
      setMessage("Блокировка снята.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось снять блокировку.");
    } finally {
      setBusy(false);
    }
  };

  const moderateAccount = async (telegramId: string, banned: boolean) => {
    if (!token) return;
    if (banned && banReason.trim().length < 3) {
      setMessage("Укажи причину блокировки минимум из трёх символов.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`${apiBase}/api/admin/users/ban`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ telegramId, banned, reason: banned ? banReason.trim() : "Административная разблокировка" })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Не удалось изменить статус аккаунта.");
      await loadAdmin(token);
      setBanReason("");
      setMessage(banned ? "Аккаунт заблокирован." : "Блокировка аккаунта снята.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось изменить статус аккаунта.");
    } finally {
      setBusy(false);
    }
  };

  const account = accountData?.account;

  return (
    <main className="hesumi-shell">
      <header className="topbar">
        <a className="wordmark" href="#home" aria-label="HESUMI home">HESUMI<span>✦</span></a>
        <div className="connection"><i className={apiStatus === "ready" ? "online" : ""} />{apiStatus === "ready" ? "СЕРВЕР НА СВЯЗИ" : apiStatus === "checking" ? "ПОДКЛЮЧЕНИЕ" : "НЕТ СВЯЗИ"}</div>
      </header>

      <section className="welcome" id="home">
        <p className="eyebrow">ТВОЙ МАЛЕНЬКИЙ МИР</p>
        <h1>Привет{account ? `, ${account.firstName}` : ""}!<br /><em>Добро пожаловать домой.</em></h1>
        <p className="welcome-copy">Здесь растёт твоя история HESUMI — вместе с друзьями, сообщениями и маленькими открытиями.</p>
      </section>

      {!account && (
        <section className="panel sign-in-panel">
          <div className="panel-icon">✿</div>
          <h2>Войди в свой мир</h2>
          <p>HESUMI использует твой Telegram-аккаунт, чтобы сохранять персонажей и прогресс между группами и устройствами.</p>
          <button className="primary-button" onClick={() => void authenticate()} disabled={busy || apiStatus !== "ready"}>
            {busy ? "ПОДОЖДИ…" : "ВОЙТИ ЧЕРЕЗ TELEGRAM"}
          </button>
        </section>
      )}

      {accountData && account && (
        <>
          <section className="stats-grid" aria-label="Статистика аккаунта">
            <article className="stat-card sky">
              <span className="stat-icon">✉</span>
              <strong>{account.totalCountedMessages.toLocaleString("ru-RU")}</strong>
              <small>сообщений учтено</small>
            </article>
            <article className="stat-card matcha">
              <span className="stat-icon">✧</span>
              <strong>{account.pendingMessages.toLocaleString("ru-RU")}</strong>
              <small>сообщений накоплено</small>
            </article>
            <article className="stat-card peach">
              <span className="stat-icon">🪙</span>
              <strong>{accountData.wallet ? accountData.wallet.balance.toLocaleString("ru-RU") : "—"}</strong>
              <small>{accountData.wallet ? "Coins" : "кошелёк не активирован"}</small>
            </article>
          </section>

          <section className="panel group-panel">
            <div className="section-heading">
              <div><p className="eyebrow">ТВОЁ СООБЩЕСТВО</p><h2>Основная группа</h2></div>
              <span className="heading-stamp">01</span>
            </div>
            {accountData.groups.length > 0 ? (
              <>
                <p className="panel-copy">Выбери одну группу. Её можно менять в любое время.</p>
                <label className="field-label" htmlFor="primary-group">Группа для личного прогресса</label>
                <select
                  id="primary-group"
                  value={account.primaryGroupId ?? ""}
                  onChange={(event) => void choosePrimaryGroup(event.target.value)}
                  disabled={busy}
                >
                  <option value="" disabled>Выбери группу</option>
                  {accountData.groups.map((group) => (
                    <option key={group.chatId} value={group.chatId}>
                      {group.title || group.chatId}{group.isPrimary ? " · основная" : ""}
                    </option>
                  ))}
                </select>
                <p className="helper-text">Сейчас бот только обнаруживает группы. Подсчёт сообщений и начисление прогресса ещё не включены.</p>
              </>
            ) : (
              <div className="empty-state">
                <span className="empty-illustration">☁</span>
                <p>Пока не нашли ни одной группы.</p>
                <small>Добавь бота HESUMI в группу и отправь там обычное сообщение. После этого группа появится здесь.</small>
              </div>
            )}
          </section>

          <section className="panel characters-panel">
            <div className="section-heading">
              <div><p className="eyebrow">ТВОЯ КОЛЛЕКЦИЯ</p><h2>Персонажи</h2></div>
              <span className="collection-count">{accountData.characters.length} / 8</span>
            </div>
            {accountData.characters.length > 0 ? (
              <div className="character-list">
                {accountData.characters.map((character) => {
                  const meta = characterMeta[character.characterId] ?? { name: character.characterId, trait: "", emoji: "✦" };
                  return (
                    <article className={character.isActive ? "character-row active" : "character-row"} key={character.id}>
                      <span className="character-emoji">{meta.emoji}</span>
                      <span className="character-copy"><strong>{meta.name}</strong><small>{meta.trait} · {stageLabels[character.stage]}</small></span>
                      {character.isActive ? (
                        <div className="character-actions">
                          <span className="active-label">АКТИВЕН</span>
                          {evolutionCosts[character.stage] === null ? (
                            <span className="max-stage-label">МАКС. СТАДИЯ</span>
                          ) : (
                            <button
                              className="evolve-button"
                              disabled={busy || !accountData.wallet || accountData.wallet.balance < (evolutionCosts[character.stage] ?? 0)}
                              onClick={() => void evolveCharacter(character.id)}
                            >
                              {!accountData.wallet
                                ? "КОШЕЛЁК НЕ АКТИВИРОВАН"
                                : accountData.wallet.balance < (evolutionCosts[character.stage] ?? 0)
                                  ? `НУЖНО ${evolutionCosts[character.stage]} COINS`
                                  : `ЭВОЛЮЦИЯ · ${evolutionCosts[character.stage]} COINS`}
                            </button>
                          )}
                        </div>
                      ) : (
                        <button
                          className="activate-button"
                          disabled={busy}
                          onClick={() => void activateCharacter(character.id)}
                        >
                          СДЕЛАТЬ АКТИВНЫМ
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="empty-state character-empty">
                <span className="empty-illustration">✿</span>
                <p>Твоя история с персонажем скоро начнётся.</p>
                <small>Коллекция пока пуста. Мы не назначаем персонажа автоматически — правило первого получения ещё готовится.</small>
              </div>
            )}
            <div className="character-catalog" aria-label="Каталог персонажей">
              {Object.entries(characterMeta).map(([id, meta]) => (
                <span className="catalog-chip" key={id} title={meta.trait}><i>{meta.emoji}</i>{meta.name}</span>
              ))}
            </div>
          </section>

          <section className="panel security-panel">
            <div className="section-heading">
              <div><p className="eyebrow">ТВОЯ БЕЗОПАСНОСТЬ</p><h2>Блок-лист</h2></div>
              <span className="heading-stamp">02</span>
            </div>
            <p className="panel-copy">Добавляй аккаунты по числовому Telegram ID. Заблокированные пользователи будут исключаться из будущих случайных подборов и взаимных приглашений.</p>
            <div className="block-form">
              <label className="field-label" htmlFor="block-telegram-id">Telegram ID пользователя</label>
              <input
                id="block-telegram-id"
                type="text"
                inputMode="numeric"
                pattern="[0-9]{1,20}"
                maxLength={20}
                value={blockInput}
                onChange={(event) => setBlockInput(event.target.value.replace(/[^0-9]/g, ""))}
                placeholder="Например, 123456789"
                disabled={busy}
              />
              <button className="block-button" disabled={busy || blockInput.length < 1} onClick={() => void blockAccount()}>
                ДОБАВИТЬ В БЛОК-ЛИСТ
              </button>
            </div>
            {accountData.blocks.length > 0 ? (
              <div className="block-list">
                {accountData.blocks.map((blocked) => (
                  <div className="block-row" key={blocked.telegramId}>
                    <div><strong>{blocked.firstName}</strong><small>{blocked.username ? `@${blocked.username}` : blocked.telegramId}</small></div>
                    <button disabled={busy} onClick={() => void unblockAccount(blocked.telegramId)}>РАЗБЛОКИРОВАТЬ</button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="helper-text">В блок-листе пока никого нет.</p>
            )}
          </section>

          {adminData && (
            <section className="panel admin-panel">
              <div className="section-heading">
                <div><p className="eyebrow">СЛУЖЕБНЫЙ РАЗДЕЛ</p><h2>Панель администратора</h2></div>
                <span className="heading-stamp">ADM</span>
              </div>
              <div className="admin-stats">
                <div><strong>{adminData.stats.account_profiles ?? 0}</strong><small>аккаунтов</small></div>
                <div><strong>{adminData.stats.account_characters ?? 0}</strong><small>персонажей</small></div>
                <div><strong>{adminData.stats.observed_groups ?? 0}</strong><small>групп</small></div>
                <div><strong>{adminData.stats.account_blocks ?? 0}</strong><small>блокировок</small></div>
              </div>
              <label className="field-label" htmlFor="ban-reason">Причина блокировки аккаунта</label>
              <input
                className="ban-reason-input"
                id="ban-reason"
                value={banReason}
                onChange={(event) => setBanReason(event.target.value)}
                maxLength={300}
                placeholder="Укажи причину перед блокировкой"
                disabled={busy}
              />
              <div className="admin-account-list">
                {adminData.accounts.map((managed) => (
                  <article className="admin-account-row" key={managed.telegram_id}>
                    <div className="admin-account-head">
                      <div><strong>{managed.first_name}</strong><small>{managed.username ? `@${managed.username}` : managed.telegram_id}</small></div>
                      <span className={managed.is_banned === 1 ? "ban-state banned" : "ban-state"}>{managed.is_banned === 1 ? "ЗАБЛОКИРОВАН" : "АКТИВЕН"}</span>
                    </div>
                    <div className="admin-account-meta">
                      <span>ID: {managed.telegram_id}</span>
                      <span>Группа: {managed.primary_group_id ?? "—"}</span>
                      <span>Персонаж: {managed.active_character ?? "—"}</span>
                      <span>Coins: {managed.coin_balance ?? "кошелёк не создан"}</span>
                      <span>Сообщения: {managed.total_counted_messages}</span>
                    </div>
                    {managed.is_admin ? (
                      <small className="admin-self-label">{managed.telegram_id === account.telegramId ? "ТВОЙ АДМИН-АККАУНТ" : "АДМИНИСТРАТОР"}</small>
                    ) : (
                      <button
                        className={managed.is_banned === 1 ? "admin-unban-button" : "admin-ban-button"}
                        disabled={busy || (managed.is_banned !== 1 && banReason.trim().length < 3)}
                        onClick={() => void moderateAccount(managed.telegram_id, managed.is_banned !== 1)}
                      >
                        {managed.is_banned === 1 ? "СНЯТЬ БЛОКИРОВКУ" : "ЗАБЛОКИРОВАТЬ"}
                      </button>
                    )}
                  </article>
                ))}
              </div>
            </section>
          )}

          <section className="panel account-panel">
            <div className="section-heading">
              <div><p className="eyebrow">ТВОЙ ПРОФИЛЬ</p><h2>Аккаунт HESUMI</h2></div>
              <span className="heading-stamp">✦</span>
            </div>
            <div className="profile-line"><span>Telegram ID</span><strong>{account.telegramId}</strong></div>
            <div className="profile-line"><span>Имя пользователя</span><strong>{account.username ? `@${account.username}` : "не указано"}</strong></div>
            <div className="profile-line"><span>Основная группа</span><strong>{account.primaryGroupId ?? "не выбрана"}</strong></div>
          </section>
        </>
      )}

      <p className="status-message" role="status">{message}</p>
      <footer>HESUMI <span>✦</span> Маленькие миры, большие истории</footer>
    </main>
  );
}
