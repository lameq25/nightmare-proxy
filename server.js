"use strict";

const path = require("node:path");
const http = require("node:http");
const express = require("express");
const { randomUUID, timingSafeEqual } = require("node:crypto");
const { WebSocketServer, WebSocket } = require("ws");
const { createBareServer } = require("@tomphttp/bare-server-node");

const app = express();
const server = http.createServer(app);
const bare = createBareServer("/bare/");
const chatSockets = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
const port = Number.parseInt(process.env.PORT || "3000", 10);
const publicDirectory = path.join(__dirname, "public");
const ultravioletDirectory = path.join(
  __dirname,
  "node_modules",
  "@titaniumnetwork-dev",
  "ultraviolet",
  "dist",
);
const chatRooms = new Map();
const clientState = new Map();
const DEFAULT_CHAT_ROOMS = [
  "general", "games", "links", "off-topic", "rules", "announcements",
  "updates", "introductions", "art", "music", "help",
];
for (const name of DEFAULT_CHAT_ROOMS) chatRooms.set(name, { history: [], clients: new Set() });
const MESSAGE_LIMIT = 50;
const MAX_CHAT_ROOMS = 100;
const RATE_WINDOW_MS = 5_000;
const RATE_LIMIT = 6;
const ALLOWED_REACTIONS = new Set(["🔥", "😂", "👍", "💀"]);
const READ_ONLY_ROOMS = new Set(["rules", "announcements", "updates"]);
const mods = new Set();
const owners = new Set();
const timedOutUsers = new Map();
const bannedUsers = new Set();
const bannedIPs = new Set();
const banRecords = new Map();
const lockedRooms = new Set();
const slowModes = new Map();
const ghostedUsers = new Map();
const customBadges = new Map();
const badgeColors = ["#ff647c", "#a77bff", "#48d4a7", "#5b9cff", "#ffb650", "#f07ab9"];
const spamBehavior = new Map();
const spamBehaviorTimers = new Map();
const spamStrikes = new Map();
const SPAM_HISTORY_MS = 15_000;
const STRIKE_DECAY_MS = 10 * 60_000;
const AUTOMOD_LEVELS = {
  strict: { flood: 4, duplicates: 2, maxLength: 350, urls: 2, mentions: 2, invites: 2 },
  normal: { flood: 5, duplicates: 3, maxLength: 450, urls: 3, mentions: 3, invites: 2 },
  chill: { flood: 7, duplicates: 4, maxLength: 700, urls: 5, mentions: 5, invites: 4 },
};
let autoModEnabled = true;
let autoModSensitivity = "normal";

function getRoom(name) {
  let room = chatRooms.get(name);
  if (!room) {
    room = { history: [], clients: new Set() };
    chatRooms.set(name, room);
  }
  return room;
}

