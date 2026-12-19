"""Бот Александры Ребровой: /start с мини-аппом и приём анкет из него."""
import asyncio
import json
import logging
import os
import sqlite3
import time
from html import escape
from pathlib import Path

import pydantic

# aiogram 3.34 не импортируется на Python 3.11: pydantic.FailFast там не хешируется
if pydantic.FailFast.__hash__ is None:
    pydantic.FailFast.__hash__ = lambda self: hash(self.fail_fast)

from aiogram import Bot, Dispatcher, F, Router
from aiogram.client.default import DefaultBotProperties
from aiogram.exceptions import TelegramAPIError
from aiogram.filters import CommandStart
from aiogram.types import (BotCommand, FSInputFile, InlineKeyboardButton, InlineKeyboardMarkup,
                           InputMediaPhoto, InputRichMessage, InputRichMessageMedia, MenuButtonWebApp,
                           Message, WebAppInfo)
from aiogram.utils.web_app import safe_parse_webapp_init_data
from aiohttp import web
from dotenv import load_dotenv

HERE = Path(__file__).resolve().parent
load_dotenv(HERE / ".env")
# После обновления мини-аппа увеличьте v, иначе Telegram может показать старую версию
APP_URL = "https://meshk0v.github.io/rebrova-fitness/?v=3"
ORIGIN = "https://meshk0v.github.io"
PORT = 8097
ADMINS = [int(x) for x in (os.getenv("ADMIN_IDS") or "1152117807").split(",") if x.strip()]
MAX_PER_DAY = 5          # анкет от одного человека за сутки
INIT_DATA_TTL = 86400    # сколько живёт подпись Telegram, секунды

# Оформление: Rich Messages, https://core.telegram.org/bots/api#rich-html-style
WELCOME = """<img src="tg://photo?id=hero"/>
<h2>Привет, {name}! 🤍</h2>
<h4>🎬 Бесплатный урок</h4>
<p><b>«Рельеф строят, а не худеют»</b></p>
<ul><li>Почему рельефа нет, даже если ты худела</li>
<li>В каком порядке действовать</li>
<li>Моя система «Форма»: <b>Баланс, Набор, Скульптура</b></li></ul>
<hr/>
<h4>📝 Хочешь изменить своё тело?</h4>
<p>Заполни короткую анкету, это займёт пару минут. После неё менеджер:</p>
<ol><li>напишет тебе</li>
<li>расскажет про форматы и стоимость</li>
<li>запишет на <mark><b>бесплатную консультацию</b></mark> с тренером</li></ol>"""
THANKS = """<h3>Анкета получена 🤍</h3>
<p>Что будет дальше, менеджер:</p>
<ol><li>напишет тебе</li>
<li>расскажет про форматы и стоимость</li>
<li>запишет на <mark><b>бесплатную консультацию</b></mark> с тренером</li></ol>"""
ADMIN_NOTE = "👩‍💼 Вы администратор: новые анкеты будут приходить в этот чат."

log = logging.getLogger("bot")
router = Router()
router.message.filter(F.chat.type == "private")


def open_db(path):
    db = sqlite3.connect(path)
    db.execute("""CREATE TABLE IF NOT EXISTS leads(
        id INTEGER PRIMARY KEY, user_id INTEGER, username TEXT, full_name TEXT,
        answers TEXT, created INTEGER, sent INTEGER DEFAULT 0)""")
    db.commit()
    return db


def start_keyboard():
    return InlineKeyboardMarkup(inline_keyboard=[[
        InlineKeyboardButton(text="🤍 Открыть урок и анкету", web_app=WebAppInfo(url=APP_URL), style="success")]])


def welcome(name):
    photo = InputRichMessageMedia(id="hero", media=InputMediaPhoto(media=FSInputFile(HERE / "hero.jpg")))
    return InputRichMessage(html=WELCOME.format(name=escape(name)), media=[photo])


@router.message(CommandStart())
async def start(message: Message):
    await message.bot.send_rich_message(message.chat.id, welcome(message.from_user.first_name),
                                        reply_markup=start_keyboard())
    if message.from_user.id in ADMINS:
        await message.answer(ADMIN_NOTE)


@router.message()
async def anything_else(message: Message):
    await message.answer("Нажми кнопку ниже, чтобы посмотреть урок или заполнить анкету 👇",
                         reply_markup=start_keyboard())


# ---------- анкеты ----------

def lead_message(row):
    lead_id, user_id, username, full_name, answers = row
    who = f'<a href="tg://user?id={user_id}">{escape(full_name)}</a>' + (f" @{username}" if username else "")
    rows = "".join(f"<tr><td>{escape(q)}</td><td><b>{escape(a)}</b></td></tr>" for q, a in json.loads(answers))
    kb = None
    if username:
        kb = InlineKeyboardMarkup(inline_keyboard=[[
            InlineKeyboardButton(text="💬 Написать", url=f"https://t.me/{username}")]])
    return (f"<h3>🔔 Новая анкета №{lead_id}</h3><p>Из Telegram: {who}</p>"
            f"<table bordered striped>{rows}</table>"), kb


