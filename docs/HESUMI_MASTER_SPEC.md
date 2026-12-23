# HESUMI — Master Product Specification

> Статусы: **УТВЕРЖДЕНО** — согласовано пользователем; **ТРЕБУЕТ РЕШЕНИЯ** — нельзя реализовывать как окончательное правило; **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ** — инженерное решение, не меняющее игровую механику.

## 1. Источник истины и границы

- **УТВЕРЖДЕНО:** этот документ отражает согласованные правила HESUMI из проектного MASTER DOCUMENT и служит источником истины для разработки.
- **УТВЕРЖДЕНО:** прогресс принадлежит аккаунту Telegram, а не группе или чату; сохраняется между чатами и устройствами.
- **УТВЕРЖДЕНО:** Telegram Bot + Telegram Mini App.
- **УТВЕРЖДЕНО:** бюджет разработки и эксплуатации на старте — $0. Не подключать платные сервисы, подписки, обязательные платные API или платные расширения. Не включать платные ресурсы и автоматические платные переходы.
- **УТВЕРЖДЕНО:** Lovable не использовать.
- **УТВЕРЖДЕНО:** не менять видимость репозитория и не публиковать секреты.

## 2. Аккаунт, группы и сообщения

- **УТВЕРЖДЕНО:** у каждого игрока одна выбранная основная группа.
- **УТВЕРЖДЕНО:** только сообщения из основной группы увеличивают личный прогресс; сообщения из других групп не учитываются.
- **УТВЕРЖДЕНО:** основную группу можно менять в любое время без ограничений (по последнему ответу пользователя в обсуждении этого правила).
- **УТВЕРЖДЕНО:** Free-аккаунт может засчитать не более 5 000 сообщений в сутки в своей основной группе.
- **УТВЕРЖДЕНО:** Plus-лимит — 7 500 сообщений в сутки на всю группу; он общий и не умножается на число Plus-участников.
- **УТВЕРЖДЕНО:** Free-лимит 5 000 — персональный; сброс в 00:00 по часовому поясу пользователя, полученному Mini App как IANA timezone устройства и сохранённому сервером.
- **УТВЕРЖДЕНО:** Plus-лимит 7 500 — один общий счётчик на основную Telegram-группу, не умножаемый на количество Plus-участников; сброс в 00:00 по часовому поясу, заданному для этой группы.
- **УТВЕРЖДЕНО:** часовой пояс группы задаётся при настройке и должен подтверждаться администратором/создателем Telegram-группы. Если timezone Plus-группы не настроен, Plus-счётчик не должен молча использовать UTC или МСК.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** Free-счётчик использует accountId + account timezone; Plus-счётчик — primaryGroupId + group timezone. Валидировать IANA timezone на сервере; не доверять произвольным клиентским датам.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** сервер проверяет Plus только по записи account_plus_subscriptions (provider telegram_stars, status active, starts_at <= now, expires_at > now); client flags не используются. Если нет действующей записи, применяется Free.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** Telegram Stars checkout использует одноразовый invoice на 200 XTR за 30 дней. Автопродление не включено; Plus выдаётся только после проверенного `successful_payment`. Повторная покупка прибавляет 30 дней к текущему сроку, если он ещё действует.
- **УТВЕРЖДЕНО:** после достижения лимита личный прогресс соответствующего лимита останавливается; общая статистика чата продолжает расти.
- **УТВЕРЖДЕНО:** прогресс не сбрасывается при переходе в другой чат.
- **УТВЕРЖДЕНО:** считать обычные текстовые сообщения, пользовательские сообщения с медиа/подписью, стикеры, GIF, голосовые/видеосообщения и другие реальные пользовательские типы сообщений; пересылка от реального пользователя считается одним сообщением.
- **УТВЕРЖДЕНО:** исключать сообщения ботов, команды с /, системные события, уведомления вступления/выхода, изменения группы, закрепления, сообщения интеграций и пустые технические события.
- **УТВЕРЖДЕНО:** один Telegram message update — максимум одно засчитываемое сообщение; повторная обработка update/message не создаёт повторный прогресс; удаление после отправки не вызывает повторного начисления.
- **УТВЕРЖДЕНО:** учитывать только события, фактически доставленные Telegram Bot API; историю до подключения бота не импортировать.
- **ТРЕБУЕТ РЕШЕНИЯ:** точная формула перевода сообщений в XP/прогресс и правила округления для базового начисления. Не выводить формулу самостоятельно.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** Telegram webhook классифицирует допустимые реальные message updates, резервирует update_id и пару chat_id/message_id, атомарно увеличивает счётчик только ниже лимита. Повторные webhook/message ID не создают повторный прогресс.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** содержимое сообщений, подписи, file IDs и media metadata не сохраняются. Сохраняются только идентификаторы для дедупликации, владелец, scope, usage date и факт подсчёта.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** Free usage state хранится отдельно на аккаунт; Plus usage state — отдельно на Telegram-группу. Общий Plus pool активируется, если хотя бы у одного аккаунта, для которого эта группа является основной, есть действующая серверная Plus-запись; все сообщения основной группы расходуют один pool.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** account IANA timezone хранится в account_profiles; timezone группы — в telegram_group_settings. Mini App определяет timezone устройства при первой настройке, пользователь может изменить её. Group timezone изменяет только Telegram-администратор, подтверждённый Bot API getChatMember.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** при изменении timezone текущий использованный лимит сохраняется; reset instant переносится на следующую локальную полночь нового timezone. DST учитывается через расчёт реальной даты/границы, не фиксированное UTC-смещение.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** если Plus-группа не настроила timezone, webhook временно отвечает 503 и не фиксирует update ID, чтобы Telegram мог повторить доставку после настройки.

