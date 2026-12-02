export function postBodyFromDraft(values) {
  return { content: values.content.trim(), codeSnippet: values.code || '', language: values.code?.length ? values.language.trim() : '' };
}

export function validatePost(values) {
  const errors = {};
  if (!values.content.trim() && !values.code.trim()) errors.content = 'Add text or a code snippet before posting.';
  if (values.content.trim().length > 1000) errors.content = 'Post text must not exceed 1000 characters.';
  if (values.code.length > 5000) errors.codeSnippet = 'Code must not exceed 5000 characters.';
  else if (values.code && !values.code.trim()) errors.codeSnippet = 'Code must contain more than whitespace.';
  if (values.code && (!values.language.trim() || values.language.trim().length > 50)) errors.language = 'Choose a language of up to 50 characters.';
  return errors;
}

export function validateComment(content) {
  if (!content.trim()) return 'Write a comment before replying.';
  if (content.trim().length > 500) return 'Comments must not exceed 500 characters.';
  return '';
}
