import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Avatar from '../common/Avatar.jsx';
import UnsupportedAttachments from '../posts/UnsupportedAttachments.jsx';
import useData from '../../hooks/useData.js';
import useAuth from '../../hooks/useAuth.js';
import { validateComment } from '../../utils/publicationValidation.js';
import { authFeedback } from '../../utils/authFeedback.js';

export default function CommentForm({ replyingTo, postId }) {
  const formId = useId(), requestRef = useRef(null);
  const { user } = useAuth();
  const { services, pending } = useData();
  const [content, setContent] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => () => requestRef.current?.abort(), []);
  if (!user) return <p className="profile-preview-note"><Link to="/login">Login</Link> to join the conversation.</p>;
  const saving = Boolean(pending['create-comment:' + postId]);
  const blocked = Boolean(pending['comments-write:' + postId] || pending['delete-post:' + postId]);
  const initials = user.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();

  async function handleSubmit(event) {
    event.preventDefault();
    if (requestRef.current || blocked) return;
    const form = event.currentTarget, validation = validateComment(content);
    setError(validation);
    setNotice('');
    if (validation) { form.elements.namedItem('content').focus(); return; }
    const controller = new AbortController();
    requestRef.current = controller;
    try {
      await services.addComment(postId, content.trim(), { signal: controller.signal });
      if (controller.signal.aborted) return;
      setContent('');
      setNotice('Comment published successfully.');
    } catch (cause) {
      if (controller.signal.aborted || cause.name === 'AbortError') return;
      const feedback = authFeedback(cause, ['content']);
      setError(feedback.fields.content || '');
      setNotice(feedback.message);
    } finally { if (requestRef.current === controller) requestRef.current = null; }
  }
  return <form className="create-post comment-form" aria-label="Add a comment" onSubmit={handleSubmit} noValidate aria-busy={saving}>
    <Avatar initials={initials} src={user.avatar} accent />
    <div className="create-post-body">
      <p className="comment-replying">Replying to <span>{replyingTo ? '@' + replyingTo : 'this post'}</span></p>
      <textarea id="reply-content" className="create-post-content" name="content" aria-label="Your comment" placeholder="Write your reply..." rows={2}
        value={content} onChange={event => { setContent(event.target.value); setError(''); setNotice(''); }} readOnly={saving || pending['delete-post:' + postId]}
        aria-invalid={Boolean(error)} aria-describedby={error ? formId + '-error' : undefined} />
      {error && <p className="create-post-error" id={formId + '-error'} role="alert">{error}</p>}
      <div className="create-post-toolbar"><div className="create-post-tools"><UnsupportedAttachments /></div>
        <button className="create-post-submit" type="submit" disabled={blocked}>{saving ? 'Publishing...' : 'Reply'}</button></div>
      <p className="create-post-hint">Text comments only, up to 500 characters. Attachments are unavailable.</p>
      <div className="create-post-notice" role="status">{notice}</div>
    </div>
  </form>;
}
