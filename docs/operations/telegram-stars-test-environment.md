# HESUMI — изолированный тестовый запуск Stars

Эта инструкция относится только к тестовой среде. Не используйте основной Telegram-бот, production Worker или production D1. Конфигурация тестового Worker находится в `apps/api/wrangler.test.toml`; production `apps/api/wrangler.toml` не меняется.

## 1. Подготовить компьютер

1. Установите Node.js 24 LTS и Git.
2. Откройте терминал и клонируйте именно рабочую ветку:

```sh
git clone --branch hesumi/master-document-alignment https://github.com/neiro-promt/hesumi.git
cd hesumi
npm install
```

3. Проверьте проект локально:

```sh
npm run check
python3 scripts/validate_d1.py
```

Ожидаемый результат: TypeScript, тесты, production build и D1 validator завершаются без ошибок.

## 2. Создать отдельную тестовую D1

1. Откройте аккаунт Cloudflare на https://dash.cloudflare.com/ и выберите бесплатный план. Не добавляйте банковскую карту, не включайте платные функции и не выбирайте платный Workers plan.
2. В терминале выполните:

```sh
npx wrangler login
npx wrangler d1 create hesumi-db-test --location weur --config apps/api/wrangler.test.toml --update-config
```

3. В браузере подтвердите вход в Cloudflare.
4. После создания команда покажет имя и UUID базы. Убедитесь, что имя — `hesumi-db-test`, а не production database.
5. Откройте `apps/api/wrangler.test.toml` и проверьте, что `database_id` заменён настоящим UUID тестовой базы. Не вставляйте UUID в `apps/api/wrangler.toml`.
6. Примените все миграции только к тестовой базе:

```sh
npx wrangler d1 migrations apply hesumi-db-test --remote --config apps/api/wrangler.test.toml
npx wrangler d1 migrations list hesumi-db-test --remote --config apps/api/wrangler.test.toml
```

Ожидаемый результат: миграции 0001–0017 отмечены как применённые. Если в выводе указана другая база, остановитесь.

## 3. Создать отдельного Telegram test-бота

Тестовый сервер Telegram изолирован от обычного Telegram. Нужны отдельная тестовая учётная запись и новый бот.

1. В Telegram Desktop откройте **Settings**.
2. Удерживая **Shift + Alt**, щёлкните правой кнопкой мыши по **Add Account**.
3. Выберите **Test Server** и войдите в тестовую учётную запись по инструкциям Telegram.
4. В тестовой среде откройте отдельный BotFather.
5. Отправьте `/newbot`, задайте имя и уникальный username.
6. Сохраните выданный bot token локально. Не присылайте его в чат и не добавляйте в Git.
7. Выполните `/setcommands`, выберите тестового бота и добавьте:

```text
paysupport - Вопросы по оплате HESUMI Plus
```

8. Выполните `/setmenubutton`, выберите тестового бота, задайте подпись **HESUMI** и URL тестовой Mini App из этапа 5.
9. Выполните `/setprivacy`, выберите бота и установите **Disable**. После этого удалите бота из тестовой группы и добавьте снова.
10. Для проверки группового timezone добавьте тестового бота в тестовую группу как администратора.

## 4. Подготовить тестовые Worker secrets

Сначала нужен отдельный test Worker. Его имя задано в конфигурации как `hesumi-api-test`. Не используйте для этих команд основной `wrangler.toml`.

Перед deployment подготовьте значения:

- `BOT_TOKEN` — token тестового бота из тестового BotFather.
- `SESSION_SECRET` — случайная строка не короче 32 байт. Создать можно командой `openssl rand -hex 32`.
- `TELEGRAM_WEBHOOK_SECRET` — отдельная случайная строка не короче 32 байт. Создать второй раз командой `openssl rand -hex 32`.
- `ADMIN_TELEGRAM_IDS` — ваш числовой Telegram ID в тестовой учётной записи; нужен для проверки административного возврата.
- `SUPPORT_CONTACT` — ваш настоящий контакт поддержки, например Telegram username. Не выдумывайте чужой username.
- `TELEGRAM_API_MODE=test` уже задан в `wrangler.test.toml`.
- `WEB_APP_ORIGINS` — точный origin Pages-тестовой Mini App, например `https://hesumi-test.pages.dev`. Его можно указать после создания Pages-проекта.

**Deployment test Worker и загрузка secrets меняют удалённую тестовую инфраструктуру. Не выполняйте следующий этап, пока отдельно не подтверждён тестовый deployment.** После подтверждения:

```sh
npx wrangler deploy --config apps/api/wrangler.test.toml
npx wrangler secret put BOT_TOKEN --config apps/api/wrangler.test.toml
npx wrangler secret put SESSION_SECRET --config apps/api/wrangler.test.toml
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET --config apps/api/wrangler.test.toml
npx wrangler secret put ADMIN_TELEGRAM_IDS --config apps/api/wrangler.test.toml
npx wrangler secret put SUPPORT_CONTACT --config apps/api/wrangler.test.toml
```

