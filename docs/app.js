(() => {
  const { questions: Q, manager, channel, video } = window.DATA;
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
  if (user) {
    a.name ??= [user.first_name, user.last_name].filter(Boolean).join(' ');
    if (user.username) a.contact ??= '@' + user.username;
  }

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
  const message = () => 'Привет! Заполнила анкету предзаписи 🤍\n\n' + Q.map((q) => `${q.short}: ${answer(q)}`).join('\n');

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
    if (editing || step > Q.length) { editing = false; go(Q.length); } else go(step - 1);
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
      <div class="foot"><p>Откроется чат с Александрой, там уже будет готовое сообщение с ответами. Нажми в нём «Отправить».</p>
      <button class="btn gold" id="send">Открыть чат и отправить</button></div>`;
    $$('[data-edit]', form).forEach((b) => b.onclick = () => { editing = true; go(+b.dataset.edit); });
    $('#send').onclick = () => { send(); go(Q.length + 1); };
  }

  const send = () => openLink(`https://t.me/${manager}?text=${encodeURIComponent(message())}`);

  function done() {
    form.innerHTML = `${top(Q.length)}<div class="step"><p class="script">Почти готово</p><h2>Отправь сообщение в чате</h2>
      <p class="hint">Анкета дойдёт, когда ты нажмёшь «Отправить» в чате с Александрой. После этого менеджер напишет тебе, расскажет про форматы и стоимость и запишет на бесплатную консультацию.</p>
      <button class="btn line" id="again">Открыть чат ещё раз</button>
      <p class="hint" style="margin:26px 0 12px">Чат открылся пустым? Скопируй ответы и вставь их в сообщение.</p>
      <button class="btn line" id="copy">Скопировать ответы</button></div>
      <div class="foot"><p>А пока загляни в мой канал</p><button class="btn gold" id="chan">Зайти в канал</button></div>`;
    $('#again').onclick = send;
    $('#chan').onclick = () => openLink(channel);
    $('#copy').onclick = async () => {
      try { await navigator.clipboard.writeText(message()); toast('Ответы скопированы'); }
      catch { fallbackCopy(message()); }
    };
  }

  function fallbackCopy(text) {
    const t = document.createElement('textarea');
    t.value = text; t.style.cssText = 'position:fixed;opacity:0';
    document.body.append(t); t.select();
    const ok = document.execCommand('copy');
    t.remove();
    toast(ok ? 'Ответы скопированы' : 'Не получилось скопировать. Нажми «Открыть чат ещё раз»');
  }
  function toast(text) {
    const t = $('#toast');
    t.textContent = text; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2500);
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
})();
