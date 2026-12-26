#!/usr/bin/env node
'use strict';

/**
 * knowledge-graph.js — Zero-LLM Unified Code + Workflow Knowledge Graph.
 *
 * Indexes both code structure (files, exports, symbol line ranges, imports)
 * and repo workflows (skills, scheduled jobs, package.json facade scripts,
 * data/ collections via db.js, and docs/ guides) into a queryable graph
 * stored via packages/jobs-runtime/lib/db.js under data/cache/knowledge-graph/.
 *
 * Designed to cut agent token consumption by replacing multi-file grep/read
 * exploration with compact, line-anchored graph queries.
 */

const fs = require('fs');
const path = require('path');

const {
  walkAllFiles,
  buildAdjacency,
  discoverPackageScriptRoots,
  discoverSkillRegistryRoots,
  findDataLayerConsumers,
  analyzeDataDirectory,
} = require('./reachability-graph');

const db = require('../packages/jobs-runtime/lib/db');

const ROOT_DIR = path.resolve(__dirname, '..');
const KG_DIR_NAME = 'knowledge-graph';
const CODE_EXTENSIONS = new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx']);

/**
 * @typedef {Object} SymbolRange
 * @property {string} name
 * @property {'function'|'class'|'export'} kind
 * @property {number} startLine
 * @property {number} endLine
 */

/**
 * @typedef {Object} KnowledgeGraphNode
 * @property {string} id - Canonical node ID (e.g. `file:stock-api/src/clients/StockscansClient.js`, `skill:gainers-signal`, `job:daily-gainers-signal-stockmarket`, `script:daily-gainers-digest`, `doc:docs/ARCHITECTURE.md`, `data:runs`).
 * @property {'file'|'skill'|'job'|'script'|'doc'|'data'} type
 * @property {string} label
 * @property {string} community
 * @property {string} [path]
 * @property {string} [description]
 * @property {string} [command]
 * @property {SymbolRange[]} [symbols]
 * @property {Array<{title: string, line: number}>} [sections]
 * @property {number} [inDegree]
 * @property {number} [outDegree]
 */

/**
 * @typedef {Object} KnowledgeGraphEdge
 * @property {string} from
 * @property {string} to
 * @property {'IMPORTS'|'INVOKES_SCRIPT'|'USES_SKILL'|'READS_OR_WRITES_DATA'|'DOCUMENTS'|'TARGETS_FILE'} relation
 */

/**
 * @typedef {Object} KnowledgeGraph
 * @property {string} generatedAt
 * @property {number} buildMs
 * @property {Object<string, KnowledgeGraphNode>} nodes
 * @property {KnowledgeGraphEdge[]} edges
 * @property {Object<string, {count: number, hubs: string[]}>} communities
 * @property {Array<{id: string, type: string, degree: number, inDegree: number, outDegree: number}>} godNodes
 */

/**
 * Return the community/subsystem name for a repo-relative path.
 * @param {string} relPath
 * @returns {string}
 */
function classifyCommunity(relPath) {
  if (relPath.startsWith('screener-api/')) return 'screener-api';
  if (relPath.startsWith('screener-web/')) return 'screener-web';
  if (relPath.startsWith('stock-api/')) return 'stock-api';
  if (relPath.startsWith('packages/jobs-runtime/')) return 'jobs-runtime';
  if (relPath.startsWith('jobs/Scheduled/')) return 'scheduled-jobs';
  if (relPath.startsWith('jobs/')) return 'jobs';
  if (relPath.startsWith('skills/equity-research/')) return 'skills-equity-research';
  if (relPath.startsWith('skills/tooling/')) return 'skills-tooling';
  if (relPath.startsWith('skills/')) return 'skills';
  if (relPath.startsWith('docs/')) return 'docs';
  if (relPath.startsWith('scripts/')) return 'scripts';
  if (relPath.startsWith('cloud-utils/')) return 'cloud-utils';
  return 'root';
}

