# Фитнес с Александрой Ребровой: Telegram-бот и мини-апп

- `docs/`: мини-апп (урок, анкета предзаписи, канал), публикуется на GitHub Pages, сборка не нужна
- `bot/`: бот `@rebrovasashabot`, отвечает на `/start` и принимает анкеты из мини-аппа

Вопросы анкеты и ссылки: `docs/data.js`. Тексты главной: `docs/index.html`. Тексты бота: `bot/bot.py`.
После правки `data.js`, `app.js` или `style.css` увеличьте `?v=` в `docs/index.html`, чтобы Telegram не показывал старую версию.

## Бот

Настройки в `bot/.env` (образец `bot/.env.example`). Тесты без сети: `python test_bot.py`.
На сервере: папка `/opt/rebrova-bot`, служба `rebrova-bot`, файлы службы и nginx в `bot/deploy/`.
