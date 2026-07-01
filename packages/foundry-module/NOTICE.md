# NOTICE

This project is a **fork** of [foundry-vtt-mcp](https://github.com/adambdooley/foundry-vtt-mcp)
by **Adam Dooley**, used under the MIT License.

- Original work: © 2025 Adam Dooley — https://github.com/adambdooley/foundry-vtt-mcp
- License: MIT — see [`LICENSE`](LICENSE), retained unchanged.

The MIT License permits use, modification, and redistribution provided the original copyright and
permission notice are retained. They are retained in full in `LICENSE`. This fork is not affiliated
with or endorsed by the original author.

## What this fork adds

On top of upstream **v0.8.2**, this fork significantly expands the Game-Master toolset with
additional MCP tools — combat, scenes & scene dressing, actor/item mutation, active effects,
chat & player messaging, token placement, journals, rolltables, audio/playlists, macros,
compendium authoring, and confirmation-guarded deletes. Every mutating tool is **GM-gated**.
See the README / CHANGELOG for the authoritative, up-to-date tool list.

### Safety boundary

The bridge operates only **inside an already-active Foundry world**. It never creates, recreates,
overwrites, or deletes a **World**, and never mutates world- or system-level configuration
(world config is read-only). Destructive document tools require an explicit `confirm` flag.

Fork additions © 2026 triston-dev (https://github.com/triston-dev), released under the same MIT
License as the original.
