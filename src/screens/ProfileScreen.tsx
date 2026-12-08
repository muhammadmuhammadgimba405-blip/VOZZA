import { useState } from 'react';
import { api } from '../lib/api';
import {
  COUNTRIES,
  formatGoldPrice,
  type Profile,
} from '../lib/types';
import { Avatar, GoldPill, Spinner, useToast } from '../components/ui';

interface Props {
  profile: Profile;
  onProfileChange: () => void;
  onSignOut: () => void;
}

export default function ProfileScreen({ profile, onProfileChange, onSignOut }: Props) {
  const notify = useToast();
  const [name, setName] = useState(profile.displayName);
  const [country, setCountry] = useState(profile.country);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  async function save() {
    setSaving(true);
    try {
      await api.updateProfile({ displayName: name.trim() || profile.displayName, country });
      onProfileChange();
      notify('Profile updated.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function changeAvatar(file: File) {
    setUploading(true);
    try {
      await api.uploadAvatar(file);
      onProfileChange();
      notify('Photo updated.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not upload photo.', 'error');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div>
      <div className="card" style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
        <div className="stack" style={{ alignItems: 'center', gap: 4 }}>
          <Avatar name={profile.displayName} url={profile.avatarUrl} size={62} />
          <label className="tiny muted" style={{ cursor: 'pointer' }} htmlFor="avatar-input">
            {uploading ? 'Uploading…' : '📷 Change'}
          </label>
          <input
            id="avatar-input"
            type="file"
            accept="image/*"
            hidden
            onChange={(event) => {
              const picked = event.target.files?.[0];
              event.target.value = '';
              if (picked) void changeAvatar(picked);
            }}
          />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={{ margin: 0, fontSize: 19 }}>{profile.displayName}</h2>
          <div className="tiny muted" style={{ wordBreak: 'break-all' }}>
            {profile.email || 'VOZZA member'}
          </div>
          <div className="row" style={{ gap: 8, marginTop: 8 }}>
            <GoldPill gold={profile.gold} />
            <span className="pill">💸 {profile.earningsGold.toLocaleString()} earned</span>
          </div>
        </div>
      </div>

      <div className="section-title">
        <h2>Edit profile</h2>
      </div>
      <div className="stack">
        <div className="field">
          <label htmlFor="display-name">Display name</label>
          <input
            id="display-name"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={32}
          />
        </div>
        <div className="field">
          <label htmlFor="profile-country">Country</label>
          <select
            id="profile-country"
            className="select"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
          >
            {COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.flag} {c.label}
              </option>
            ))}
          </select>
        </div>
        <button className="btn btn-primary btn-block" onClick={save} disabled={saving}>
          {saving ? <Spinner /> : null} Save changes
        </button>
      </div>

      <div className="section-title">
        <h2>Gold</h2>
      </div>
      <div className="card">
        <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.7 }}>
          1 Gold = {formatGoldPrice(1, profile.country)}. Gifts are always optional — every room is
          free to join and free to talk in. Hosts keep 70% of the Gold their room receives.
        </p>
        <div className="row" style={{ marginTop: 10, gap: 8, flexWrap: 'wrap' }}>
          <span className="pill">🌹 Rose 1</span>
          <span className="pill">💖 Heart 5</span>
          <span className="pill">👑 Crown 20</span>
        </div>
        <p className="tiny muted" style={{ margin: '10px 0 0' }}>
          Free Gold: watch a rewarded ad in the Rooms tab (up to 10 per day).
        </p>
      </div>

      <div className="section-title">
        <h2>Account</h2>
      </div>
      <div className="card">
        <p className="tiny muted" style={{ margin: 0, lineHeight: 1.7 }}>
          Backend: your Supabase project — auth, database, private storage and realtime.
        </p>
        <button
          className="btn btn-ghost btn-block"
          style={{ marginTop: 12 }}
          onClick={() => {
            void api.signOut().then(onSignOut);
          }}
        >
          Sign out
        </button>
      </div>
    </div>
  );
}
