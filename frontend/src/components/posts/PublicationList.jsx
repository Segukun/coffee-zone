import usePublicationList from '../../hooks/usePublicationList.js';
import { authFeedback } from '../../utils/authFeedback.js';
import PostCard from './PostCard.jsx';
import { nextPublicationPage } from '../../utils/publicationPagination.js';

export default function PublicationList({ listKey, emptyText = 'No posts yet. Be the first to share something.', isComments = false }) {
  const { list, items, loadMore, retry } = usePublicationList(listKey);
  const loading = ['idle', 'loading'].includes(list.status);
  const pageLimit = list.hasMore && nextPublicationPage(list.page, list.limit, { more: true, dirty: list.dirty }) === null;
  return <>
    {items.length > 0 && <ul className="post-list">{items.map(item => <li key={item.id}><PostCard post={item} isComment={isComments} /></li>)}</ul>}
    {loading && <p className="profile-preview-note" role="status">{isComments ? 'Loading comments...' : 'Loading publications...'}</p>}
    {list.status === 'ready' && !items.length && <p className="profile-preview-note">{emptyText}</p>}
    {list.status === 'error' && <div className="publication-feedback"><p role="alert">{authFeedback(list.error, []).message}</p><button className="outline-link" type="button" onClick={retry}>Try again</button></div>}
    {pageLimit && <p className="profile-preview-note" role="status">This view has reached its page limit.</p>}
    {list.hasMore && !pageLimit && <div className="publication-feedback"><button className="outline-link" type="button" onClick={loadMore} disabled={loading}>{loading ? 'Loading...' : 'Load More'}</button></div>}
  </>;
}
