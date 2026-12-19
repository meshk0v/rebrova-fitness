"""Проверка на выдуманных данных, без сети: python test_bot.py"""
import asyncio
import hashlib
import hmac
import json
import time
from urllib.parse import urlencode

import bot as B
from aiogram import Bot, Dispatcher
from aiogram.client.default import DefaultBotProperties
from aiogram.client.session.base import BaseSession
from aiogram.exceptions import TelegramNetworkError
from aiogram.types import Chat, Message, Update, User
from aiohttp.test_utils import TestClient, TestServer

TOKEN = "1:fake"
calls, broken = [], False


class Fake(BaseSession):
    async def make_request(self, bot, method, timeout=None):
        if broken:
            raise TelegramNetworkError(method=method, message="нет сети")
        calls.append(method)
        return Message(message_id=1, date=0, chat=Chat(id=1, type="private"))

    async def stream_content(self, *a, **k):
        yield b""

    async def close(self):
        pass


def init_data(uid, age=0, token=TOKEN):
    d = {"auth_date": str(int(time.time()) - age),
         "user": json.dumps({"id": uid, "first_name": "Анна <b>", "username": "anna_test"})}
    key = hmac.new(b"WebAppData", token.encode(), hashlib.sha256).digest()
    check = "\n".join(f"{k}={v}" for k, v in sorted(d.items()))
    return urlencode(d | {"hash": hmac.new(key, check.encode(), hashlib.sha256).hexdigest()})


async def main():
    global broken
    bot = Bot(TOKEN, session=Fake(), default=DefaultBotProperties(parse_mode="HTML"))
    db = B.open_db(":memory:")
    B.ADMINS = [100]
    dp = Dispatcher()
    dp.include_router(B.router)

    async def say(uid, text):
        calls.clear()
        u = User(id=uid, is_bot=False, first_name="Анна <b>")
        await dp.feed_update(bot, Update(update_id=1, message=Message(
            message_id=1, date=int(time.time()), chat=Chat(id=uid, type="private"), from_user=u, text=text)))
        return [type(c).__name__ for c in calls]

    assert await say(5, "/start") == ["SendRichMessage"]
    assert "Анна &lt;b&gt;" in calls[0].rich_message.html and calls[0].rich_message.media[0].id == "hero"
    kb = calls[0].reply_markup.inline_keyboard
    assert len(kb) == 1 and len(kb[0]) == 1 and kb[0][0].web_app.url == B.APP_URL
    assert await say(100, "/start") == ["SendRichMessage", "SendMessage"]
    assert await say(5, "привет") == ["SendMessage"]

    good = [["Имя и фамилия", "Анна <Тестова>"], ["Что мешает", "Сон & еда"]]
    async with TestClient(TestServer(B.build_web(bot, db))) as c:
        async def post(init, answers=good):
            calls.clear()
            r = await c.post("/lead", data=json.dumps({"initData": init, "answers": answers}))
            await asyncio.sleep(0.05)
            return r.status

        assert await post(init_data(5)) == 200
        assert [x.chat_id for x in calls] == [100, 5]
        assert "Анна &lt;Тестова&gt;" in calls[0].rich_message.html and "Сон &amp; еда" in calls[0].rich_message.html
        assert calls[0].reply_markup.inline_keyboard[0][0].url == "https://t.me/anna_test"

        assert await post(init_data(5, token="2:other")) == 403
        assert await post("") == 403
        assert await post(None) == 403
        assert await post(init_data(5, age=90000)) == 403
        assert await post(init_data(5), [["x"]]) == 400
        assert await post(init_data(5), []) == 400
        assert (await c.post("/lead", data="мусор")).status == 403
        assert (await c.post("/lead", data="[]")).status == 403

        broken = True
        assert await post(init_data(6)) == 200       # анкета сохранена, хотя Telegram недоступен
        broken = False
        calls.clear()
        await asyncio.gather(B.deliver(bot, db), B.deliver(bot, db))
        assert [x.chat_id for x in calls] == [100]   # дошла позже и ровно один раз

        assert [await post(init_data(7)) for _ in range(6)] == [200] * 5 + [429]
        long = [["в" * 200, "&" * 900]] * 8
        assert await post(init_data(8), long) == 200
        assert len(calls[0].rich_message.html) < 32768
    print("OK")

asyncio.run(main())
