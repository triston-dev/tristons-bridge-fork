/**
 * Plutonium Bridge — addon for Triston's Bridge Fork (foundry-mcp-bridge).
 *
 * Registers `plutonium-bridge.*` query handlers into CONFIG.queries. The MCP bridge routes any
 * query name over its existing socket, so this module needs no bridge code — it is a passenger.
 *
 * All content flows through Plutonium's OFFICIAL module API (game.modules.get("plutonium").api):
 *   - api.importer.creature.pImportEntry(entry, {actor, isTemp, packId})
 *   - api.importer.spell.pImportEntry(entry, {actor, isTemp, packId})
 *   - api.importer.pGetImporter({prop}) -> importer.pImportEntry(entry[, ImportOpts])
 * Entry data is looked up via Plutonium's global DataUtil loaders. This module ships NO game
 * content — it only drives the importer the GM already installed.
 *
 * All handlers are GM-gated. (c) triston-dev, MIT.
 */

const MODULE_ID = 'plutonium-bridge';
const PREFIX = MODULE_ID;

/** Category registry: how to load data + how to import, per user-facing category name. */
const CATEGORIES = {
  creature: { prop: 'monster', aliases: ['monster', 'npc'] },
  spell: { prop: 'spell', aliases: [] },
  item: { prop: 'item', aliases: ['equipment', 'magicitem'] },
  feat: { prop: 'feat', aliases: [] },
  race: { prop: 'race', aliases: ['species'] },
  background: { prop: 'background', aliases: [] },
  class: { prop: 'class', aliases: [] },
  subclass: { prop: 'subclass', aliases: [] },
  table: { prop: 'table', aliases: ['rolltable'] },
};

function resolveCategory(name) {
  const lc = String(name ?? '').toLowerCase();
  if (CATEGORIES[lc]) return { key: lc, ...CATEGORIES[lc] };
  for (const [key, meta] of Object.entries(CATEGORIES)) {
    if (meta.aliases.includes(lc)) return { key, ...meta };
  }
  throw new Error(`Unknown category "${name}". Valid: ${Object.keys(CATEGORIES).join(', ')}`);
}

function getPlutoniumApi() {
  const mod = game.modules.get('plutonium');
  if (!mod?.active) throw new Error('Plutonium is not active in this world');
  if (!mod.api?.importer)
    throw new Error('Plutonium module API not available (requires Plutonium 2.x)');
  return mod.api;
}

function gmGate() {
  if (!game.user?.isGM) return { error: 'Access denied', success: false };
  return null;
}

/** Load all entries for a category, using a strategy chain across DataUtil conventions. */
async function loadEntries(prop) {
  // Items: use the fully-built list (merges base items, groups, and magic variants)
  if (prop === 'item' && typeof globalThis.Renderer?.item?.pBuildList === 'function') {
    const list = await Renderer.item.pBuildList();
    if (Array.isArray(list) && list.length) return list;
  }
  const du = globalThis.DataUtil?.[prop];
  // Strategy 1: pLoadAll (monsters, spells, items, ...)
  if (du && typeof du.pLoadAll === 'function') {
    const all = await du.pLoadAll();
    if (Array.isArray(all) && all.length) return all;
  }
  // Strategy 2: loadJSON -> flatten the prop arrays out of the result object
  if (du && typeof du.loadJSON === 'function') {
    const json = await du.loadJSON();
    if (Array.isArray(json)) return json;
    if (json && typeof json === 'object') {
      const direct = json[prop];
      if (Array.isArray(direct) && direct.length) return direct;
      const arrays = Object.values(json).filter(Array.isArray);
      if (arrays.length) return arrays.flat();
    }
  }
  throw new Error(`Could not load data for "${prop}" (no pLoadAll/loadJSON strategy worked)`);
}

/** Case-insensitive candidate matching with optional source filter. */
function findCandidates(entries, { name, source, isExact }) {
  const lcName = String(name ?? '').toLowerCase();
  const lcSource = source ? String(source).toLowerCase() : null;
  let list = entries.filter(e => {
    const en = String(e?.name ?? '').toLowerCase();
    const match = isExact ? en === lcName : en.includes(lcName);
    if (!match) return false;
    if (lcSource && String(e?.source ?? '').toLowerCase() !== lcSource) return false;
    return true;
  });
  // Exact-name matches first, then alphabetical
  list.sort((a, b) => {
    const ax = String(a.name).toLowerCase() === lcName ? 0 : 1;
    const bx = String(b.name).toLowerCase() === lcName ? 0 : 1;
    return ax - bx || String(a.name).localeCompare(String(b.name));
  });
  return list;
}

