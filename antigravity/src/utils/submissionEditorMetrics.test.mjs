import assert from 'node:assert/strict';
import { calculateSubmissionEditorMetrics } from './submissionEditorMetrics.js';

const metrics = calculateSubmissionEditorMetrics({
  viewportHeight: 1035,
  requestedFontSize: 31,
  charsPerLine: 40,
  linesPerPage: 30,
});

assert.equal(metrics.cell, 23);
assert.equal(metrics.fontSize, 18);
assert.equal(metrics.pageSpan, 690);
assert.equal(metrics.gridHeight, 920);

{
  const metrics = calculateSubmissionEditorMetrics({
    viewportHeight: 900,
    availableHeight: 503,
    requestedFontSize: 18,
    charsPerLine: 40,
    linesPerPage: 30,
  });
  assert.ok(metrics.gridHeight <= 503);
  assert.equal(metrics.pageSpan, metrics.cell * 30);
  assert.ok(metrics.fontSize <= metrics.cell);
}

console.log('Submission editor metrics tests passed');
