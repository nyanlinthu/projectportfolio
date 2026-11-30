# Mac mini: give Claude Code + Hermes access to ProjectPortfolio

> Hand this file to Claude Code on the Mac mini: "follow agent/MAC-MINI-SETUP.md".
> Scope: only the mini's Claude Code and Hermes. The laptop's setup is untouched.
> Each client launches the MCP server itself over stdio. No HTTP server, no open ports.

## Instructions for Claude Code (on the mini)

Do these in order. Stop and ask Nyan only where marked **ASK**.

### 1. Prerequisites
- Check `node -v` is 20 or newer, and that `git` and `gcloud` exist. If any are missing, install with Homebrew
  (`brew install node git`, `brew install --cask google-cloud-sdk`).
- Optional, only for `render_view` pictures: Google Chrome installed in `/Applications`.

### 2. Get and build the code
```bash
cd ~ && git clone https://github.com/nyanlinthu/projectportfolio.git   # skip if already cloned; else git pull
cd ~/projectportfolio && npm ci
cd agent && npm ci && npm run build
npm run build:render        # optional, for render_view
```
Confirm `~/projectportfolio/agent/dist/stdio.js` exists.

### 3. Google credentials (no key files)
**ASK** Nyan to run this in the prompt himself (it opens a browser):
```
! gcloud auth application-default login
```
The Google account must have access to Firebase project `flowboard-pm`.
Do not create, download or copy any service-account key.

### 4. Mint two tokens (one per agent)
```bash
cd ~/projectportfolio/agent
export PP_FIREBASE_PROJECT=flowboard-pm
npm run token -- workspaces --member <Nyan's Google email>     # ASK for the email, pick the workspace id
npm run token -- create --workspace <wid> --member <email> --label mini-claude-code
npm run token -- create --workspace <wid> --member <email> --label mini-hermes
```
Each token is printed once. Do not write it to any file in the repo, do not commit it,
and do not echo it again afterwards.

### 5. Register with Claude Code (user scope)
```bash
claude mcp add projectportfolio -s user \
  -e PP_FIREBASE_PROJECT=flowboard-pm \
  -e PP_AGENT_TOKEN=<mini-claude-code token> \
  -- "$(which node)" "$HOME/projectportfolio/agent/dist/stdio.js"
```

### 6. Register with Hermes
Edit `~/.hermes/config.yaml`. Merge into the existing `mcp_servers:` key; don't overwrite other servers.
Use absolute paths, because Hermes may not have Homebrew on its PATH:
```yaml
mcp_servers:
  projectportfolio:
    command: /opt/homebrew/bin/node          # output of `which node`
    args: ["/Users/<user>/projectportfolio/agent/dist/stdio.js"]
    env:
      PP_FIREBASE_PROJECT: flowboard-pm
      PP_AGENT_TOKEN: <mini-hermes token>
```
Then `chmod 600 ~/.hermes/config.yaml` and restart Hermes (gateway too, if it runs one).

### 7. Verify by doing
- Claude Code: `claude mcp list` should show `projectportfolio` as connected. Then call `get_outline` once and
  report the project names.
- Hermes: ask it "list my projects in projectportfolio" and confirm it answers from the tool.
- `npm run token -- list --workspace <wid>` should show both tokens with a recent "last used" time.

### 8. Create the update button
Write `~/Desktop/Update ProjectPortfolio Agent.command`, then `chmod +x` it:
```bash
#!/bin/zsh
set -e
cd ~/projectportfolio && git pull --ff-only && npm ci
cd agent && npm ci && npm run build && (npm run build:render || true)
echo "Updated. Restart Claude Code sessions and Hermes to load new tools."
read -k1 "?Press any key to close"
```
Nyan double-clicks it after he adds tools on the laptop and pushes. Otherwise the mini keeps running the
old tools without any warning.

## Notes
- The server acts with that member's rights. Removing the member, or running
  `npm run token -- revoke --id <prefix>`, cuts the agent off right away.
- If it fails with `Set PP_FIREBASE_PROJECT`, the env var is missing. If it's a credentials error, rerun step 3.
