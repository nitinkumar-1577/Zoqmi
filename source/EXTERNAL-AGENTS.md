# External AI agents (MCP)

ZOQMI includes an optional local Model Context Protocol (MCP) bridge for compatible MCP clients. The bridge is **off by default**. It connects an agent to an already installed and running ZOQMI desktop app on the same Windows computer.

The bridge is not a remote-control service and does not expose arbitrary shell or JavaScript execution. Submitted commands are routed through ZOQMI's existing command pipeline and approval UI.

## Enable the bridge

1. Start ZOQMI.
2. Open **Settings**.
3. Find **External AI Agents**.
4. Turn on **Allow external AI agents**.
5. Use **Show connection file** to open the folder containing `mcp-connection.json`.

When enabled, ZOQMI writes the connection details to its application data folder. Depending on whether the installation is using the legacy Opensky data folder, the file is normally at one of these locations:

- `%APPDATA%\ZOQMI\mcp-connection.json`
- `%APPDATA%\Opensky\mcp-connection.json`

The file contains a private bearer token. **Do not share it, upload it, commit it to GitHub, or paste it into a public chat.** Anyone who can read the token and reach the same computer can submit commands to ZOQMI.

To disable the bridge, turn off **Allow external AI agents** in ZOQMI Settings. ZOQMI closes the local server and removes the generated connection file.

## Local endpoint and tools

The bridge listens only on loopback:

```text
http://127.0.0.1:47821/mcp
```

It requires the bearer token from `mcp-connection.json` and exposes these tools:

- `zoqmi_status` — reports whether ZOQMI is busy, listening, or waiting for approval.
- `zoqmi_send_command` — submits one natural-language task to ZOQMI's normal command pipeline.
- `zoqmi_stop` — requests that ZOQMI stop its current task or voice session.

The bridge does not expose raw screen contents, arbitrary shell execution, or direct unvalidated desktop-action steps. A person at the computer may still need to approve actions in the ZOQMI window.

## Claude Code

With ZOQMI running and the bridge enabled, open PowerShell and run:

```powershell
$connectionPath = Join-Path $env:APPDATA 'ZOQMI\mcp-connection.json'
if (-not (Test-Path $connectionPath)) {
  $connectionPath = Join-Path $env:APPDATA 'Opensky\mcp-connection.json'
}
$connection = Get-Content -Raw $connectionPath | ConvertFrom-Json
claude mcp add --transport http zoqmi $connection.endpoint --header "Authorization: Bearer $($connection.token)"
```

Then check the connection with `claude mcp list` or `/mcp` inside Claude Code.

## OpenAI Codex CLI

With ZOQMI running and the bridge enabled, open PowerShell and run:

```powershell
$connectionPath = Join-Path $env:APPDATA 'ZOQMI\mcp-connection.json'
if (-not (Test-Path $connectionPath)) {
  $connectionPath = Join-Path $env:APPDATA 'Opensky\mcp-connection.json'
}
$connection = Get-Content -Raw $connectionPath | ConvertFrom-Json
$env:ZOQMI_MCP_TOKEN = $connection.token
```

Open the Codex configuration file:

```powershell
notepad $HOME\.codex\config.toml
```

Add this section without deleting or replacing existing settings. Use the exact endpoint value from `mcp-connection.json` if it differs:

```toml
[mcp_servers.zoqmi]
url = "http://127.0.0.1:47821/mcp"
bearer_token_env_var = "ZOQMI_MCP_TOKEN"
```

Launch Codex CLI from the same PowerShell window so it inherits `ZOQMI_MCP_TOKEN`. Check with `codex mcp list` or `/mcp`.

## Security design

The bridge:

- Binds to `127.0.0.1`, not a LAN or public network interface.
- Requires a randomly generated bearer token.
- Checks Host and Origin headers.
- Limits request body size and request rate.
- Routes commands through ZOQMI's existing safety and approval flow.
- Is opt-in and can be disabled from ZOQMI Settings.

Keep the connection file private. Disabling the bridge removes the generated connection file; enabling it again creates or reuses a valid local token.

## Agensi marketplace compatibility

The ZOQMI MCP bridge and an Agensi marketplace skill are different things:

- The bridge is a local MCP server that requires ZOQMI to be installed and running on the buyer's computer.
- Agensi accepts ZIP skill packages containing one or more valid `SKILL.md` files and supporting text/code files.
- Agensi's packaging rules reject executable application files and do not distribute a Windows installer or install a local desktop app for the buyer.

Therefore, the existing ZOQMI Windows installer/MCP bridge is **not itself an Agensi listing package**. A listing would need to be a separate, accurately scoped agent skill that works within Agensi's delivery model; it must not claim to install or distribute ZOQMI. See [Agensi package requirements](https://www.agensi.io/docs/packaging) and [Agensi's current Terms](https://www.agensi.io/terms).

## Troubleshooting

- ZOQMI must be running and **Allow external AI agents** must be enabled.
- If the connection file is missing, open Settings and use **Show connection file** after enabling the bridge.
- If port `47821` is already occupied, the bridge cannot start; ZOQMI should show an error and remain usable without the bridge.
- If the token file is deleted while the bridge is running, disable and re-enable the bridge to regenerate connection details, then update the client configuration.
- If you disable the bridge, remove the corresponding MCP server entry from the external client's configuration if you no longer want that client to try connecting.

## Release verification still required

A successful source-level test or release build does not replace a real packaged-app test. Before describing the integration as fully verified for end users, test the actual Windows installer on a clean Windows account:

1. Install and launch ZOQMI with the bridge disabled; confirm ordinary app startup works.
2. Enable the bridge from Settings and confirm **Show connection file** opens the correct file.
3. Connect a compatible MCP client and confirm it can list all three tools.
4. Run one harmless, user-authorized task and confirm the normal ZOQMI approval UI is respected.
5. Confirm a second task is rejected while the first is running.
6. Confirm stop works, invalid tokens are rejected, and disabling the bridge closes the endpoint and removes the connection file.
7. Repeat after a clean install/update to confirm the packaged installer contains and loads the required MCP dependencies.