async def deliver(bot, db):
    """Отправляет администраторам все анкеты, которые ещё никому не дошли."""
    rows = db.execute("SELECT id,user_id,username,full_name,answers FROM leads WHERE sent=0 ORDER BY id").fetchall()
    for row in rows:
        # Помечаем до отправки, чтобы параллельный вызов не прислал анкету дважды
        if not db.execute("UPDATE leads SET sent=1 WHERE id=? AND sent=0", (row[0],)).rowcount:
            continue
        db.commit()
        text, kb = lead_message(row)
        ok = False
        for admin in ADMINS:
            try:
                await bot.send_rich_message(admin, InputRichMessage(html=text), reply_markup=kb)
                ok = True
            except Exception as e:
                log.error("анкета %s не дошла администратору %s: %s", row[0], admin, e)
        if not ok:
            db.execute("UPDATE leads SET sent=0 WHERE id=?", (row[0],))
            db.commit()


async def redeliver_loop(bot, db):
    while True:
        try:
            await deliver(bot, db)
        except Exception:
            log.exception("повторная отправка анкет")
        await asyncio.sleep(300)


def clean_answers(raw):
    """Список пар [вопрос, ответ] из мини-аппа или None, если данные не похожи на анкету."""
    if not isinstance(raw, list) or not 1 <= len(raw) <= 8:
        return None
    for pair in raw:
        if not (isinstance(pair, list) and len(pair) == 2 and all(isinstance(x, str) and x.strip() for x in pair)):
            return None
    # Ограничение длины: сообщение Telegram вмещает 4096 символов
    return [[q.strip()[:60], a.strip()[:400]] for q, a in raw]


def build_web(bot, db):
    def reply(status, **data):
        return web.json_response(data, status=status, headers={"Access-Control-Allow-Origin": ORIGIN})

    async def lead(request):
        try:
            data = json.loads(await request.text())
            user = safe_parse_webapp_init_data(bot.token, data["initData"])
            answers = clean_answers(data["answers"])
        except (ValueError, KeyError, TypeError, AttributeError):
            return reply(403, error="bad_request")
        now = int(time.time())
        if not user.user or now - user.auth_date.timestamp() > INIT_DATA_TTL:
            return reply(403, error="expired")
        if not answers:
            return reply(400, error="bad_answers")
        u = user.user
        count = db.execute("SELECT COUNT(*) FROM leads WHERE user_id=? AND created>?", (u.id, now - 86400)).fetchone()[0]
        if count >= MAX_PER_DAY:
            return reply(429, error="too_many")
        full_name = " ".join(filter(None, [u.first_name, u.last_name]))
        db.execute("INSERT INTO leads(user_id,username,full_name,answers,created) VALUES(?,?,?,?,?)",
                   (u.id, u.username, full_name, json.dumps(answers, ensure_ascii=False), now))
        db.commit()

        async def notify():
            await deliver(bot, db)
            try:
                await bot.send_rich_message(u.id, InputRichMessage(html=THANKS))
            except TelegramAPIError:
                pass  # человек не запускал бота, писать ему нельзя
        task = asyncio.create_task(notify())
        tasks.add(task)
        task.add_done_callback(tasks.discard)
        return reply(200, ok=True)

    async def health(_):
        return reply(200, ok=True)

    tasks = set()
    app = web.Application(client_max_size=32 * 1024)
    app.router.add_post("/lead", lead)
    app.router.add_get("/health", health)
    return app


async def main():
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    logging.getLogger("aiohttp.access").setLevel(logging.WARNING)
    token = os.getenv("BOT_TOKEN")
    if not token:
        raise SystemExit("Впишите BOT_TOKEN в файл .env")
    bot = Bot(token, default=DefaultBotProperties(parse_mode="HTML"))
    db = open_db(HERE / "bot.db")
    runner = web.AppRunner(build_web(bot, db))
    await runner.setup()
    await web.TCPSite(runner, "127.0.0.1", PORT).start()
    await bot.set_my_commands([BotCommand(command="start", description="Урок и анкета")])
    await bot.set_chat_menu_button(menu_button=MenuButtonWebApp(text="Анкета", web_app=WebAppInfo(url=APP_URL)))
    loop_task = asyncio.create_task(redeliver_loop(bot, db))
    dp = Dispatcher()
    dp.include_router(router)
    try:
        await dp.start_polling(bot)
    finally:
        loop_task.cancel()
        await runner.cleanup()


if __name__ == "__main__":
    asyncio.run(main())
