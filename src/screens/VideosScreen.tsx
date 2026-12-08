import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { countryFlag, type Profile, type VideoItem } from '../lib/types';
import { Avatar, EmptyState, Modal, Spinner, useToast } from '../components/ui';

const MAX_UPLOAD_MB = 60;

interface Props {
  profile: Profile;
  country: string;
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default function VideosScreen({ profile, country }: Props) {
  const notify = useToast();
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [posterDataUrl, setPosterDataUrl] = useState<string | null>(null);
  const posterToken = useRef(0);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const load = useCallback(async () => {
    try {
      const list = await api.listVideos(country);
      setVideos(list);
      setActiveId((prev) => prev ?? list[0]?.id ?? null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not load videos.', 'error');
    } finally {
      setLoading(false);
    }
  }, [country, notify]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  /* Pause off-screen videos: only the visible card plays, so the feed stays smooth. */
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const video = entry.target.querySelector('video');
          if (!video) return;
          if (entry.isIntersecting) {
            void video.play().catch(() => undefined);
          } else {
            video.pause();
          }
        });
      },
      { threshold: 0.6 },
    );
    Object.values(cardRefs.current).forEach((el) => el && observer.observe(el));
    return () => observer.disconnect();
  }, [videos.length]);

  /*
   * Read one frame off the chosen clip and return a small JPEG data URL. Used as the
   * poster so the feed shows a real thumbnail instantly instead of a black box.
   */
  function grabPoster(src: string): Promise<string | null> {
    return new Promise((resolve) => {
      let settled = false;
      const video = document.createElement('video');
      const finish = (value: string | null) => {
        if (settled) return;
        settled = true;
        video.removeAttribute('src');
        resolve(value);
      };
      video.src = src;
      video.muted = true;
      video.playsInline = true;
      video.preload = 'metadata';
      video.onloadeddata = () => {
        try {
          video.currentTime = Math.min(1, (video.duration || 1) / 3);
        } catch {
          finish(null);
        }
      };
      video.onseeked = () => {
        try {
          const sourceWidth = video.videoWidth || 640;
          const width = Math.min(640, sourceWidth);
          const height = Math.max(
            1,
            Math.round((video.videoHeight || 360) * (width / sourceWidth)),
          );
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) return finish(null);
          ctx.drawImage(video, 0, 0, width, height);
          finish(canvas.toDataURL('image/jpeg', 0.6));
        } catch {
          finish(null);
        }
      };
      video.onerror = () => finish(null);
      window.setTimeout(() => finish(null), 6000);
    });
  }

  function resetPicker() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setPosterDataUrl(null);
    setFile(null);
    setCaption('');
  }

  function pickFile(next: File | null) {
    if (!next) return;
    if (!next.type.startsWith('video/')) {
      notify('Choose a video file (MP4 or WebM works best).', 'error');
      return;
    }
    if (next.size > MAX_UPLOAD_MB * 1024 * 1024) {
      notify(`That file is ${formatSize(next.size)}. Keep uploads under ${MAX_UPLOAD_MB} MB.`, 'error');
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const url = URL.createObjectURL(next);
    setFile(next);
    setPreviewUrl(url);
    setPosterDataUrl(null);
    const token = ++posterToken.current;
    void grabPoster(url).then((dataUrl) => {
      if (token === posterToken.current) setPosterDataUrl(dataUrl);
    });
  }

  async function upload() {
    if (!file) return;
    setBusy(true);
    try {
      const created = await api.uploadVideo({
        file,
        caption: caption.trim(),
        country,
        posterDataUrl,
      });
      setVideos((prev) => [created, ...prev]);
      setActiveId(created.id);
      setUploadOpen(false);
      resetPicker();
      notify('Video published 🎬', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Upload failed.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function like(video: VideoItem) {
    setVideos((prev) =>
      prev.map((v) =>
        v.id === video.id
          ? { ...v, likes: v.likes + (v.likedByMe ? -1 : 1), likedByMe: !v.likedByMe }
          : v,
      ),
    );
    try {
      await api.toggleVideoLike(video.id);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save your like.', 'error');
      void load();
    }
  }

  return (
    <div>
      <div className="section-title">
        <h2>Short videos</h2>
        <button className="btn btn-primary btn-sm" onClick={() => setUploadOpen(true)}>
          + Upload
        </button>
      </div>

      {loading ? (
        <div className="empty">
          <Spinner /> <span style={{ marginLeft: 8 }}>Loading videos…</span>
        </div>
      ) : videos.length === 0 ? (
        <EmptyState icon="🎬" text="No videos yet. Upload the first one and get on the feed." />
      ) : (
        <div className="feed">
          {videos.map((video) => (
            <div
              key={video.id}
              className="video-card"
              ref={(el) => {
                cardRefs.current[video.id] = el;
              }}
            >
              {broken[video.id] ? (
                <div className="video-fallback">
                  <span aria-hidden="true">🎞️</span>
                  <p>{video.caption || 'This video could not be loaded.'}</p>
                  <button
                    className="btn btn-sm"
                    onClick={() =>
                      setBroken((prev) => {
                        const next = { ...prev };
                        delete next[video.id];
                        return next;
                      })
                    }
                  >
                    Try again
                  </button>
                </div>
              ) : (
                <video
                  src={video.url}
                  poster={video.posterUrl ?? undefined}
                  playsInline
                  loop
                  muted
                  preload={activeId === video.id ? 'auto' : 'metadata'}
                  controls={false}
                  onError={() => setBroken((prev) => ({ ...prev, [video.id]: true }))}
                  onPlay={() => setActiveId(video.id)}
                />
              )}
              <div className="video-overlay">
                <div className="row" style={{ gap: 8 }}>
                  <Avatar name={video.name} size={30} />
                  <div style={{ minWidth: 0 }}>
                    <div className="video-name">{video.name}</div>
                    <div className="tiny muted">
                      {countryFlag(video.country)} {video.caption || 'VOZZA creator'}
                    </div>
                  </div>
                </div>
                <button
                  className="like-btn"
                  data-liked={video.likedByMe}
                  onClick={() => void like(video)}
                  aria-label={video.likedByMe ? 'Unlike video' : 'Like video'}
                >
                  {video.likedByMe ? '💖' : '🤍'} {video.likes}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={uploadOpen} onClose={() => setUploadOpen(false)} title="Upload a short video">
        <div className="stack">
          <label className="dropzone">
            <input
              type="file"
              accept="video/*"
              className="hidden-input"
              onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
            />
            {previewUrl ? (
              <video
                src={previewUrl}
                poster={posterDataUrl ?? undefined}
                className="preview"
                playsInline
                muted
                controls
              />
            ) : (
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: 28 }} aria-hidden="true">
                  🎬
                </div>
                <p className="tiny muted" style={{ margin: '6px 0 0' }}>
                  Tap to choose a video (max {MAX_UPLOAD_MB} MB)
                </p>
              </div>
            )}
          </label>

          {file && (
            <p className="tiny muted" style={{ margin: 0 }}>
              {file.name} · {formatSize(file.size)}
            </p>
          )}

          <div className="field">
            <label htmlFor="caption">Caption</label>
            <input
              id="caption"
              className="input"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Say something about your video"
              maxLength={120}
            />
          </div>

          {busy && (
            <p className="row tiny muted" style={{ margin: 0, gap: 8 }} aria-live="polite">
              <Spinner />
              {file ? `Uploading ${formatSize(file.size)} — keep this screen open.` : 'Uploading…'}
            </p>
          )}

          <button className="btn btn-primary btn-block" onClick={upload} disabled={!file || busy}>
            {busy ? <Spinner /> : null} Publish
          </button>
          <p className="tiny muted" style={{ margin: 0, lineHeight: 1.6 }}>
            Videos play muted and only load as you scroll, so the feed stays fast on mobile data.
            {profile.country !== country ? ` You are posting to ${country}.` : ''}
          </p>
          {api.mode === 'demo' && (
            <p className="tiny muted" style={{ margin: 0, lineHeight: 1.6 }}>
              Demo mode: videos stay on this device for this session. Connect Supabase to store
              uploads in the cloud for everyone.
            </p>
          )}
        </div>
      </Modal>
    </div>
  );
}
