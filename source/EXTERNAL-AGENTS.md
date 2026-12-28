# Connect external AI agents to ZOQMI (experimental)

This integration is being developed on the `feature/zoqmi-agent-mcp-bridge` branch. It is **not included in the public v1.0.0 installer yet**. Do not use it as a production feature until the branch has been built and tested on Windows.

ZOQMI can expose a local Model Context Protocol (MCP) endpoint so compatible desktop agents can submit a natural-language task to the running ZOQMI app. The bridge is disabled by default and must be explicitly enabled.

## What the bridge exposes

- `zoqmi_status`: reports whether ZOQMI is busy, listening, or waiting for approval.
- `zoqmi_send_command`: submits one natural-language task to ZOQMI's existing command pipeline.
- `zoqmi_stop`: asks ZOQMI to stop its current task or voice session.

The bridge does **not** expose arbitrary shell execution, JavaScript execution, raw screen contents, or direct unvalidated desktop-action steps. Submitted commands go through ZOQMI's existing execution and approval flow. The person at the computer must handle any approval prompt shown by ZOQMI.

## Enable the experimental bridge

1. Close ZOQMI.
2. Open the preferences file in Notepad:
   - `%APPDATA%\ZOQMI\preferences.json`
   - If ZOQMI is reusing an older Opensky data folder: `%APPDATA%\Opensky\preferences.json`
3. If the file already exists, add the property `"mcpEnabled": true` inside its existing JSON object. If it does not exist, create it with this exact content: `{"mcpEnabled": true}`. Preserve all other settings and valid JSON syntax.
4. Save the file and start ZOQMI again.
5. Confirm that `mcp-connection.json` appears in the same folder.

To turn the bridge off, close ZOQMI, remove the `mcpEnabled` property (or set it to `false`), save the JSON file, and restart ZOQMI.

## Local endpoint and credential

When the bridge is running, it listens only on:

`http://127.0.0.1:47821/mcp`

It does not bind to the network interface or accept remote network connections. Requests require a bearer token. The connection file is written inside ZOQMI's application data folder as `mcp-connection.json`.

On a typical Windows installation, check:

- `%APPDATA%\ZOQMI\mcp-connection.json`
- If this installation is reusing an older Opensky data folder: `%APPDATA%\Opensky\mcp-connection.json`

Keep this file private. Anyone who can read its token and reach the same computer can submit commands to ZOQMI. Do not upload it, commit it to GitHub, or paste its contents into a public chat.

## Claude Code

Open PowerShell while ZOQMI is running, then run:

```powershell
$connectionPath = Join-Path $env:APPDATA 'ZOQMI\mcp-connection.json'
if (-not (Test-Path $connectionPath)) {
  $connectionPath = Join-Path $env:APPDATA 'Opensky\mcp-connection.json'
}
$connection = Get-Content -Raw $connectionPath | ConvertFrom-Json
claude mcp add --transport http zoqmi $connection.endpoint --header "Authorization: Bearer $($connection.token)"
```

Then run `claude mcp list` or `/mcp` inside Claude Code to check the connection.

## OpenAI Codex

Open PowerShell while ZOQMI is running. Load the private token into this PowerShell session (do not paste it into a public place):

```powershell
$connectionPath = Join-Path $env:APPDATA 'ZOQMI\mcp-connection.json'
if (-not (Test-Path $connectionPath)) {
  $connectionPath = Join-Path $env:APPDATA 'Opensky\mcp-connection.json'
}
$connection = Get-Content -Raw $connectionPath | ConvertFrom-Json
$env:ZOQMI_MCP_TOKEN = $connection.token
```

Next, open the Codex configuration file:

```powershell
notepad $HOME\.codex\config.toml
```

Add this section to the existing file. Replace the URL with the exact `endpoint` value from `mcp-connection.json`. Do not delete or overwrite other Codex settings.

```toml
[mcp_servers.zoqmi]
url = "http://127.0.0.1:47821/mcp"
bearer_token_env_var = "ZOQMI_MCP_TOKEN"
```

Save the file, then launch Codex CLI from this same PowerShell window so it inherits `ZOQMI_MCP_TOKEN`. Check `codex mcp list` or `/mcp`.

## Troubleshooting

- ZOQMI must be running for the MCP endpoint to respond.
- If the connection file is missing, restart ZOQMI and check its application data folder.
- The endpoint uses local port `47821`. If another application already occupies that port, the bridge will not start; ZOQMI itself should continue to work.
- If you delete `mcp-connection.json`, ZOQMI generates a new token on its next launch. Update the saved Claude Code or Codex credential as well.
- The bridge is opt-in. If the connection file is absent, verify that `mcpEnabled` is set to `true` in `preferences.json` and restart ZOQMI.

## Developer notes

The bridge uses the official MCP TypeScript server and Node transport packages. The endpoint is loopback-only, checks the Host and Origin headers, requires a randomly generated bearer token, limits request size and request rate, and supports the current stateless protocol plus legacy stateful sessions.

Before publishing an installer, run the Windows build and verify:
1. ZOQMI still launches normally when the MCP endpoint cannot bind.
2. Claude Code and Codex can initialize and list all three tools.
3. One safe desktop task is routed through ZOQMI and its existing approval UI.
4. A second task is rejected while the first is running.
5. Stop works, invalid tokens are rejected, and the bridge closes cleanly when ZOQMI exits.
6. The installer contains all required MCP dependencies.
