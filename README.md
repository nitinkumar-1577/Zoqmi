<p align="center">
  <img src="zoqmi-logo.png" alt="Zoqmi Logo" width="180">
</p>

# ZOQMI

**An AI-powered desktop assistant for Windows.**

## Download

The latest published Windows release is **ZOQMI v1.2.0**.

- [Download the latest Windows installer](https://github.com/nitinkumar-1577/Zoqmi/releases/latest)
- [View all releases](https://github.com/nitinkumar-1577/Zoqmi/releases)

For v1.2.0, the release includes `ZOQMI-1.2.0-win-x64-Setup.exe` and `ZOQMI-1.2.0-win-x64-Setup.zip`.

## Install and run

1. Open the [latest release page](https://github.com/nitinkumar-1577/Zoqmi/releases/latest).
2. Download `ZOQMI-1.2.0-win-x64-Setup.exe` from **Assets** (or the matching installer asset shown for the latest release).
3. Run the installer and follow the setup prompts.
4. Start ZOQMI from the Start menu or desktop shortcut.

## About

ZOQMI is an AI-powered desktop assistant for Windows. It accepts voice and text requests and routes desktop actions through its existing safety and approval flow.

## External AI agents (MCP)

ZOQMI includes an optional local Model Context Protocol (MCP) bridge for compatible clients. It is disabled until the user enables **Allow external AI agents** in ZOQMI Settings. The bridge exposes status, command submission, and stop tools; commands continue through ZOQMI's normal execution and approval flow.

See [External AI Agents](source/EXTERNAL-AGENTS.md) for setup, security notes, and current limitations.

**Important:** The MCP bridge connects an agent to an already installed and running copy of ZOQMI on the same computer. It does not turn the Windows desktop application or installer into an Agensi marketplace skill. Agensi listings are skill packages built around `SKILL.md`; they do not distribute Windows installers or executable desktop applications.

## Releases

See the [Releases page](https://github.com/nitinkumar-1577/Zoqmi/releases) for downloads and version notes.
