// Minimal Twitch IRC (over WebSocket) message parser.
// Works as a plain browser script (window.IRC) and as a CommonJS module for tests.

(function (root) {
  const TAG_UNESCAPE = { ':': ';', s: ' ', '\\': '\\', r: '\r', n: '\n' };

  function unescapeTagValue(value) {
    return value.replace(/\\([:s\\rn])/g, (_, ch) => TAG_UNESCAPE[ch]);
  }

  function parseTags(raw) {
    const tags = {};
    for (const part of raw.split(';')) {
      if (!part) continue;
      const eq = part.indexOf('=');
      if (eq === -1) {
        tags[part] = '';
      } else {
        tags[part.slice(0, eq)] = unescapeTagValue(part.slice(eq + 1));
      }
    }
    return tags;
  }

  function parseLine(line) {
    let rest = String(line).replace(/^\uFEFF/, '').trim();
    const result = { tags: {}, prefix: null, command: '', params: [] };
    if (!rest) return result;

    if (rest.startsWith('@')) {
      const space = rest.indexOf(' ');
      if (space === -1) return result;
      result.tags = parseTags(rest.slice(1, space));
      rest = rest.slice(space + 1);
    }

    if (rest.startsWith(':')) {
      const space = rest.indexOf(' ');
      if (space === -1) return result;
      result.prefix = rest.slice(1, space);
      rest = rest.slice(space + 1);
    }

    const space = rest.indexOf(' ');
    result.command = (space === -1 ? rest : rest.slice(0, space)).toUpperCase();
    rest = space === -1 ? '' : rest.slice(space + 1);

    while (rest.length) {
      if (rest.startsWith(':')) {
        result.params.push(rest.slice(1));
        break;
      }
      const next = rest.indexOf(' ');
      if (next === -1) {
        result.params.push(rest);
        break;
      }
      result.params.push(rest.slice(0, next));
      rest = rest.slice(next + 1);
    }
    return result;
  }

  // "25:0-4,12-16/1902:6-10" -> [{ id, start, end }]
  function parseEmotes(tags) {
    const result = [];
    const raw = tags && tags.emotes;
    if (!raw) return result;
    for (const group of raw.split('/')) {
      const [id, ranges] = group.split(':');
      if (!id || !ranges || !/^\d+$/.test(id)) continue;
      for (const range of ranges.split(',')) {
        const m = /^(\d+)-(\d+)$/.exec(range);
        if (!m) continue;
        result.push({ id, start: Number(m[1]), end: Number(m[2]) });
      }
    }
    return result.sort((a, b) => a.start - b.start);
  }

  // Split message text into plain text and emote parts.
  function splitEmotes(text, emotes) {
    const parts = [];
    let cursor = 0;
    for (const e of emotes) {
      if (e.start < cursor || e.end >= text.length) continue;
      if (e.start > cursor) parts.push({ type: 'text', value: text.slice(cursor, e.start) });
      parts.push({ type: 'emote', id: e.id, name: text.slice(e.start, e.end + 1) });
      cursor = e.end + 1;
    }
    if (cursor < text.length) parts.push({ type: 'text', value: text.slice(cursor) });
    return parts;
  }

  // "broadcaster/1,moderator/1" -> [{ name, version }]
  function parseBadges(raw) {
    const result = [];
    if (!raw) return result;
    for (const entry of raw.split(',')) {
      if (!entry) continue;
      const slash = entry.indexOf('/');
      const name = slash === -1 ? entry : entry.slice(0, slash);
      if (name) result.push({ name, version: slash === -1 ? '' : entry.slice(slash + 1) });
    }
    return result;
  }

  // Bots that do not always set the bot badge.
  const KNOWN_BOTS = [
    'nightbot',
    'streamelements',
    'streamlabs',
    'moobot',
    'fossabot',
    'wizebot',
    'sery_bot',
    'commanderroot',
    'kofistreambot',
    'own3d',
  ];

  function parsePrivmsg(line) {
    const msg = parseLine(line);
    if (msg.command !== 'PRIVMSG') return null;
    const text = msg.params[msg.params.length - 1] || '';
    if (!msg.params[0] || !msg.params[0].startsWith('#')) return null;
    const tags = msg.tags || {};
    const user = tags['display-name'] || (msg.prefix ? msg.prefix.split('!')[0] : '');
    const badges = parseBadges(tags.badges);
    const names = badges.map((b) => b.name);
    const login = (msg.prefix ? msg.prefix.split('!')[0] : '').toLowerCase();
    return {
      channel: msg.params[0].slice(1),
      user: user || 'unknown',
      color: /^#[0-9a-f]{6}$/i.test(tags.color || '') ? tags.color : '',
      text,
      parts: splitEmotes(text, parseEmotes(tags)),
      badges,
      isBroadcaster: names.includes('broadcaster'),
      isMod: names.includes('moderator'),
      isVip: names.includes('vip'),
      isSubscriber: names.includes('subscriber') || names.includes('founder') || tags.subscriber === '1',
      isBot: names.includes('bot') || KNOWN_BOTS.includes(login),
      // Channel points highlight message (blue in Twitch chat).
      isHighlighted: tags['msg-id'] === 'highlighted-message',
      // Message sent through a channel points reward.
      rewardId: tags['custom-reward-id'] || '',
      isReward: Boolean(tags['custom-reward-id']),
    };
  }

  // Replace known channel emote codes (Twitch, 7TV, BTTV, FFZ) in text.
  // `emotes` maps a code to an image URL.
  function replaceEmotes(text, emotes) {
    const parts = [];
    if (!emotes) return [{ type: 'text', value: String(text) }];
    for (const token of String(text).split(/(\s+)/)) {
      if (!token) continue;
      const url = Object.prototype.hasOwnProperty.call(emotes, token) ? emotes[token] : '';
      if (url) parts.push({ type: 'emote', url, name: token });
      else parts.push({ type: 'text', value: token });
    }
    return parts;
  }

  function emoteUrl(id, size) {
    const scale = size === 3 ? '3.0' : size === 2 ? '2.0' : '1.0';
    return 'https://static-cdn.jtvnw.net/emoticons/v2/' + id + '/default/dark/' + scale;
  }

  const api = {
    parseLine,
    parseTags,
    parseBadges,
    parseEmotes,
    splitEmotes,
    replaceEmotes,
    parsePrivmsg,
    emoteUrl,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.IRC = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
