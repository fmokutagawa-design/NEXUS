import assert from 'node:assert/strict';
import { parseRubyTokens, rubyTokensToText } from './rubyParser.js';
import { preprocessText, tokenizeLine } from './typesetting.js';

const tokens = parseRubyTokens('前｜漢字《かんじ》後');
assert.deepEqual(tokens, [
  '前',
  { type: 'ruby', base: '漢字', ruby: 'かんじ' },
  '後',
]);

assert.deepEqual(parseRubyTokens('吾輩《わがはい》'), [
  { type: 'ruby', base: '吾輩', ruby: 'わがはい' },
]);

const source = '｜尤雲衢《ゆううんく》';
assert.equal(rubyTokensToText(parseRubyTokens(source)), '尤雲衢');
assert.equal(source, '｜尤雲衢《ゆううんく》');

for (const [text, expectedBase, expectedReading] of [
  ['昭和｜二十年《にじゅうねん》', '二十年', 'にじゅうねん'],
  ['昭和二十年《にじゅうねん》', '昭和二十年', 'にじゅうねん'],
  ['昭和—二十年《にじゅうねん》', '二十年', 'にじゅうねん'],
  ['｜第2章《だいにしょう》', '第2章', 'だいにしょう'],
  ['｜月――星《つきとほし》', '月――星', 'つきとほし'],
  ['｜驚き！？《おどろき》', '驚き！？', 'おどろき'],
]) {
  const pairs = tokenizeLine(preprocessText(text))
    .filter(token => token.type === 'ruby')
    .map(({ base, ruby }) => [base, ruby]);
  assert.deepEqual(pairs, [[expectedBase, expectedReading]], text);
}
assert.equal(preprocessText('　待って！？行く。'), '　待って！　？　行く。');
assert.equal(tokenizeLine('昭和—二十年《にじゅうねん》')[2].char, '—');

console.log('Ruby parser tests passed');