/** Small, category-aware summary of an entry for search results. */
function summarizeEntry(catKey, e) {
  const out = { name: e.name, source: e.source ?? null, page: e.page ?? null };
  try {
    if (catKey === 'creature') {
      out.cr = e.cr?.cr ?? e.cr ?? null;
      out.type = typeof e.type === 'string' ? e.type : (e.type?.type ?? null);
      out.size = Array.isArray(e.size) ? e.size.join(',') : (e.size ?? null);
    } else if (catKey === 'spell') {
      out.level = e.level ?? null;
      out.school = e.school ?? null;
    } else if (catKey === 'item') {
      out.type = e.type ?? null;
      out.rarity = e.rarity ?? null;
    } else if (catKey === 'class' || catKey === 'subclass') {
      out.className = e.className ?? null;
    }
  } catch (_) {
    /* summaries are best-effort */
  }
  return out;
}

/** Extract created-document info from a Plutonium ImportSummary, defensively. */
function summarizeImport(summary) {
  const out = { status: null, documents: [] };
  try {
    out.status = summary?._status ?? summary?.status ?? null;
    const primary =
      typeof summary?.getPrimaryDocument === 'function' ? summary.getPrimaryDocument() : null;
    const docs = [];
    if (primary) docs.push(primary);
    const imported = summary?._imported ?? [];
    for (const meta of imported) {
      const d = meta?.document ?? meta?._document ?? null;
      if (d && !docs.includes(d)) docs.push(d);
    }
    out.documents = docs.map(d => ({
      id: d.id,
      name: d.name,
      documentType: d.documentName,
      folder: d.folder?.name ?? null,
      uuid: d.uuid ?? null,
    }));
  } catch (_) {
    /* defensive */
  }
  return out;
}

async function importOne(api, cat, entry, { actorId, packId, isTemp }) {
  const actor = actorId ? game.actors.get(actorId) : null;
  if (actorId && !actor) throw new Error(`Actor ${actorId} not found`);

  // Convenience wrappers (they construct ImportOpts + run pInit internally)
  if (cat.key === 'creature' || cat.key === 'spell') {
    const opts = {};
    if (actor) opts.actor = actor;
    if (packId) opts.packId = packId;
    if (isTemp) opts.isTemp = true;
    return api.importer[cat.key].pImportEntry(entry, opts);
  }

  // Generic path: initialized importer + optional ImportOpts
  const importer = await api.importer.pGetImporter({ prop: cat.prop });
  if (!importer) throw new Error(`Plutonium has no importer for "${cat.prop}"`);
  if (actor || packId || isTemp) {
    const pack = packId ? game.packs.get(packId) : null;
    if (packId && !pack) throw new Error(`Pack ${packId} not found`);
    const ImportOpts = api.importer.ImportOpts;
    return importer.pImportEntry(entry, new ImportOpts({ actor, pack, isTemp: !!isTemp }));
  }
  return importer.pImportEntry(entry);
}

/* -------------------------------------------------------------------------- */
/* Query handlers                                                             */
/* -------------------------------------------------------------------------- */

async function handleStatus(_data) {
  const denied = gmGate();
  if (denied) return denied;
  const plutonium = game.modules.get('plutonium');
  const paa = game.modules.get('plutonium-addon-automation');
  return {
    success: true,
    plutonium: {
      active: !!plutonium?.active,
      version: plutonium?.version ?? null,
      apiAvailable: !!plutonium?.api?.importer,
    },
    automation: { active: !!paa?.active, version: paa?.version ?? null },
    categories: Object.keys(CATEGORIES),
  };
}

async function handleSearch(data) {
  const denied = gmGate();
  if (denied) return denied;
  getPlutoniumApi(); // validates plutonium presence
  const cat = resolveCategory(data.category);
  if (!data.query) throw new Error('query is required');
  const entries = await loadEntries(cat.prop);
  const candidates = findCandidates(entries, {
    name: data.query,
    source: data.source,
    isExact: false,
  });
  const limit = Math.max(1, Math.min(50, Number(data.limit ?? 25)));
  return {
    success: true,
    category: cat.key,
    total: candidates.length,
    results: candidates.slice(0, limit).map(e => summarizeEntry(cat.key, e)),
  };
}

