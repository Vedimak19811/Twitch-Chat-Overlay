(() => {
  const bridge = window.overlay || null;

  const panel = document.getElementById('panel');
  const messagesEl = document.getElementById('messages');
  const titleEl = document.getElementById('title');
  const dotEl = document.getElementById('dot');
  const settingsEl = document.getElementById('settings');
  const channelInput = document.getElementById('channel');
  const opacityInput = document.getElementById('opacity');
  const opacityVal = document.getElementById('opacityVal');
  const fontInput = document.getElementById('font');
  const fontVal = document.getElementById('fontVal');
  const fontFamilyInput = document.getElementById('fontFamily');
  const badWordsInput = document.getElementById('badWords');
  const rewardNamesInput = document.getElementById('rewardNames');
  const showTimeInput = document.getElementById('showTime');
  const hideBotsInput = document.getElementById('hideBots');
  const boldTextInput = document.getElementById('boldText');
  const ontopInput = document.getElementById('ontop');
  const clickThroughInput = document.getElementById('clickthrough');
  const ctBadge = document.getElementById('ctBadge');

  // Fonts that Windows has and that show Cyrillic well. Each stack has a
  // fallback, so the chat stays readable if a font is missing.
  const FONT_STACKS = {
    'Segoe UI': '"Segoe UI", Inter, system-ui, sans-serif',
    'Segoe UI Semibold': '"Segoe UI Semibold", "Segoe UI", system-ui, sans-serif',
    Bahnschrift: 'Bahnschrift, "Segoe UI", system-ui, sans-serif',
    Calibri: 'Calibri, "Segoe UI", sans-serif',
    Candara: 'Candara, "Segoe UI", sans-serif',
    Corbel: 'Corbel, "Segoe UI", sans-serif',
    'Franklin Gothic Medium': '"Franklin Gothic Medium", "Segoe UI", sans-serif',
    'Microsoft Sans Serif': '"Microsoft Sans Serif", "Segoe UI", sans-serif',
    Tahoma: 'Tahoma, Geneva, "Segoe UI", sans-serif',
    'Trebuchet MS': '"Trebuchet MS", Tahoma, sans-serif',
    Verdana: 'Verdana, Geneva, sans-serif',
    Arial: 'Arial, Helvetica, sans-serif',
    Cambria: 'Cambria, Georgia, serif',
    Constantia: 'Constantia, Georgia, serif',
    Georgia: 'Georgia, "Times New Roman", serif',
    'Palatino Linotype': '"Palatino Linotype", "Book Antiqua", Palatino, serif',
    Sylfaen: 'Sylfaen, Georgia, serif',
    'Times New Roman': '"Times New Roman", Times, serif',
    Consolas: 'Consolas, "Courier New", monospace',
    'Courier New': '"Courier New", Courier, monospace',
    'Lucida Console': '"Lucida Console", Monaco, monospace',
    'Lucida Sans Unicode': '"Lucida Sans Unicode", "Lucida Grande", sans-serif',
    'Comic Sans MS': '"Comic Sans MS", "Comic Sans", cursive',
    'Segoe Print': '"Segoe Print", "Comic Sans MS", cursive',
    'Segoe Script': '"Segoe Script", "Comic Sans MS", cursive',
  };

  // Groups for the font list in settings.
  const FONT_GROUPS = [
    {
      label: 'Без засечек',
      fonts: [
        'Segoe UI',
        'Segoe UI Semibold',
        'Bahnschrift',
        'Calibri',
        'Candara',
        'Corbel',
        'Franklin Gothic Medium',
        'Microsoft Sans Serif',
        'Tahoma',
        'Trebuchet MS',
        'Verdana',
        'Arial',
      ],
    },
    {
      label: 'С засечками',
      fonts: ['Cambria', 'Constantia', 'Georgia', 'Palatino Linotype', 'Sylfaen', 'Times New Roman'],
    },
    { label: 'Моноширинные', fonts: ['Consolas', 'Courier New', 'Lucida Console', 'Lucida Sans Unicode'] },
    { label: 'Рукописные и необычные', fonts: ['Comic Sans MS', 'Segoe Print', 'Segoe Script'] },
  ];

  function buildFontOptions() {
    fontFamilyInput.innerHTML = '';
    for (const group of FONT_GROUPS) {
      const optgroup = document.createElement('optgroup');
      optgroup.label = group.label;
      for (const font of group.fonts) {
        const option = document.createElement('option');
        option.value = font;
        option.textContent = font;
        option.style.fontFamily = FONT_STACKS[font] || font;
        optgroup.appendChild(option);
      }
      fontFamilyInput.appendChild(optgroup);
    }
  }

  const DEFAULT_BAD_WORDS = 'хуй, хуя, пизда, бля, блять, ебать, ебал, сука, нахуй';

  const state = {
    channel: '',
    bgOpacity: 0.55,
    fontSize: 14,
    fontFamily: 'Segoe UI',
    badWords: DEFAULT_BAD_WORDS,
    rewardNames: '',
    showTime: false,
    hideBots: false,
    boldText: false,
    alwaysOnTop: true,
    clickThrough: false,
  };

  // "слово, ещё" -> ['слово', 'ещё']
  function parseBadWords(raw) {
    return String(raw || '')
      .split(',')
      .map((w) => w.trim().toLowerCase())
      .filter(Boolean);
  }

  // "id=Название, id2=Название2" -> { id: 'Название' }
  function parseRewardNames(raw) {
    const map = {};
    for (const entry of String(raw || '').split(',')) {
      const eq = entry.indexOf('=');
      if (eq === -1) continue;
      const id = entry.slice(0, eq).trim();
      const title = entry.slice(eq + 1).trim();
      if (id && title) map[id] = title;
    }
    return map;
  }

  // Fewer lines in the window means less memory for the web page.
  const MAX_MESSAGES = 120;
  const EMOTE_CACHE_LIMIT = 4;
  // While the window is hidden the page does not draw new messages.
  const pendingMessages = [];

  let ws = null;
  let currentChannel = '';
  let channelEmotes = {};
  const emoteCache = new Map();
  let reconnectTimer = null;
  let reconnectAttempt = 0;
  let stopped = false;

  init();

  async function init() {
    buildFontOptions();
    bindUi();
    if (bridge) {
      try {
        Object.assign(state, await bridge.getSettings());
      } catch (err) {
        console.error('Cannot read settings', err);
      }
    }
    applyVisuals();
    channelInput.value = state.channel || '';
    fontFamilyInput.value = FONT_STACKS[state.fontFamily] ? state.fontFamily : 'Segoe UI';
    badWordsInput.value = state.badWords || '';
    rewardNamesInput.value = state.rewardNames || '';
    ontopInput.checked = state.alwaysOnTop;
    clickThroughInput.checked = state.clickThrough;
    showTimeInput.checked = state.showTime;
    hideBotsInput.checked = state.hideBots;
    boldTextInput.checked = state.boldText;
    applyClickThroughUi();

    if (bridge) {
      bridge.onClickThrough((value) => {
        state.clickThrough = value;
        applyClickThroughUi();
      });
      // The tray menu can change settings while the window is open.
      bridge.onSettings((next) => {
        Object.assign(state, next);
        ontopInput.checked = state.alwaysOnTop;
        showTimeInput.checked = state.showTime;
        hideBotsInput.checked = state.hideBots;
        boldTextInput.checked = state.boldText;
        applyVisuals();
      });
      bridge.onOpenSettings(() => {
        settingsEl.hidden = false;
        channelInput.focus();
      });
    }

    if (state.channel) {
      startChat(state.channel);
    } else {
      showPlaceholder('Открой ⚙ и введи имя канала Twitch.');
      setStatus('offline');
    }

    if (!bridge) startDemo();
  }

  function bindUi() {
    document.getElementById('gear').addEventListener('click', () => {
      settingsEl.hidden = !settingsEl.hidden;
      if (!settingsEl.hidden) channelInput.focus();
    });

    document.getElementById('min').addEventListener('click', () => {
      if (bridge) bridge.minimize();
    });

    document.getElementById('close').addEventListener('click', () => {
      if (bridge) bridge.close();
      else window.close();
    });

    document.getElementById('apply').addEventListener('click', applyChannel);
    channelInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') applyChannel();
    });

    opacityInput.addEventListener('input', () => {
      state.bgOpacity = Number(opacityInput.value) / 100;
      opacityVal.textContent = Math.round(state.bgOpacity * 100) + '%';
      applyVisuals();
      save({ bgOpacity: state.bgOpacity });
    });

    fontInput.addEventListener('input', () => {
      state.fontSize = Number(fontInput.value);
      fontVal.textContent = String(state.fontSize);
      applyVisuals();
      save({ fontSize: state.fontSize });
    });

    fontFamilyInput.addEventListener('change', () => {
      state.fontFamily = fontFamilyInput.value;
      applyVisuals();
      save({ fontFamily: state.fontFamily });
    });

    badWordsInput.addEventListener('input', () => {
      state.badWords = badWordsInput.value;
      save({ badWords: state.badWords });
    });

    rewardNamesInput.addEventListener('input', () => {
      state.rewardNames = rewardNamesInput.value;
      save({ rewardNames: state.rewardNames });
    });

    showTimeInput.addEventListener('change', () => {
      state.showTime = showTimeInput.checked;
      applyVisuals();
      save({ showTime: state.showTime });
    });

    hideBotsInput.addEventListener('change', () => {
      state.hideBots = hideBotsInput.checked;
      applyVisuals();
      save({ hideBots: hideBotsInput.checked });
    });

    boldTextInput.addEventListener('change', () => {
      state.boldText = boldTextInput.checked;
      applyVisuals();
      save({ boldText: state.boldText });
    });

    ontopInput.addEventListener('change', () => {
      state.alwaysOnTop = ontopInput.checked;
      save({ alwaysOnTop: state.alwaysOnTop });
    });

    clickThroughInput.addEventListener('change', () => {
      state.clickThrough = clickThroughInput.checked;
      applyClickThroughUi();
      save({ clickThrough: state.clickThrough });
    });

    bindResizeHandles();
  }

  function bindResizeHandles() {
    if (!bridge) return;
    let active = null;

    for (const handle of document.querySelectorAll('.resize-handle')) {
      handle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        active = { edge: handle.dataset.edge, x: e.screenX, y: e.screenY };
        handle.setPointerCapture(e.pointerId);
        bridge.startResize(active.edge);
      });

      handle.addEventListener('pointermove', (e) => {
        if (!active) return;
        bridge.resizeTo(e.screenX - active.x, e.screenY - active.y);
      });

      const finish = (e) => {
        if (!active) return;
        active = null;
        try {
          handle.releasePointerCapture(e.pointerId);
        } catch {}
        bridge.endResize();
      };
      handle.addEventListener('pointerup', finish);
      handle.addEventListener('pointercancel', finish);
    }
  }

  let saveTimer = null;
  function save(patch) {
    if (!bridge) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      bridge.setSettings(patch).catch(() => {});
    }, 150);
  }

  function applyClickThroughUi() {
    clickThroughInput.checked = state.clickThrough;
    ctBadge.hidden = !state.clickThrough;
    // The header shows the streamer nick. Hide it while the window ignores the
    // mouse so the overlay stays clean in game.
    panel.classList.toggle('ct-mode', state.clickThrough);
    if (state.clickThrough) settingsEl.hidden = true;
  }

  function applyVisuals() {
    panel.classList.toggle('no-bg', state.bgOpacity <= 0.02);
    panel.classList.toggle('show-time', Boolean(state.showTime));
    panel.classList.toggle('hide-bots', Boolean(state.hideBots));
    panel.classList.toggle('bold-text', Boolean(state.boldText));
    panel.style.setProperty('--panel-alpha', String(state.bgOpacity));
    panel.style.setProperty('--font-size', state.fontSize + 'px');
    panel.style.setProperty('--font-family', FONT_STACKS[state.fontFamily] || FONT_STACKS['Segoe UI']);
    opacityInput.value = String(Math.round(state.bgOpacity * 100));
    opacityVal.textContent = Math.round(state.bgOpacity * 100) + '%';
    fontInput.value = String(state.fontSize);
    fontVal.textContent = String(state.fontSize);
  }

  function applyChannel() {
    const channel = channelInput.value.trim().replace(/^#/, '').toLowerCase();
    if (!channel) return;
    channelInput.value = channel;
    if (channel === currentChannel) {
      startChat(channel);
      return;
    }
    state.channel = channel;
    save({ channel });
    startChat(channel);
  }

  function startChat(channel) {
    stopChat();
    currentChannel = channel;
    reconnectAttempt = 0;
    titleEl.textContent = '#' + channel;
    messagesEl.innerHTML = '';
    setStatus('connecting');
    loadEmotes(channel);
    connect();
  }

  // Streamer emotes: Twitch native, 7TV, BTTV and FFZ in one public list.
  // No login is needed. If the list fails, the chat still shows plain text.
  async function loadEmotes(channel) {
    channelEmotes = {};
    if (!channel) return;
    if (emoteCache.has(channel)) {
      channelEmotes = emoteCache.get(channel);
      return;
    }
    try {
      const res = await fetch('https://emotes.adamcy.pl/v1/channel/' + encodeURIComponent(channel) + '/emotes/all');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const list = await res.json();
      const map = {};
      for (const emote of Array.isArray(list) ? list : []) {
        if (!emote || !emote.code || !Array.isArray(emote.urls) || !emote.urls.length) continue;
        const pick = emote.urls.find((u) => u.size === '2x') || emote.urls[emote.urls.length - 1];
        if (pick && pick.url) map[emote.code] = pick.url;
      }
      if (currentChannel !== channel) return;
      channelEmotes = map;
      emoteCache.set(channel, map);
      // Keep only a few channels of emotes in memory.
      while (emoteCache.size > EMOTE_CACHE_LIMIT) {
        emoteCache.delete(emoteCache.keys().next().value);
      }
    } catch (err) {
      console.warn('Не удалось загрузить смайлики канала:', err.message);
    }
  }

  function stopChat() {
    stopped = true;
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
    if (ws) {
      const old = ws;
      ws = null;
      try {
        old.onclose = null;
        old.close();
      } catch {}
    }
  }

  function connect() {
    if (!currentChannel) return;
    stopped = false;
    setStatus('connecting');

    let socket;
    try {
      socket = new WebSocket('wss://irc-ws.chat.twitch.tv:443');
    } catch (err) {
      addSystem('Не удалось открыть соединение: ' + err.message);
      scheduleReconnect();
      return;
    }
    ws = socket;
    const nick = 'justinfan' + (10000 + Math.floor(Math.random() * 80000));

    socket.onopen = () => {
      socket.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      socket.send('PASS SCHMOOPIIE');
      socket.send('NICK ' + nick);
      socket.send('JOIN #' + currentChannel);
    };

    socket.onmessage = (event) => {
      const data = typeof event.data === 'string' ? event.data : '';
      for (const line of data.split('\r\n')) {
        if (!line) continue;
        if (line.startsWith('PING')) {
          try {
            socket.send('PONG :tmi.twitch.tv');
          } catch {}
          continue;
        }
        if (/ JOIN #/.test(line)) {
          reconnectAttempt = 0;
          setStatus('online');
          continue;
        }
        if (/^:(tmi\.twitch\.tv|jtv) NOTICE/.test(line)) {
          const text = line.slice(line.indexOf(' :') + 2);
          addSystem(text);
          continue;
        }
        const msg = IRC.parsePrivmsg(line);
        if (msg) addMessage(msg);
      }
    };

    socket.onclose = () => {
      if (socket !== ws) return;
      ws = null;
      setStatus('offline');
      scheduleReconnect();
    };
  }

  function scheduleReconnect() {
    if (stopped || !currentChannel) return;
    clearTimeout(reconnectTimer);
    const delay = Math.min(30000, 2000 * Math.pow(2, reconnectAttempt));
    reconnectAttempt += 1;
    reconnectTimer = setTimeout(connect, delay);
  }

  function setStatus(status) {
    dotEl.className = 'dot ' + status;
    const label = status === 'online' ? 'в сети' : status === 'connecting' ? 'подключение' : 'не в сети';
    dotEl.title = label;
  }

  function isNearBottom() {
    return messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 90;
  }

  function clearPlaceholder() {
    const ph = messagesEl.querySelector('.placeholder');
    if (ph) ph.remove();
  }

  function showPlaceholder(text) {
    messagesEl.innerHTML = '';
    const div = document.createElement('div');
    div.className = 'placeholder';
    div.textContent = text;
    messagesEl.appendChild(div);
  }

  function addSystem(text) {
    clearPlaceholder();
    const stick = isNearBottom();
    const div = document.createElement('div');
    div.className = 'system';
    div.textContent = text;
    messagesEl.appendChild(div);
    trimMessages();
    if (stick) messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  const BADGE_LABELS = [
    ['isBroadcaster', 'STREAMER', 'broadcaster'],
    ['isMod', 'MOD', 'mod'],
    ['isVip', 'VIP', 'vip'],
    ['isSubscriber', 'SUB', 'sub'],
    ['isBot', 'BOT', 'bot'],
  ];

  function addBadges(row, msg) {
    for (const [flag, label, kind] of BADGE_LABELS) {
      if (!msg[flag]) continue;
      const badge = document.createElement('span');
      badge.className = 'badge badge-' + kind;
      badge.textContent = label;
      badge.title = label === 'STREAMER' ? 'Стример' : label === 'MOD' ? 'Модератор' : label === 'VIP' ? 'VIP' : label === 'SUB' ? 'Подписчик' : 'Бот';
      row.appendChild(badge);
    }

    // Channel points reward: gold chip with the reward name.
    if (msg.isReward) {
      const badge = document.createElement('span');
      badge.className = 'badge badge-reward';
      const title = msg.rewardName || parseRewardNames(state.rewardNames)[msg.rewardId] || 'НАГРАДА';
      badge.textContent = title.length > 22 ? title.slice(0, 21) + '…' : title;
      badge.title = 'Награда за баллы канала' + (msg.rewardId ? ' (id: ' + msg.rewardId + ')' : '');
      row.appendChild(badge);
    }
  }

  // Add text and wrap banned words in <mark>.
  function appendText(parent, text, words) {
    if (!words.length) {
      parent.appendChild(document.createTextNode(text));
      return;
    }
    const lower = text.toLowerCase();
    let cursor = 0;
    while (cursor < text.length) {
      let hitAt = -1;
      let hitLen = 0;
      for (const word of words) {
        const at = lower.indexOf(word, cursor);
        if (at !== -1 && (hitAt === -1 || at < hitAt)) {
          hitAt = at;
          hitLen = word.length;
        }
      }
      if (hitAt === -1) {
        parent.appendChild(document.createTextNode(text.slice(cursor)));
        break;
      }
      if (hitAt > cursor) parent.appendChild(document.createTextNode(text.slice(cursor, hitAt)));
      const mark = document.createElement('mark');
      mark.textContent = text.slice(hitAt, hitAt + hitLen);
      parent.appendChild(mark);
      cursor = hitAt + hitLen;
    }
  }

  // Hidden window: keep the newest messages, draw them when it shows again.
  function queueWhileHidden(msg) {
    pendingMessages.push(msg);
    if (pendingMessages.length > MAX_MESSAGES) pendingMessages.shift();
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !pendingMessages.length) return;
    const queued = pendingMessages.splice(0, pendingMessages.length);
    for (const msg of queued) addMessage(msg);
  });

  // One image helper: async decode keeps the page responsive.
  function addEmoteImage(row, url, alt) {
    const img = document.createElement('img');
    img.className = 'emote';
    img.src = url;
    img.alt = alt;
    img.loading = 'lazy';
    img.decoding = 'async';
    row.appendChild(img);
  }

  function addMessage(msg) {
    if (document.hidden) {
      queueWhileHidden(msg);
      return;
    }
    clearPlaceholder();
    const stick = isNearBottom();

    const row = document.createElement('div');
    row.className = 'message';
    if (msg.isBot) row.classList.add('bot');
    if (msg.isHighlighted) row.classList.add('highlighted');
    if (msg.isReward) row.classList.add('reward');

    const words = parseBadWords(state.badWords);
    const flagged = words.some((word) => msg.text.toLowerCase().includes(word));
    if (flagged) row.classList.add('flagged');

    // Time is always in the message; CSS shows or hides it.
    const time = document.createElement('span');
    time.className = 'time';
    const now = new Date();
    time.textContent = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    row.appendChild(time);

    addBadges(row, msg);

    const name = document.createElement('span');
    name.className = 'name';
    if (msg.color) name.style.color = msg.color;
    name.textContent = msg.user;
    row.appendChild(name);

    const colon = document.createElement('span');
    colon.className = 'colon';
    colon.textContent = ': ';
    row.appendChild(colon);

    for (const part of msg.parts) {
      if (part.type === 'emote') {
        addEmoteImage(row, part.url || IRC.emoteUrl(part.id, 2), part.name);
      } else if (part.type === 'text') {
        for (const piece of IRC.replaceEmotes(part.value, channelEmotes)) {
          if (piece.type === 'emote') {
            addEmoteImage(row, piece.url, piece.name);
          } else {
            appendText(row, piece.value, words);
          }
        }
      }
    }

    messagesEl.appendChild(row);
    trimMessages();
    if (stick) messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function trimMessages() {
    while (messagesEl.childElementCount > MAX_MESSAGES) {
      messagesEl.removeChild(messagesEl.firstElementChild);
    }
  }

  function startDemo() {
    document.body.classList.add('demo');
    titleEl.textContent = '#twitch';
    setStatus('online');
    // In the browser demo there is no settings file, so show the red mark
    // with an extra example word.
    state.badWords = (state.badWords ? state.badWords + ', ' : '') + 'запретное';
    badWordsInput.value = state.badWords;
    currentChannel = 'twitch';
    loadEmotes('twitch');
    const demo = [
      { user: 'streamfan', color: '#ff7b7b', text: 'привет всем! только зашёл' },
      { user: 'moonlight', color: '#5fd0ff', text: 'какой сегодня стрим по времени?', isVip: true },
      { user: 'Masha', color: '#ffb45f', text: 'ставлю чай и смотрю 🙂', isSubscriber: true },
      { user: 'PixelCat', color: '#8affc1', text: 'клатч был просто огонь', isMod: true },
      { user: 'nightowl', color: '#c79bff', text: 'а какая музыка играет сейчас? twitchLOVE' },
      { user: 'nightbot', color: '#8b7fd6', text: 'Команды: !uptime !discord', isBot: true },
      { user: 'streamer', color: '#9146ff', text: 'LUL', isBroadcaster: true },
      { user: 'troll123', color: '#ff5f5f', text: 'тут было запретное слово' },
      { user: 'Masha', color: '#ffb45f', text: 'не забудь про перерыв', isSubscriber: true, isHighlighted: true },
      {
        user: 'PixelCat',
        color: '#8affc1',
        text: 'Сделай скриншот момента!',
        isMod: true,
        isReward: true,
        rewardId: 'demo-reward-1',
        rewardName: 'Скриншот момента',
      },
    ];
    demo.forEach((item, i) => {
      setTimeout(() => {
        addMessage({
          ...item,
          parts: [{ type: 'text', value: item.text }],
          isSubscriber: Boolean(item.isSubscriber),
          isHighlighted: Boolean(item.isHighlighted),
          isReward: Boolean(item.isReward),
        });
      }, 300 + i * 400);
    });
    setTimeout(() => {
      addSystem('Это демо-режим в браузере. В приложении здесь будет настоящий чат.');
    }, 3300);
  }

  window.addEventListener('beforeunload', () => {
    stopped = true;
    clearTimeout(reconnectTimer);
    if (ws) try { ws.close(); } catch {}
  });
})();
