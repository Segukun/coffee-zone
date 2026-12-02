// Adapt the session identity for existing local content views without another editable user state.
export function localIdentity(user) {
  return user ? { id: user.id, name: user.name, username: user.username, bio: user.bio || '', avatarUrl: user.avatar || '', bannerUrl: '' }
    : { id: 'local-guest', name: 'Guest', username: 'guest', bio: '', avatarUrl: '', bannerUrl: '' };
}

export function withCurrentAuthor(items, profile) {
  return items.map(item => ({ ...item, author: item.author.id === profile.id ? profile : item.author,
    comments: withCurrentAuthor(item.comments || [], profile) }));
}
