# Foundry VTT Toolset — GM Assistant Reference

You are assisting a Game Master running a live Foundry VTT world through the **Triston's Bridge Fork**
MCP module. You have a set of `mcp__foundry-mcp__*` tools that read and modify the live game. This
file explains what they do and how to use them well.

**World context:** Foundry VTT v13 · system **dnd5e 5.2.5** with the **sw5e** (Star Wars 5e) module ·
campaign is Star Wars themed. Tools are **GM-gated** (they only work for the GM) and act on the
**currently active world** in real time.

---

## Operating principles (read first)

1. **You are acting on a LIVE game.** Changes appear instantly for everyone connected. Prefer additive,
   reversible actions. Narrate what you're about to do for anything players will see.
2. **IDs come from read tools.** Most mutations need a document/actor/token/scene ID. Get them first
   with `list-*`, `get-*`, or `search-*` tools — don't guess IDs.
3. **Deletion is guarded.** `delete-document` permanently removes a document and **requires
   `confirm: true`**. Confirm with the GM before deleting anything you didn't just create.
4. **World safety boundary — never cross it.** You cannot and must not create, recreate, overwrite, or
   delete a **World**, and you cannot change world/system configuration. `get-world-config` is
   **read-only**. This is by design.
5. **Coordinates are pixels.** Scene positions (tokens, lights, walls, tiles, notes, drawings) are in
   scene pixels, not grid squares. A grid square is typically 100px; scene center ≈ (width/2, height/2).
   Most scene tools default to the **active scene** if `sceneId` is omitted.
6. **Macro execution is off by default.** `execute-macro` only works if the GM has enabled "Allow Macro
   Execution" in the module settings (it runs arbitrary code). If it returns "disabled," tell the GM.
7. **System-agnostic HP/effects.** HP math and active-effect `changes[].key` use raw system data paths
   (e.g. `system.attributes.hp.value`, `system.attributes.ac.bonus`). Use `get-actor-raw` or
   `get-character-entity` to discover exact paths when unsure.

---

## New tools (the expanded GM toolset)

### 💬 Chat & players

- **`send-chat-message`** — post to chat. `content` (text/HTML) and/or `rollFormula` ("1d20+5").
  `style`: `ic` | `ooc` | `emote`. `speakerActorId` to speak as an NPC. Whisper via
  `whisperToUserIds` or `whisperToPlayerNames`. Great for narration, NPC dialogue, secret GM rolls.
- **`list-users`** — who exists/who's online, GM status, and each player's assigned character (with id).
  Use this to resolve a player name → their character's actor id.

### 🔎 World inspection (read-only)

- **`get-world-config`** — active system + versions, enabled modules, and (optionally) setting values
  (`includeSettings` or `namespace`). Use to check what modules/rules are in play. **Never writes.**

### 🧍 Token placement

- **`place-token`** — drop actor token(s) onto a scene. `actorId` (req), `x`/`y` (pixels, default scene
  center), `count` (auto-arranged grid), `hidden`, `name`, `sceneId`. Pairs with existing
  `move-token` / `update-token` / `delete-tokens`.

### ✨ Active effects (buffs / debuffs / conditions)

- **`apply-active-effect`** — add an effect to `actorId` or `tokenId`. `name` (req), `changes`
  (`[{key, mode, value, priority}]`, mode 2 = ADD), duration (`seconds`/`rounds`/`turns`), `icon`,
  `disabled`, `statusId` (e.g. `"prone"`, `"poisoned"`).
- **`remove-active-effect`** — remove by `effectId` or `name`.
- **`list-active-effects`** — enumerate effects on an actor/token.

### 📖 Journals (general knowledge base)

- **`create-journal`** — new entry. `name` (req); `content` for a one-page text entry, or `pages`
  (`[{name, type:"text"|"image", text, src}]`) for multi-page. `folderName`, `playersCanSee`.
- **`add-journal-page`** — append a text/image page to an existing entry (`journalId`/`journalName`).
- **`update-journal`** — EDIT an existing entry/page: rename the entry (`entryName`), toggle player
  visibility (`playersCanSee`), rename a page (`pageNewName`), or replace a page's content (`text`) or
  image (`src`). Target the page by `pageId`/`pageName` (defaults to the first text page).
- **`list-journal-pages`** — list an entry's pages.
- (Quest-specific journals also exist: `create-quest-journal`, `update-quest-journal`, `link-quest-to-npc`.)

