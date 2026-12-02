import { useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { IoArrowBackOutline } from 'react-icons/io5';
import CommentForm from '../components/comments/CommentForm.jsx';
import PostCard from '../components/posts/PostCard.jsx';
import PublicationList from '../components/posts/PublicationList.jsx';
import useData from '../hooks/useData.js';
import useAuth from '../hooks/useAuth.js';
import { authFeedback } from '../utils/authFeedback.js';

export default function ThreadPage() {
  const { postId } = useParams(), location = useLocation(), navigate = useNavigate(), headingRef = useRef(null);
  const { posts, services, details, countErrors } = useData();
  const { status } = useAuth();
  const ready = !['initializing', 'authenticating'].includes(status);
  const detail = details[postId], post = posts[postId];
  const postReady = Boolean(post);
  useEffect(() => { if (ready) return services.watchPost(postId); }, [postId, ready, services]);
  useEffect(() => { if (postReady) headingRef.current?.focus(); }, [postId, postReady]);
  useEffect(() => { window.scrollTo(0, 0); }, [postId]);

  if (detail?.status === 'deleted' || detail?.error?.status === 404) return <section className="session-status"><h1>Post not found</h1><p>This publication is no longer available.</p><Link to="/">Back to Home</Link></section>;
  if (!post) return <section className="session-status">
    {detail?.status === 'error' ? <><p role="alert">{authFeedback(detail.error, []).message}</p><button className="outline-link" type="button" onClick={() => services.loadPost(postId, { force: true })}>Try again</button></>
      : <p role="status">Loading publication...</p>}
  </section>;

  return <>
    <header className="thread-page-header">
      <button className="thread-back" type="button" aria-label="Go back" onClick={() => location.state?.threadFrom ? navigate(-1) : navigate('/')}>
        <IoArrowBackOutline className="icon" size={24} aria-hidden="true" focusable="false" />
      </button><div><h1 ref={headingRef} tabIndex={-1}>Post</h1><p>Keep the conversation going</p></div>
    </header>
    <PostCard post={post} isDetail />
    {detail?.status === 'error' && !countErrors[postId] && <p className="profile-preview-note" role="alert">Unable to refresh this publication. <button type="button" className="auth-text-button" onClick={() => services.loadPost(postId, { force: true })}>Try again</button></p>}
    <CommentForm key={postId} replyingTo={post.author?.username} postId={postId} />
    <section className="thread-comments" aria-labelledby="thread-comments-heading">
      <header className="thread-comments-header"><h2 id="thread-comments-heading">Comments <span>{post.commentsCount}</span></h2></header>
      {countErrors[postId] && <div className="publication-feedback"><p role="alert">Your comment change was saved, but the comment count could not be refreshed.</p><button className="outline-link" type="button" onClick={() => services.refreshCount(postId)}>Refresh count</button></div>}
      <PublicationList listKey={'comments:' + postId} isComments emptyText="No comments yet. Be the first to join this conversation." />
    </section>
  </>;
}