async function handleImport(data) {
  const denied = gmGate();
  if (denied) return denied;
  const api = getPlutoniumApi();
  const cat = resolveCategory(data.category);
  if (!data.name) throw new Error('name is required');

  const entries = await loadEntries(cat.prop);
  let candidates = findCandidates(entries, { name: data.name, source: data.source, isExact: true });
  if (!candidates.length) {
    // fall back to substring match so near-misses give useful disambiguation
    candidates = findCandidates(entries, { name: data.name, source: data.source, isExact: false });
    if (!candidates.length)
      throw new Error(
        `No ${cat.key} found matching "${data.name}"${data.source ? ` (source ${data.source})` : ''}`
      );
    return {
      success: false,
      needsDisambiguation: true,
      message: `No exact match for "${data.name}". Close matches below — re-call with an exact name (and source).`,
      candidates: candidates.slice(0, 10).map(e => summarizeEntry(cat.key, e)),
    };
  }
  if (candidates.length > 1 && !data.source) {
    const sources = [...new Set(candidates.map(e => e.source))];
    if (sources.length > 1) {
      return {
        success: false,
        needsDisambiguation: true,
        message: `"${data.name}" exists in multiple sources — re-call with a source.`,
        candidates: candidates.slice(0, 10).map(e => summarizeEntry(cat.key, e)),
      };
    }
  }

  const entry = candidates[0];
  const summary = await importOne(api, cat, entry, {
    actorId: data.actorId,
    packId: data.packId,
    isTemp: !!data.isTemp,
  });
  const result = summarizeImport(summary);
  console.log(`[${MODULE_ID}] Imported ${cat.key} "${entry.name}" (${entry.source})`, result);
  return {
    success: true,
    category: cat.key,
    entry: { name: entry.name, source: entry.source ?? null },
    ...result,
  };
}

/* -------------------------------------------------------------------------- */
/* Homebrew bulk import (5etools-format JSON -> world compendium)             */
/*                                                                            */
/* Verified behaviour (see PLUTONIUM-IMPORT-BRIDGE-SPEC): ImportOpts.pack     */
/* targets a compendium; ImportOpts.isDataOnly is a no-write dry run;         */
/* entry.__prop must be set; pImportEntry NEVER dedupes on pack targets, so   */
/* idempotency (replace/skip-existing) is enforced here.                      */
/* -------------------------------------------------------------------------- */

/** prop -> compendium document type */
const PROP_PACK_TYPE = {
  monster: 'Actor',
  table: 'RollTable',
  tableGroup: 'RollTable',
};
function packTypeForProp(prop) {
  return PROP_PACK_TYPE[prop] ?? 'Item';
}

async function ensureHomebrewPack({ packId, createPack, packType, label }) {
  let pack = game.packs.get(packId);
  if (!pack) {
    if (!createPack) throw new Error(`Pack "${packId}" not found (createPack is false)`);
    const name = packId.startsWith('world.') ? packId.slice('world.'.length) : packId;
    const CC =
      globalThis.CompendiumCollection ??
      globalThis.foundry?.documents?.collections?.CompendiumCollection;
    if (!CC?.createCompendium) throw new Error('CompendiumCollection.createCompendium unavailable');
    pack = await CC.createCompendium({
      type: packType,
      label: label || name,
      name,
      package: 'world',
      packageType: 'world',
    });
  }
  const pkgType = pack.metadata?.packageType ?? pack.metadata?.package;
  if (pkgType && pkgType !== 'world') throw new Error(`Pack "${packId}" is not world-owned`);
  if (pack.metadata?.type !== packType) {
    throw new Error(
      `Pack "${packId}" holds ${pack.metadata?.type}, but this content needs ${packType}`
    );
  }
  if (pack.locked) await pack.configure({ locked: false });
  return pack;
}

/**
 * Phase 1 of a bulk import: ensure the pack exists/unlocked, register homebrew sources, and
 * apply the dedupe mode (replace deletes stale docs; skip-existing reports existing names).
 */
