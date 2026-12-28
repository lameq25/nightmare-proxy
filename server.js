"use strict";

const path = require("node:path");
const http = require("node:http");
const express = require("express");
const { randomUUID } = require("node:crypto");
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
const DEFAULT_CHAT_ROOMS = ["general", "games", "links", "off-topic"];
for (const name of DEFAULT_CHAT_ROOMS) chatRooms.set(name, { history: [], clients: new Set() });
const MESSAGE_LIMIT = 50;
const MAX_CHAT_ROOMS = 100;
const RATE_WINDOW_MS = 5_000;
const RATE_LIMIT = 6;
const ALLOWED_REACTIONS = new Set(["🔥", "😂", "👍", "💀"]);

function getRoom(name) {
  let room = chatRooms.get(name);
  if (!room) {
    room = { history: [], clients: new Set() };
    chatRooms.set(name, room);
  }
  return room;
}

function sanitizeText(value, maxLength = 500) {
  return String(value ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLength);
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
      color: state.color,
      status: state.status,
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

function postRoomMessage(roomName, state, text, replyTo = null, system = false) {
  const content = sanitizeText(text, 1_000);
  if (!content) return;
  const room = getRoom(roomName);
  const message = {
    id: randomUUID(),
    userId: state.id,
    name: system ? "Nightmare" : state.name,
    color: system ? "#a8a6b2" : state.color,
    text: content,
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
  });
  postRoomMessage(roomName, state, `${state.name} joined the room.`, null, true);
  broadcastMembers(roomName);
  if (isNewRoom) broadcastRoomDirectory();
}

function sendRateLimitedMessage(client, state, text, replyTo = null) {
  const now = Date.now();
  state.messageTimes = state.messageTimes.filter((time) => now - time < RATE_WINDOW_MS);
  if (state.messageTimes.length >= RATE_LIMIT) {
    sendChat(client, { type: "error", message: "Slow down a little before sending another message." });
    return;
  }
  state.messageTimes.push(now);
  postRoomMessage(state.room, state, text, replyTo);
}

function handleChatCommand(client, state, commandText) {
  const input = sanitizeText(commandText, 1_000);
  const [command, ...argumentsList] = input.split(/\s+/);
  const argument = argumentsList.join(" ").trim();
  switch (command.toLowerCase()) {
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
      sendChat(client, { type: "profile", name: state.name, color: state.color, status: state.status });
      if (state.room) {
        postRoomMessage(state.room, state, `${previous} is now ${state.name}.`, null, true);
        broadcastMembers(state.room);
      }
      return;
    }
    case "/status": {
      state.status = sanitizeText(argument, 40) || "Online";
      sendChat(client, { type: "profile", name: state.name, color: state.color, status: state.status });
      if (state.room) broadcastMembers(state.room);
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
    default:
      sendChat(client, { type: "error", message: `Unknown command: ${command}` });
  }
}

chatSockets.on("connection", (client) => {
  const state = {
    id: randomUUID(),
    name: "Wanderer",
    color: "#f0445e",
    status: "Online",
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
      state.name = sanitizeText(data.name, 24) || "Wanderer";
      state.color = /^#[0-9a-f]{6}$/i.test(data.color) ? data.color : "#f0445e";
      state.status = sanitizeText(data.status, 40) || "Online";
      joinRoom(client, state, data.room || "general");
    } else if (data.type === "profile") {
      const previousName = state.name;
      state.name = sanitizeText(data.name, 24) || state.name;
      state.color = /^#[0-9a-f]{6}$/i.test(data.color) ? data.color : state.color;
      state.status = sanitizeText(data.status, 40) || "Online";
      if (state.room) {
        if (previousName !== state.name) postRoomMessage(state.room, state, `${previousName} is now ${state.name}.`, null, true);
        broadcastMembers(state.room);
      }
    } else if (data.type === "command") {
      handleChatCommand(client, state, data.text);
    } else if (data.type === "message") {
      if (!state.room) return;
      const text = sanitizeText(data.text, 1_000);
      if (text.startsWith("/")) {
        handleChatCommand(client, state, text);
        return;
      }
      sendRateLimitedMessage(client, state, text, data.replyTo);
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
      if (!state.room || !ALLOWED_REACTIONS.has(data.emoji)) return;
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
