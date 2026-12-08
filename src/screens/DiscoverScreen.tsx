import { useCallback, useEffect, useState } from 'react';
import { api, backendMode } from '../lib/api';
import { COUNTRIES, countryFlag, countryLabel, type Profile, type Room } from '../lib/types';
import { EmptyState, GoldPill, Modal, Spinner, useToast } from '../components/ui';

interface Props {
  profile: Profile;
  country: string;
  onCountryChange: (code: string) => void;
  onOpenRoom: (roomId: string) => void;
  onProfileRefresh: () => void;
}

export default function DiscoverScreen({
  profile,
  country,
  onCountryChange,
  onOpenRoom,
  onProfileRefresh,
}: Props) {
  const notify = useToast();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [availability, setAvailability] = useState<string[]>(['WORLDWIDE']);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await api.listRooms(country);
      setRooms(list);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load rooms.');
    } finally {
      setLoading(false);
    }
  }, [country]);

  useEffect(() => {
    setLoading(true);
    void load();
    const timer = window.setInterval(() => void load(), 12_000);
    return () => window.clearInterval(timer);
  }, [load]);

  function toggleAvailability(code: string) {
    setAvailability((prev) => {
      if (code === 'WORLDWIDE') return ['WORLDWIDE'];
      const without = prev.filter((c) => c !== 'WORLDWIDE');
      return without.includes(code) ? without.filter((c) => c !== code) : [...without, code];
    });
  }

  async function createRoom() {
    if (!title.trim()) {
      notify('Give your room a title first.', 'error');
      return;
    }
    setSaving(true);
    try {
      const room = await api.createRoom({
        title: title.trim(),
        description: description.trim(),
        availability: availability.length ? availability : ['WORLDWIDE'],
      });
      setCreating(false);
      setTitle('');
      setDescription('');
      setAvailability(['WORLDWIDE']);
      notify('Room is live. Invite people to talk!', 'success');
      await load();
      onOpenRoom(room.id);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not create the room.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function watchAd() {
    try {
      const res = await api.claimAdGold();
      notify(`+${res.awarded} free Gold added 🪙`, 'gift');
      onProfileRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not credit Gold.', 'error');
    }
  }

  const fallback =
    country !== 'WORLDWIDE' && rooms.length > 0 && !rooms.some((r) => r.availability.includes(country));

  return (
    <div>
      <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{ flex: 1 }}>
          <div className="tiny muted">Your balance</div>
          <div className="row" style={{ marginTop: 4, gap: 8 }}>
            <GoldPill gold={profile.gold} />
            <span className="pill">💸 Earned {profile.earningsGold.toLocaleString()}</span>
          </div>
        </div>
        <button className="btn btn-gold btn-sm" onClick={watchAd}>
          ▶ Watch ad · +2
        </button>
      </div>

      <div className="section-title">
        <h2>Where are you listening from?</h2>
      </div>
      <div className="scroller" role="tablist" aria-label="Country filter">
        {COUNTRIES.map((c) => (
          <button
            key={c.code}
            className="chip"
            data-active={country === c.code}
            onClick={() => onCountryChange(c.code)}
            role="tab"
            aria-selected={country === c.code}
          >
            {c.flag} {c.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="banner" data-tone="warn" style={{ marginTop: 14 }} role="alert">
          <span aria-hidden="true">⚠️</span>
          <span>{error}</span>
        </div>
      )}

      <div className="section-title">
        <h2>Trending rooms</h2>
        <span className="tiny muted">sorted by gifts today</span>
      </div>

      {fallback && (
        <div className="banner" style={{ marginBottom: 12 }}>
          <span aria-hidden="true">🌍</span>
          <span>
            No live room in {countryLabel(country)} right now — showing Worldwide rooms instead.
          </span>
        </div>
      )}

      {loading ? (
        <div className="empty">
          <Spinner /> <span style={{ marginLeft: 8 }}>Loading rooms…</span>
        </div>
      ) : rooms.length === 0 ? (
        <EmptyState icon="🎧" text="No live rooms yet. Create the first one and start the conversation." />
      ) : (
        <div className="stack">
          {rooms.map((room, index) => (
            <button key={room.id} className="room-card" onClick={() => onOpenRoom(room.id)}>
              {index < 3 && <span className="rank-badge">#{index + 1}</span>}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="room-card-body">
                  <h3>
                    {room.title} {room.availability.includes('WORLDWIDE') ? '' : countryFlag(room.availability[0])}
                  </h3>
                  <p>{room.description || `Hosted by ${room.ownerName}`}</p>
                </div>
                <div className="room-meta">
                  <span className="pill pill-live">● LIVE</span>
                  <span>🪙 {room.giftGold.toLocaleString()}</span>
                  <span>👥 {room.listenerCount}</span>
                  <span>🎙 {room.ownerName}</span>
                </div>
              </div>
              <span aria-hidden="true" style={{ fontSize: 18 }}>
                ›
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="section-title">
        <h2>Start a room</h2>
      </div>
      <button className="btn btn-primary btn-block" onClick={() => setCreating(true)}>
        + Create voice room
      </button>

      {backendMode === 'demo' && (
        <p className="tiny muted" style={{ marginTop: 12, lineHeight: 1.6 }}>
          Demo mode is active. Connect your Supabase project to store rooms, messages and gifts for
          every user worldwide.
        </p>
      )}

      <Modal open={creating} onClose={() => setCreating(false)} title="Create a voice room">
        <div className="stack">
          <div className="field">
            <label htmlFor="room-title">Room title</label>
            <input
              id="room-title"
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Ghana Vibes, Nigeria Night Talk"
              maxLength={60}
            />
          </div>
          <div className="field">
            <label htmlFor="room-desc">Description (optional)</label>
            <textarea
              id="room-desc"
              className="textarea"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What is this room about?"
              maxLength={200}
            />
          </div>
          <div className="field">
            <label>Who can see this room?</label>
            <div className="row-wrap">
              <button
                type="button"
                className="chip"
                data-active={availability.includes('WORLDWIDE')}
                onClick={() => toggleAvailability('WORLDWIDE')}
              >
                🌍 Everywhere
              </button>
              {COUNTRIES.filter((c) => c.code !== 'WORLDWIDE').map((c) => (
                <button
                  key={c.code}
                  type="button"
                  className="chip"
                  data-active={availability.includes(c.code)}
                  onClick={() => toggleAvailability(c.code)}
                >
                  {c.flag} {c.label}
                </button>
              ))}
            </div>
            <p className="tiny muted" style={{ margin: 0 }}>
              Everyone worldwide can still join and talk. This only controls where the room is listed.
            </p>
          </div>
          <button className="btn btn-primary btn-block" onClick={createRoom} disabled={saving}>
            {saving ? <Spinner /> : null} Go live
          </button>
        </div>
      </Modal>
    </div>
  );
}