async function handleHomebrewBegin(data) {
  const denied = gmGate();
  if (denied) return denied;
  getPlutoniumApi();
  const {
    packId,
    createPack = true,
    packType,
    label,
    mode = 'replace',
    sources = [],
    names = [],
    ensurePack = true,
    loadAsBrew = false,
    brewName = 'homebrew.json',
    brewJson = null,
  } = data;
  if (!packId || !packType) throw new Error('packId and packType are required');

  // Register the whole file as a Plutonium brew so DataLoader can resolve cross-references
  // (required for class/subclass imports). pAddBrewsFromFiles accepts plain {name, json}.
  let brewLoaded = false;
  if (loadAsBrew && brewJson && globalThis.BrewUtil2?.pAddBrewsFromFiles) {
    await globalThis.BrewUtil2.pAddBrewsFromFiles([{ name: brewName, json: brewJson }]);
    brewLoaded = true;
  }

  if (!ensurePack) {
    return {
      success: true,
      packId,
      deleted: 0,
      existingNames: [],
      sourcesRegistered: 0,
      brewLoaded,
    };
  }

  const pack = await ensureHomebrewPack({ packId, createPack, packType, label });

  // Source registration (best-effort; labels/colors only — not required for conversion)
  let sourcesRegistered = 0;
  if (Array.isArray(sources) && sources.length && globalThis.BrewUtil2?.pAddSource) {
    for (const src of sources) {
      try {
        if (!globalThis.BrewUtil2.hasSourceJson?.(src.json)) {
          await globalThis.BrewUtil2.pAddSource(src);
          sourcesRegistered++;
        }
      } catch (e) {
        console.warn(`[${MODULE_ID}] source registration failed for ${src?.json}:`, e);
      }
    }
  }

  const sourceJsons = new Set(
    (sources ?? []).map(s => String(s?.json ?? '').toLowerCase()).filter(Boolean)
  );
  const nameSet = new Set((names ?? []).map(n => String(n).toLowerCase()));

  let index;
  try {
    index = await pack.getIndex({ fields: ['flags', 'name'] });
  } catch (_) {
    index = await pack.getIndex();
  }
  const matches = [...index].filter(e => {
    const flagSrc = String(
      e.flags?.plutonium?.source ?? e.flags?.plutonium?.propDroppable?.source ?? ''
    ).toLowerCase();
    if (flagSrc && sourceJsons.has(flagSrc)) return true;
    return nameSet.has(String(e.name ?? '').toLowerCase());
  });

  let deleted = 0;
  const existingNames = [];
  if (mode === 'replace' && matches.length) {
    const ids = matches.map(e => e._id);
    await pack.documentClass.deleteDocuments(ids, { pack: pack.collection });
    deleted = ids.length;
  } else if (mode === 'skip-existing') {
    for (const e of matches) existingNames.push(e.name);
  }

  return {
    success: true,
    packId: pack.collection,
    deleted,
    existingNames,
    sourcesRegistered,
    brewLoaded,
  };
}

/**
 * Phase 2: convert + import one chunk of raw 5etools entries into the pack.
 * dryRun uses isDataOnly (converts, creates nothing).
 */
async function handleHomebrewImport(data) {
  const denied = gmGate();
  if (denied) return denied;
  const api = getPlutoniumApi();
  const { prop, packId, entries, dryRun = false } = data;
  if (!prop || !Array.isArray(entries) || !entries.length)
    throw new Error('prop and entries[] are required');

  let pack = null;
  if (!dryRun) {
    pack = game.packs.get(packId);
    if (!pack) throw new Error(`Pack "${packId}" not found`);
  }

  const importer = await api.importer.pGetImporter({ prop });
  if (!importer) throw new Error(`Plutonium has no importer for prop "${prop}"`);
  if (typeof importer.pInit === 'function') await importer.pInit(); // idempotent

  const ImportOpts = api.importer.ImportOpts;
  const out = { success: true, prop, created: 0, errors: [], sampleNames: [] };
  for (let ent of entries) {
    try {
      ent.__prop = prop;
      // Raw subclasses route into ImporterClass's stub-class dead end. Emptying
      // subclassFeatures triggers its dereferenced-entry branch, which re-fetches the raw
      // subclass + parent class from the DataLoader cache (populated via loadAsBrew in the
      // begin phase) and runs the real subclass import — features ride along.
      if (prop === 'subclass') {
        ent = { ...ent, __prop: prop, subclassFeatures: [] };
      }
      const io = new ImportOpts();
      if (dryRun) io.isDataOnly = true;
      else io.pack = pack;
      const summary = await importer.pImportEntry(ent, io, {});
      const importedList = summary?.imported ?? summary?._imported ?? [];
      const n = importedList.length || (dryRun ? 1 : 0);
      out.created += n;
      if (out.sampleNames.length < 5) out.sampleNames.push(ent.name);
    } catch (e) {
      out.errors.push({
        name: ent?.name ?? '?',
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* Registration                                                               */
/* -------------------------------------------------------------------------- */

function wrap(fn) {
  return async data => {
    try {
      return await fn(data ?? {});
    } catch (e) {
      console.error(`[${MODULE_ID}]`, e);
      throw new Error(e instanceof Error ? e.message : String(e));
    }
  };
}

Hooks.once('ready', () => {
  if (!game.modules.get('foundry-mcp-bridge')?.active) {
    console.warn(
      `[${MODULE_ID}] foundry-mcp-bridge is not active — queries registered but unreachable.`
    );
  }
  CONFIG.queries[`${PREFIX}.status`] = wrap(handleStatus);
  CONFIG.queries[`${PREFIX}.search`] = wrap(handleSearch);
  CONFIG.queries[`${PREFIX}.import`] = wrap(handleImport);
  CONFIG.queries[`${PREFIX}.homebrewBegin`] = wrap(handleHomebrewBegin);
  CONFIG.queries[`${PREFIX}.homebrewImport`] = wrap(handleHomebrewImport);
  console.log(
    `[${MODULE_ID}] Registered ${PREFIX}.status / .search / .import / .homebrewBegin / .homebrewImport query handlers.`
  );
});
