import { useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import Avatar from '../common/Avatar.jsx';
import Icon from '../common/Icon.jsx';
import useData from '../../hooks/useData.js';
import useAuth from '../../hooks/useAuth.js';
import { authFeedback } from '../../utils/authFeedback.js';

const dateFormatter = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' });

export default function PostCard({ post, isComment = false, isDetail = false }) {
  const authorId = useId(), location = useLocation();
  const { user } = useAuth();
  const { services, pending } = useData();
  const deletingRef = useRef(false);
  const [error, setError] = useState('');
  const author = post.author;
  const name = author?.name || 'Deleted user';
  const initials = author ? name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase() : '?';
  const own = Boolean(user && author?.id === user.id);
  const date = new Date(post.createdAt);
  const threadPath = '/posts/' + (isComment ? post.postId : post.id);
  const parentId = isComment ? post.postId : post.id;
  const deleting = Boolean(pending[isComment ? 'delete-comment:' + post.id : 'delete-post:' + post.id]);
  const liking = !isComment && Boolean(pending['like:' + post.id]);
  const deleteBlocked = deleting || pending['delete-post:' + parentId] || pending['comments-write:' + parentId] || (!isComment && liking);
  const contentElement = <p className="post-content">{post.content.split(/(#[\p{L}\p{N}_]+)/gu).map((part, index) =>
    part.startsWith('#') ? <span className="post-hashtag" key={index}>{part}</span> : part)}</p>;

  async function handleLike() {
    if (liking || pending['delete-post:' + post.id]) return;
    setError('');
    try { await services.toggleLike(post.id); }
    catch (cause) { if (cause.name !== 'AbortError') setError(authFeedback(cause, []).message); }
  }
  async function handleDelete(event) {
    if (deletingRef.current || deleteBlocked) return;
    if (!window.confirm(isComment ? 'Delete this comment?' : 'Delete this post and all its comments?')) return;
    event.currentTarget.closest('details').open = false;
    deletingRef.current = true;
    setError('');
    try {
      if (isComment) await services.removeComment(post.postId, post.id);
      else await services.removePost(post.id);
    } catch (cause) { if (cause.name !== 'AbortError') setError(authFeedback(cause, []).message); }
    finally { deletingRef.current = false; }
  }

  return <article className={'post-card' + (isComment ? ' comment-card' : '') + (isDetail ? ' thread-selected' : '')} aria-labelledby={authorId} aria-busy={deleting || liking}>
    <Avatar initials={initials} src={author?.avatarUrl} accent={own} />
    <div className="post-body">
      <header className="post-header">
        <div className="post-author">
          <h3 id={authorId}>{author?.username ? <Link to={'/profile/' + encodeURIComponent(author.username)}>{name}</Link> : name}</h3>
          {author?.username && <span className="post-username">@{author.username}</span>}
          <span className="post-date-separator" aria-hidden="true">·</span>
          <time dateTime={post.createdAt} title={date.toLocaleString('en')}>{dateFormatter.format(date)}</time>
        </div>
        {own && <details className="post-options">
          <summary className="post-more" aria-label={'Options for your ' + (isComment ? 'comment' : 'post')}><Icon name="more" /></summary>
          <div className="post-options-panel"><button type="button" onClick={handleDelete} disabled={deleteBlocked}>{deleting ? 'Deleting...' : isComment ? 'Delete comment' : 'Delete post'}</button></div>
        </details>}
      </header>
      {contentElement}
      {!isComment && post.codeSnippet && <figure className="post-snippet"><figcaption>{post.codeSnippet.language}</figcaption>
        <pre tabIndex={0} aria-label={post.codeSnippet.language + ' code snippet'}><code>{post.codeSnippet.code}</code></pre></figure>}
      {!isComment && <footer className="post-actions">
        <button className={'post-action' + (post.isLiked ? ' is-liked' : '')} type="button" aria-label={post.likesCount + ' likes'}
          aria-pressed={post.isLiked} aria-busy={liking} onClick={handleLike} disabled={!user || liking || pending['delete-post:' + post.id]} title={user ? undefined : 'Login to like a post.'}>
          <Icon name="heart" /><span>{post.likesCount}</span>
        </button>
        {isDetail && user ? <button className="post-action" type="button" aria-label={'Reply to ' + name} onClick={() => document.getElementById('reply-content')?.focus()}>
          <Icon name="comment" /><span>{post.commentsCount}</span><span>Reply</span>
        </button> : <Link className="post-action" to={threadPath} state={{ threadFrom: location.pathname }}
          aria-label={'View ' + post.commentsCount + ' comments on ' + name + "'s post"}><Icon name="comment" /><span>{post.commentsCount}</span></Link>}
      </footer>}
      {liking && <p className="create-post-notice" role="status">Updating like...</p>}
      {deleting && <p className="create-post-notice" role="status">{isComment ? 'Deleting comment...' : 'Deleting post...'}</p>}
      {error && <p className="create-post-error" role="alert">{error}</p>}
    </div>
  </article>;
}
