import assert from 'node:assert/strict';
import { test } from 'node:test';
import { richSerializer, richTextFromMarkdown, safeEditorLink } from '../public/rich-markdown.js';

test('visual editing preserves Relay Markdown structure and attachment and mention targets', () => {
  const attachment = '/api/attachments/a193eef9-082f-42c6-a6d6-e03958b88074';
  const input = [
    '## Release',
    'Line one\nLine two',
    '- [x] Verify **formatting** and ~~labels~~\n- [ ] Follow up\n  - Child item',
    '| Name | Details |\n| :--- | :---: |\n| Notes | `a\\|b`, **ready**, [guide](https://example.test/guide) |',
    '> [@Reviewer](#person/reviewer) and PLT-17',
    '![Rollout diagram](' + attachment + ')',
    '[Download](' + attachment + ')',
    '```js\nconsole.log("<script>");\n```',
  ].join('\n\n');
  const parsed = richTextFromMarkdown(input);
  const serialized = richSerializer.serialize(parsed);
  const roundTrip = richTextFromMarkdown(serialized);
  assert.ok(parsed.eq(roundTrip), serialized);
  assert.match(serialized, /\[x\] Verify \*\*formatting\*\*/);
  assert.match(serialized, /\[@Reviewer\]\(#person\/reviewer\)/);
  assert.match(serialized, /Line one\nLine two/);
  assert.match(serialized, /\[Download\]\(\/api\/attachments\//);
  assert.match(serialized, /\| :--- \| :---: \|/);
});

test('the visual editor accepts workspace links and excludes unsafe pasted URLs', () => {
  for (const link of ['#person/reviewer', '/api/attachments/file', 'https://example.test/read', 'mailto:owner@example.test']) {
    assert.equal(safeEditorLink(link), link);
  }
  for (const link of ['javascript:alert(1)', 'data:text/html,test', 'https://user:secret@example.test', '\tjavascript:alert(1)', 'java\nscript:alert(1)']) {
    assert.equal(safeEditorLink(link), undefined);
  }
});
