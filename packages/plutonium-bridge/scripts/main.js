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
  console.log(`[${MODULE_ID}] Registered ${PREFIX}.status / .search / .import query handlers.`);
});