## 3. Персонажи и эволюция

### Персонажи
| Персонаж | Характер |
|---|---|
| Котёнок | Любопытный |
| Собачка | Преданная |
| Зайчик | Застенчивый |
| Дракончик | Смелый |
| Слайм | Игривый |
| Панда | Спокойная |
| Призрак | Озорной |
| Черепашка | Мудрая |

### Стадии и стоимость
- **УТВЕРЖДЕНО:** стадии каждого персонажа: Яйцо → Малыш → Ребёнок → Подросток → Взрослый.
- **УТВЕРЖДЕНО:** цены переходов: Яйцо → Малыш — 100 Coins; Малыш → Ребёнок — 250 Coins; Ребёнок → Подросток — 500 Coins; Подросток → Взрослый — 1 000 Coins. Полная стоимость — 1 850 Coins.
- **УТВЕРЖДЕНО:** одновременно активен только один персонаж; остальные находятся в коллекции.
- **УТВЕРЖДЕНО:** при первом запуске каждый Telegram-аккаунт бесплатно выбирает одного из восьми стартовых персонажей; он выдаётся на стадии Яйцо и сразу становится активным. Выбор сохраняется на сервере за Telegram-аккаунтом и не сбрасывается при обновлении или повторном запуске.
- **УТВЕРЖДЕНО:** первый выбор не списывает Coins; повторный запрос не создаёт дубликат и не заменяет выбор. Остальные семь персонажей можно будет получать позднее; способы получения и стоимость пока не определены.
- **УТВЕРЖДЕНО:** каждый персонаж имеет собственную внешность/силуэт, описание характера, анимации, эмоции, особенности взаимодействия и индивидуальную визуальную линию эволюции; пять общих названий стадий и утверждённые цены эволюции не меняются.
- **УТВЕРЖДЕНО:** после взрослой стадии сообщения продолжают накапливаться; нового персонажа можно выбрать позже; накопленные сообщения переносятся новому персонажу.
- **УТВЕРЖДЕНО:** без активного персонажа доступны Друзья, Market, Дневник; посещение комнат друзей недоступно. Предусмотрено суточное напоминание.
- **УТВЕРЖДЕНО:** множитель прогресса сообщений растёт с каждым новым персонажем: ×1,1; ×1,2; ×1,3 и далее шагом 0,1 до ×2,0; активируется после вылупления; действует только на эволюцию, не на XP/достижения/задания; округление до ближайшего целого; Plus не влияет.
- **ТРЕБУЕТ РЕШЕНИЯ:** что именно считается «новым персонажем» для шага множителя при повторном выборе уже имеющегося персонажа, и как обрабатывать выбор персонажа после достижения максимума ×2,0.


