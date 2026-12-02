export function validateProfile(values) {
  const errors = {};
  const name = values.name.trim();
  if (name.length < 2 || name.length > 80) errors.name = 'Name must contain between 2 and 80 characters.';
  if (!/^[a-zA-Z0-9_]{3,30}$/.test(values.username.trim())) errors.username = 'Use 3 to 30 letters, numbers or underscores, without @.';
  if (values.bio.trim().length > 500) errors.bio = 'Bio must not exceed 500 characters.';
  const avatar = values.avatar.trim();
  if (avatar) {
    try {
      const url = new URL(avatar);
      if (avatar.length > 2048 || /\s/.test(avatar) || !['http:', 'https:'].includes(url.protocol)
        || !url.hostname || url.username || url.password) throw new Error();
    } catch { errors.avatar = 'Use an HTTP or HTTPS URL without credentials or spaces, up to 2048 characters.'; }
  }
  return errors;
}

export function profileChanges(values, profile) {
  const changes = {};
  for (const field of ['name', 'username', 'bio', 'avatar']) {
    const value = values[field].trim();
    if (value !== (profile[field] || '')) changes[field] = value;
  }
  return changes;
}
