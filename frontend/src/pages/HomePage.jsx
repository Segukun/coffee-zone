import PageHeader from '../components/layout/PageHeader.jsx';
import CreatePost from '../components/posts/CreatePost.jsx';
import PublicationList from '../components/posts/PublicationList.jsx';

export default function HomePage() {
  return (
    <>
      <PageHeader title="Home" subtitle="Your daily dose of code" />
      <CreatePost />
      <section className="post-feed" aria-label="Posts">
        <header className="post-feed-header">
          <h2>For you</h2>
        </header>
        <PublicationList listKey="feed" />
      </section>
    </>
  );
}
