// Pomocník testov support/html.ts – textContent (CodeQL #1, „Incomplete multi-character sanitization“): text medzi
// značkami s dekódovanými entitami; neukončená značka je chyba, nie text. / The textContent test helper.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { textContent } from './support/html.ts';

describe('support/html.ts – textContent', () => {
  it('vráti text medzi značkami s dekódovanými entitami', () => {
    assert.equal(textContent('<p>a <strong>b</strong> &amp; c</p>'), 'a b & c');
    assert.equal(textContent('&lt;script&gt;x'), '<script>x');
    assert.equal(textContent('<p></p>'), '');
    assert.equal(textContent('bez značiek'), 'bez značiek');
    // Entity sa nespoja cez hranicu značky. / Entities never join across a tag.
    assert.equal(textContent('&am<b>p;'), '&amp;');
  });

  it('neukončená značka je chyba – z HTML nikdy neostane „<“', () => {
    for (const html of ['a<script', '<p>a</p><img src=x onerror=alert(1)', '<']) {
      assert.throws(() => textContent(html), /unterminated tag/, html);
    }
  });
});
