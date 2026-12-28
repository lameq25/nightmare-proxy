# Nightmare Proxy

A dark, tabbed browser-style web proxy built with Express, Ultraviolet, and Bare Server. Nightmare includes four color themes, a Google/DuckDuckGo/Brave search selector, multiple in-app tabs, persistent bookmarks, a searchable games hub with five playable HTML5 games, an app launcher, tab cloaking, and a configurable panic key. Real-time community chat shares the existing HTTP listener through a dedicated `/chat-ws` WebSocket endpoint.

## Run locally

Requires Node.js 18 or newer.

```sh
npm install && npm start
```

Open [http://localhost:3000](http://localhost:3000). Check the server with:

```sh
curl http://localhost:3000/health
```

## GitHub Codespaces

Open the project in a Codespace, then run:

```sh
npm install && npm start
```

In the **Ports** panel, open port `3000` in a browser. Make the port private unless you intentionally want to share access.

## Deploy to Render

Create a new **Web Service** from this repository and configure:

- **Runtime:** Node
- **Build command:** `npm install`
- **Start command:** `npm start`

Render supplies `PORT`; the server listens on that port. After deployment, use the service URL over HTTPS.

## Deploy to Koyeb

Create an app from the repository using the Node.js buildpack. Set the run command to `npm start`; Koyeb provides the `PORT` environment variable. The service exposes the browser at the generated HTTPS URL.

## Notes

This app forwards browser traffic to websites you choose. Keep a public deployment private or protect it with your host's access-control features; an unrestricted public proxy can be abused. Bare Server blocks local/private destination IPs by default. The about:blank option embeds the Nightmare interface in a blank window; tab cloaking only changes the interface's title and favicon.

Chat runs on the existing HTTP listener at `/chat-ws`; Ultraviolet's Bare WebSockets remain routed separately. The Discord-style channels include read-only `#rules`, `#announcements`, and `#updates`, plus social and support channels. Use `/join <room>` to create or enter a custom room.

Common chat commands: `/nick <name>`, `/status <text>`, `/avatar <image_url>`, `/banner <image_url>`, `/shrug`, `/roll [dice]d[sides]`, `/clear`, and `/help`. Owner authentication is `/dev <password>`; set `ADMIN_PASSWORD` in the host environment before deployment (the local fallback is `nightmare-owner`). Owner and Mod commands cover moderation, channel locking/slowmode, announcements, role badges, and room cleanup. NIGHTMARE AI auto-moderation is enabled by default; staff can use `/automod on|off`, `/automod strict|normal|chill`, `/strikes <user>`, and `/clearstrikes <user>`. It tracks spam strikes in memory and automatically decays them after ten minutes. Do not expose an unrestricted public chat deployment: user roles, bans, timeouts, strike counts, and messages are kept in memory and reset when the server restarts. The server applies per-connection message rate limits, sanitizes input, and caps room history and room count.