### XP thresholds — separate implementation task
- **УТВЕРЖДЁННЫЕ ЦЕЛЕВЫЕ ПОРОГИ:** Egg — starting stage; Baby — 10,000 accumulated XP; Child — 25,000; Teen — 50,000; Adult — 80,000.
- **ТРЕБУЕТ ОТДЕЛЬНОЙ РЕАЛИЗАЦИИ:** current character evolution API still uses the approved Coins-cost evolution transaction and does not implement these accumulated-XP thresholds. Do not mix the XP-threshold progression into the Telegram Stars payment change; preserve both systems until their relationship is explicitly specified.

## 4. Coins, Market и Plus

- **УТВЕРЖДЕНО:** Coins принадлежат аккаунту, не передаются и не выдаются за матчи; тратятся только на эволюцию и Market.
- **УТВЕРЖДЕНО:** предметы нельзя напрямую передавать; подарить предмет можно только через покупку на Market.
- **УТВЕРЖДЕНО:** Plus увеличивает дневной лимит до 7 500; открывает игры с другими пользователями; даёт 250 Coins при ежемесячном продлении и выбор одного редкого предмета из трёх новых.
- **УТВЕРЖДЕНО:** если все редкие предметы уже собраны, вместо выбора предмета начисляется 250 Coins.
- **УТВЕРЖДЕНО:** для игры с другими пользователями Plus должен быть у обоих участников.
- **УТВЕРЖДЕНО:** рейтинговые игры требуют Plus, уровень аккаунта 15 и персонажа стадии Ребёнок или выше.
- **УТВЕРЖДЕНО:** HESUMI Plus стоит 200 Telegram Stars за 30 дней. Каждая покупка — отдельное ручное действие пользователя; автоматическое списание/продление отключено.

## 5. Игры и рейтинг

- **УТВЕРЖДЕНО:** типы мини-игр: реакция, скорость, внимание, викторины, головоломки и интеллектуальные; режимы реального времени и по очереди.
- **УТВЕРЖДЕНО:** отдельные короткие мобильные аркадные испытания: реакция, прыжки, препятствия, платформы, сбор предметов, ловкость/скорость и рекорды.
- **УТВЕРЖДЕНО:** отдельный сказочный PvE-режим с комнатами/подземельями, сокровищами, оригинальными противниками, временными усилениями, боссами, выходом и наградами. Атмосфера дружелюбная, без жестокости и реалистичного насилия.
- **УТВЕРЖДЕНО:** предусмотреть кооперативные испытания с настоящей синхронизацией игроков и серверной проверкой результатов; не подменять реальных участников фиктивными.
- **УТВЕРЖДЕНО:** награды могут включать XP, одежду/аксессуары, интерьер, коллекционные предметы, достижения, рекорды и задания, но размеры наград, цены, вероятности и баланс требуют отдельного согласования.
- **УТВЕРЖДЕНО:** Premium не даёт pay-to-win преимуществ в соревновательных режимах.
- **ТРЕБУЕТ РЕШЕНИЯ:** точные правила отдельных мини-игр, длительность, размеры XP/Coins, каталог наград, вероятности выпадения и ограничения фарма.
- **УТВЕРЖДЕНО:** комнаты до 8 участников; приглашения действуют 5 минут; случайный подбор запускается вручную кнопкой «Играть».
- **УТВЕРЖДЕНО:** обычные матчи с друзьями и матчи против ботов не меняют ELO и рейтинговую статистику.
- **УТВЕРЖДЕНО:** рейтинговые матчи против случайных пользователей меняют ELO; каждый режим имеет отдельный ELO; стартовое значение 500, минимум 0.
- **УТВЕРЖДЕНО:** командный матч с друзьями против случайных пользователей также меняет ELO.
- **УТВЕРЖДЕНО:** рейтинговую комнату создатель создаёт только для своей команды; соперников подбирает система. Команда — 2–8 участников; подбор учитывает суммарный и индивидуальный ELO. При долгом поиске допускается расширить разницу ELO, играть против ботов или продолжить поиск. После подбора состав фиксируется; каждый участник должен нажать «Готов» за 1 минуту.
- **УТВЕРЖДЕНО:** при отключении во время матча бот заменяет игрока сразу; вернуться можно в течение 3 минут; после второго отключения/выхода возврат запрещён; вернувшийся получает 75% XP. ELO рассчитывается индивидуально. Игрок, не вернувшийся, не получает личную запись матча.
- **УТВЕРЖДЕНО:** лидерборды — общий и по каждому режиму; обновление раз в час; Топ-50, друзья и собственный рейтинг вне Топ-50; игрок может скрыть ELO от других.
- **УТВЕРЖДЕНО:** история профиля хранит 25 последних рейтинговых матчей против случайных пользователей; фильтры по режиму и результату; график ELO имеет общий и режимный виды, период и точки после матчей, максимум и минимум.
- **ТРЕБУЕТ РЕШЕНИЯ:** точная формула ELO; коэффициенты при добровольном выходе без возвращения и поражении команды.
- **ТРЕБУЕТ РЕШЕНИЯ:** исключение участника после старта обычного матча с друзьями.
- **ТРЕБУЕТ РЕШЕНИЯ:** полный перечень игровых режимов, их точные правила и длительность.

