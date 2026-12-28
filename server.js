"use strict";

const path = require("node:path");
const http = require("node:http");
const express = require("express");
const { createBareServer } = require("@tomphttp/bare-server-node");

const app = express();
const server = http.createServer(app);
const bare = createBareServer("/bare/");
const port = Number.parseInt(process.env.PORT || "3000", 10);
const publicDirectory = path.join(__dirname, "public");
const ultravioletDirectory = path.join(
  __dirname,
  "node_modules",
  "@titaniumnetwork-dev",
  "ultraviolet",
  "dist",
);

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

server.on("close", () => bare.close());
