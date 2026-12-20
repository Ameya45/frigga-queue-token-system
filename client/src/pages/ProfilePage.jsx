import { useEffect, useState } from 'react';
import { AlertCircle, KeyRound, Loader2, Save, UserCheck } from 'lucide-react';
import { profileApi } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { formatLocalDateTime } from '../utils/date';

export function ProfilePage() {
  const { setUser } = useAuth();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [profileMeta, setProfileMeta] = useState(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [profileSuccess, setProfileSuccess] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');

  const loadProfile = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const data = await profileApi.get();
      setProfileMeta(data.user);
      setName(data.user.name);
      setEmail(data.user.email);
      setUser(data.user);
    } catch (err) {
      setLoadError(err.message || 'Failed to load profile');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProfile();
  }, []);

  const handleProfileSubmit = async (e) => {
    e.preventDefault();
    setProfileError('');
    setProfileSuccess('');
    setProfileSaving(true);

    try {
      const data = await profileApi.update({ name: name.trim(), email: email.trim() });
      setProfileMeta(data.user);
      setUser(data.user);
      setProfileSuccess(data.message || 'Profile updated successfully');
    } catch (err) {
      setProfileError(err.message || 'Failed to update profile');
    } finally {
      setProfileSaving(false);
    }
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');

    if (newPassword.length < 6) {
      setPasswordError('New password must be at least 6 characters');
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match');
      return;
    }

    setPasswordSaving(true);
    try {
      const data = await profileApi.changePassword({ currentPassword, newPassword });
      setPasswordSuccess(data.message || 'Password updated successfully');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setPasswordError(err.message || 'Failed to update password');
    } finally {
      setPasswordSaving(false);
    }
  };

  if (loading) {
    return (
      <main className="container">
        <div className="state-box">
          <Loader2 size={28} className="spinner" />
          <p>Loading profile...</p>
        </div>
      </main>
    );
  }

  if (loadError) {
    return (
      <main className="container">
        <div className="state-box">
          <AlertCircle size={32} style={{ color: 'var(--danger)' }} />
          <h3>Could not load profile</h3>
          <p>{loadError}</p>
          <button type="button" className="btn btn-secondary" onClick={loadProfile}>
            Retry
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="container">
      <div className="page-header">
        <h1 className="page-title">Profile &amp; Security</h1>
      </div>

      <div className="profile-grid">
        <section className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem' }}>
            <UserCheck size={20} style={{ color: 'var(--accent)' }} />
            <h2 style={{ margin: 0, fontSize: '1.15rem' }}>Account Details</h2>
          </div>

          <form className="form-stack" onSubmit={handleProfileSubmit}>
            {profileError && <div className="alert alert-error">{profileError}</div>}
            {profileSuccess && <div className="alert alert-success">{profileSuccess}</div>}

            <div className="field">
              <label htmlFor="profile-name">Name</label>
              <input
                id="profile-name"
                type="text"
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                minLength={2}
                maxLength={80}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="profile-email">Email</label>
              <input
                id="profile-email"
                type="email"
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            {profileMeta?.createdAt && (
              <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                Member since {formatLocalDateTime(profileMeta.createdAt)}
              </p>
            )}

            <button type="submit" className="btn btn-primary" disabled={profileSaving}>
              {profileSaving ? <Loader2 size={16} className="spinner" /> : <Save size={16} />}
              <span>{profileSaving ? 'Saving...' : 'Save profile'}</span>
            </button>
          </form>
        </section>

        <section className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem' }}>
            <KeyRound size={20} style={{ color: 'var(--accent)' }} />
            <h2 style={{ margin: 0, fontSize: '1.15rem' }}>Change Password</h2>
          </div>

          <form className="form-stack" onSubmit={handlePasswordSubmit}>
            {passwordError && <div className="alert alert-error">{passwordError}</div>}
            {passwordSuccess && <div className="alert alert-success">{passwordSuccess}</div>}

            <div className="field">
              <label htmlFor="current-password">Current password</label>
              <input
                id="current-password"
                type="password"
                className="input"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                autoComplete="current-password"
              />
            </div>

            <div className="field">
              <label htmlFor="new-password">New password</label>
              <input
                id="new-password"
                type="password"
                className="input"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                minLength={6}
                required
                autoComplete="new-password"
              />
            </div>

            <div className="field">
              <label htmlFor="confirm-new-password">Confirm new password</label>
              <input
                id="confirm-new-password"
                type="password"
                className="input"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                minLength={6}
                required
                autoComplete="new-password"
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={passwordSaving}>
              {passwordSaving ? <Loader2 size={16} className="spinner" /> : <KeyRound size={16} />}
              <span>{passwordSaving ? 'Updating...' : 'Update password'}</span>
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}
