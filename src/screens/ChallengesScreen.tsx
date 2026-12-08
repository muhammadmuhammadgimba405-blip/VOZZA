import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { countryFlag, type Challenge, type Profile } from '../lib/types';
import { Avatar, EmptyState, Spinner, useToast } from '../components/ui';

interface Props {
  profile: Profile;
  country: string;
}

const MAX_SECONDS = 20;

function daysLeft(endsAt: string): string {
  const diff = new Date(endsAt).getTime() - Date.now();
  if (Number.isNaN(diff)) return 'ending soon';
  const days = Math.ceil(diff / 86_400_000);
  return days > 0 ? `${days} day${days === 1 ? '' : 's'} left` : 'closing today';
}

export default function ChallengesScreen({ profile, country }: Props) {
  const notify = useToast();
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [loading, setLoading] = useState(true);
  const [playing, setPlaying] = useState<string | null>(null);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [submitting, setSubmitting] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const ticker = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      setChallenges(await api.listChallenges(country));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not load challenges.', 'error');
    } finally {
      setLoading(false);
    }
  }, [country, notify]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  useEffect(() => {
    return () => {
      if (ticker.current) window.clearInterval(ticker.current);
      const rec = recorder.current;
      if (rec && rec.state !== 'inactive') rec.stop();
    };
  }, []);

  function clearTicker() {
    if (ticker.current) {
      window.clearInterval(ticker.current);
      ticker.current = null;
    }
  }

  async function startRecording(challengeId: string) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunks.current = [];
      rec.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.current.push(event.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(chunks.current, { type: 'audio/webm' });
        chunks.current = [];
        if (blob.size > 0) void submitEntry(challengeId, blob);
      };
      recorder.current = rec;
      rec.start();
      setRecordingId(challengeId);
      setElapsed(0);
      clearTicker();
      ticker.current = window.setInterval(() => {
        setElapsed((prev) => (prev + 1 >= MAX_SECONDS ? MAX_SECONDS : prev + 1));
      }, 1000);
    } catch {
      notify('Microphone permission is needed to record an entry.', 'error');
    }
  }

  function stopRecording() {
    clearTicker();
    setRecordingId(null);
    const rec = recorder.current;
    recorder.current = null;
    if (rec && rec.state !== 'inactive') rec.stop();
  }

  async function submitEntry(challengeId: string, blob: Blob) {
    setSubmitting(challengeId);
    try {
      const entryId = await api.joinChallenge(challengeId);
      await api.uploadEntryAudio(entryId, blob);
      notify('Entry submitted! Share the challenge to collect votes.', 'success');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not submit your entry.', 'error');
    } finally {
      setSubmitting(null);
    }
  }

  async function join(challengeId: string) {
    try {
      await api.joinChallenge(challengeId);
      notify('You joined the challenge. Record your entry to get votes!', 'success');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not join.', 'error');
    }
  }

  async function vote(entryId: string) {
    setChallenges((prev) =>
      prev.map((c) => ({
        ...c,
        entries: c.entries.map((e) =>
          e.id === entryId
            ? { ...e, likes: e.likes + (e.likedByMe ? -1 : 1), likedByMe: !e.likedByMe }
            : e,
        ),
      })),
    );
    try {
      await api.toggleEntryLike(entryId);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Vote not saved.', 'error');
      void load();
    }
  }

  return (
    <div>
      <div className="section-title">
        <h2>Voice challenges</h2>
        <span className="tiny muted">most votes win</span>
      </div>

      {loading ? (
        <div className="empty">
          <Spinner /> <span style={{ marginLeft: 8 }}>Loading challenges…</span>
        </div>
      ) : challenges.length === 0 ? (
        <EmptyState icon="🏆" text="No challenges running right now. Check back soon." />
      ) : (
        <div className="stack">
          {challenges.map((challenge) => {
            const joined = challenge.entries.some((e) => e.userId === profile.id);
            const leader = challenge.entries[0];
            return (
              <div key={challenge.id} className="card">
                <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
                  <div style={{ flex: 1 }}>
                    <div className="row" style={{ gap: 6 }}>
                      <span className="pill pill-gold">🪙 {challenge.prizeGold} prize</span>
                      <span className="pill">
                        {countryFlag(challenge.country)} {challenge.country === 'WORLDWIDE' ? 'Global' : challenge.country}
                      </span>
                    </div>
                    <h3 style={{ margin: '8px 0 4px', fontSize: 17 }}>{challenge.title}</h3>
                    <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                      {challenge.description}
                    </p>
                  </div>
                </div>

                <div className="row" style={{ marginTop: 10, gap: 8, flexWrap: 'wrap' }}>
                  <span className="tiny muted">⏳ {daysLeft(challenge.endsAt)}</span>
                  <span className="tiny muted">🎤 {challenge.entries.length} entries</span>
                  {leader && <span className="tiny muted">🥇 {leader.name} · {leader.likes} votes</span>}
                </div>

                {challenge.entries.length > 0 && (
                  <div className="stack" style={{ marginTop: 12, gap: 8 }}>
                    {challenge.entries.slice(0, 4).map((entry, index) => (
                      <div key={entry.id} className="entry-row">
                        <span className="rank-number">{index + 1}</span>
                        <Avatar name={entry.name} size={32} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 14, fontWeight: 600 }}>{entry.name}</div>
                          <div className="tiny muted">{entry.likes} votes</div>
                        </div>
                        <button
                          className="mini-btn"
                          onClick={() => setPlaying(playing === entry.id ? null : entry.id)}
                          disabled={!entry.audioUrl}
                          title={entry.audioUrl ? 'Play entry' : 'No recording yet'}
                        >
                          {entry.audioUrl ? (playing === entry.id ? '⏸' : '▶') : '—'}
                        </button>
                        <button
                          className="mini-btn"
                          data-active={entry.likedByMe}
                          onClick={() => void vote(entry.id)}
                        >
                          {entry.likedByMe ? '💖' : '🤍'} {entry.likes}
                        </button>
                        {playing === entry.id && entry.audioUrl && (
                          <audio src={entry.audioUrl} autoPlay onEnded={() => setPlaying(null)} />
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <div className="row" style={{ marginTop: 12, gap: 8 }}>
                  <button
                    className="btn btn-primary"
                    style={{ flex: 1 }}
                    onClick={() =>
                      recordingId === challenge.id
                        ? stopRecording()
                        : void startRecording(challenge.id)
                    }
                    disabled={joined || submitting === challenge.id}
                  >
                    {submitting === challenge.id
                      ? 'Uploading…'
                      : recordingId === challenge.id
                        ? `⏹ Stop & submit (${MAX_SECONDS - elapsed}s)`
                        : joined
                          ? '✓ You joined this challenge'
                          : '🎤 Record & join'}
                  </button>
                  {!joined && recordingId !== challenge.id && (
                    <button
                      className="btn"
                      onClick={() => void join(challenge.id)}
                      disabled={submitting === challenge.id}
                    >
                      Join only
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="banner" style={{ marginTop: 16 }}>
        <span aria-hidden="true">💡</span>
        <span>
          Record up to 20 seconds right here. Your voice goes to your private Supabase bucket and
          plays only through short-lived signed links.
        </span>
      </div>
    </div>
  );
}
