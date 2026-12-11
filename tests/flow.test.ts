import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FLOW_STEPS } from '../src/components/FlowBar';

// マンガづくりの流れ（1.5.0）：MANGA BLOCKING・MANGA MASTER BASE と同じ5段
test('5段で、①が CHARACTER BASE、④は外のAI', () => {
  assert.deepEqual(FLOW_STEPS.map((s) => s.name), ['キャラ', '話・文字', '画像ネーム', '作画', '検収・採用']);
  assert.equal(FLOW_STEPS[0].home, 'CHARA BASE');
  assert.equal(FLOW_STEPS[3].home, null);
});
