import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Avatar from '../common/Avatar.jsx';
import Icon from '../common/Icon.jsx';
import useAuth from '../../hooks/useAuth.js';
import useData from '../../hooks/useData.js';
import UnsupportedAttachments from './UnsupportedAttachments.jsx';
import { validatePost, postBodyFromDraft } from '../../utils/publicationValidation.js';
import { authFeedback } from '../../utils/authFeedback.js';

const snippetLanguages = ['JavaScript', 'TypeScript', 'Python', 'Java', 'HTML', 'CSS', 'SQL', 'Bash', 'Other'];

export default function CreatePost() {
  const formId = useId();
  const { user } = useAuth();
  const { services } = useData();
  const requestRef = useRef(null);
  const [values, setValues] = useState({ content: '', code: '', language: 'JavaScript' });
  const [isSnippetOpen, setIsSnippetOpen] = useState(false);
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => () => requestRef.current?.abort(), []);
  if (!user) return <p className="profile-preview-note"><Link to="/login">Login</Link> to create a publication.</p>;
  const initials = user.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();

  function handleChange(event) {
    const { name, value } = event.target;
    setValues(current => ({ ...current, [name]: value }));
    setErrors({});
    setNotice('');
  }
  function focusError(form, field) { form.elements.namedItem(field === 'codeSnippet' ? 'code' : field)?.focus(); }

  async function handleSubmit(event) {
    event.preventDefault();
    if (requestRef.current) return;
    const form = event.currentTarget, validation = validatePost(values);
    setErrors(validation);
    setNotice('');
    if (validation.codeSnippet || validation.language) setIsSnippetOpen(true);
    if (Object.keys(validation).length) { focusError(form, Object.keys(validation)[0]); return; }
    const controller = new AbortController();
    requestRef.current = controller;
    setSaving(true);
    try {
      await services.createPost(postBodyFromDraft(values), { signal: controller.signal });
      if (controller.signal.aborted) return;
      setValues({ content: '', code: '', language: 'JavaScript' });
      setIsSnippetOpen(false);
      setNotice('Post published successfully.');
    } catch (error) {
      if (controller.signal.aborted || error.name === 'AbortError') return;
      const feedback = authFeedback(error, ['content', 'codeSnippet', 'language']);
      if (feedback.fields.codeSnippet || feedback.fields.language) setIsSnippetOpen(true);
      setErrors(feedback.fields);
      setNotice(feedback.message);
      focusError(form, Object.keys(feedback.fields)[0]);
    } finally {
      if (requestRef.current === controller) requestRef.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }
  return (
    <form className="create-post" aria-label="Create a post" onSubmit={handleSubmit} noValidate aria-busy={saving}>
      <Avatar initials={initials} src={user.avatar} accent />
      <div className="create-post-body">
        <textarea id={formId + '-content'} className="create-post-content" name="content" aria-label="Post content"
          placeholder="What are you building today?" rows={2} value={values.content} onChange={handleChange} readOnly={saving}
          aria-invalid={Boolean(errors.content)} aria-describedby={errors.content ? formId + '-content-error' : undefined} />
        {errors.content && <p className="create-post-error" id={formId + '-content-error'} role="alert">{errors.content}</p>}
        <div className="create-post-snippet" id={formId + '-snippet'} hidden={!isSnippetOpen}>
          <div className="create-post-snippet-header">
            <label htmlFor={formId + '-language'}>Code snippet <span>(optional)</span></label>
            <select id={formId + '-language'} name="language" aria-label="Snippet language" value={values.language} onChange={handleChange} disabled={saving}
              aria-invalid={Boolean(errors.language)} aria-describedby={errors.language ? formId + '-language-error' : undefined}>
              {snippetLanguages.map(language => <option key={language} value={language}>{language}</option>)}
            </select>
          </div>
          <textarea id={formId + '-code'} className="create-post-code" name="code" aria-label="Code snippet" placeholder="Paste your code here..."
            rows={5} wrap="off" spellCheck={false} autoCapitalize="off" autoCorrect="off" value={values.code} onChange={handleChange}
            readOnly={saving} aria-invalid={Boolean(errors.codeSnippet)} aria-describedby={errors.codeSnippet ? formId + '-code-error' : undefined} />
          {errors.codeSnippet && <p className="create-post-error" id={formId + '-code-error'} role="alert">{errors.codeSnippet}</p>}
          {errors.language && <p className="create-post-error" id={formId + '-language-error'} role="alert">{errors.language}</p>}
        </div>
        <div className="create-post-toolbar">
          <div className="create-post-tools">
            <UnsupportedAttachments />
            <button className="create-post-tool" type="button" aria-label={isSnippetOpen ? 'Hide code snippet editor' : 'Show code snippet editor'}
              title={isSnippetOpen ? 'Hide editor (keeps your code)' : 'Add a code snippet'} aria-expanded={isSnippetOpen}
              aria-controls={formId + '-snippet'} onClick={() => setIsSnippetOpen(current => !current)} disabled={saving}><Icon name="code" /></button>
          </div>
          <button className="create-post-submit" type="submit" disabled={saving}>{saving ? 'Publishing...' : 'Post'}</button>
        </div>
        <p className="create-post-hint">Text: up to 1000 characters. Code: up to 5000. Attachments are unavailable.</p>
        <div className="create-post-notice" role="status">{notice}</div>
      </div>
    </form>
  );
}
