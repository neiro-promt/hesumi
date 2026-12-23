import { useCallback, useEffect, useState } from "react";
import WebApp from "@twa-dev/sdk";
import { CharacterSprite } from "./CharacterSprite";
import type { CharacterSpriteId } from "./CharacterSprite";
import { getCharacterGreeting } from "./character-interactions";

type ApiStatus = "checking" | "ready" | "unavailable";
type Account = {
  telegramId: string;
  firstName: string;
  username: string | null;
  createdAt: string;
  primaryGroupId: string | null;
  totalCountedMessages: number;
  pendingMessages: number;
  timeZone: string;
  timeZoneConfigured: boolean;
};
type Character = {
  id: string;
  characterId: CharacterSpriteId;
  stage: "egg" | "baby" | "child" | "teen" | "adult";
  isActive: boolean;
  createdAt: string;
};
type Group = {
  chatId: string;
  title: string | null;
  type: "group" | "supergroup";
  lastSeenAt: string;
  timeZone: string | null;
  isPrimary: boolean;
};
type BlockedAccount = {
  telegramId: string;
  firstName: string;
  username: string | null;
  createdAt: string;
};
type CharacterAcquisition = {
  characterInstanceId: string;
  characterId: string;
  source: string;
  sourceReference: string | null;
  acquiredAt: string;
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
  characterAcquisitions: CharacterAcquisition[];
  wallet: { balance: number } | null;
  plus: { active: boolean; startsAt: string | null; expiresAt: string | null; priceStars: number; periodDays: number; autoRenew: boolean };
  plusPayments: { amount: number; currency: string; status: "paid" | "refunded"; createdAt: string; refundedAt: string | null }[];
};

const apiBase = import.meta.env.VITE_API_BASE_URL ?? "";

