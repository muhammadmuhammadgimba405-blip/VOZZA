import { useCallback, useEffect, useState } from 'react';
import { api, backendMode } from './lib/api';
import type { Profile } from './lib/types';
import { Spinner, ToastProvider } from './components/ui';
import AuthScreen from './screens/AuthScreen';
import DiscoverScreen from './screens/DiscoverScreen';
import RoomScreen from './screens/RoomScreen';
import VideosScreen from './screens/VideosScreen';
import ChallengesScreen from './screens/ChallengesScreen';
import ProfileScreen from './screens/ProfileScreen';

type Tab = 'rooms' | 'videos' | 'challenges' | 'profile';

const COUNTRY_KEY = 'vozza.country';

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'rooms', label: 'Rooms', icon: '🎧' },
  { id: 'videos', label: 'Videos', icon: '🎬' },
  { id: 'challenges', label: 'Challenges', icon: '🏆' },
  { id: 'profile', label: 'Profile', icon: '👤' },
];

function Shell() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [booting, setBooting] = useState(true);
  const [tab, setTab] = useState<Tab>('rooms');
  const [roomId, setRoomId] = useState<string | null>(null);
  const [country, setCountry] = useState<string>(() => {
    try {
      return window.localStorage.getItem(COUNTRY_KEY) || 'WORLDWIDE';
    } catch {
      return 'WORLDWIDE';
    }
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const session = await api.getSessionProfile();
        if (!cancelled) setProfile(session);
      } catch {
        /* A stale session should not block the app. */
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(COUNTRY_KEY, country);
    } catch {
      /* ignore private-mode storage errors */
    }
  }, [country]);

  const refreshProfile = useCallback(async () => {
    try {
      const next = await api.getSessionProfile();
      if (next) setProfile(next);
    } catch {
      /* ignore */
    }
  }, []);

  if (booting) {
    return (
      <div className="boot">
        <div className="brand-mark">🎙️</div>
        <h1>VOZZA</h1>
        <Spinner />
      </div>
    );
  }

  if (!profile) {
    return <AuthScreen onAuthed={(p) => setProfile(p)} />;
  }

  return (
    <div className="app">
      <header className="app-head">
        <div className="row" style={{ gap: 8 }}>
          <span className="brand-mark small">🎙️</span>
          <strong style={{ letterSpacing: '0.14em', fontSize: 13 }}>VOZZA</strong>
        </div>
        {backendMode === 'demo' ? (
          <span className="pill" title="Connect Supabase to sync everyone">
            demo
          </span>
        ) : (
          <span className="pill pill-live">live</span>
        )}
      </header>

      <main className="app-main">
        {roomId ? (
          <RoomScreen
            profile={profile}
            roomId={roomId}
            onLeave={() => {
              setRoomId(null);
              void refreshProfile();
            }}
            onProfileChange={() => void refreshProfile()}
          />
        ) : tab === 'rooms' ? (
          <DiscoverScreen
            profile={profile}
            country={country}
            onCountryChange={setCountry}
            onOpenRoom={setRoomId}
            onProfileRefresh={() => void refreshProfile()}
          />
        ) : tab === 'videos' ? (
          <VideosScreen profile={profile} country={country} />
        ) : tab === 'challenges' ? (
          <ChallengesScreen profile={profile} country={country} />
        ) : (
          <ProfileScreen
            profile={profile}
            onProfileChange={() => void refreshProfile()}
            onSignOut={() => setProfile(null)}
          />
        )}
      </main>

      {!roomId && (
        <nav className="tabbar" aria-label="Main navigation">
          {TABS.map((t) => (
            <button
              key={t.id}
              data-active={tab === t.id}
              onClick={() => setTab(t.id)}
              aria-current={tab === t.id ? 'page' : undefined}
            >
              <span aria-hidden="true">{t.icon}</span>
              {t.label}
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <Shell />
    </ToastProvider>
  );
}
