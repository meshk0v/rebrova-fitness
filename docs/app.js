(() => {
  const { questions: Q, api, bot, channel, video } = window.DATA;
  const tg = window.Telegram?.WebApp;
  const inTg = !!tg?.initData;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const tick = () => { try { tg?.HapticFeedback?.selectionChanged(); } catch {} };
  const home = $('#home'), form = $('#form');
  const OTHER = 'Другое';
  const CHECK = '<i><svg viewBox="0 0 24 24"><path d="M5 12.5 10 17l9-10"/></svg></i>';

  try {
    tg?.ready(); tg?.expand();
    tg?.setHeaderColor?.('#0c0909'); tg?.setBackgroundColor?.('#0c0909'); tg?.setBottomBarColor?.('#0c0909');
  } catch {}

  const openLink = (url) => {
    if (inTg && url.startsWith('https://t.me/')) tg.openTelegramLink(url);
    else if (inTg) tg.openLink(url);
    else window.open(url, '_blank', 'noopener');
  };

  /* ---------- Ответы: хранятся на телефоне, чтобы не пропали при закрытии ---------- */
  const KEY = 'rebrova-form';
  let a = {};
  try { a = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch {} };
  const user = tg?.initDataUnsafe?.user;
  const prefill = () => {
    if (!user) return;
    a.name ??= [user.first_name, user.last_name].filter(Boolean).join(' ');
    if (user.username) a.contact ??= '@' + user.username;
  };
  prefill();

  const other = (q) => (a[q.id + 'Other'] || '').trim();
  const filled = (q) => {
    const v = a[q.id];
    if (q.type === 'text') return (v || '').trim().length > 1;
    if (q.type === 'many') return !!v?.length && (!v.includes(OTHER) || !!other(q));
    return !!v;
  };
  const answer = (q) => {
    const v = a[q.id];
    if (q.type === 'many') return v.map((o) => (o === OTHER ? other(q) : o)).join('; ');
    if (q.type === 'scale') return v + ' из 10';
    return v.trim();
  };
  /* ---------- Экраны ---------- */
  // step: -1 главная, 0..Q.length-1 вопросы, Q.length проверка, Q.length+1 финал
  let step = -1, editing = false, timer;

  function go(n) {
    clearTimeout(timer);
    step = n;
    home.hidden = n >= 0;
    form.hidden = n < 0;
    try { tg?.BackButton?.[n >= 0 ? 'show' : 'hide'](); } catch {}
    if (n >= 0) {
      $('#video iframe')?.remove();
      $('#play').hidden = false;
      n < Q.length ? question(Q[n]) : n === Q.length ? review() : done();
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  const back = () => {
    if (step > Q.length) go(-1);
    else if (editing) { editing = false; go(Q.length); } else go(step - 1);
  };
  const next = () => {
    if (!filled(Q[step])) return;
    if (editing) { editing = false; go(Q.length); } else go(step + 1);
  };
  const start = () => {
    editing = false;
    const first = Q.findIndex((q) => !filled(q));
    // Имя и ник подставлены из Telegram, но их нужно показать для проверки
    go(first < 0 ? Q.length : first <= 2 ? 0 : first);
  };

  const top = (n) => `<div class="top">
    <button data-back aria-label="Назад"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>
    <div class="bar"><b style="width:${(n / Q.length) * 100}%"></b></div>
    <span class="count">${Math.min(n, Q.length)} из ${Q.length}</span></div>`;

  function question(q) {
    const on = (o) => (q.type === 'many' ? (a[q.id] || []).includes(o) : a[q.id] === o);
    const opt = (o) => `<button class="opt" role="${q.type === 'many' ? 'checkbox' : 'radio'}" aria-checked="${on(o)}" data-v="${esc(o)}">${CHECK}<span>${esc(o)}</span></button>`;
    let body;
    if (q.type === 'text') {
      body = `<input class="field" id="field" maxlength="100" aria-label="${esc(q.title)}" placeholder="${esc(q.placeholder)}" autocomplete="${q.autocomplete}" enterkeyhint="next" value="${esc(a[q.id] || '')}">`;
    } else if (q.type === 'scale') {
      body = `<div class="scale" role="radiogroup">${Array.from({ length: 10 }, (_, i) => `<button role="radio" aria-checked="${a[q.id] === i + 1}" data-v="${i + 1}">${i + 1}</button>`).join('')}</div>
        <div class="ends"><span>1: не так важно</span><span>10: очень важно</span></div>`;
    } else {
      body = `<div class="opts ${q.type}">${q.options.map(opt).join('')}${q.type === 'many'
        ? opt(OTHER) + `<input class="field" id="other" maxlength="200" placeholder="Напиши свой вариант" aria-label="Свой вариант" value="${esc(a[q.id + 'Other'] || '')}" ${on(OTHER) ? '' : 'hidden'}>` : ''}</div>`;
    }
    form.innerHTML = `${top(step + 1)}<div class="step"><h2>${esc(q.title)}</h2><p class="hint">${esc(q.hint)}</p>${body}</div>
      <div class="foot"><button class="btn gold" id="next">${editing ? 'Сохранить' : 'Дальше'}</button></div>`;

    const refresh = () => { save(); $('#next').disabled = !filled(q); };
    refresh();
    $('#next').onclick = next;
    $$('input', form).forEach((inp) => {
      inp.oninput = () => { a[inp.id === 'other' ? q.id + 'Other' : q.id] = inp.value; refresh(); };
      inp.onkeydown = (e) => { if (e.key === 'Enter') next(); };
    });
    if (q.type === 'text' && !a[q.id]) $('#field').focus({ preventScroll: true });

    $$('[data-v]', form).forEach((b) => b.onclick = () => {
      const v = b.dataset.v;
      tick();
      if (q.type === 'many') {
        const set = new Set(a[q.id]);
        set.has(v) ? set.delete(v) : set.add(v);
        a[q.id] = [...q.options, OTHER].filter((o) => set.has(o));
        b.setAttribute('aria-checked', set.has(v));
        if (v === OTHER) { $('#other').hidden = !set.has(v); if (set.has(v)) { $('#other').focus({ preventScroll: true }); $('#other').scrollIntoView({ block: 'center' }); } }
      } else {
        a[q.id] = q.type === 'scale' ? +v : v;
        $$('[data-v]', form).forEach((x) => x.setAttribute('aria-checked', x === b));
        clearTimeout(timer);
        timer = setTimeout(next, 280);
      }
      refresh();
    });
  }

  function review() {
    form.innerHTML = `${top(Q.length)}<div class="step"><h2>Проверь ответы</h2><p class="hint">Если что-то не так, нажми на ответ и поправь</p>
      <div class="review">${Q.map((q, i) => `<button data-edit="${i}"><small>${esc(q.title)}<em>Изменить</em></small><span>${esc(answer(q))}</span></button>`).join('')}</div></div>
      <div class="foot">${inTg ? '' : '<p>Анкета отправляется из Telegram. Открой нашего бота и заполни её там.</p>'}
      <button class="btn gold" id="send">${inTg ? 'Отправить анкету' : 'Открыть бота'}</button></div>`;
    $$('[data-edit]', form).forEach((b) => b.onclick = () => { editing = true; go(+b.dataset.edit); });
    $('#send').onclick = inTg ? send : () => openLink(`https://t.me/${bot}`);
  }

  const ERRORS = {
    429: 'Ты уже отправляла анкету сегодня. Менеджер скоро напишет тебе',
    403: 'Закрой мини-апп, открой его снова из бота и отправь ещё раз. Ответы сохранились',
  };
  async function send() {
    const btn = $('#send');
    btn.disabled = true;
    btn.textContent = 'Отправляем…';
    let error = 'Не отправилось. Проверь интернет и нажми ещё раз';
    const stop = new AbortController();
    const limit = setTimeout(() => stop.abort(), 20000);
    try {
      const r = await fetch(api, {
        method: 'POST',
        signal: stop.signal,
        body: JSON.stringify({ initData: tg.initData, answers: Q.map((q) => [q.short, answer(q)]) }),
      });
      error = r.ok ? '' : ERRORS[r.status] || 'Не отправилось. Попробуй ещё раз через минуту';
    } catch {}
    clearTimeout(limit);
    if (error) {
      toast(error);
      btn.disabled = false;
      btn.textContent = 'Отправить анкету';
      return;
    }
    try { tg.HapticFeedback?.notificationOccurred('success'); } catch {}
    a = {}; save(); prefill();
    go(Q.length + 1);
  }

  function done() {
    form.innerHTML = `<div class="step final"><p class="script">Спасибо!</p><h2>Анкета отправлена</h2>
      <p class="hint">Менеджер напишет тебе, расскажет про форматы и стоимость и запишет на бесплатную консультацию с тренером.</p></div>
      <div class="foot"><p>А пока загляни в мой канал</p><button class="btn gold" id="chan">Зайти в канал</button>
      <button class="btn line" id="home-btn">Вернуться к уроку</button></div>`;
    $('#chan').onclick = () => openLink(channel);
    $('#home-btn').onclick = () => go(-1);
  }

  function toast(text) {
    const t = $('#toast');
    t.textContent = text; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 4000);
  }

  /* ---------- Главная ---------- */
  $$('[data-form]').forEach((b) => b.onclick = start);
  $('[data-lesson]').onclick = () => $('#lesson').scrollIntoView();
  $('[data-channel]').href = channel;
  $('#yt').href = `https://www.youtube.com/watch?v=${video}`;
  $('#play').onclick = () => {
    $('#play').hidden = true;
    const f = document.createElement('iframe');
    f.src = `https://www.youtube.com/embed/${video}?autoplay=1&playsinline=1&rel=0`;
    f.title = 'Урок «Рельеф строят, а не худеют»';
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    f.allowFullscreen = true;
    f.referrerPolicy = 'strict-origin-when-cross-origin';
    $('#video').append(f);
  };
  form.addEventListener('click', (e) => { if (e.target.closest('[data-back]')) back(); });
  tg?.BackButton?.onClick?.(back);
  home.addEventListener('click', (e) => {
    const link = e.target.closest('a[href]');
    if (link && inTg) { e.preventDefault(); openLink(link.href); }
  });

  // Кнопки бота открывают сразу нужный экран: ?s=form или ?s=lesson
  const screen = new URLSearchParams(location.search).get('s');
  if (screen === 'form') start();
  if (screen === 'lesson') $('#lesson').scrollIntoView({ behavior: 'instant' });
})();
