import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import {
  GIFT_CATALOG,
  countryFlag,
  giftByKey,
  type ChatMessage,
  type Participant,
  type Profile,
  type Room,
} from '../lib/types';
import { Avatar, EmptyState, GoldPill, MicMeter, Modal, Spinner, useToast } from '../components/ui';
import { useMic } from '../hooks/useMic';

interface Props {
  profile: Profile;
  roomId: string;
  onLeave: () => void;
  onProfileChange: () => void;
}

export default function RoomScreen({ profile, roomId, onLeave, onProfileChange }: Props) {
  const notify = useToast();
  const mic = useMic();
  const [room, setRoom] = useState<Room | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [chatText, setChatText] = useState('');
  const [giftOpen, setGiftOpen] = useState(false);
  const [giftTarget, setGiftTarget] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const me = useMemo(
    () => participants.find((p) => p.userId === profile.id) ?? null,
    [participants, profile.id],
  );
  const isHost = room?.ownerId === profile.id;
  const speakers = participants.filter((p) => p.role !== 'listener');
  const listeners = participants.filter((p) => p.role === 'listener');
  const giftableTargets = participants.filter((p) => p.userId !== profile.id);

  const reload = useCallback(async () => {
    const [r, p, m] = await Promise.all([
      api.getRoom(roomId),
      api.listParticipants(roomId),
      api.listMessages(roomId),
    ]);
    setRoom(r);
    setParticipants(p);
    setMessages(m);
    setLoading(false);
    if (p.length && !giftTargets.includes(giftTarget)) {
      const firstSpeaker = p.find((x) => x.userId !== profile.id && x.role !== 'listener');
      setGiftTarget(firstSpeaker?.userId ?? p.find((x) => x.userId !== profile.id)?.userId ?? '');
    }
  }, [roomId, giftTarget, profile.id]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await api.joinRoom(roomId);
        if (!cancelled) await reload();
      } catch (err) {
        if (!cancelled) {
          notify(err instanceof Error ? err.message : 'Could not join this room.', 'error');
          setLoading(false);
        }
      }
    })();
    const unsub = api.subscribe(roomId, () => {
      void reload().catch(() => undefined);
    });
    return () => {
      cancelled = true;
      unsub();
      void api.leaveRoom(roomId).catch(() => undefined);
      mic.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  useEffect(() => {
    if (mic.error) notify(mic.error, 'error');
  }, [mic.error, notify]);

  async function toggleMic() {
    if (me?.isMuted) {
      notify('The host muted you in this room.', 'error');
      return;
    }
    if (mic.active) {
      mic.stop();
      await api.setMic(roomId, false);
      await reload();
      return;
    }
    const started = await mic.start();
    if (started) {
      await api.setMic(roomId, true);
      await reload();
      notify('You are live on mic 🎙️', 'success');
    }
  }

  async function sendChat(e: React.FormEvent) {
    e.preventDefault();
    const body = chatText.trim();
    if (!body) return;
    setChatText('');
    try {
      await api.sendMessage(roomId, body);
      await reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Message not sent.', 'error');
    }
  }

  async function sendGift(key: string) {
    const gift = giftByKey(key);
    if (!giftTarget) {
      notify('Pick who should receive the gift.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await api.sendGift(roomId, giftTarget, key);
      const target = participants.find((p) => p.userId === giftTarget);
      notify(`${gift.emoji} ${gift.label} sent to ${target?.name ?? 'speaker'}`, 'gift');
      setGiftOpen(false);
      onProfileChange();
      void res;
      await reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Gift failed.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function moderate(userId: string, action: 'mute' | 'unmute' | 'kick') {
    try {
      await api.moderateParticipant(roomId, userId, action);
      notify(action === 'kick' ? 'Listener removed.' : `Mic ${action}d.`, 'info');
      await reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed.', 'error');
    }
  }

  async function endRoom() {
    try {
      await api.endRoom(roomId);
      notify('Room ended. Thanks for hosting!', 'success');
      onLeave();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not end the room.', 'error');
    }
  }

  if (loading) {
    return (
      <div className="empty">
        <Spinner /> <span style={{ marginLeft: 8 }}>Joining room…</span>
      </div>
    );
  }

  if (!room) {
    return (
      <div>
        <EmptyState icon="🚪" text="This room has ended or is no longer available." />
        <button className="btn btn-primary btn-block" onClick={onLeave}>
          Back to rooms
        </button>
      </div>
    );
  }

  return (
    <div className="room">
      <div className="room-head">
        <button className="icon-btn" onClick={onLeave} aria-label="Leave room">
          ‹
        </button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 className="room-title">{room.title}</h2>
          <div className="row" style={{ gap: 6, marginTop: 2 }}>
            <span className="pill pill-live">● LIVE</span>
            <span className="tiny muted">👥 {participants.length} here</span>
            {!room.availability.includes('WORLDWIDE') && (
              <span className="tiny muted">
                {countryFlag(room.availability[0])} listed
              </span>
            )}
          </div>
        </div>
        <GoldPill gold={profile.gold} />
      </div>

      {isHost && (
        <div className="row" style={{ gap: 8, marginBottom: 10 }}>
          <span className="pill">🪙 Room gifts {room.giftGold.toLocaleString()}</span>
          <button className="btn btn-ghost btn-sm" onClick={() => setConfirmEnd(true)}>
            End room
          </button>
        </div>
      )}

      {!room.isLive && (
        <div className="banner" data-tone="warn" style={{ marginBottom: 12 }}>
          <span aria-hidden="true">🔒</span>
          <span>This room is closed — you can read the chat history but not speak.</span>
        </div>
      )}

      <div className="stage">
        {speakers.length === 0 ? (
          <EmptyState icon="🎙️" text="No one on mic yet. Be the first to speak." />
        ) : (
          speakers.map((p) => (
            <div key={p.id} className="speaker-card">
              <Avatar
                name={p.name}
                size={64}
                speaking={p.micOn && !p.isMuted}
                muted={!p.micOn || p.isMuted}
              />
              <div className="speaker-name">
                {p.name}
                {p.role === 'host' && <span className="tag">Host</span>}
              </div>
              <div className="tiny muted">
                {p.isMuted ? 'muted' : p.micOn ? 'speaking' : 'mic off'}
              </div>
              {p.userId === profile.id && mic.active && <MicMeter level={mic.level} />}
              {isHost && p.userId !== profile.id && (
                <div className="row" style={{ gap: 6, marginTop: 6 }}>
                  <button
                    className="mini-btn"
                    onClick={() => moderate(p.userId, p.isMuted ? 'unmute' : 'mute')}
                  >
                    {p.isMuted ? 'Unmute' : 'Mute'}
                  </button>
                  <button className="mini-btn" onClick={() => moderate(p.userId, 'kick')}>
                    Remove
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {listeners.length > 0 && (
        <div className="section-title">
          <h2>Listeners · {listeners.length}</h2>
        </div>
      )}
      <div className="row-wrap" style={{ marginBottom: 12 }}>
        {listeners.map((p) => (
          <div key={p.id} className="listener-chip">
            <Avatar name={p.name} size={26} muted />
            <span>{p.name}</span>
            {p.isMuted && <span className="tiny muted">muted</span>}
            {isHost && p.userId !== profile.id && (
              <button className="mini-btn" onClick={() => moderate(p.userId, 'kick')}>
                ✕
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="chat-panel">
        <div className="chat-scroll">
          {messages.length === 0 ? (
            <p className="tiny muted" style={{ margin: 0 }}>
              Chat history starts here. Say hello 👋
            </p>
          ) : (
            messages.map((m) => (
              <div key={m.id} className="chat-line" data-mine={m.userId === profile.id}>
                <strong>{m.name}</strong>
                <span>{m.body}</span>
              </div>
            ))
          )}
          <div ref={chatEndRef} />
        </div>
        <form className="chat-form" onSubmit={sendChat}>
          <input
            className="input"
            value={chatText}
            onChange={(e) => setChatText(e.target.value)}
            placeholder="Send a message…"
            maxLength={300}
            aria-label="Message"
          />
          <button className="btn btn-primary btn-sm" type="submit" disabled={!chatText.trim()}>
            Send
          </button>
        </form>
      </div>

      <div className="room-actions">
        <button
          className={`btn ${mic.active ? 'btn-danger' : 'btn-primary'}`}
          onClick={toggleMic}
          disabled={!room.isLive}
        >
          {mic.active ? '🔴 Stop mic' : '🎙️ Talk'}
        </button>
        <button className="btn btn-gold" onClick={() => setGiftOpen(true)}>
          🎁 Send gift
        </button>
      </div>

      <Modal open={giftOpen} onClose={() => setGiftOpen(false)} title="Send a gift">
        <div className="stack">
          <div className="field">
            <label>Send to</label>
            {giftableTargets.length === 0 ? (
              <p className="tiny muted" style={{ margin: 0 }}>
                Nobody else is in the room yet — invite a friend first.
              </p>
            ) : (
              <div className="row-wrap">
                {giftableTargets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="chip"
                    data-active={giftTarget === p.userId}
                    onClick={() => setGiftTarget(p.userId)}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="gift-grid">
            {GIFT_CATALOG.map((g) => (
              <button
                key={g.key}
                className="gift-card"
                onClick={() => void sendGift(g.key)}
                disabled={busy || !giftTarget || profile.gold < g.gold}
              >
                <span className="gift-emoji">{g.emoji}</span>
                <span>{g.label}</span>
                <span className="pill pill-gold">{g.gold} 🪙</span>
              </button>
            ))}
          </div>
          <p className="tiny muted" style={{ margin: 0, lineHeight: 1.6 }}>
            Gifts are optional — talking in any room is always free. Hosts keep 70% of gift value.
          </p>
        </div>
      </Modal>

      <Modal open={confirmEnd} onClose={() => setConfirmEnd(false)} title="End this room?" center>
        <div className="stack">
          <p className="muted" style={{ margin: 0 }}>
            Listeners will be disconnected. Chat history stays saved.
          </p>
          <button className="btn btn-danger btn-block" onClick={endRoom}>
            End room now
          </button>
          <button className="btn btn-ghost btn-block" onClick={() => setConfirmEnd(false)}>
            Keep it live
          </button>
        </div>
      </Modal>
    </div>
  );
}
