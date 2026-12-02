import test from 'node:test';
import assert from 'node:assert/strict';
import { validateProfile, profileChanges } from '../src/utils/profileValidation.js';
import { validatePasswordChange } from '../src/utils/authValidation.js';
import { readProfile } from '../src/services/profileResponse.js';

const profile = { id: 'profile-fixture', name: 'Example Person', username: 'example_person', bio: '', avatar: '' };

test('profile bounds match the actual API and allow empty optional fields', () => {
  assert.deepEqual(validateProfile(profile), {});
  assert.deepEqual(validateProfile({ ...profile, name: 'a'.repeat(80), username: 'a'.repeat(30), bio: 'a'.repeat(500) }), {});
  for (const [field, value] of [['name', 'x'], ['name', 'a'.repeat(81)], ['username', 'ab'], ['username', 'a'.repeat(31)], ['username', 'user-name'], ['bio', 'a'.repeat(501)]]) {
    assert.ok(validateProfile({ ...profile, [field]: value })[field]);
  }
});

test('avatar URLs reject credentials, whitespace, non-HTTP and oversized values', () => {
  assert.deepEqual(validateProfile({ ...profile, avatar: ' https://example.test/avatar.png ' }), {});
  for (const avatar of ['javascript:alert(1)', 'data:image/png;base64,fixture', 'blob:https://example.test/id', '/relative.png', 'https://user:password@example.test/a', 'https://example.test/a b', 'https://example.test/' + 'x'.repeat(2048)]) {
    assert.ok(validateProfile({ ...profile, avatar }).avatar);
  }
});

test('PATCH drafts contain only supported modified fields, including explicit optional clears', () => {
  const previous = { ...profile, bio: 'Old bio', avatar: 'https://example.test/old.png' };
  const values = { ...previous, name: '  Example Person  ', username: 'renamed', bio: '', avatar: '', location: 'unsupported', banner: 'unsupported', password: 'unsupported' };
  assert.deepEqual(profileChanges(values, previous), { username: 'renamed', bio: '', avatar: '' });
  assert.deepEqual(profileChanges(profile, profile), {});
});

test('public response parsing excludes private fields and handles missing optional legacy values', () => {
  const { bio, avatar, ...legacy } = profile;
  assert.equal(bio, '');
  assert.equal(avatar, '');
  assert.deepEqual(readProfile({ data: { user: { ...legacy, email: 'private@example.test', passwordHash: 'private', updatedAt: 'private', followers: 123 } } }), profile);
  assert.throws(() => readProfile({ data: { user: { ...profile, avatar: {} } } }), { code: 'INVALID_RESPONSE' });
  assert.throws(() => readProfile({ data: { user: profile } }, { privateProfile: true }), { code: 'INVALID_RESPONSE' });
});

test('password policy accepts legacy current passwords and Unicode code points without invented digit rules', () => {
  for (const newPassword of ['abcdefgh', '😀'.repeat(18), ' password with spaces ']) {
    assert.deepEqual(validatePasswordChange({ currentPassword: 'old', newPassword, confirmPassword: newPassword }), {});
  }
  for (const newPassword of ['short', '😀'.repeat(7), '😀'.repeat(19), ' '.repeat(9), 'old password']) {
    assert.ok(validatePasswordChange({ currentPassword: 'old password', newPassword, confirmPassword: newPassword }).newPassword);
  }
  assert.ok(validatePasswordChange({ currentPassword: 'x'.repeat(73), newPassword: 'abcdefgh', confirmPassword: 'abcdefgh' }).currentPassword);
  assert.ok(validatePasswordChange({ currentPassword: ' ', newPassword: 'abcdefgh', confirmPassword: 'abcdefgh' }).currentPassword);
  assert.ok(validatePasswordChange({ currentPassword: 'old', newPassword: 'abcdefgh', confirmPassword: 'different' }).confirmPassword);
});