const characterMeta: Record<string, {
  name: string;
  trait: string;
  emoji: string;
  silhouette: string;
  description: string;
  emotion: string;
  interaction: string;
  evolution: string;
  animation: string;
}> = {
  kitten: {
    name: "Котёнок", trait: "Любопытный", emoji: "🐱", animation: "kitten",
    silhouette: "Острые ушки, круглая мордочка и длинный гибкий хвост.",
    description: "Маленький исследователь, который замечает каждую деталь и тянется к новому.",
    emotion: "Любопытство", interaction: "Охотно исследует незнакомые предметы.",
    evolution: "От внимательного малыша к ловкому хранителю маленьких тайн."
  },
  dog: {
    name: "Собачка", trait: "Преданная", emoji: "🐶", animation: "dog",
    silhouette: "Мягкие висячие ушки, округлая мордочка и крепкие лапки.",
    description: "Верный друг, который всегда рядом и первым встречает тебя радостно.",
    emotion: "Преданность", interaction: "Радостно откликается на приветствие.",
    evolution: "От верного малыша к надёжному защитнику друзей."
  },
  rabbit: {
    name: "Зайчик", trait: "Застенчивый", emoji: "🐰", animation: "rabbit",
    silhouette: "Два длинных ушка, маленький носик и лёгкие задние лапки.",
    description: "Нежный мечтатель: сначала присматривается, а потом раскрывается и доверяет.",
    emotion: "Застенчивость", interaction: "Сначала прячется, затем любопытно выглядывает.",
    evolution: "От тихого малыша к уверенному исследователю лесных троп."
  },
  dragon: {
    name: "Дракончик", trait: "Смелый", emoji: "🐉", animation: "dragon",
    silhouette: "Маленькие рожки, крылья, чешуя и закрученный хвост.",
    description: "Смелый искатель приключений с тёплой искрой внутри.",
    emotion: "Отвага", interaction: "Любит яркие вспышки и игровые вызовы.",
    evolution: "От искристого малыша к отважному хранителю своего мира."
  },
  slime: {
    name: "Слайм", trait: "Игривый", emoji: "🫧", animation: "slime",
    silhouette: "Полупрозрачное округлое тело, мягкие края и блестящие глазки.",
    description: "Пружинистый комочек радости, который превращает всё вокруг в игру.",
    emotion: "Веселье", interaction: "Меняет форму и подпрыгивает от внимания.",
    evolution: "От крошечной капли к сияющему комочку чистой энергии."
  },
  panda: {
    name: "Панда", trait: "Спокойная", emoji: "🐼", animation: "panda",
    silhouette: "Пухлое тело, круглые ушки и узнаваемые тёмные пятнышки.",
    description: "Спокойный и добрый спутник, рядом с которым всегда уютно.",
    emotion: "Умиротворение", interaction: "Любит тихие прикосновения и спокойные паузы.",
    evolution: "От мирного малыша к заботливому хранителю бамбуковой рощи."
  },
  ghost: {
    name: "Призрак", trait: "Озорной", emoji: "👻", animation: "ghost",
    silhouette: "Лёгкая парящая форма, волнистый низ и озорные глазки.",
    description: "Безобидный проказник, который обожает сюрпризы и смешные появления.",
    emotion: "Озорство", interaction: "Игриво исчезает и появляется снова.",
    evolution: "От таинственного малыша к весёлому духу приключений."
  },
  turtle: {
    name: "Черепашка", trait: "Мудрая", emoji: "🐢", animation: "turtle",
    silhouette: "Прочный панцирь, небольшая голова и короткие устойчивые лапки.",
    description: "Мудрая и терпеливая спутница, которая не спешит и замечает главное.",
    emotion: "Мудрость", interaction: "Неспешно выглядывает из панциря при знакомстве.",
    evolution: "От древнего яйца к мудрому хранителю спокойствия и времени."
  }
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
  const [greetingCharacterId, setGreetingCharacterId] = useState<CharacterSpriteId | null>(null);
  const [accountTimezoneDraft, setAccountTimezoneDraft] = useState("UTC");
  const [groupTimezoneDraft, setGroupTimezoneDraft] = useState("Europe/Amsterdam");
  const [plusCheckoutBusy, setPlusCheckoutBusy] = useState(false);
  const [plusNotice, setPlusNotice] = useState("");

  const loadAccount = useCallback(async (sessionToken: string) => {
    const data = await fetchAccount(sessionToken);
    setAccountData(data);
    setAccountTimezoneDraft(data.account.timeZone || "UTC");
    const primaryGroup = data.groups.find((group) => group.isPrimary);
    setGroupTimezoneDraft(primaryGroup?.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
    return data;
  }, []);

  const ensureDeviceTimezone = useCallback(async (sessionToken: string) => {
    try {
      const current = await fetchAccount(sessionToken);
      if (current.account.timeZoneConfigured) return;
      const detected = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const response = await fetch(`${apiBase}/api/account/timezone`, {
        method: "PUT",
        headers: { authorization: `Bearer ${sessionToken}`, "content-type": "application/json" },
        body: JSON.stringify({ timeZone: detected })
      });
      if (response.ok) await loadAccount(sessionToken);
    } catch {
      // UTC remains the safe server default until the user configures a timezone.
    }
  }, [loadAccount]);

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
      await ensureDeviceTimezone(data.token);
      await loadAdmin(data.token);
      setMessage(`Рады видеть тебя, ${data.user.firstName}!`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось войти в HESUMI.");
    } finally {
      setBusy(false);
    }
  }, [ensureDeviceTimezone, loadAccount, loadAdmin]);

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
          await ensureDeviceTimezone(savedToken);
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
  }, [authenticate, ensureDeviceTimezone, loadAccount, loadAdmin]);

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
      setMessage("Основная группа обновлена. Новые сообщения из неё могут засчитываться, если Telegram доставляет их боту.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось обновить основную группу.");
    } finally {
      setBusy(false);
    }
  };

  const saveAccountTimezone = async () => {
    if (!token || !accountTimezoneDraft.trim()) return;
    setBusy(true);
    try {
      const response = await fetch(`${apiBase}/api/account/timezone`, {
        method: "PUT",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ timeZone: accountTimezoneDraft.trim() })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Не удалось сохранить часовой пояс.");
      await loadAccount(token);
      setMessage(`Часовой пояс аккаунта сохранён: ${accountTimezoneDraft.trim()}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось сохранить часовой пояс.");
    } finally { setBusy(false); }
  };

  const saveGroupTimezone = async () => {
    if (!token || !account?.primaryGroupId || !groupTimezoneDraft.trim()) return;
    setBusy(true);
    try {
      const response = await fetch(`${apiBase}/api/groups/timezone`, {
        method: "PUT",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ chatId: account.primaryGroupId, timeZone: groupTimezoneDraft.trim() })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Не удалось сохранить часовой пояс группы.");
      await loadAccount(token);
      setMessage(`Часовой пояс группы подтверждён: ${groupTimezoneDraft.trim()}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось сохранить часовой пояс группы.");
    } finally { setBusy(false); }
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

  const chooseStarterCharacter = async (characterId: string) => {
    if (!token || busy) return;
    setBusy(true);
    try {
      const response = await fetch(`${apiBase}/api/characters/choose-starter`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ characterId })
      });
      const result = await response.json() as { error?: string; alreadySelected?: boolean; character?: { characterId: string } };
      if (!response.ok) throw new Error(result.error ?? "Не удалось выбрать первого персонажа.");
      await loadAccount(token);
      const selected = characterMeta[result.character?.characterId ?? characterId];
      setMessage(result.alreadySelected
        ? `${selected?.name ?? "Персонаж"} уже сохранён в твоём аккаунте.`
        : `${selected?.name ?? "Персонаж"} стал твоим первым питомцем. Выбор сохранён за Telegram-аккаунтом!`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось выбрать первого персонажа.");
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

  const purchasePlus = async () => {
    if (!token || plusCheckoutBusy) return;
    setPlusCheckoutBusy(true);
    setPlusNotice("Готовим защищённый счёт Telegram Stars…");
    try {
      const response = await fetch(`${apiBase}/api/plus/invoice`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` }
      });
      const result = await response.json() as { error?: string; invoiceUrl?: string };
      if (!response.ok || !result.invoiceUrl) throw new Error(result.error ?? "Не удалось создать счёт.");
      WebApp.openInvoice(result.invoiceUrl, async (status) => {
        if (status === "paid") {
          setPlusNotice("Платёж принят Telegram. Проверяем активацию Plus…");
          try {
            const updated = await fetchAccount(token);
            setAccountData(updated);
            setPlusNotice(updated.plus.active
              ? "HESUMI Plus активирован. Спасибо за поддержку!"
              : "Telegram подтвердил оплату. Активация ещё обрабатывается — обнови статус чуть позже.");
          } catch {
            setPlusNotice("Оплата отправлена. Не удалось обновить статус — попробуй обновить приложение.");
          }
        } else if (status === "cancelled") {
          setPlusNotice("Оплата отменена. Подписка не изменена.");
        } else {
          setPlusNotice("Telegram не завершил оплату. Plus не активирован.");
        }
        setPlusCheckoutBusy(false);
      });
    } catch (error) {
      setPlusNotice(error instanceof Error ? error.message : "Не удалось открыть оплату Telegram Stars.");
      setPlusCheckoutBusy(false);
    }
  };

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

          <section className="panel plus-panel">
            <div className="section-heading">
              <div><p className="eyebrow">ПОДДЕРЖИ МИР HESUMI</p><h2>HESUMI Plus</h2></div>
              <span className="heading-stamp">✦</span>
            </div>
            <div className={accountData.plus.active ? "plus-status active" : "plus-status"}>
              <strong>{accountData.plus.active
                ? "PLUS АКТИВЕН"
                : accountData.plusPayments.some((payment) => payment.status === "paid")
                  ? "СРОК PLUS ЗАВЕРШИЛСЯ"
                  : "БЕСПЛАТНЫЙ АККАУНТ"}</strong>
              <span>{accountData.plus.active && accountData.plus.expiresAt
                ? `Действует до ${new Date(accountData.plus.expiresAt.replace(" ", "T") + "Z").toLocaleString()}`
                : accountData.plusPayments.some((payment) => payment.status === "paid")
                  ? "Предыдущий оплаченный период завершён. Можно подключить Plus снова."
                  : "Открой больше возможностей вместе с HESUMI."}</span>
            </div>
            <div className="plus-price"><strong>200</strong><span>⭐ Telegram Stars</span><small>30 дней доступа · разовая оплата</small></div>
            <ul className="plus-benefits">
              <li>7 500 сообщений в сутки на всю основную группу</li>
              <li>Совместные игры с другими пользователями Plus — откроются после запуска игровых комнат.</li>
              <li>250 Coins за каждую подтверждённую покупку или продление Plus</li>
              <li>Выбор редкого предмета из трёх новых — после запуска каталога Plus-наград.</li>
            </ul>
            <p className="plus-no-renew">Автоматическое продление отключено. Следующий платёж — только по твоему действию.</p>
            <button className="plus-buy-button" disabled={busy || plusCheckoutBusy} onClick={() => void purchasePlus()}>
              {plusCheckoutBusy ? "ПОДГОТАВЛИВАЕМ…" : accountData.plus.active ? "ПРОДЛИТЬ PLUS · 200 ⭐" : "ПОДКЛЮЧИТЬ PLUS · 200 ⭐"}
            </button>
            {plusNotice && <p className="plus-notice" role="status">{plusNotice}</p>}
            {accountData.plusPayments.length > 0 && (
              <div className="plus-history">
                <strong>История платежей</strong>
                {accountData.plusPayments.map((payment, index) => (
                  <div key={payment.createdAt + index}>
                    <span>{new Date(payment.createdAt.replace(" ", "T") + "Z").toLocaleDateString()}</span>
                    <b>{payment.amount} ⭐ · {payment.status === "refunded" ? "возвращено" : "оплачено"}</b>
                  </div>
                ))}
              </div>
            )}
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
                <div className="timezone-settings">
                  <label className="field-label" htmlFor="account-timezone">Твой часовой пояс (IANA)</label>
                  <input id="account-timezone" value={accountTimezoneDraft} onChange={(event) => setAccountTimezoneDraft(event.target.value)} placeholder="Europe/Amsterdam" disabled={busy} />
                  <button className="secondary-button" onClick={() => void saveAccountTimezone()} disabled={busy}>СОХРАНИТЬ МОЙ ЧАСОВОЙ ПОЯС</button>
                  <small>Free-лимит 5 000 сообщений сбрасывается в полночь твоего часового пояса. Сейчас: {account.timeZone}.</small>
                </div>
                {account.primaryGroupId && (
                  <div className="timezone-settings">
                    <label className="field-label" htmlFor="group-timezone">Часовой пояс основной группы</label>
                    <input id="group-timezone" value={groupTimezoneDraft} onChange={(event) => setGroupTimezoneDraft(event.target.value)} placeholder="Europe/Amsterdam" disabled={busy} />
                    <button className="secondary-button" onClick={() => void saveGroupTimezone()} disabled={busy}>ПОДТВЕРДИТЬ ЧАСОВОЙ ПОЯС ГРУППЫ</button>
                    <small>Сохранение доступно только администратору группы. Текущий: {accountData.groups.find((group) => group.isPrimary)?.timeZone ?? "не задан"}.</small>
                  </div>
                )}
                <p className="helper-text">Free: 5 000 на аккаунт. Plus: 7 500 на основную группу при действующей серверной подписке. Подсчёт включается только для сообщений, реально полученных ботом.</p>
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
                      <CharacterSprite characterId={character.characterId} stage={character.stage} className={`character-emoji starter-motion-${meta.animation}`} />
                      <span className="character-copy"><strong>{meta.name}</strong><small>{meta.trait} · {stageLabels[character.stage]}</small></span>
                      {character.isActive ? (
                        <div className="character-actions">
                          <span className="active-label">АКТИВЕН</span>
                          <button
                            className="character-greet-button"
                            disabled={busy}
                            onClick={() => setGreetingCharacterId(character.characterId)}
                          >
                            ПОЗДОРОВАТЬСЯ
                          </button>
                          {greetingCharacterId === character.characterId && (
                            <p className="character-greeting" role="status">{getCharacterGreeting(character.characterId)}</p>
                          )}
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
            ) : accountData.characterAcquisitions.some((item) => item.source === "starter_selection") ? (
              <div className="empty-state character-empty" role="status">
                <span className="empty-illustration">✦</span>
                <p>Твой первый выбор уже сохранён.</p>
                <small>Мы нашли запись о получении персонажа, но его карточка пока недоступна. Новый стартовый выбор не будет создан, чтобы не потерять историю аккаунта.</small>
              </div>
            ) : (
              <div className="starter-selection">
                <div className="starter-intro">
                  <span className="starter-sparkle">✦</span>
                  <h3>Выбери своего первого питомца</h3>
                  <p>Все восемь персонажей доступны бесплатно. Выбранный питомец станет активным и останется с тобой после перезапуска и на других устройствах.</p>
                  <span className="starter-stage-note">ПЕРВАЯ СТАДИЯ · ЯЙЦО · БЕСПЛАТНО</span>
                </div>
                <div className="starter-grid">
                  {Object.entries(characterMeta).map(([id, meta]) => (
                    <article className={`starter-card starter-card-${id}`} key={id}>
                      <div className="starter-art">
                        <CharacterSprite characterId={id as CharacterSpriteId} stage="egg" className={`starter-emoji starter-motion-${meta.animation}`} />
                        <span className="starter-stage-pill">ЯЙЦО</span>
                      </div>
                      <div className="starter-card-title">
                        <h3>{meta.name}</h3>
                        <span>{meta.trait}</span>
                      </div>
                      <p className="starter-description">{meta.description}</p>
                      <div className="starter-details">
                        <span><b>Облик</b>{meta.silhouette}</span>
                        <span><b>Эмоция</b>{meta.emotion}</span>
                        <span><b>Взаимодействие</b>{meta.interaction}</span>
                        <span><b>Линия эволюции</b>{meta.evolution}</span>
                      </div>
                      <button
                        className="starter-preview-button"
                        disabled={busy}
                        onClick={() => setGreetingCharacterId(id as CharacterSpriteId)}
                      >
                        ПОЗНАКОМИТЬСЯ
                      </button>
                      {greetingCharacterId === id && (
                        <p className="starter-greeting" role="status">{getCharacterGreeting(id as CharacterSpriteId)}</p>
                      )}
                      <button
                        className="starter-choose-button"
                        disabled={busy}
                        onClick={() => void chooseStarterCharacter(id)}
                      >
                        {busy ? "СОХРАНЯЕМ…" : "ВЫБРАТЬ БЕСПЛАТНО"}
                      </button>
                    </article>
                  ))}
                </div>
                <p className="starter-footnote">Выбор сохраняется на сервере за твоим Telegram-аккаунтом. Повторный запуск приложения его не сбросит.</p>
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
