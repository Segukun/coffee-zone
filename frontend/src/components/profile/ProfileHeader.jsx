import { useId } from 'react';
import { Link } from 'react-router-dom';
import { IoArrowBackOutline, IoCalendarOutline } from 'react-icons/io5';
import Avatar from '../common/Avatar.jsx';

const joinedDateFormatter = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export default function ProfileHeader({ profile, onEdit }) {
  const nameId = useId();
  const initials = profile.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  const joinedDate = profile.createdAt ? new Date(profile.createdAt) : null;
  const hasJoinedDate = joinedDate && Number.isFinite(joinedDate.getTime());

  return (
    <>
      <header className="profile-page-header">
        <Link className="profile-back" to="/" aria-label="Back to Home">
          <IoArrowBackOutline className="icon" size={24} aria-hidden="true" focusable="false" />
        </Link>
        <div>
          <h1>{profile.name}</h1>
          <p>@{profile.username}</p>
        </div>
      </header>
      <section className="profile-overview" aria-labelledby={nameId}>
        <div className="profile-cover">
            <>
              <p>// always learning</p>
              <span>A coffee. An idea. A new commit.</span>
            </>
        </div>
        <div className="profile-details">
          <div className="profile-toolbar">
            <Avatar initials={initials} src={profile.avatar} accent />
            {onEdit && <button className="profile-edit" type="button" aria-haspopup="dialog" onClick={onEdit}>Edit Profile</button>}
          </div>
          <h2 id={nameId}>{profile.name}</h2>
          <p className="profile-username">@{profile.username}</p>
          {profile.bio && <p className="profile-bio">{profile.bio}</p>}
          <ul className="profile-metadata" aria-label="Profile details">
            {hasJoinedDate && <li>
              <IoCalendarOutline className="icon" size={18} aria-hidden="true" focusable="false" />
              <span>Joined <time dateTime={profile.createdAt}>{joinedDateFormatter.format(joinedDate)}</time></span>
            </li>}
          </ul>
        </div>
      </section>
    </>
  );
}
