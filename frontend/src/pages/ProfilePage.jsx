import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import EditProfileModal from '../components/profile/EditProfileModal.jsx';
import ProfileHeader from '../components/profile/ProfileHeader.jsx';
import useAuth from '../hooks/useAuth.js';
import usersApi from '../services/usersApi.js';
import { readProfile } from '../services/profileResponse.js';
import { authFeedback } from '../utils/authFeedback.js';
import PublicationList from '../components/posts/PublicationList.jsx';

function ProfileView({ username }) {
  const { user, status, updateUser } = useAuth();
  const navigate = useNavigate();
  const [isEditing, setIsEditing] = useState(false);
  const [ownedAccountId, setOwnedAccountId] = useState(null);
  const [remote, setRemote] = useState({ status: 'loading', profile: null, error: null });
  const [attempt, setAttempt] = useState(0);
  // Keep the own-profile editor attached to the account while a rename redirects its URL.
  const useSession = !username || username.toLowerCase() === user?.username.toLowerCase() || (ownedAccountId && ownedAccountId === user?.id);
  const initializing = status === 'initializing' || status === 'authenticating';

  useEffect(() => {
    if (useSession || initializing) return;
    const controller = new AbortController();
    let active = true;
    usersApi.getPublicProfile(username, { signal: controller.signal }).then(result => {
      const profile = readProfile(result);
      if (active) setRemote({ status: 'ready', profile, error: null });
    }).catch(error => {
      if (active && error.name !== 'AbortError') setRemote({ status: 'error', profile: null, error });
    });
    return () => { active = false; controller.abort(); };
  }, [username, useSession, attempt, initializing]);

  const profile = useSession ? user : remote.profile?.id === user?.id ? user : remote.profile;
  const isOwn = Boolean(user && profile?.id === user.id);

  async function saveProfile(values, options) {
    const updated = await updateUser(values, options);
    if (username) navigate('/profile/' + encodeURIComponent(updated.username), { replace: true });
    return updated;
  }

  if (!useSession && remote.status === 'error') {
    const missing = remote.error.status === 404;
    return <section className="session-status">
      <h1>{missing ? 'Profile not found' : 'Unable to load profile'}</h1>
      <p role="alert">{missing ? 'This user does not exist or is no longer available.' : authFeedback(remote.error, []).message}</p>
      {!missing && <button className="outline-link" type="button" onClick={() => {
        setRemote({ status: 'loading', profile: null, error: null });
        setAttempt(current => current + 1);
      }}>Try again</button>}
    </section>;
  }
  if (!profile) return <section className="session-status"><p role="status">Loading profile...</p></section>;

  return (
    <>
      <ProfileHeader profile={profile} onEdit={isOwn ? () => { setOwnedAccountId(user.id); setIsEditing(true); } : undefined} />
      {isEditing && isOwn && <EditProfileModal profile={user} onSave={saveProfile} onClose={() => setIsEditing(false)} />}
      <section className="profile-posts" aria-label="User publications">
        <header className="profile-posts-header">
          <button type="button" aria-pressed="true">Posts</button>
          <button type="button" aria-pressed="false" disabled title="User reply lists are not supported by the API.">Replies</button>
        </header>
        <PublicationList listKey={'user:' + profile.username.toLowerCase()} emptyText="This user has no publications yet." />
      </section>
    </>
  );
}

export default function ProfilePage() {
  const { username } = useParams();
  return <ProfileView key={username?.toLowerCase() || 'current-user'} username={username} />;
}
