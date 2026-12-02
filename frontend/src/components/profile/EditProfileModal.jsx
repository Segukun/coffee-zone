import { useEffect, useId, useRef, useState } from 'react';
import { IoCameraOutline, IoImageOutline } from 'react-icons/io5';
import Avatar from '../common/Avatar.jsx';
import { validateProfile, profileChanges } from '../../utils/profileValidation.js';
import { authFeedback } from '../../utils/authFeedback.js';

export default function EditProfileModal({ profile, onSave, onClose }) {
  const formId = useId();
  const dialogRef = useRef(null);
  const requestRef = useRef(null);
  const [values, setValues] = useState({ name: profile.name, username: profile.username, bio: profile.bio || '', avatar: profile.avatar || '' });
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const initials = profile.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  const avatarPreview = validateProfile(values).avatar ? '' : values.avatar.trim();

  useEffect(() => {
    dialogRef.current.showModal();
    return () => requestRef.current?.abort();
  }, []);

  function handleClose() {
    requestRef.current?.abort();
    dialogRef.current.close();
    onClose();
  }

  function handleChange(event) {
    const { name, value } = event.target;
    setValues(current => ({ ...current, [name]: value }));
    setErrors(current => ({ ...current, [name]: undefined }));
    setNotice('');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (requestRef.current) return;
    const form = event.currentTarget;
    const nextErrors = validateProfile(values);
    setErrors(nextErrors);
    setNotice('');
    const firstInvalid = Object.keys(nextErrors)[0];
    if (firstInvalid) {
      form.elements.namedItem(firstInvalid).focus();
      return;
    }
    const changes = profileChanges(values, profile);
    if (!Object.keys(changes).length) {
      setNotice('No changes to save.');
      return;
    }
    const controller = new AbortController();
    requestRef.current = controller;
    setSaving(true);
    try {
      await onSave(changes, { signal: controller.signal });
      if (!controller.signal.aborted) handleClose();
    } catch (error) {
      if (controller.signal.aborted || error.name === 'AbortError') return;
      const feedback = authFeedback(error, ['name', 'username', 'bio', 'avatar']);
      if (error.code === 'DUPLICATE_KEY' && !feedback.fields.username) feedback.fields.username = 'This username is already in use.';
      setErrors(feedback.fields);
      setNotice(feedback.message);
      const firstField = Object.keys(feedback.fields)[0];
      if (firstField) form.elements.namedItem(firstField).focus();
    } finally {
      if (requestRef.current === controller) requestRef.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  return (
    <dialog ref={dialogRef} className="edit-profile-modal" aria-labelledby={formId + '-title'}
      aria-describedby={formId + '-description'} onCancel={event => { event.preventDefault(); handleClose(); }}>
      <header className="edit-profile-heading">
        <h2 id={formId + '-title'}>Edit Profile</h2>
        <p id={formId + '-description'}>Update your profile details.</p>
      </header>
      <form className="edit-profile-form" onSubmit={handleSubmit} aria-busy={saving} noValidate>
        <div className="edit-profile-media">
          <div className="profile-cover edit-profile-banner">
            <p>// always learning</p>
            <span>A coffee. An idea. A new commit.</span>
            <button className="edit-profile-image-button" type="button" aria-label="Change profile banner"
              title="Banner uploads are not supported by the API." disabled>
              <span className="edit-profile-image-overlay" aria-hidden="true">
                <IoImageOutline className="icon" size={28} focusable="false" /><span>Banner unavailable</span>
              </span>
            </button>
          </div>
          <div className="edit-profile-photo">
            <Avatar initials={initials} src={avatarPreview} accent />
            <button className="edit-profile-image-button" type="button" aria-label="Upload profile photo"
              title="Photo uploads are not supported. Use the avatar URL field." disabled>
              <span className="edit-profile-image-overlay" aria-hidden="true"><IoCameraOutline className="icon" size={24} focusable="false" /></span>
            </button>
          </div>
          <p className="edit-profile-image-hint">Use an avatar URL below. Photo and banner uploads are not supported.</p>
        </div>
        {['name', 'username', 'bio', 'avatar'].map(field => (
          <div className="edit-profile-field" key={field}>
            <label htmlFor={formId + '-' + field}>
              {{ name: 'Name', username: 'Username', bio: 'Bio', avatar: 'Avatar URL' }[field]}
              {['bio', 'avatar'].includes(field) && <span> (optional)</span>}
            </label>
            {field === 'bio' ? <textarea id={formId + '-' + field} name={field} rows={4} value={values[field]}
              onChange={handleChange} readOnly={saving} aria-invalid={Boolean(errors[field])}
              aria-describedby={errors[field] ? formId + '-' + field + '-error' : undefined} /> : (
              <div className={field === 'username' ? 'edit-profile-username' : undefined}>
                {field === 'username' && <span aria-hidden="true">@</span>}
                <input id={formId + '-' + field} name={field} type={field === 'avatar' ? 'url' : 'text'}
                  autoComplete={field === 'name' ? 'name' : field === 'username' ? 'username' : 'off'}
                  autoCapitalize={field === 'username' ? 'none' : undefined} spellCheck={field === 'username' ? false : undefined}
                  required={field === 'name' || field === 'username'} value={values[field]} onChange={handleChange} readOnly={saving}
                  placeholder={field === 'avatar' ? 'https://example.com/avatar.png' : undefined}
                  aria-invalid={Boolean(errors[field])} aria-describedby={errors[field] ? formId + '-' + field + '-error' : undefined} />
              </div>
            )}
            {errors[field] && <p className="edit-profile-error" id={formId + '-' + field + '-error'} role="alert">{errors[field]}</p>}
          </div>
        ))}
        <div className="edit-profile-notice" role="status">{notice || (saving ? 'Saving your profile...' : '')}</div>
        <footer className="edit-profile-actions">
          <button className="edit-profile-secondary" type="button" onClick={handleClose}>Cancel</button>
          <button className="edit-profile-submit" type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Changes'}</button>
        </footer>
      </form>
    </dialog>
  );
}
