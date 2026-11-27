import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCreatePost, validatePostId, validatePostPagination } from '../src/utils/postValidation.js';

test('post validation normalizes text/language while preserving code verbatim', () => {
  const code = '\n  function example() {\n\treturn 1;\n  }\n';
  assert.deepEqual(validateCreatePost({ content: ' Hello ', codeSnippet: code, language: ' JavaScript ' }), {
    content: 'Hello', codeSnippet: code, language: 'javascript',
  });
  assert.deepEqual(validateCreatePost({ content: 'Text only' }), { content: 'Text only', codeSnippet: '', language: '' });
  assert.equal(validateCreatePost({ codeSnippet: code, language: 'javascript' }).content, '');
});

const invalidPosts = [
  undefined, null, [], 'post', {}, { content: ' \n\t ' },
  { content: 1 }, { content: {} }, { content: null },
  { codeSnippet: [] }, { codeSnippet: null }, { content: 'Text', codeSnippet: ' \n ' },
  { codeSnippet: 'code' }, { content: 'Text', language: 'javascript' },
  { codeSnippet: 'code', language: '' }, { codeSnippet: 'code', language: 1 },
  { content: 'a'.repeat(1001) }, { codeSnippet: 'x'.repeat(5001), language: 'javascript' },
  { codeSnippet: 'x', language: 'x'.repeat(51) },
];
for (const [index, input] of invalidPosts.entries()) {
  test(`post validator rejects invalid input ${index + 1}`, () => {
    assert.throws(() => validateCreatePost(input), { statusCode: 400, code: 'VALIDATION_ERROR' });
  });
}
for (const field of ['author', 'likes', 'commentsCount', 'id', '_id', 'createdAt', 'updatedAt', '__v', '$set', 'attachments']) {
  test(`post validator rejects client assignment of ${field}`, () => {
    assert.throws(() => validateCreatePost({ content: 'Valid text', [field]: 'forbidden' }), { statusCode: 400 });
  });
}
test('post validation accepts all exact field length boundaries', () => {
  const values = { content: 'a'.repeat(1000), codeSnippet: 'x'.repeat(5000), language: 'l'.repeat(50) };
  assert.deepEqual(validateCreatePost(values), values);
});

test('post ObjectIds require exactly 24 hexadecimal characters', () => {
  assert.equal(validatePostId('507f1f77bcf86cd799439011'), '507f1f77bcf86cd799439011');
  for (const id of ['invalid', 'a'.repeat(23), 'g'.repeat(24), {}, 123, null]) {
    assert.throws(() => validatePostId(id), { statusCode: 400, code: 'VALIDATION_ERROR' });
  }
});

test('pagination defaults and inclusive limits return a bounded skip', () => {
  assert.deepEqual(validatePostPagination(), { page: 1, limit: 20, skip: 0 });
  assert.deepEqual(validatePostPagination({ page: '3', limit: '50' }), { page: 3, limit: 50, skip: 100 });
  assert.deepEqual(validatePostPagination({ page: '100001', limit: '1' }), { page: 100001, limit: 1, skip: 100000 });
});
for (const [index, query] of [
  { page: '0' }, { page: '-1' }, { page: '1.5' }, { page: '1e3' }, { page: '01' }, { page: '' },
  { page: ' 1' }, { page: 'Infinity' }, { page: '9007199254740992' }, { page: '9007199254740991', limit: '50' },
  { page: '100002', limit: '1' }, { page: ['1', '2'] }, { page: { $gt: 1 } },
  { limit: '0' }, { limit: '51' }, { limit: 'NaN' }, { limit: 20 }, { author: 'ignored?' }, null, [],
].entries()) {
  test(`pagination rejects unsafe/invalid query ${index + 1}`, () => {
    assert.throws(() => validatePostPagination(query), { statusCode: 400, code: 'VALIDATION_ERROR' });
  });
}