function safeBanner(value) {
  const text = sanitizeText(value, 500);
  if (/^linear-gradient\((?:135|145|90)deg,\s*#[0-9a-f]{6},\s*#[0-9a-f]{6}\)$/i.test(text)) return text;
  return safeImageURL(text);
}

function sanitizeText(value, maxLength = 500) {
  return String(value ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLength);
}

function canModerateTarget(actor, target) {
  if (actor.role === "owner") return actor.identity !== target.identity;
  return actor.role === "mod" && !["owner", "mod"].includes(target.role);
}

function sanitizeRoom(value) {
  return String(value ?? "")
    .toLowerCase()
    .trim()
    .replace(/^#/, "")
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 24);
}

function sanitizeHandle(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/^@/, "")
    .replace(/[^a-z0-9_.-]/g, "")
    .slice(0, 24);
}

function safeImageURL(value) {
  const text = sanitizeText(value, 500);
  if (!text) return "";
  try {
    const url = new URL(text);
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function safeAttachment(value) {
  const text = String(value ?? "");
  const inlineImage = /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(text);
  if (inlineImage && text.length <= 12_000) return text;
  const url = safeImageURL(text);
  return url && /\.(?:png|jpe?g|gif|webp)(?:[?#].*)?$/i.test(url) ? url : "";
}

function keyFor(value) {
  return sanitizeText(value, 64).replace(/^@/, "").toLowerCase();
}

function isStaff(state) {
  return state.role === "owner" || state.role === "mod";
}

function canModerate(state) {
  return isStaff(state);
}

function sendChat(client, payload) {
  if (client.readyState === WebSocket.OPEN) {
    client.send(JSON.stringify(payload));
  }
}

function roomUsers(roomName) {
  const room = chatRooms.get(roomName);
  if (!room) return [];
  return [...room.clients]
    .map((client) => clientState.get(client))
    .filter(Boolean)
    .map((state) => ({
      id: state.id,
      name: state.name,
      handle: state.handle,
      color: state.color,
      status: state.status,
      role: state.role,
      badge: state.badge,
      avatarUrl: state.avatarUrl,
      bannerUrl: state.bannerUrl,
    }));
}

function broadcastRoom(roomName, payload, except = null) {
  const room = chatRooms.get(roomName);
  if (!room) return;
  for (const client of room.clients) {
    if (client !== except) sendChat(client, payload);
  }
}

function broadcastMembers(roomName) {
  broadcastRoom(roomName, { type: "members", users: roomUsers(roomName) });
}

function broadcastRoomDirectory() {
  const payload = JSON.stringify({ type: "rooms", rooms: [...chatRooms.keys()].sort() });
  for (const client of chatSockets.clients) {
    if (client.readyState === WebSocket.OPEN) client.send(payload);
  }
}

function broadcastAll(payload) {
  for (const client of chatSockets.clients) sendChat(client, payload);
}

function sendProfile(client, state) {
  sendChat(client, {
    type: "profile",
    name: state.name,
    handle: state.handle,
    color: state.color,
    status: state.status,
    role: state.role,
    badge: state.badge,
    avatarUrl: state.avatarUrl,
    bannerUrl: state.bannerUrl,
  });
}

function postRoomMessage(roomName, state, text, replyTo = null, system = false, attachment = "") {
  let content = sanitizeText(text, 1_000);
  if (!content) return;
  const ghostExpires = ghostedUsers.get(state.identity);
  if (!system && ghostExpires) {
    if (ghostExpires > Date.now()) content = "░▒▓ [signal lost in the static] ▓▒░";
    else ghostedUsers.delete(state.identity);
  }
  const room = getRoom(roomName);
  const message = {
    id: randomUUID(),
    userId: state.id,
    name: system ? (state.bot ? "NIGHTMARE AI" : "Nightmare") : state.name,
    color: system ? (state.bot ? "#c28bff" : "#a8a6b2") : state.color,
    handle: system ? (state.bot ? "nightmare-ai" : "nightmare") : state.handle,
    role: system ? "" : state.role,
    badge: system ? (state.bot ? { label: "AI BOT", color: "#a176ff" } : null) : state.badge,
    avatarUrl: system ? "" : state.avatarUrl,
    text: content,
    attachment: safeAttachment(attachment),
    timestamp: Date.now(),
    replyTo: replyTo && typeof replyTo === "object"
      ? {
          id: sanitizeText(replyTo.id, 64),
          name: sanitizeText(replyTo.name, 32),
          text: sanitizeText(replyTo.text, 140),
        }
      : null,
    reactions: {},
    system,
    bot: Boolean(state.bot),
    edited: false,
  };
  room.history.push(message);
  if (room.history.length > MESSAGE_LIMIT) room.history.splice(0, room.history.length - MESSAGE_LIMIT);
  broadcastRoom(roomName, { type: "message", message });
}

function leaveRoom(client, state) {
  if (!state.room) return;
  const roomName = state.room;
  const room = chatRooms.get(roomName);
  if (room) room.clients.delete(client);
  state.room = null;
  if (room?.clients.size) {
    postRoomMessage(roomName, state, `${state.name} left the room.`, null, true);
    broadcastMembers(roomName);
  } else if (room && room.history.length === 0) {
    chatRooms.delete(roomName);
  }
}

function joinRoom(client, state, requestedRoom) {
  const roomName = sanitizeRoom(requestedRoom);
  if (!roomName) {
    sendChat(client, { type: "error", message: "Room names may use letters, numbers, and hyphens." });
    return;
  }
  if (bannedUsers.has(state.identity) || bannedUsers.has(keyFor(state.handle)) || bannedUsers.has(keyFor(state.name))) {
    sendChat(client, { type: "error", message: "You are banned from Nightmare chat." });
    client.close(4003, "Banned");
    return;
  }
  if (!chatRooms.has(roomName) && chatRooms.size >= MAX_CHAT_ROOMS) {
    sendChat(client, { type: "error", message: "The community has reached its room limit." });
    return;
  }
  if (state.room === roomName) {
    sendChat(client, {
      type: "room-state",
      room: roomName,
      selfId: state.id,
      history: getRoom(roomName).history,
      users: roomUsers(roomName),
      locked: lockedRooms.has(roomName),
      slowmode: slowModes.get(roomName) || 0,
    });
    return;
  }
  leaveRoom(client, state);
  const isNewRoom = !chatRooms.has(roomName);
  const room = getRoom(roomName);
  room.clients.add(client);
  state.room = roomName;
  sendChat(client, {
    type: "room-state",
    room: roomName,
    selfId: state.id,
    history: room.history,
    users: roomUsers(roomName),
    locked: lockedRooms.has(roomName),
    slowmode: slowModes.get(roomName) || 0,
  });
  postRoomMessage(roomName, state, `${state.name} joined the room.`, null, true);
  broadcastMembers(roomName);
  if (isNewRoom) broadcastRoomDirectory();
}

function sendRateLimitedMessage(client, state, text, replyTo = null, attachment = "") {
  if (!state.room) return;
  if (READ_ONLY_ROOMS.has(state.room) && state.role !== "owner") {
    sendChat(client, { type: "error", message: `#${state.room} is read-only. Only the owner can post here.` });
    return;
  }
  if (timeoutNotice(client, state)) return;
  if (lockedRooms.has(state.room) && !isStaff(state)) {
    sendChat(client, { type: "error", message: `#${state.room} is locked to staff.` });
    return;
  }
  const cooldown = slowModes.get(state.room) || 0;
  const elapsed = Date.now() - (state.lastRoomMessage || 0);
  if (!isStaff(state) && cooldown > 0 && elapsed < cooldown * 1_000) {
    sendChat(client, { type: "error", message: `Slowmode: wait ${Math.ceil((cooldown * 1_000 - elapsed) / 1_000)}s before sending again.` });
    return;
  }
  const spamReason = detectSpam(state, text);
  if (spamReason) {
    const strike = addSpamStrike(state);
    if (strike === 1) {
      sendChat(client, {
        type: "ai-warning",
        message: "Spam detected. Slow down or you will be timed out.",
      });
      return;
    }
    if (strike === 2) {
      const until = Date.now() + 2 * 60_000;
      timedOutUsers.set(state.identity, until);
      sendChat(client, { type: "timeout", until, reason: spamReason });
      postAiNotice(state.room, `[AI AUTO-MOD] Timed out ${state.name} for 2m (Reason: Message flooding / spam)`);
      return;
    }

    const keys = new Set([keyFor(state.handle), keyFor(state.name)].filter(Boolean));
    const record = { identity: state.identity, ip: state.ip, keys };
    bannedUsers.add(state.identity);
    for (const key of keys) {
      bannedUsers.add(key);
      banRecords.set(key, record);
    }
    if (state.ip) bannedIPs.add(state.ip);
    postAiNotice(state.room, `[AI AUTO-MOD] Banned ${state.name} (Reason: Repeated spam after timeout)`);
    client.close(4003, "Banned for repeated spam");
    return;
  }
  const now = Date.now();
  state.messageTimes = state.messageTimes.filter((time) => now - time < RATE_WINDOW_MS);
  if (state.messageTimes.length >= RATE_LIMIT) {
    sendChat(client, { type: "error", message: "Slow down a little before sending another message." });
    return;
  }
  state.messageTimes.push(now);
  state.lastRoomMessage = now;
  postRoomMessage(state.room, state, text, replyTo, false, attachment);
}

function timeoutNotice(client, state) {
  const timeoutUntil = timedOutUsers.get(state.identity);
  if (!timeoutUntil) return false;
  if (timeoutUntil <= Date.now()) {
    timedOutUsers.delete(state.identity);
    return false;
  }
  sendChat(client, { type: "timeout", until: timeoutUntil });
  return true;
}

function findUser(query) {
  const search = keyFor(query);
  if (!search) return null;
  for (const target of clientState.values()) {
    if (keyFor(target.name) === search || keyFor(target.handle) === search) return target;
  }
  return null;
}

function roleForIdentity(identity) {
  if (owners.has(identity)) return "owner";
  if (mods.has(identity)) return "mod";
  return "";
}

function refreshUser(target) {
  target.role = roleForIdentity(target.identity);
  target.badge = customBadges.get(target.identity) || null;
  sendProfile(target.client, target);
  if (target.room) broadcastMembers(target.room);
}

function systemNotice(roomName, text) {
  const room = chatRooms.get(roomName);
  if (!room) return;
  postRoomMessage(roomName, {
    id: "nightmare-system",
    identity: "nightmare-system",
    name: "Nightmare",
    handle: "nightmare",
    color: "#a8a6b2",
  }, text, null, true);
}

function postAiNotice(roomName, text) {
  postRoomMessage(roomName, {
    id: "nightmare-ai",
    identity: "nightmare-ai",
    name: "NIGHTMARE AI",
    handle: "nightmare-ai",
    color: "#c28bff",
    bot: true,
  }, text, null, true);
}

function normalizeSpamText(text) {
  return String(text)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/(?:https?:\/\/|www\.)\S+|(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?/gi, " url ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function textSimilarity(left, right) {
  if (left === right) return 1;
  if (left.length < 4 || right.length < 4) return 0;
  const bigrams = (text) => {
    const result = new Set();
    for (let index = 0; index < text.length - 1; index += 1) result.add(text.slice(index, index + 2));
    return result;
  };
  const leftBigrams = bigrams(left);
  const rightBigrams = bigrams(right);
  let shared = 0;
  for (const bigram of leftBigrams) if (rightBigrams.has(bigram)) shared += 1;
  return (2 * shared) / (leftBigrams.size + rightBigrams.size);
}

function detectSpam(state, text) {
  if (!autoModEnabled || isStaff(state)) return "";
  const now = Date.now();
  const history = (spamBehavior.get(state.identity) || [])
    .filter((entry) => now - entry.timestamp <= SPAM_HISTORY_MS);
  const config = AUTOMOD_LEVELS[autoModSensitivity];
  const normalized = normalizeSpamText(text);
  const mentionCount = [...text.matchAll(/@(?:everyone|here|[\w.-]{2,32})|<@!?\d+>/gi)].length;
  const inviteCount = [...text.matchAll(/(?:discord\.gg|discord(?:app)?\.com\/invite)\/[a-z0-9]+/gi)].length;
  const entry = { timestamp: now, normalized, mentionCount, inviteCount };
  const urls = [...text.matchAll(/(?:https?:\/\/|www\.)\S+|(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?/gi)].length;
  const duplicateCount = history.filter((previous) =>
    previous.normalized && textSimilarity(normalized, previous.normalized) >= 0.88).length + 1;
  const recentMessages = history.filter((previous) => now - previous.timestamp < 4_000).length + 1;
  const recentMentions = history.reduce((total, previous) => total + previous.mentionCount, mentionCount);
  const recentInvites = history.reduce((total, previous) => total + previous.inviteCount, inviteCount);

  history.push(entry);
  spamBehavior.set(state.identity, history);
  clearTimeout(spamBehaviorTimers.get(state.identity));
  const behaviorTimer = setTimeout(() => {
    if (spamBehavior.get(state.identity) === history) spamBehavior.delete(state.identity);
    spamBehaviorTimers.delete(state.identity);
  }, SPAM_HISTORY_MS);
  behaviorTimer.unref?.();
  spamBehaviorTimers.set(state.identity, behaviorTimer);

  if (recentMessages >= config.flood) return "Message flooding / spam";
  if (duplicateCount >= config.duplicates) return "Repeated or copy-paste spam";
  if (text.length > config.maxLength || /([a-z0-9])\1{14,}/i.test(text)) return "Character flooding";
  if (urls >= config.urls || recentMentions >= config.mentions || recentInvites >= config.invites) return "Link / raid spam";
  return "";
}

function addSpamStrike(state) {
  const now = Date.now();
  let record = spamStrikes.get(state.identity);
  if (!record || now - record.lastViolationAt >= STRIKE_DECAY_MS) {
    if (record?.decayTimer) clearTimeout(record.decayTimer);
    record = { count: 0, lastViolationAt: now, name: state.name, handle: state.handle, decayTimer: null };
    spamStrikes.set(state.identity, record);
  }
  record.count += 1;
  record.lastViolationAt = now;
  record.name = state.name;
  record.handle = state.handle;
  clearTimeout(record.decayTimer);
  record.decayTimer = setTimeout(() => {
    if (spamStrikes.get(state.identity) === record &&
        Date.now() - record.lastViolationAt >= STRIKE_DECAY_MS) {
      spamStrikes.delete(state.identity);
    }
  }, STRIKE_DECAY_MS);
  record.decayTimer.unref?.();
  return record.count;
}

function resolveStrikeTarget(query) {
  const target = findUser(query);
  if (target) return { identity: target.identity, name: target.name, handle: target.handle };
  const search = keyFor(query);
  for (const [identity, record] of spamStrikes) {
    if (keyFor(record.name) === search || keyFor(record.handle) === search) {
      return { identity, name: record.name, handle: record.handle };
    }
  }
  return null;
}

function clearSpamStrikes(identity) {
  const record = spamStrikes.get(identity);
  if (record?.decayTimer) clearTimeout(record.decayTimer);
  spamStrikes.delete(identity);
  spamBehavior.delete(identity);
  clearTimeout(spamBehaviorTimers.get(identity));
  spamBehaviorTimers.delete(identity);
}

function hashColor(text) {
  let hash = 0;
  for (const character of text) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return badgeColors[Math.abs(hash) % badgeColors.length];
}

function sendCommandHelp(client, state) {
  const common = [
    "/nick <name> — change your display name",
    "/status <text> — set your status line",
    "/avatar <image_url> — set your avatar",
    "/banner <image_url> — set your profile banner",
    "/shrug — send a shrug",
    "/roll [NdS] — roll dice (example: /roll 2d20)",
    "/join <room> — join a room",
    "/clear — clear your local chat view",
  ];
  const staff = [
    "/timeout <user> [minutes] [reason], /untimeout <user>",
    "/kick <user> [reason], /ban <user> [reason], /unban <user>",
    "/lock, /unlock, /slowmode <seconds>, /purge [count]",
    "/automod on|off|strict|normal|chill",
    "/strikes <user>, /clearstrikes <user>",
  ];
  const owner = [
    "/dev <password> — authenticate as owner",
    "/announce <message> — broadcast an announcement",
    "/mod <user>, /unmod <user>, /badge <user> <label>",
    "/nickforce <user> <name>, /ghost <user>",
  ];
  sendChat(client, { type: "help", lines: [...common, ...(isStaff(state) ? staff : []), ...(state.role === "owner" ? owner : [])] });
}

function handleChatCommand(client, state, commandText) {
  const input = sanitizeText(commandText, 1_000);
  const [command, ...argumentsList] = input.split(/\s+/);
  const argument = argumentsList.join(" ").trim();
  const commandName = command.toLowerCase();
  const usage = (text) => sendChat(client, { type: "error", message: `Usage: ${text}` });
  const denyStaff = () => sendChat(client, { type: "error", message: "This command requires Owner or Mod permissions." });
  const denyOwner = () => sendChat(client, { type: "error", message: "This command requires Owner permissions." });

  if (commandName === "/dev") {
    const expected = process.env.ADMIN_PASSWORD || "nightmare-owner";
    const supplied = argument;
    const suppliedBytes = Buffer.from(supplied);
    const expectedBytes = Buffer.from(expected);
    const valid = suppliedBytes.length === expectedBytes.length && timingSafeEqual(suppliedBytes, expectedBytes);
    if (!valid) {
      sendChat(client, { type: "error", message: "Invalid owner password." });
      return;
    }
    owners.add(state.identity);
    state.role = "owner";
    refreshUser(state);
    if (state.room) systemNotice(state.room, `${state.name} authenticated as owner.`);
    return;
  }

  switch (command.toLowerCase()) {
    case "/help":
    case "/commands":
      sendCommandHelp(client, state);
      return;
    case "/join":
      joinRoom(client, state, argument);
      return;
    case "/nick": {
      const name = sanitizeText(argument, 24);
      if (!name) {
        sendChat(client, { type: "error", message: "Usage: /nick <name>" });
        return;
      }
      const previous = state.name;
      state.name = name;
      sendProfile(client, state);
      if (state.room) {
        systemNotice(state.room, `${previous} is now ${state.name}.`);
        broadcastMembers(state.room);
      }
      return;
    }
    case "/status": {
      state.status = sanitizeText(argument, 40) || "Online";
      sendProfile(client, state);
      if (state.room) broadcastMembers(state.room);
      return;
    }
    case "/avatar": {
      const avatar = safeImageURL(argument);
      if (argument && !avatar) return sendChat(client, { type: "error", message: "Avatar must be a valid HTTP or HTTPS image URL." });
      state.avatarUrl = avatar;
      refreshUser(state);
      return;
    }
    case "/banner": {
      const banner = safeBanner(argument);
      if (argument && !banner) return sendChat(client, { type: "error", message: "Banner must be an HTTP/HTTPS image URL or a safe two-color gradient." });
      state.bannerUrl = banner;
      refreshUser(state);
      return;
    }
    case "/shrug":
      if (state.room) sendRateLimitedMessage(client, state, `${argument ? `${argument} ` : ""}¯\\_(ツ)_/¯`);
      return;
    case "/roll": {
      const match = argument.match(/^(\d{1,4})?d(\d{1,6})$/i);
      const diceCount = Math.min(Number(match?.[1] || 1), 100);
      const sides = Math.min(Number(match?.[2] || 6), 1_000_000);
      if (!state.room) return;
      if (argument && !match) {
        sendChat(client, { type: "error", message: "Usage: /roll [dice]d[sides] (for example, /roll 2d20)" });
        return;
      }
      const rolls = Array.from({ length: diceCount }, () => Math.floor(Math.random() * sides) + 1);
      sendRateLimitedMessage(client, state, `${state.name} rolled ${diceCount}d${sides}: ${rolls.join(", ")} (total ${rolls.reduce((sum, roll) => sum + roll, 0)}).`);
      return;
    }
    case "/clear":
      sendChat(client, { type: "clear" });
      return;
    case "/lock":
    case "/unlock": {
      if (!canModerate(state)) return denyStaff();
      if (!state.room) return;
      const locked = commandName === "/lock";
      if (locked) lockedRooms.add(state.room);
      else lockedRooms.delete(state.room);
      systemNotice(state.room, `${state.name} ${locked ? "locked" : "unlocked"} this channel.`);
      broadcastRoom(state.room, { type: "room-settings", locked, slowmode: slowModes.get(state.room) || 0 });
      return;
    }
    case "/slowmode": {
      if (!canModerate(state)) return denyStaff();
      if (!state.room) return;
      const seconds = Math.max(0, Math.min(3_600, Number.parseInt(argument, 10) || 0));
      if (seconds) slowModes.set(state.room, seconds);
      else slowModes.delete(state.room);
      systemNotice(state.room, `${state.name} set slowmode to ${seconds}s.`);
      broadcastRoom(state.room, { type: "room-settings", locked: lockedRooms.has(state.room), slowmode: seconds });
      return;
    }
    case "/purge": {
      if (!canModerate(state)) return denyStaff();
      if (!state.room) return;
      const room = getRoom(state.room);
      const requested = argument ? Number.parseInt(argument, 10) : room.history.length;
      if (argument && (!Number.isFinite(requested) || requested < 1)) return usage("/purge [count]");
      const count = Math.min(requested, room.history.length);
      const removed = room.history.splice(Math.max(0, room.history.length - count), count);
      broadcastRoom(state.room, { type: "purge", messageIds: removed.map((message) => message.id) });
      systemNotice(state.room, `${state.name} purged ${count} message${count === 1 ? "" : "s"}.`);
      return;
    }
    case "/automod": {
      if (!canModerate(state)) return denyStaff();
      const setting = argument.toLowerCase();
      if (setting === "on" || setting === "off") {
        autoModEnabled = setting === "on";
        sendChat(client, {
          type: "ai-status",
          message: `NIGHTMARE AI auto-moderation is ${autoModEnabled ? "enabled" : "disabled"} (${autoModSensitivity} mode).`,
        });
        return;
      }
      if (Object.hasOwn(AUTOMOD_LEVELS, setting)) {
        autoModSensitivity = setting;
        sendChat(client, {
          type: "ai-status",
          message: `NIGHTMARE AI sensitivity set to ${autoModSensitivity}.`,
        });
        return;
      }
      return usage("/automod on|off|strict|normal|chill");
    }
    case "/strikes":
    case "/clearstrikes": {
      if (!canModerate(state)) return denyStaff();
      if (!argument) return usage(`${commandName} <username>`);
      const target = resolveStrikeTarget(argument);
      if (!target) return sendChat(client, { type: "ai-status", message: "No active strike record was found for that user." });
      if (commandName === "/clearstrikes") {
        clearSpamStrikes(target.identity);
        sendChat(client, { type: "ai-status", message: `Cleared NIGHTMARE AI strikes for ${target.name}.` });
        return;
      }
      const record = spamStrikes.get(target.identity);
      const strikes = record && Date.now() - record.lastViolationAt < STRIKE_DECAY_MS ? record.count : 0;
      sendChat(client, {
        type: "ai-status",
        message: `${target.name} has ${strikes} NIGHTMARE AI strike${strikes === 1 ? "" : "s"}.`,
      });
      return;
    }
    case "/announce": {
      if (state.role !== "owner") return denyOwner();
      if (!argument) return usage("/announce <message>");
      broadcastAll({ type: "announcement", message: sanitizeText(argument, 500), by: state.name, timestamp: Date.now() });
      return;
    }
    case "/kick":
    case "/timeout":
    case "/untimeout":
    case "/ban":
    case "/unban": {
      if (!canModerate(state)) return denyStaff();
      if (commandName === "/unban") {
        const key = keyFor(argument);
        const record = banRecords.get(key);
        if (!record) return sendChat(client, { type: "error", message: "No matching ban was found." });
        for (const bannedKey of record.keys) {
          banRecords.delete(bannedKey);
          bannedUsers.delete(bannedKey);
        }
        bannedUsers.delete(record.identity);
        if (![...new Set([...banRecords.values()])].some((entry) => entry.ip === record.ip)) bannedIPs.delete(record.ip);
        broadcastAll({ type: "moderation", message: `[MOD] ${argument} was unbanned by ${state.name}.` });
        return;
      }
      if (commandName === "/untimeout") {
        const target = findUser(argument);
        if (!target) return sendChat(client, { type: "error", message: "That user is not online." });
        timedOutUsers.delete(target.identity);
        sendChat(target.client, { type: "timeout-clear" });
        if (target.room) systemNotice(target.room, `${target.name}'s timeout was lifted by ${state.name}.`);
        return;
      }
      const parts = argument.match(/^(\S+)(?:\s+([\s\S]*))?$/);
      if (!parts) return usage(`${commandName} <username>${commandName === "/timeout" ? " [minutes]" : " [reason]"}`);
      const target = findUser(parts[1]);
      if (!target) return sendChat(client, { type: "error", message: "That user is not online." });
      if (!canModerateTarget(state, target)) return sendChat(client, { type: "error", message: "You cannot moderate a user with equal or higher privileges." });
      const remainder = parts[2] || "";
      if (commandName === "/timeout") {
        const timeoutArgs = remainder.match(/^(?:(\d{1,5})\s*)?([\s\S]*)$/);
        const minutes = Math.max(1, Math.min(10_080, Number(timeoutArgs?.[1]) || 5));
        const reason = sanitizeText(timeoutArgs?.[2], 160);
        const until = Date.now() + minutes * 60_000;
        timedOutUsers.set(target.identity, until);
        sendChat(target.client, { type: "timeout", until, reason });
        if (target.room) systemNotice(target.room, `[MOD] ${target.name} was timed out by ${state.name} for ${minutes}m${reason ? `: ${reason}` : ""}.`);
        return;
      }
      if (commandName === "/kick") {
        const reason = sanitizeText(remainder, 160);
        if (target.room) systemNotice(target.room, `[MOD] ${target.name} was kicked by ${state.name}${reason ? `: ${reason}` : ""}.`);
        sendChat(target.client, { type: "error", message: `You were kicked by ${state.name}${reason ? `: ${reason}` : ""}.` });
        target.client.close(4001, "Kicked");
        return;
      }
      const reason = sanitizeText(remainder, 160);
      const keys = new Set([keyFor(target.handle), keyFor(target.name)].filter(Boolean));
      const record = { identity: target.identity, ip: target.ip, keys };
      bannedUsers.add(target.identity);
      for (const key of keys) {
        bannedUsers.add(key);
        banRecords.set(key, record);
      }
      if (target.ip) bannedIPs.add(target.ip);
      const log = `[MOD] ${target.name} was banned by ${state.name}${reason ? `: ${reason}` : ""}.`;
      broadcastAll({ type: "moderation", message: log });
      sendChat(target.client, { type: "error", message: `You were banned by ${state.name}${reason ? `: ${reason}` : ""}.` });
      target.client.close(4003, "Banned");
      return;
    }
    case "/mod":
    case "/unmod":
    case "/badge":
    case "/nickforce":
    case "/ghost": {
      if (state.role !== "owner") return denyOwner();
      const [targetName, ...rest] = argument.split(/\s+/);
      if (!targetName) return usage(`${commandName} <username>${commandName === "/badge" ? " <label>" : ""}`);
      const target = findUser(targetName);
      if (!target) return sendChat(client, { type: "error", message: "That user is not online." });
      if (!canModerateTarget(state, target)) return sendChat(client, { type: "error", message: "You cannot manage a user with equal or higher privileges." });
      const value = rest.join(" ").trim();
      if (commandName === "/mod" || commandName === "/unmod") {
        if (target.identity === state.identity) return sendChat(client, { type: "error", message: "You cannot change your own Owner role." });
        if (commandName === "/mod") mods.add(target.identity);
        else mods.delete(target.identity);
        refreshUser(target);
        if (target.room) systemNotice(target.room, `${target.name} was ${commandName === "/mod" ? "promoted to Mod" : "removed as Mod"} by ${state.name}.`);
      } else if (commandName === "/badge") {
        const label = sanitizeText(value, 24);
        if (!label) return usage("/badge <username> <label>");
        const badge = { label, color: hashColor(label) };
        customBadges.set(target.identity, badge);
        target.badge = badge;
        refreshUser(target);
      } else if (commandName === "/nickforce") {
        const name = sanitizeText(value, 24);
        if (!name) return usage("/nickforce <username> <new_name>");
        const previous = target.name;
        target.name = name;
        refreshUser(target);
        if (target.room) systemNotice(target.room, `${previous}'s name was changed to ${name} by ${state.name}.`);
      } else {
        ghostedUsers.set(target.identity, Date.now() + 60_000);
        sendChat(target.client, { type: "ghost", until: Date.now() + 60_000 });
        if (target.room) systemNotice(target.room, `${target.name} vanished into the static for 60 seconds.`);
      }
      return;
    }
    default:
      sendChat(client, { type: "error", message: `Unknown command: ${command}. Try /help.` });
  }
}

chatSockets.on("connection", (client, request) => {
  const state = {
    id: randomUUID(),
    identity: randomUUID(),
    identityLocked: false,
    client,
    ip: request.socket.remoteAddress || "",
    name: "Wanderer",
    handle: `user-${randomUUID().slice(0, 6)}`,
    color: "#f0445e",
    status: "Online",
    avatarUrl: "",
    bannerUrl: "",
    role: "",
    badge: null,
    room: null,
    messageTimes: [],
    lastTyping: 0,
  };
  clientState.set(client, state);
  sendChat(client, { type: "rooms", rooms: [...chatRooms.keys()].sort() });

  client.on("message", (raw) => {
    let data;
    try {
      data = JSON.parse(raw.toString());
    } catch {
      sendChat(client, { type: "error", message: "Invalid chat payload." });
      return;
    }
    if (!data || typeof data.type !== "string") return;

    if (data.type === "join") {
      if (!state.identityLocked) {
        if (/^[a-f0-9-]{32,36}$/i.test(data.identity || "")) state.identity = data.identity;
        state.identityLocked = true;
        state.role = roleForIdentity(state.identity);
        state.badge = customBadges.get(state.identity) || null;
      }
      state.name = sanitizeText(data.name, 24) || "Wanderer";
      const requestedHandle = sanitizeHandle(data.handle);
      if (requestedHandle && ![...clientState.values()].some((entry) => entry !== state && entry.handle === requestedHandle)) {
        state.handle = requestedHandle;
      }
      state.color = /^#[0-9a-f]{6}$/i.test(data.color) ? data.color : "#f0445e";
      state.status = sanitizeText(data.status, 40) || "Online";
      state.avatarUrl = safeImageURL(data.avatarUrl);
      state.bannerUrl = safeBanner(data.bannerUrl);
      joinRoom(client, state, data.room || "general");
      refreshUser(state);
      timeoutNotice(client, state);
    } else if (data.type === "profile") {
      const previousName = state.name;
      state.name = sanitizeText(data.name, 24) || state.name;
      const requestedHandle = sanitizeHandle(data.handle);
      if (requestedHandle && ![...clientState.values()].some((entry) => entry !== state && entry.handle === requestedHandle)) {
        state.handle = requestedHandle;
      }
      state.color = /^#[0-9a-f]{6}$/i.test(data.color) ? data.color : state.color;
      state.status = sanitizeText(data.status, 40) || "Online";
      state.avatarUrl = safeImageURL(data.avatarUrl);
      state.bannerUrl = safeBanner(data.bannerUrl);
      if (state.room) {
        if (previousName !== state.name) systemNotice(state.room, `${previousName} is now ${state.name}.`);
        broadcastMembers(state.room);
      }
      sendProfile(client, state);
    } else if (data.type === "command") {
      handleChatCommand(client, state, data.text);
    } else if (data.type === "message") {
      if (!state.room) return;
      const text = sanitizeText(data.text, 1_000);
      if (text.startsWith("/")) {
        handleChatCommand(client, state, text);
        return;
      }
      sendRateLimitedMessage(client, state, text, data.replyTo, data.attachment);
    } else if (data.type === "typing") {
      if (!state.room) return;
      const now = Date.now();
      if (data.active) {
        if (now - state.lastTyping < 700) return;
        state.lastTyping = now;
        clearTimeout(state.typingTimer);
        state.typingTimer = setTimeout(() => {
          if (state.room) broadcastRoom(state.room, { type: "typing", userId: state.id, name: state.name, active: false }, client);
        }, 2_500);
      } else {
        clearTimeout(state.typingTimer);
      }
      broadcastRoom(state.room, { type: "typing", userId: state.id, name: state.name, active: Boolean(data.active) }, client);
    } else if (data.type === "reaction") {
      if (!state.room || !ALLOWED_REACTIONS.has(data.emoji) || timeoutNotice(client, state)) return;
      const room = chatRooms.get(state.room);
      const message = room?.history.find((entry) => entry.id === data.messageId);
      if (!message) return;
      message.reactions[data.emoji] ||= [];
      const reactions = new Set(message.reactions[data.emoji]);
      if (reactions.has(state.id)) reactions.delete(state.id);
      else reactions.add(state.id);
      if (reactions.size) message.reactions[data.emoji] = [...reactions];
      else delete message.reactions[data.emoji];
      broadcastRoom(state.room, { type: "reaction", messageId: message.id, reactions: message.reactions });
    } else if (data.type === "edit") {
      if (!state.room || timeoutNotice(client, state)) return;
      const room = chatRooms.get(state.room);
      const message = room?.history.find((entry) => entry.id === data.messageId);
      if (!message || (message.userId !== state.id && !isStaff(state)) || message.system) return;
      const text = sanitizeText(data.text, 1_000);
      if (!text) return;
      message.text = text;
      message.edited = true;
      broadcastRoom(state.room, { type: "edit", message });
    } else if (data.type === "delete") {
      if (!state.room || timeoutNotice(client, state)) return;
      const room = chatRooms.get(state.room);
      const index = room?.history.findIndex((entry) => entry.id === data.messageId) ?? -1;
      if (index < 0) return;
      const [message] = room.history.splice(index, 1);
      if (message.userId !== state.id && !isStaff(state)) {
        room.history.splice(index, 0, message);
        return;
      }
      broadcastRoom(state.room, { type: "delete", messageId: message.id });
    }
  });

  client.on("close", () => {
    clearTimeout(state.typingTimer);
    leaveRoom(client, state);
    clientState.delete(client);
  });
  client.on("error", (error) => {
    console.warn("Chat WebSocket client error:", error.message);
  });
});

app.disable("x-powered-by");
app.get("/health", (_request, response) => {
  response.json({ status: "ok" });
});

app.use(express.static(publicDirectory));
app.use("/uv/uv.sw.js", (_request, response, next) => {
  response.setHeader("Service-Worker-Allowed", "/");
  next();
});
app.use("/uv/", express.static(ultravioletDirectory));
app.use("/bare/", (request, response) => {
  bare.routeRequest(request, response);
});

server.on("upgrade", (request, socket, head) => {
  let pathname;
  try {
    pathname = new URL(request.url || "/", "http://localhost").pathname;
  } catch {
    socket.destroy();
    return;
  }
  if (pathname === "/chat-ws") {
    if (bannedIPs.has(request.socket.remoteAddress || "")) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    chatSockets.handleUpgrade(request, socket, head, (client) => {
      chatSockets.emit("connection", client, request);
    });
    return;
  }
  if (!bare.shouldRoute(request)) {
    socket.destroy();
    return;
  }

  bare.routeUpgrade(request, socket, head).catch((error) => {
    console.error("Bare WebSocket upgrade failed:", error);
    socket.destroy();
  });
});

server.listen(port, "0.0.0.0", () => {
  console.log(`Nightmare Proxy listening on http://localhost:${port}`);
});

server.on("close", () => {
  bare.close();
  chatSockets.close();
});