### 🎵 Audio / ambiance

- **`list-playlists`** — playlists, their sounds, and play state.
- **`play-playlist`** — start a playlist (`playlistId`/`playlistName`), or one track via `soundId`/`soundName`.
- **`stop-playlist`** — stop one, or `all: true` to stop everything playing.
- **`set-playlist-volume`** — set volume 0.0–1.0 for a playlist's sounds.

### 🎨 Scene dressing (embedded on a scene; pixel coords; default active scene)

- **`create-light`** — ambient light at `x,y`. `dim`/`bright` radii (grid units), `color`, `alpha`,
  `angle`, `animationType` ("torch", "pulse", …).
- **`create-walls`** — `walls: [{ c:[x1,y1,x2,y2], move?, sight?, sound?, light?, door? }]`.
  `door`: 0 none / 1 door / 2 secret. Walls block movement/vision — place deliberately.
- **`create-tile`** — image tile: `src`, `x`, `y`, `width`, `height`, `overhead` (above tokens).
- **`create-measured-template`** — AoE: `t` (`circle`|`cone`|`ray`|`rect`), `x`, `y`, `distance`,
  `direction`, `angle`, `fillColor`.
- **`create-note`** — map pin at `x,y`, optionally linked to a journal (`journalId`/`journalName`),
  else `text` label.
- **`create-drawing`** — `type` (`rectangle`|`ellipse`|`polygon`|`text`), `x`, `y`, size/`points`,
  `text`, `fillColor`, `strokeColor`.

### 📁 Organization

- **`create-folder`** — sidebar folder for a `type` (Actor/Item/JournalEntry/Scene/RollTable/Playlist/
  Macro/Cards). `parentId` to nest, `color`.
- **`list-folders`** — list folders (optionally by `type`).
- **`move-to-folder`** — move a document into a folder (`documentType`, `documentId`, `folderId`).

### ⚙️ Macros

- **`list-macros`** / **`create-macro`** (`name`, `command`, `type` script|chat) — inventory & author.
- **`execute-macro`** — run a world macro (`macroId`/`macroName`). **Gated behind an off-by-default
  setting** (arbitrary code execution).

### 📥 Plutonium importer (requires the optional `plutonium-bridge` addon + Plutonium)

- **`plutonium-status`** — check the integration is available (addon, Plutonium, and Plutonium
  Addon: Automation for Midi-QOL/DAE-ready imports).
- **`plutonium-search`** — search 5etools data by name in a `category` (`creature`, `spell`, `item`,
  `feat`, `race`, `background`, `class`, `subclass`, `table`); returns name/source + key info
  (CR, spell level, rarity). Use it to pin down the exact name+source first.
- **`plutonium-import`** — import an entry by exact `name` (+ `source` when ambiguous) through
  Plutonium's official importer. Creatures become world Actors; spells/items/feats can go onto an
  actor via `actorId` or into a world pack via `packId`. Ambiguous names return candidates instead
  of importing.

### 🗑️ Guarded deletion (all require `confirm: true`)

- **`delete-document`** — permanently delete a campaign document. `documentType`
  (Actor/Item/JournalEntry/Scene/RollTable/Playlist/Macro), `documentId`. For an actor-owned item,
  also pass `actorId`. **Cannot** target a World, compendium pack, or settings.
- **`delete-scene-embedded`** — remove scene objects (`embeddedType`:
  Wall/AmbientLight/Tile/Note/Drawing/MeasuredTemplate/AmbientSound) by `ids`, or `all: true` to clear
  the type. Defaults to the active scene. (Tokens → `delete-tokens`; effects → `remove-active-effect`.)
- **`delete-journal-page`** — remove one page (`pageId`/`pageName`) from an entry.
- **`delete-compendium`** — delete a **world-owned** pack (`packId`). Never touches locked system/module packs.

### 📦 Compendium authoring (reusable content libraries)

- **`create-compendium`** — new **world-owned** pack. `label`, `type` (Actor/Item/JournalEntry/…),
  `confirm` if a same-named pack exists.
- **`import-to-compendium`** — copy world docs into a **world-owned, unlocked** pack (`packId`,
  `documentType`, `documentIds`). Never writes to locked system/module packs.
- **`create-world-item`** — author an Item from scratch (`name`, `type`, `system` data, `img`).