## 6. Комнаты, безопасность и интерфейс

- **УТВЕРЖДЕНО:** до старта комнаты тайм-аут 5 минут без активности; предупреждения за минуту и за 30 секунд.
- **УТВЕРЖДЕНО:** до 5 шаблонов комнат на аккаунт.
- **УТВЕРЖДЕНО:** пароль — максимум 16 символов, латинские буквы и цифры; после 3 неверных попыток ввод пароля блокируется на 5 минут.
- **УТВЕРЖДЕНО:** варианты доступа можно комбинировать: «Только друзья», публичная комната, пароль.
- **УТВЕРЖДЕНО:** игрок может находиться только в одной ожидающей комнате.
- **УТВЕРЖДЕНО:** блокировки исключают случайный подбор и взаимные приглашения.
- **УТВЕРЖДЕНО:** жалобы после рейтинговых матчей рассматривает администрация вручную; автоматических санкций нет.
- **УТВЕРЖДЕНО:** разделы: Главная, Персонажи, Друзья, Игры, Профиль, Дневник, Market, Безопасность, HESUMI Plus.
- **УТВЕРЖДЕНО:** визуальный стиль — 2D + Tamagotchi + Pixel Art + Old-School RPG; уютная палитра: нежно-голубой, персиково-розовый, зелёная матча, молочный шоколад.
- **УТВЕРЖДЕНО:** HEX-палитра: голубой #A8DDF0; розовый #F3B8CE; персиковый #FFC6A5; молочный шоколад #765747; зелёная матча #A8BE8A; молочный фон #FFF8F0; светлый голубой #E5F5FA; светлый розовый #FCEAF1.
- **УТВЕРЖДЕНО:** референсы художественного направления — TBH: Taskbar Hero, Aleef: Desktop Pet Collector и Soul Knight только как источники общих принципов. Запрещено копировать их графику, персонажей, спрайты, интерфейсы, названия, карты, музыку и иные защищённые элементы.
- **УТВЕРЖДЕНО:** целевой визуальный язык — выразительная 2D Pixel Art RPG, уютная коллекционная атмосфера питомцев, выразительные пиксельные герои, детализированные, но читаемые локации и оригинальные приключения.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** текущие SVG-спрайты — первый функциональный проход; последующий арт-пайплайн включает пиксельные sprite sheets, эмоции, locomotion, взаимодействия, экипировочные слои и мобильную оптимизацию.
- **ТРЕБУЕТ РЕШЕНИЯ:** уровни аккаунта и способы получения XP вне матчей; достижения и задания; каталог предметов и их эффекты; карты/арены; требования к игровому чату и уведомлениям.

## 7. Архитектурные ограничения

- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** текущий репозиторий содержит React + TypeScript + Vite, Phaser 3, Telegram Mini App SDK, Cloudflare Workers/D1, миграции и Vitest. Это техническая отправная точка, а не подтверждение корректности существующей игровой модели.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** сохранять существующую инфраструктуру там, где она совместима; не сохранять и не переносить игровые механики совместного питомца, совместных Coins и парных заданий, если они противоречат этому документу.
- **УТВЕРЖДЕНО:** никаких секретов, токенов или приватных ключей в Git.
- **УТВЕРЖДЕНО:** не подключать и не разворачивать платные ресурсы без отдельного согласия. Бесплатные тарифы имеют квоты; не обещать бесплатный безлимит.


## 8. Implementation status (technical, not additional game rules)

- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** the account-owned foundation is introduced additively in D1 migrations `0011`–`0013`; legacy pair-owned tables and rows remain untouched.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** authenticated `GET /api/account` returns the account profile, groups observed by the bot, owned characters, and wallet state.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** `PUT /api/account/primary-group` lets an authenticated account select any group already observed for that account; the selection can be changed without a cooldown.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** `POST /api/characters/choose-starter` grants one free Egg-stage character to an authenticated account exactly once; a repeated request for the same choice returns the existing record and a different choice is rejected.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** additive migration `0014_character_acquisition_history.sql` stores account-owned acquisition provenance with unique idempotency keys and a one-starter-per-account constraint; future source types can be added without implementing them now.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** `GET /api/account` returns acquisition history; the Mini App displays all eight free starter options only when the server reports an empty collection and no starter-acquisition record.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** `CharacterSprite` renders eight individual crisp-edge vector silhouettes with stage-aware visuals for Яйцо, Малыш, Ребёнок, Подросток and Взрослый; each character has its own idle-motion animation in the Mini App.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** each character has an individual greeting interaction in the Mini App. Greetings are cosmetic only and do not award XP, Coins or message progress.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** `PUT /api/characters/active` switches the active character only among characters already owned by the account.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** `POST /api/telegram/webhook` validates Telegram's webhook secret header, registers group/supergroup membership, classifies eligible user messages and applies the approved Free/Plus counters. Message content and media identifiers are not persisted.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** a pure evolution decision function and authenticated `POST /api/characters/evolve` implement the approved stage progression and Coins prices with an idempotent account-owned ledger/wallet/stage transaction.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** daily usage is enforced in distinct account and group state tables: Free 5,000/account/local day; Plus 7,500/shared primary group/group-local day. IANA timezone identifiers and DST-aware next-midnight calculations are used.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** account-owned block storage and APIs are implemented; future random matchmaking and mutual invitations must exclude a pair if either account has blocked the other.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** allowlisted admin endpoints and Mini App dashboard expose account metrics, recent account state, and audited ban/unban controls.
- **УТВЕРЖДЕНО:** eligible message types and exclusions are defined in this document and `docs/architecture/telegram-message-counting.md`. Message counting is implemented in the branch; the message-to-XP formula remains unresolved, so counts accumulate as pending progress without XP/Coins awards.
- **ТРЕБУЕТ РУЧНОГО ДЕЙСТВИЯ:** Cloudflare D1/Worker setup and deployment, secret configuration, BotFather privacy setting, adding the bot to groups, and Telegram webhook registration have not been performed. See `docs/operations/telegram-webhook.md`.


## 9. Визуальная концепция и референсы

- **УТВЕРЖДЕНО:** HESUMI должна ощущаться как самостоятельная маленькая 2D Pixel Art RPG, а не только Telegram-бот с питомцами.
- **УТВЕРЖДЕНО:** использовать TBH: Taskbar Hero для вдохновения в выразительности пиксельных героев и компактной RPG-петле; Aleef: Desktop Pet Collector — для эмоциональной ценности коллекции, поведения питомцев и их взаимодействия с окружением; Soul Knight — для структуры коротких приключений, комнат, врагов, предметов и кооператива.
- **УТВЕРЖДЕНО:** использовать только общие принципы; создавать полностью оригинальные спрайты, UI, локации, музыку, названия, противников, предметы и сценарии.
- **УТВЕРЖДЕНО:** сохранять восемь утверждённых персонажей и их характеры; у каждого уникальный силуэт, цветовая гамма, эмоции, перемещение, взаимодействия, визуально отличающиеся пять стадий и поддержка одежды/аксессуаров.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** вертикальный мобильный интерфейс; nearest-neighbor rendering, целочисленный масштаб, оптимизированные атласы, reduced-motion и сенсорное управление.

