'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  classifyCommunity,
  extractSymbolRanges,
  extractMarkdownMeta,
  extractYarnScripts,
  buildKnowledgeGraph,
  renderGraphReport,
  queryGraph,
  impactAnalysis,
  traceWorkflow,
  formatQueryCompact,
} = require('../knowledge-graph');

describe('knowledge-graph', () => {
  describe('extractSymbolRanges', () => {
    it('extracts function, arrow function, and class line ranges', () => {
      const src = [
        'function alpha(x) {',
        '  return x + 1;',
        '}',
        '',
        'const beta = (y) => {',
        '  return y * 2;',
        '};',
        '',
        'class Gamma {',
        '  run() { return 1; }',
        '}',
      ].join('\n');

      const symbols = extractSymbolRanges(src);
      expect(symbols).toEqual([
        { name: 'alpha', kind: 'function', startLine: 1, endLine: 3 },
        { name: 'beta', kind: 'function', startLine: 5, endLine: 7 },
        { name: 'Gamma', kind: 'class', startLine: 9, endLine: 11 },
      ]);
    });
  });

  describe('extractMarkdownMeta & extractYarnScripts', () => {
    it('parses frontmatter description, headings, and yarn commands', () => {
      const md = [
        '---',
        'name: demo',
        'description: Demo workflow skill',
        '---',
        '# Title',
        '## Usage',
        'Run `yarn daily-gainers-digest` and `yarn workspace @stock/jobs ca-digest`.',
      ].join('\n');

      const meta = extractMarkdownMeta(md);
      expect(meta.description).toBe('Demo workflow skill');
      expect(meta.sections).toEqual([
        { title: 'Title', line: 5 },
        { title: 'Usage', line: 6 },
      ]);
      expect(extractYarnScripts(md)).toEqual(['daily-gainers-digest', 'ca-digest']);
    });
  });

  describe('classifyCommunity', () => {
    it('maps repo paths to expected subsystems', () => {
      expect(classifyCommunity('stock-api/src/clients/StockscansClient.js')).toBe('stock-api');
      expect(classifyCommunity('skills/tooling/knowledge-graph/SKILL.md')).toBe('skills-tooling');
      expect(classifyCommunity('jobs/Scheduled/daily-gainers/SKILL.md')).toBe('scheduled-jobs');
      expect(classifyCommunity('docs/KNOWLEDGE_GRAPH.md')).toBe('docs');
    });
  });

  describe('buildKnowledgeGraph, queryGraph, impactAnalysis, traceWorkflow', () => {
    let tmpDir;

    beforeAll(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kg-test-'));
      fs.mkdirSync(path.join(tmpDir, 'stock-api/src'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'skills/tooling/demo'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'jobs/Scheduled/daily-demo'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'docs'), { recursive: true });

      fs.writeFileSync(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({
          name: 'tmp-repo',
          scripts: { 'run-demo': 'node stock-api/src/runner.js' },
        })
      );
      fs.writeFileSync(
        path.join(tmpDir, 'stock-api/src/helper.js'),
        'function computeSignal() {\n  return 42;\n}\nmodule.exports = { computeSignal };\n'
      );
      fs.writeFileSync(
        path.join(tmpDir, 'stock-api/src/runner.js'),
        "const { computeSignal } = require('./helper');\nfunction main() { return computeSignal(); }\n"
      );
      fs.writeFileSync(
        path.join(tmpDir, 'skills/tooling/demo/SKILL.md'),
        '---\nname: demo\ndescription: Runs demo\n---\n# Demo\nRun `yarn run-demo`.\n'
      );
      fs.writeFileSync(
        path.join(tmpDir, 'jobs/Scheduled/daily-demo/SKILL.md'),
        '---\nname: daily-demo\ndescription: Daily job\n---\n# Daily\nUses demo via `yarn run-demo`.\n'
      );
      fs.writeFileSync(path.join(tmpDir, 'docs/DEMO.md'), '# Demo Doc\nInvoke `yarn run-demo`.\n');
    });

    afterAll(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('builds graph and supports query, impact, workflow, and compact formatting', () => {
      const graph = buildKnowledgeGraph({ rootDir: tmpDir });
      expect(graph.nodes['file:stock-api/src/helper.js']).toBeDefined();
      expect(graph.nodes['script:run-demo']).toBeDefined();
      expect(graph.nodes['skill:demo']).toBeDefined();
      expect(graph.nodes['job:daily-demo']).toBeDefined();
      expect(graph.nodes['doc:docs/DEMO.md']).toBeDefined();

      const qRes = queryGraph(graph, 'computeSignal');
      expect(qRes.length).toBeGreaterThan(0);
      expect(qRes[0].node.id).toBe('file:stock-api/src/helper.js');
      expect(qRes[0].matchedSymbols[0].name).toBe('computeSignal');
      expect(formatQueryCompact(qRes)).toContain('computeSignal:L1-3');

      const impact = impactAnalysis(graph, 'helper.js');
      expect(impact.impactedByType.file).toContain('file:stock-api/src/runner.js');
      expect(impact.impactedByType.script).toContain('script:run-demo');
      expect(impact.impactedByType.skill).toContain('skill:demo');
      expect(impact.impactedByType.job).toContain('job:daily-demo');

      const wf = traceWorkflow(graph, 'demo');
      expect(wf.jobs).toContain('job:daily-demo');
      expect(wf.scripts).toContain('script:run-demo');

      const report = renderGraphReport(graph);
      expect(report).toContain('# Knowledge Graph Report');
      expect(report).toContain('God Nodes');

      expect(queryGraph(graph, '')).toEqual([]);
      expect(formatQueryCompact([])).toContain('No matching nodes');
    });
  });
});