/**
 * Extract top-level function, class, and arrow-function symbol line ranges from JS/TS source.
 * @param {string} content
 * @returns {SymbolRange[]}
 */
function extractSymbolRanges(content) {
  const lines = content.split('\n');
  const symbols = [];
  const fnRe =
    /^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(|^(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>|^class\s+([A-Za-z_$][\w$]*)/;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const m = line.match(fnRe);
    if (!m) continue;
    const name = m[1] || m[2] || m[3];
    const kind = m[3] ? 'class' : 'function';
    const startLine = i + 1;
    let endLine = startLine;
    let depth = 0;
    let sawBrace = false;

    for (let j = i; j < Math.min(lines.length, i + 400); j += 1) {
      for (const ch of lines[j]) {
        if (ch === '{') {
          depth += 1;
          sawBrace = true;
        } else if (ch === '}') {
          depth -= 1;
        }
      }
      endLine = j + 1;
      if (sawBrace && depth <= 0) break;
    }

    symbols.push({ name, kind, startLine, endLine });
  }
  return symbols;
}

/**
 * Extract Markdown frontmatter description and H1/H2 headings with line numbers.
 * @param {string} content
 * @returns {{description: string, sections: Array<{title: string, line: number}>}}
 */
function extractMarkdownMeta(content) {
  const lines = content.split('\n');
  let description = '';
  const sections = [];

  if (lines[0] && lines[0].trim() === '---') {
    for (let i = 1; i < Math.min(lines.length, 40); i += 1) {
      if (lines[i].trim() === '---') break;
      const dm = lines[i].match(/^description:\s*(.+)$/);
      if (dm) {
        description = dm[1].trim().replace(/^["']|["']$/g, '');
      }
    }
  }

  for (let i = 0; i < lines.length; i += 1) {
    const hm = lines[i].match(/^#{1,2}\s+(.+)$/);
    if (hm) {
      sections.push({ title: hm[1].trim(), line: i + 1 });
    }
  }

  return { description, sections: sections.slice(0, 25) };
}

/**
 * Extract `yarn <script>` invocations from markdown or code text.
 * @param {string} content
 * @returns {string[]}
 */
function extractYarnScripts(content) {
  const found = new Set();
  const re = /\byarn\s+(?:workspace\s+[@\w/-]+\s+)?([a-z0-9][a-z0-9:_-]+)/gi;
  let m;
  while ((m = re.exec(content)) !== null) {
    const name = m[1];
    if (!['install', 'add', 'remove', 'workspace', 'workspaces', 'dlx'].includes(name)) {
      found.add(name);
    }
  }
  return Array.from(found);
}

/**
 * Collect all package.json scripts across root and workspaces.
 * @param {string} rootDir
 * @returns {Array<{name: string, workspace: string, command: string, pkgPath: string}>}
 */
function collectPackageScripts(rootDir) {
  const results = [];
  const pkgPaths = ['package.json'];
  const rootPkgPath = path.join(rootDir, 'package.json');
  if (fs.existsSync(rootPkgPath)) {
    try {
      const rootPkg = JSON.parse(fs.readFileSync(rootPkgPath, 'utf-8'));
      for (const ws of rootPkg.workspaces || []) {
        pkgPaths.push(path.posix.join(ws, 'package.json'));
      }
    } catch {
      // ignore malformed package.json
    }
  }

  for (const relPkg of pkgPaths) {
    const absPkg = path.join(rootDir, relPkg);
    if (!fs.existsSync(absPkg)) continue;
    try {
      const pkg = JSON.parse(fs.readFileSync(absPkg, 'utf-8'));
      const wsName = pkg.name || path.dirname(relPkg);
      for (const [name, command] of Object.entries(pkg.scripts || {})) {
        results.push({ name, workspace: wsName, command: String(command), pkgPath: relPkg });
      }
    } catch {
      // ignore
    }
  }
  return results;
}

/**
 * Build the complete Code + Workflow Knowledge Graph deterministically (0 LLM tokens).
 * @param {Object} [opts]
 * @param {string} [opts.rootDir]
 * @returns {KnowledgeGraph}
 */
function buildKnowledgeGraph(opts = {}) {
  const startMs = Date.now();
  const rootDir = opts.rootDir || ROOT_DIR;
  const allFiles = walkAllFiles(rootDir);
  const fileSet = new Set(allFiles);
  const fileContentsMap = new Map();

  for (const relFile of allFiles) {
    const ext = path.extname(relFile).toLowerCase();
    if (CODE_EXTENSIONS.has(ext) || relFile.endsWith('.md') || relFile.endsWith('.json')) {
      try {
        fileContentsMap.set(relFile, fs.readFileSync(path.join(rootDir, relFile), 'utf-8'));
      } catch {
        // ignore unreadable
      }
    }
  }

  /** @type {Object<string, KnowledgeGraphNode>} */
  const nodes = {};
  /** @type {KnowledgeGraphEdge[]} */
  const edges = [];
  const edgeKeys = new Set();

  /**
   * @param {KnowledgeGraphNode} node
   */
  function addNode(node) {
    if (!nodes[node.id]) {
      nodes[node.id] = node;
    }
  }

  /**
   * @param {string} from
   * @param {string} to
   * @param {KnowledgeGraphEdge['relation']} relation
   */
  function addEdge(from, to, relation) {
    if (!nodes[from] || !nodes[to] || from === to) return;
    const key = `${from}|${relation}|${to}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ from, to, relation });
  }

  // 1. Code files + symbol line ranges
  for (const relFile of allFiles) {
    const ext = path.extname(relFile).toLowerCase();
    if (!CODE_EXTENSIONS.has(ext)) continue;
    if (
      relFile.includes('/__tests__/') ||
      relFile.endsWith('.test.js') ||
      relFile.endsWith('.spec.js')
    ) {
      // Still index test files as nodes so impact analysis finds affected tests
      addNode({
        id: `file:${relFile}`,
        type: 'file',
        label: path.basename(relFile),
        path: relFile,
        community: classifyCommunity(relFile),
        symbols: [],
      });
      continue;
    }
    let symbols = [];
    try {
      const content = fs.readFileSync(path.join(rootDir, relFile), 'utf-8');
      symbols = extractSymbolRanges(content);
    } catch {
      // ignore unreadable file
    }
    addNode({
      id: `file:${relFile}`,
      type: 'file',
      label: path.basename(relFile),
      path: relFile,
      community: classifyCommunity(relFile),
      symbols,
    });
  }

  // 2. Code import edges (reusing reachability-graph adjacency)
  const outgoing = buildAdjacency(allFiles, fileContentsMap);
  for (const [fromFile, targets] of outgoing.entries()) {
    for (const toFile of targets) {
      addEdge(`file:${fromFile}`, `file:${toFile}`, 'IMPORTS');
    }
  }

  // 3. Package.json facade scripts
  const pkgScripts = collectPackageScripts(rootDir);
  const scriptRoots = discoverPackageScriptRoots(allFiles, fileContentsMap);
  const scriptNameToNodeId = new Map();

  for (const s of pkgScripts) {
    const id = `script:${s.name}`;
    scriptNameToNodeId.set(s.name, id);
    addNode({
      id,
      type: 'script',
      label: `yarn ${s.name}`,
      community: s.pkgPath === 'package.json' ? 'root' : classifyCommunity(s.pkgPath),
      path: s.pkgPath,
      command: s.command,
    });

    // Link script to any code file path mentioned in its command
    const tokens = s.command.split(/[\s"'`]+/);
    for (const tok of tokens) {
      const cleaned = tok.replace(/^\.\//, '');
      if (fileSet.has(cleaned)) {
        addEdge(id, `file:${cleaned}`, 'TARGETS_FILE');
      } else if (fileSet.has(`${cleaned}.js`)) {
        addEdge(id, `file:${cleaned}.js`, 'TARGETS_FILE');
      } else {
        const wsDir = path.dirname(s.pkgPath);
        const wsRel = path.posix.join(wsDir, cleaned);
        if (fileSet.has(wsRel)) {
          addEdge(id, `file:${wsRel}`, 'TARGETS_FILE');
        }
      }
    }
  }

  // Also link any discovered script roots from reachability-graph
  for (const rootFile of scriptRoots) {
    const matchingScript = pkgScripts.find((s) => s.command.includes(path.basename(rootFile)));
    if (matchingScript) {
      addEdge(`script:${matchingScript.name}`, `file:${rootFile}`, 'TARGETS_FILE');
    }
  }

  // 4. Data collections & db.js consumers
  const dataConsumers = findDataLayerConsumers(allFiles, fileContentsMap);
  const dataAnalysis = analyzeDataDirectory(allFiles, fileContentsMap);
  const knownCollections = new Set([
    ...(dataAnalysis.topLevelEntries || []),
    'company-master',
    'runs',
    'cache',
    'assets',
    'reports',
    'theses',
    'notes',
  ]);
  for (const col of knownCollections) {
    addNode({
      id: `data:${col}`,
      type: 'data',
      label: `data/${col}`,
      community: 'data',
      path: `data/${col}`,
    });
  }
  for (const consumer of dataConsumers) {
    const consumerFile = typeof consumer === 'string' ? consumer : consumer.file;
    const content = fileContentsMap.get(consumerFile) || '';
    for (const col of knownCollections) {
      if (
        content.includes(`'${col}'`) ||
        content.includes(`"${col}"`) ||
        content.includes(`data/${col}`)
      ) {
        addEdge(`file:${consumerFile}`, `data:${col}`, 'READS_OR_WRITES_DATA');
      }
    }
  }

  // 5. Docs index
  for (const relFile of allFiles) {
    if (!relFile.startsWith('docs/') || !relFile.endsWith('.md')) continue;
    try {
      const content = fs.readFileSync(path.join(rootDir, relFile), 'utf-8');
      const meta = extractMarkdownMeta(content);
      const docId = `doc:${relFile}`;
      addNode({
        id: docId,
        type: 'doc',
        label: path.basename(relFile),
        path: relFile,
        community: 'docs',
        description: meta.description || (meta.sections[0] ? meta.sections[0].title : ''),
        sections: meta.sections,
      });
      for (const sn of extractYarnScripts(content)) {
        if (scriptNameToNodeId.has(sn)) {
          addEdge(docId, scriptNameToNodeId.get(sn), 'DOCUMENTS');
        }
      }
    } catch {
      // ignore
    }
  }

  // 6. Skills (skills/registry.json + skills/**/SKILL.md)
  const registryRoots = discoverSkillRegistryRoots(allFiles, fileContentsMap);
  const registryPath = path.join(rootDir, 'skills/registry.json');
  let registrySkills = {};
  if (fs.existsSync(registryPath)) {
    try {
      const reg = JSON.parse(fs.readFileSync(registryPath, 'utf-8'));
      registrySkills = reg.skills || {};
    } catch {
      // ignore
    }
  }

  const skillFiles = allFiles.filter((f) => f.startsWith('skills/') && f.endsWith('/SKILL.md'));
  for (const skillMd of skillFiles) {
    const skillName = path.basename(path.dirname(skillMd));
    const skillId = `skill:${skillName}`;
    let content = '';
    try {
      content = fs.readFileSync(path.join(rootDir, skillMd), 'utf-8');
    } catch {
      // ignore
    }
    const meta = extractMarkdownMeta(content);
    const regEntry = registrySkills[skillName] || {};

    addNode({
      id: skillId,
      type: 'skill',
      label: skillName,
      path: skillMd,
      community: classifyCommunity(skillMd),
      description: meta.description || '',
      sections: meta.sections,
    });

    for (const sn of extractYarnScripts(content)) {
      if (scriptNameToNodeId.has(sn)) {
        addEdge(skillId, scriptNameToNodeId.get(sn), 'INVOKES_SCRIPT');
      }
    }
    if (regEntry.entry && fileSet.has(regEntry.entry)) {
      addEdge(skillId, `file:${regEntry.entry}`, 'TARGETS_FILE');
    }
    for (const mod of regEntry.modules || []) {
      if (fileSet.has(mod)) addEdge(skillId, `file:${mod}`, 'TARGETS_FILE');
    }
    for (const refDoc of regEntry.references || []) {
      if (nodes[`doc:${refDoc}`]) addEdge(skillId, `doc:${refDoc}`, 'DOCUMENTS');
    }
  }
  for (const rf of registryRoots) {
    // ensure registry-linked files exist as nodes
    if (!nodes[`file:${rf}`] && fileSet.has(rf)) {
      addNode({
        id: `file:${rf}`,
        type: 'file',
        label: path.basename(rf),
        path: rf,
        community: classifyCommunity(rf),
        symbols: [],
      });
    }
  }

  // 7. Scheduled Jobs (jobs/Scheduled/**)
  const jobMdFiles = allFiles.filter(
    (f) => f.startsWith('jobs/Scheduled/') && f.endsWith('/SKILL.md')
  );
  for (const jobMd of jobMdFiles) {
    const jobName = path.basename(path.dirname(jobMd));
    const jobId = `job:${jobName}`;
    let content = '';
    try {
      content = fs.readFileSync(path.join(rootDir, jobMd), 'utf-8');
    } catch {
      // ignore
    }
    const meta = extractMarkdownMeta(content);
    addNode({
      id: jobId,
      type: 'job',
      label: jobName,
      path: jobMd,
      community: 'scheduled-jobs',
      description: meta.description || '',
      sections: meta.sections,
    });

    for (const sn of extractYarnScripts(content)) {
      if (scriptNameToNodeId.has(sn)) {
        addEdge(jobId, scriptNameToNodeId.get(sn), 'INVOKES_SCRIPT');
      }
    }
    for (const skillId of Object.keys(nodes)) {
      if (!skillId.startsWith('skill:')) continue;
      const skillName = skillId.slice('skill:'.length);
      if (content.includes(skillName)) {
        addEdge(jobId, skillId, 'USES_SKILL');
      }
    }
  }

  // 8. Degree stats, communities, and God Nodes
  const inDeg = new Map();
  const outDeg = new Map();
  for (const e of edges) {
    outDeg.set(e.from, (outDeg.get(e.from) || 0) + 1);
    inDeg.set(e.to, (inDeg.get(e.to) || 0) + 1);
  }

  const communities = {};
  const degreeList = [];
  for (const node of Object.values(nodes)) {
    const i = inDeg.get(node.id) || 0;
    const o = outDeg.get(node.id) || 0;
    node.inDegree = i;
    node.outDegree = o;
    degreeList.push({ id: node.id, type: node.type, degree: i + o, inDegree: i, outDegree: o });

    if (!communities[node.community]) {
      communities[node.community] = { count: 0, hubs: [] };
    }
    communities[node.community].count += 1;
  }

  degreeList.sort((a, b) => b.degree - a.degree);
  const godNodes = degreeList.slice(0, 15);

  for (const [comm, info] of Object.entries(communities)) {
    info.hubs = degreeList
      .filter((d) => nodes[d.id].community === comm)
      .slice(0, 3)
      .map((d) => d.id);
  }

  return {
    generatedAt: new Date().toISOString(),
    buildMs: Date.now() - startMs,
    nodes,
    edges,
    communities,
    godNodes,
  };
}

/**
 * Render a compact markdown report from the KnowledgeGraph.
 * @param {KnowledgeGraph} graph
 * @returns {string}
 */
function renderGraphReport(graph) {
  const countsByType = {};
  for (const n of Object.values(graph.nodes)) {
    countsByType[n.type] = (countsByType[n.type] || 0) + 1;
  }

  const lines = [
    '# Knowledge Graph Report',
    '',
    `Generated: ${graph.generatedAt} (${graph.buildMs} ms, 0 LLM tokens)`,
    `Totals: ${Object.keys(graph.nodes).length} nodes, ${graph.edges.length} edges`,
    `Breakdown: ${Object.entries(countsByType)
      .map(([k, v]) => `${k}=${v}`)
      .join(' | ')}`,
    '',
    '## God Nodes (Top Architectural Hubs)',
    ...graph.godNodes
      .slice(0, 12)
      .map(
        (g, idx) =>
          `${idx + 1}. \`${g.id}\` (deg=${g.degree}, in=${g.inDegree}, out=${g.outDegree})`
      ),
    '',
    '## Communities / Subsystems',
    ...Object.entries(graph.communities)
      .sort((a, b) => b[1].count - a[1].count)
      .map(
        ([c, info]) =>
          `- **${c}** (${info.count} nodes) — hubs: ${info.hubs.map((h) => `\`${h}\``).join(', ')}`
      ),
    '',
  ];
  return lines.join('\n');
}

/**
 * Persist graph.json and GRAPH_REPORT.md via db.js cachePath.
 * @param {KnowledgeGraph} graph
 * @returns {{graphPath: string, reportPath: string}}
 */
function saveKnowledgeGraph(graph) {
  const graphPath = db.cachePath(path.join(KG_DIR_NAME, 'graph.json'));
  const reportPath = db.cachePath(path.join(KG_DIR_NAME, 'GRAPH_REPORT.md'));
  fs.mkdirSync(path.dirname(graphPath), { recursive: true });
  fs.writeFileSync(graphPath, JSON.stringify(graph), 'utf-8');
  fs.writeFileSync(reportPath, renderGraphReport(graph), 'utf-8');
  return { graphPath, reportPath };
}

/**
 * Load cached graph.json or auto-rebuild on demand if missing or stale
 * (e.g. package.json or skills/registry.json modified after graph.json).
 * @param {Object} [opts]
 * @param {string} [opts.rootDir]
 * @returns {KnowledgeGraph}
 */
function loadOrBuildGraph(opts = {}) {
  const rootDir = opts.rootDir || ROOT_DIR;
  const graphPath = db.cachePath(path.join(KG_DIR_NAME, 'graph.json'));
  if (!opts.rebuild && fs.existsSync(graphPath)) {
    try {
      const graphMtime = fs.statSync(graphPath).mtimeMs;
      const watchFiles = ['package.json', 'skills/registry.json'];
      const isStale = watchFiles.some((rel) => {
        const abs = path.join(rootDir, rel);
        return fs.existsSync(abs) && fs.statSync(abs).mtimeMs > graphMtime;
      });
      if (!isStale) {
        return JSON.parse(fs.readFileSync(graphPath, 'utf-8'));
      }
    } catch {
      // rebuild if corrupt or stat fails
    }
  }
  const graph = buildKnowledgeGraph(opts);
  if (!opts.noSave) saveKnowledgeGraph(graph);
  return graph;
}

/**
 * Query the graph for matching nodes (by id, path, label, or symbol name) and 1-hop neighbors.
 * @param {KnowledgeGraph} graph
 * @param {string} term
 * @param {number} [limit=5]
 * @returns {Array<{node: KnowledgeGraphNode, matchedSymbols: SymbolRange[], incoming: Array<{from: string, relation: string}>, outgoing: Array<{to: string, relation: string}>}>}
 */
function queryGraph(graph, term, limit = 5) {
  const q = String(term || '')
    .trim()
    .toLowerCase();
  if (!q) return [];

  const scored = [];
  for (const node of Object.values(graph.nodes)) {
    let score = 0;
    const idL = node.id.toLowerCase();
    const labelL = node.label.toLowerCase();
    const pathL = (node.path || '').toLowerCase();

    if (idL === q || labelL === q || pathL === q) score += 100;
    else if (labelL.includes(q) || pathL.includes(q) || idL.includes(q)) score += 40;

    const matchedSymbols = (node.symbols || []).filter((s) => s.name.toLowerCase().includes(q));
    if (matchedSymbols.length > 0) score += 30 + matchedSymbols.length;

    if (score > 0) {
      score += Math.min((node.inDegree || 0) + (node.outDegree || 0), 20);
      scored.push({ node, matchedSymbols, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map(({ node, matchedSymbols }) => ({
    node,
    matchedSymbols: matchedSymbols.slice(0, 8),
    incoming: graph.edges
      .filter((e) => e.to === node.id)
      .slice(0, 12)
      .map((e) => ({ from: e.from, relation: e.relation })),
    outgoing: graph.edges
      .filter((e) => e.from === node.id)
      .slice(0, 12)
      .map((e) => ({ to: e.to, relation: e.relation })),
  }));
}

/**
 * Compute reverse 2-hop blast radius (impacted files, scripts, skills, jobs, docs) for a target.
 * @param {KnowledgeGraph} graph
 * @param {string} target
 * @returns {{roots: string[], impactedByType: Object<string, string[]>}}
 */
function impactAnalysis(graph, target) {
  const matches = queryGraph(graph, target, 3);
  const roots = matches.map((m) => m.node.id);
  const visited = new Set(roots);
  let frontier = [...roots];

  for (let hop = 0; hop < 3; hop += 1) {
    const next = [];
    for (const id of frontier) {
      for (const e of graph.edges) {
        if (e.to === id && !visited.has(e.from)) {
          visited.add(e.from);
          next.push(e.from);
        }
      }
    }
    frontier = next;
  }

  const impactedByType = { job: [], skill: [], script: [], file: [], doc: [], data: [] };
  for (const id of visited) {
    if (roots.includes(id)) continue;
    const node = graph.nodes[id];
    if (node && impactedByType[node.type]) {
      impactedByType[node.type].push(id);
    }
  }

  return { roots, impactedByType };
}

/**
 * Trace an end-to-end workflow (2-hop forward + reverse neighborhood around a skill/job/script).
 * @param {KnowledgeGraph} graph
 * @param {string} target
 * @returns {{roots: string[], jobs: string[], skills: string[], scripts: string[], files: string[], data: string[], docs: string[]}}
 */
function traceWorkflow(graph, target) {
  const matches = queryGraph(graph, target, 2);
  const roots = matches.map((m) => m.node.id);
  const visited = new Set(roots);
  let frontier = [...roots];

  for (let hop = 0; hop < 2; hop += 1) {
    const next = [];
    for (const id of frontier) {
      for (const e of graph.edges) {
        if (e.from === id && !visited.has(e.to)) {
          visited.add(e.to);
          next.push(e.to);
        }
        if (e.to === id && !visited.has(e.from)) {
          visited.add(e.from);
          next.push(e.from);
        }
      }
    }
    frontier = next;
  }

  const buckets = { jobs: [], skills: [], scripts: [], files: [], data: [], docs: [] };
  for (const id of visited) {
    const node = graph.nodes[id];
    if (!node) continue;
    if (node.type === 'job') buckets.jobs.push(id);
    else if (node.type === 'skill') buckets.skills.push(id);
    else if (node.type === 'script') buckets.scripts.push(id);
    else if (node.type === 'file') buckets.files.push(id);
    else if (node.type === 'data') buckets.data.push(id);
    else if (node.type === 'doc') buckets.docs.push(id);
  }
  return { roots, ...buckets };
}

/**
 * Format query results into a token-minimal text block.
 * @param {ReturnType<typeof queryGraph>} results
 * @returns {string}
 */
function formatQueryCompact(results) {
  if (!results.length)
    return 'No matching nodes in knowledge graph. Try `yarn kg:build` or a broader term.';
  return results
    .map((r) => {
      const n = r.node;
      const lines = [
        `[${n.type}] ${n.id}${n.path ? ` (${n.path})` : ''} | in=${n.inDegree} out=${n.outDegree}`,
      ];
      if (n.description) lines.push(`  desc: ${n.description.slice(0, 140)}`);
      if (n.command) lines.push(`  cmd: ${n.command}`);
      if (r.matchedSymbols.length) {
        lines.push(
          `  symbols: ${r.matchedSymbols.map((s) => `${s.name}:L${s.startLine}-${s.endLine}`).join(', ')}`
        );
      } else if (n.symbols && n.symbols.length) {
        lines.push(
          `  top-symbols: ${n.symbols
            .slice(0, 6)
            .map((s) => `${s.name}:L${s.startLine}-${s.endLine}`)
            .join(', ')}`
        );
      }
      if (r.incoming.length) {
        lines.push(`  callers(${n.inDegree}): ${r.incoming.map((i) => i.from).join(', ')}`);
      }
      if (r.outgoing.length) {
        lines.push(`  deps(${n.outDegree}): ${r.outgoing.map((o) => o.to).join(', ')}`);
      }
      return lines.join('\n');
    })
    .join('\n\n');
}

function runCli(argv = process.argv.slice(2)) {
  const cmd = argv[0] || 'report';
  const asJson = argv.includes('--json');
  const positional = argv.slice(1).filter((a) => !a.startsWith('--'));
  const target = positional.join(' ');

  if (cmd === 'build') {
    const graph = buildKnowledgeGraph();
    const { graphPath, reportPath } = saveKnowledgeGraph(graph);
    console.log(
      `✅ Knowledge Graph built in ${graph.buildMs}ms (${Object.keys(graph.nodes).length} nodes, ${graph.edges.length} edges, 0 LLM tokens)`
    );
    console.log(`   Graph:  ${path.relative(ROOT_DIR, graphPath)}`);
    console.log(`   Report: ${path.relative(ROOT_DIR, reportPath)}`);
    return;
  }

  const graph = loadOrBuildGraph();

  if (cmd === 'query') {
    const res = queryGraph(graph, target);
    console.log(asJson ? JSON.stringify(res, null, 2) : formatQueryCompact(res));
  } else if (cmd === 'impact') {
    const res = impactAnalysis(graph, target);
    if (asJson) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(`Impact roots: ${res.roots.join(', ') || 'none'}`);
      for (const [type, list] of Object.entries(res.impactedByType)) {
        if (list.length) console.log(`  ${type} (${list.length}): ${list.slice(0, 15).join(', ')}`);
      }
    }
  } else if (cmd === 'workflow') {
    const res = traceWorkflow(graph, target);
    if (asJson) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(`Workflow roots: ${res.roots.join(', ') || 'none'}`);
      for (const key of ['jobs', 'skills', 'scripts', 'files', 'data', 'docs']) {
        if (res[key].length)
          console.log(`  ${key} (${res[key].length}): ${res[key].slice(0, 15).join(', ')}`);
      }
    }
  } else if (cmd === 'report') {
    console.log(renderGraphReport(graph));
  } else {
    console.error(`Unknown command: ${cmd}. Use: build | query | impact | workflow | report`);
    process.exitCode = 1;
  }
}

if (require.main === module) {
  runCli();
}

module.exports = {
  classifyCommunity,
  extractSymbolRanges,
  extractMarkdownMeta,
  extractYarnScripts,
  buildKnowledgeGraph,
  renderGraphReport,
  saveKnowledgeGraph,
  loadOrBuildGraph,
  queryGraph,
  impactAnalysis,
  traceWorkflow,
  formatQueryCompact,
};
