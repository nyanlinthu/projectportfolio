# Setup: connect an agent on a new machine

> Works for any MCP client that starts servers over stdio: Claude Code, Hermes, Codex, and others.
> You can give this file to a coding agent ("follow agent/SETUP.md") or follow it by hand.
> Each client starts the server itself. No HTTP server, no open ports. For one hosted endpoint, see
> `npm run start:http` in the [README](README.md).

## 1. Prerequisites
- Node 20+, `git`, and the Google Cloud CLI (`gcloud`).
  On macOS: `brew install node git && brew install --cask google-cloud-sdk`.
- Optional, only for `render_view` pictures: Google Chrome or Chromium.
- A Firebase project running ProjectPortfolio, and your account must be a member of a workspace in it.

## 2. Get and build the code
```bash
git clone https://github.com/nyanlinthu/projectportfolio.git && cd projectportfolio
npm ci
cd agent && npm ci && npm run build
npm run build:render        # optional, for render_view
```
Check that `agent/dist/stdio.js` exists.

## 3. Google credentials (no key files)
```bash
gcloud auth application-default login
```
Use a Google account with access to your Firebase project. Don't download or copy service-account keys
around. On a shared machine, use `PP_IMPERSONATE_SA` instead (see `src/firestore.ts`).

## 4. One token per agent
```bash
cd agent
export PP_FIREBASE_PROJECT=<your-firebase-project-id>
npm run token -- workspaces --member <your-email>              # find the workspace id
npm run token -- create --workspace <wid> --member <your-email> --label <machine>-<client>
```
Make a separate token for each client on each machine (e.g. `server-claude-code`, `server-hermes`).
Then you can revoke one without affecting the others, and `list_changes` shows which agent made each change.
A token is printed once. Treat it like a password: never commit it.

## 5. Register the server with your client

The command is always `node <repo>/agent/dist/stdio.js`, with two environment variables:
`PP_FIREBASE_PROJECT` and `PP_AGENT_TOKEN`. Use absolute paths, because daemons often lack your shell's PATH.

**Claude Code**
```bash
claude mcp add projectportfolio -s user \
  -e PP_FIREBASE_PROJECT=<project-id> \
  -e PP_AGENT_TOKEN=<token> \
  -- "$(which node)" "$PWD/dist/stdio.js"
```

**Hermes** (`~/.hermes/config.yaml`; merge it into the existing `mcp_servers:`, then restart Hermes)
```yaml
mcp_servers:
  projectportfolio:
    command: /absolute/path/to/node
    args: ["/absolute/path/to/projectportfolio/agent/dist/stdio.js"]
    env:
      PP_FIREBASE_PROJECT: <project-id>
      PP_AGENT_TOKEN: <token>
```
The config file holds a token, so restrict it: `chmod 600 ~/.hermes/config.yaml`.

**Any other MCP client:** use the same command, args and env in its stdio server config.

## 6. Verify
- Ask the agent to call `get_outline` and list your projects.
- `npm run token -- list --workspace <wid>` should show your token with a recent "last used" time.

## 7. Keeping it up to date
The machine keeps running whatever it last built. After new tools land:
```bash
cd projectportfolio && git pull --ff-only && npm ci
cd agent && npm ci && npm run build && (npm run build:render || true)
```
Then restart the clients. On macOS, save this as an executable `Update Agent.command` file to update with a
double-click.

## Revoking access
`npm run token -- revoke --id <prefix>`, or remove the member from the workspace. Either cuts the agent off on
its next call.

## Troubleshooting
| Error | Fix |
|---|---|
| `Set PP_FIREBASE_PROJECT` | The env var is missing in the client config |
| Credentials / permission error | Run step 3 again, or the account lacks access to the project |
| `Unknown token` / refused | Token mistyped, revoked, or the member was removed |
| Tools missing after an update | Rebuild (step 7) and restart the client |
