'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { checkBrain } = require('../brain-health-check');

describe('brain-health-check', () => {
  test('flags stale, unlinked, broken links, deprecated model refs, and secrets', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brain-check-'));
    try {
      const nowMs = Date.UTC(2026, 11, 26);
      const oldDate = new Date(nowMs - 100 * 86400000);
      const freshDate = new Date(nowMs - 2 * 86400000);

      fs.writeFileSync(
        path.join(dir, 'README.md'),
        '# Map\n- [Active](./active.md)\n- [Missing](./missing.md)\n'
      );
      fs.writeFileSync(
        path.join(dir, 'active.md'),
        'Use gemini-2.5-flash here.\nDeprecated gemini-2.5-pro migrated to gemini-helium.\n'
      );
      fs.writeFileSync(path.join(dir, 'orphan.md'), 'KEY=AIzaSy' + 'A'.repeat(35) + '\n');

      fs.utimesSync(path.join(dir, 'README.md'), freshDate, freshDate);
      fs.utimesSync(path.join(dir, 'active.md'), oldDate, oldDate);
      fs.utimesSync(path.join(dir, 'orphan.md'), freshDate, freshDate);

      const res = checkBrain({ docsDir: dir, staleDays: 90, nowMs });
      expect(res.totalDocs).toBe(3);
      expect(res.staleDocs).toEqual([{ file: 'docs/active.md', ageDays: 100 }]);
      expect(res.unlinkedDocs).toEqual(['docs/orphan.md']);
      expect(res.brokenReadmeLinks).toEqual(['./missing.md']);
      expect(res.deprecatedModelRefs).toEqual([
        { file: 'docs/active.md', line: 1, match: 'gemini-2.5-flash' },
      ]);
      expect(res.potentialSecrets).toEqual([
        { file: 'docs/orphan.md', line: 1, pattern: 'google_api_key' },
      ]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
