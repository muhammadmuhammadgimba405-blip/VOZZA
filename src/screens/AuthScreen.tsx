import { useState } from 'react';
import { api, backendMode } from '../lib/api';
import { COUNTRIES, type Profile } from '../lib/types';
import { Spinner, useToast } from '../components/ui';

export default function AuthScreen({ onAuthed }: { onAuthed: (p: Profile) => void }) {
  const notify = useToast();
  const [tab, setTab] = useState<'signin' | 'signup'>('signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [country, setCountry] = useState('NG');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (tab === 'signin') {
        const profile = await api.signIn(email.trim(), password);
        onAuthed(profile);
        notify(`Welcome back, ${profile.displayName}`, 'success');
      } else {
        const handle = username.trim() || email.split('@')[0];
        const result = await api.signUp({
          email: email.trim(),
          password,
          username: handle,
          country,
        });
        if (result.needsEmailConfirm) {
          notify('Check your email to confirm your account, then sign in.', 'info');
          setTab('signin');
        } else if (result.profile) {
          onAuthed(result.profile);
          notify('Account created — 50 Gold added to start 🪙', 'success');
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Something went wrong.';
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="auth-hero">
          <div className="brand-mark" style={{ margin: '0 auto', width: 48, height: 48, fontSize: 22 }}>
            🎙️
          </div>
          <h1>VOZZA</h1>
          <p>
            Voice rooms worldwide. Talk free, send gifts when you want, and win voice challenges.
          </p>
        </div>

        <div className="segmented" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'signup'}
            data-active={tab === 'signup'}
            onClick={() => setTab('signup')}
          >
            Create account
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'signin'}
            data-active={tab === 'signin'}
            onClick={() => setTab('signin')}
          >
            Sign in
          </button>
        </div>

        <form className="stack" onSubmit={submit}>
          {tab === 'signup' && (
            <div className="field">
              <label htmlFor="username">Display name</label>
              <input
                id="username"
                className="input"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. Amaka O."
                autoComplete="nickname"
                maxLength={32}
              />
            </div>
          )}

          <div className="field">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              className="input"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              required
            />
          </div>

          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
              autoComplete={tab === 'signin' ? 'current-password' : 'new-password'}
              required
            />
          </div>

          {tab === 'signup' && (
            <div className="field">
              <label htmlFor="country">Your country</label>
              <select
                id="country"
                className="select"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
              >
                {COUNTRIES.filter((c) => c.code !== 'WORLDWIDE').map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.flag} {c.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {error && (
            <div className="banner" data-tone="warn" role="alert">
              <span aria-hidden="true">⚠️</span>
              <span>{error}</span>
            </div>
          )}

          <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
            {busy ? <Spinner /> : null}
            {tab === 'signin' ? 'Sign in' : 'Create my VOZZA account'}
          </button>
        </form>

        <p className="tiny muted" style={{ textAlign: 'center', marginTop: 14, lineHeight: 1.5 }}>
          Free to talk. Gifts are always optional.
          {backendMode === 'demo' && (
            <>
              <br />
              Demo mode: accounts and rooms are stored on this device until Supabase is connected.
            </>
          )}
        </p>
      </div>
    </div>
  );
}