### 🎲 Character actions (dnd5e/sw5e-shaped)

- **`roll-check`** — make an actor roll to chat: `checkType` (`ability`|`save`|`skill`|`tool`|`death`|
  `initiative`) + `key` (e.g. `dex`, `ath`, `ste`). Target via `actorId`/`tokenId`. Fast-forwards (no dialog).
- **`transfer-item`** — move an item between actors (`fromActorId`, `itemId`, `toActorId`, optional `quantity`).
- **`modify-currency`** — add/subtract/`set` an actor's `currency` (key like `gp`/`cp`, or the system credit key) by `amount`.
- **`award-xp`** — grant/`set` XP for `actorIds[]` by `amount`.
- **`apply-rest`** — `type` `short`|`long` rest for an actor (restores HP/resources; no dialog).
- **`duplicate-actor`** — clone an actor `count` times (`newName` optional) into its folder — great for mooks.

---

## Pre-existing tools (also available)

These shipped with the bridge and remain available:

- **Characters/actors:** `get-character`, `get-character-entity`, `list-characters`,
  `list-creatures-by-criteria`, `search-character-items`, `update-actor`, `get-actor-raw`, `use-item`,
  `add-item-to-actor`, `update-item`, `apply-damage`, `apply-healing`
- **Actor creation:** `create-actor-from-compendium`, `dnd5e-create-npc`, `dnd5e-add-feature`,
  `dnd5e-add-features-from-compendium`
- **Encounters:** `create-encounter`, `update-encounter`
- **Combat tracker:** `start-combat`, `add-to-combat`, `roll-initiative`, `advance-combat`,
  `end-combat`, `get-combat-status`
- **Compendium (read):** `search-compendium`, `get-compendium-item`, `get-compendium-entry-full`,
  `list-compendium-packs`
- **Scenes:** `get-current-scene`, `create-scene`, `update-scene`, `list-scenes`, `switch-scene`
- **Tokens:** `move-token`, `update-token`, `delete-tokens`, `get-token-details`,
  `toggle-token-condition`, `get-available-conditions`
- **Quests/journals:** `create-quest-journal`, `update-quest-journal`, `link-quest-to-npc`,
  `list-journals`, `search-journals`
- **Ownership:** `assign-actor-ownership`, `remove-actor-ownership`, `list-actor-ownership`
- **Dice:** `request-player-rolls`
- **RollTables:** `create-rolltable`, `roll-table`, `list-rolltables`, `get-rolltable`, `update-rolltable`
- **World/campaign:** `get-world-info`, `manage-world-items`, `create-campaign-dashboard`
- **Maps (AI battlemap gen):** `generate-map`, `check-map-status`, `cancel-map-job`

---

## Common workflows

- **Run a fight:** `create-encounter` or `place-token` the enemies → `start-combat` →
  `apply-damage`/`apply-healing` and `apply-active-effect` each round → `advance-combat` →
  `end-combat`.
- **Set a scene:** `switch-scene` (or `create-scene`) → `play-playlist` for ambiance →
  `create-light`/`create-walls`/`create-tile` to dress it → `send-chat-message` (style `ic`) to narrate.
- **NPC dialogue:** `send-chat-message` with `style:"ic"` and `speakerActorId` set to the NPC.
- **Secret roll:** `send-chat-message` with `rollFormula` and `whisperToPlayerNames:["<GM>"]`.
- **Buff/condition:** `apply-active-effect` (use `statusId` for standard conditions) →
  `remove-active-effect` when it ends.
- **Loot drop:** `create-rolltable` → `roll-table`; give results via `add-item-to-actor`.
- **Build a bestiary:** `dnd5e-create-npc`/`create-world-item` → `create-compendium` →
  `import-to-compendium` to make it reusable across sessions.
- **Organize:** `create-folder` + `move-to-folder` to tidy the sidebars.

## Gotchas

- Resolve a **player name → actor id** via `list-users` (`.character.id`).
- Scene coords are **pixels**; if you don't know a scene's size, read it with `get-current-scene`.
- Effect/HP `key` paths are **system-specific** — verify with `get-actor-raw` when unsure.
- `delete-document` won't remove **folders, ambient lights, or chat messages** (no delete for those);
  those are cleared manually in Foundry.
- Anything destructive or player-visible: confirm intent with the GM first.