## 10. Новые семейства мини-игр

- **УТВЕРЖДЕНО:** короткие аркады для сессий на мобильном экране, с простым сенсорным управлением и быстрым рестартом.
- **УТВЕРЖДЕНО:** сказочные приключения с исследованием, комнатами, головоломками, мягкими сражениями, сокровищами, временными усилениями, боссами и выходом.
- **УТВЕРЖДЕНО:** кооперативные испытания должны синхронизировать реальных игроков и принимать результаты только после серверной проверки.
- **УТВЕРЖДЕНО:** не выдавать ботов за людей; явно маркировать ботов-соперников.
- **УТВЕРЖДЕНО:** исключить бесконечный фарм, дублирование наград и накрутку; каждая выдача должна иметь серверный idempotency key.
- **ТРЕБУЕТ РЕШЕНИЯ:** конкретные награды и баланс не устанавливать до согласования.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** React отвечает за Mini App UI, Phaser 3 — за игровые сцены, Worker/D1 — за проверку матчей и награды; для realtime-кооператива рассмотреть Cloudflare Durable Objects только после проверки бесплатных квот.

## 11. Подсчёт сообщений и Telegram-ограничения

- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** webhook counts only eligible `message` updates from real human senders in each account's selected primary group; it does not persist text, captions, file IDs or media.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** unique `update_id` and `(chat_id, message_id)` keys plus an atomic D1 batch prevent duplicate increments. The batch rechecks the active usage scope before reserving an update; if entitlement/primary-group state changes concurrently, the webhook returns 503 so Telegram can retry rather than consuming the update ID.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** текущая базовая формула перевода сообщений в XP/эволюционный прогресс не утверждена; можно хранить pending message progress, но нельзя самостоятельно назначать XP/Coins.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** for ordinary group messages, disable Privacy Mode or grant the bot administrator rights; re-add the bot after changing Privacy Mode. Telegram Bot API does not provide pre-installation group history.


## 12. Telegram webhook counting implementation status

- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** additive migration 0015 adds account/group timezone configuration, account/group usage state, message deduplication and a server-owned Plus subscription table; additive migration 0016 adds Telegram Stars orders, pre-checkout approvals and a payment ledger; additive migration 0017 enforces one approved pre-checkout per invoice. Existing migrations 0001–0016 and all legacy tables remain unchanged.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** webhook registration and message counting run on the Worker; the final dedupe + counter + account progress update is one D1 batch. It does not award XP or Coins and does not change the message-to-XP formula.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** user timezone can be set through Mini App/API. The first Mini App visit saves the device IANA timezone only when the account has never explicitly configured one. UTC is the server default.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** group timezone setting calls Telegram Bot API getChatMember and accepts only creator/administrator status. Bot must be administrator to reliably verify group members.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** Plus entitlement is read from account_plus_subscriptions and checked for provider, status, start and expiry. Telegram Stars orders and payment history are persisted separately; charge IDs, update IDs, order IDs, payloads and idempotency keys are unique. Successful payments atomically add one 30-day entitlement and the approved 250-Coins purchase reward. Refunds revoke the entitlement associated with the refunded charge.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** one-time Telegram Stars invoice creation, pre-checkout validation, successful payment processing, idempotent extension, payment history and Stars refund path are implemented in the branch. Real Telegram test-environment and production-bot verification remain a launch gate.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** webhook must be registered manually with HTTPS URL, TELEGRAM_WEBHOOK_SECRET and allowed_updates including message. Privacy Mode must be disabled or bot must be admin; historical messages are not available.
- **ТЕХНИЧЕСКАЯ РЕАЛИЗАЦИЯ:** message dedup records are retained for 30 days and processed update IDs for 2 days by the Worker cron; no message body is retained.