Каждая команда `secret put` предназначена только для `hesumi-api-test`. Wrangler может создать новую версию Worker после изменения секрета. Вводите значения только в локальный терминал; не отправляйте их в чат.

Сохраните URL тестового Worker из вывода deployment. Он должен заканчиваться на `.workers.dev`.

## 5. Создать тестовую Mini App на Cloudflare Pages

1. Создайте отдельный Pages project:

```sh
npx wrangler pages project create hesumi-test --production-branch test
```

2. Соберите фронтенд, передав URL тестового Worker:

```sh
VITE_API_BASE_URL=https://YOUR-TEST-WORKER.workers.dev npm run build
```

Замените `YOUR-TEST-WORKER` на точный URL из этапа 4.

3. После отдельного подтверждения Pages deployment загрузите сборку:

```sh
npx wrangler pages deploy dist --project-name hesumi-test --branch test
```

4. Сохраните адрес Pages, например `https://hesumi-test.pages.dev`.
5. Укажите точный origin в `WEB_APP_ORIGINS` тестового Worker. В файле `apps/api/wrangler.test.toml` замените `REPLACE_WITH_TEST_PAGES_ORIGIN` на адрес Pages без завершающего слэша, затем повторно разверните только test Worker.
6. Проверьте, что браузерная Mini App может вызвать `GET /api/health`, а preflight `OPTIONS` с Pages origin получает HTTP 204. Запрос с постороннего origin должен получать HTTP 403.

## 6. Зарегистрировать webhook тестового бота

После того как тестовый Worker доступен по HTTPS, откройте терминал. В текущей сессии задайте локальные переменные `BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` и `WORKER_URL` (не вставляйте значения в чат):

```sh
curl -sS -X POST "https://api.telegram.org/bot${BOT_TOKEN}/test/setWebhook" \
  --data-urlencode "url=${WORKER_URL}/api/telegram/webhook" \
  --data-urlencode "secret_token=${TELEGRAM_WEBHOOK_SECRET}" \
  --data-urlencode 'allowed_updates=["message","pre_checkout_query"]'
```

Telegram должен вернуть `"ok":true` и `"result":true`.

Проверьте регистрацию:

```sh
curl -sS "https://api.telegram.org/bot${BOT_TOKEN}/test/getWebhookInfo"
```

В ответе должен быть ваш URL Worker, а `last_error_message` отсутствовать или быть пустым.

## 7. Проверить реальные тестовые сценарии

1. Откройте тестовую Mini App из меню тестового бота.
2. Авторизуйтесь тестовым Telegram-аккаунтом.
3. Откройте HESUMI Plus и проверьте цену **200 ⭐** и срок **30 дней**.
4. Создайте invoice и завершите тестовую оплату в Telegram test environment.
5. Дождитесь webhook. В Mini App Plus должен стать активным только после серверной обработки `successful_payment`.
6. Обновите Mini App и проверьте, что статус остался активным и дата окончания сохранена.
7. Повторно откройте тот же invoice/payload: второй отдельный pre-checkout по уже одобренному заказу должен быть отклонён.
8. Создайте новый invoice и проверьте ручное продление: новый срок должен прибавить 30 дней к прежней дате окончания, а не заменить её.
9. Проверьте отмену invoice: Plus не должен активироваться.
10. Проверьте `/paysupport`: бот должен ответить настроенным контактом поддержки.
11. Проверку возврата выполняйте только на тестовом платеже и только после подтверждения, что в тестовом аккаунте включён административный доступ. После возврата payment ledger должен иметь статус `refunded`, а entitlement соответствующего charge — `revoked`. Другой, более поздний платёж не должен быть отозван.
12. Для каждого теста сверяйте Mini App с `GET /api/account` и тестовой D1. Не создавайте вручную записи успешной оплаты и не меняйте статус Plus напрямую.

## 8. Что прислать для продолжения

Можно прислать:

- UUID тестовой D1 (это не пароль и не секрет).
- URL тестового Worker и URL Pages.
- скриншот результата `getWebhookInfo` без токена и secret.
- результат миграций (названия и статусы).
- тексты ошибок CI, Wrangler или Telegram.

**Никогда не присылайте** bot token, SESSION_SECRET, TELEGRAM_WEBHOOK_SECRET, session bearer token, API keys или содержимое переменных secrets. Если ошибка содержит секрет, удалите его из текста/скриншота перед отправкой.

## Запреты

- Не выполняйте команды с `apps/api/wrangler.toml` для production.
- Не запускайте production migrations, production deployment или регистрацию webhook основного бота.
- Не включайте платный тариф, Workers Paid, платные API или автоматические списания.
- Не используйте реальные Stars/деньги для проверки. Для этого этапа предназначен только Telegram dedicated test environment.
