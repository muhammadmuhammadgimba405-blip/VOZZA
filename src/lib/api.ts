import { getSupabase } from './supabaseClient';
import type {
  Challenge,
  ChatMessage,
  Participant,
  Profile,
  Room,
  VideoItem,
} from './types';
import { giftByKey } from './types';

export interface SignUpInput {
  email: string;
  password: string;
  username: string;
  country: string;
}

export interface CreateRoomInput {
  title: string;
  description: string;
  availability: string[];
}

export interface Backend {
  mode: 'supabase';
  getSessionProfile(): Promise<Profile | null>;
  signIn(email: string, password: string): Promise<Profile>;
  signUp(input: SignUpInput): Promise<{ profile: Profile | null; needsEmailConfirm: boolean }>;
  signOut(): Promise<void>;
  updateProfile(patch: Partial<Pick<Profile, 'displayName' | 'country' | 'avatarUrl'>>): Promise<Profile | null>;
  uploadAvatar(file: Blob): Promise<Profile | null>;

  listRooms(country: string): Promise<Room[]>;
  getRoom(roomId: string): Promise<Room | null>;
  createRoom(input: CreateRoomInput): Promise<Room>;
  endRoom(roomId: string): Promise<void>;
  joinRoom(roomId: string): Promise<void>;
  leaveRoom(roomId: string): Promise<void>;
  listParticipants(roomId: string): Promise<Participant[]>;
  setMic(roomId: string, micOn: boolean): Promise<void>;
  moderateParticipant(roomId: string, userId: string, action: 'mute' | 'unmute' | 'kick'): Promise<void>;

  listMessages(roomId: string): Promise<ChatMessage[]>;
  sendMessage(roomId: string, body: string): Promise<void>;
  sendGift(roomId: string, toUserId: string, giftKey: string): Promise<{ gold: number }>;
  claimAdGold(): Promise<{ gold: number; awarded: number }>;

  listVideos(country: string): Promise<VideoItem[]>;
  uploadVideo(input: {
    file: File;
    caption: string;
    country: string;
    posterDataUrl?: string | null;
  }): Promise<VideoItem>;
  toggleVideoLike(videoId: string): Promise<void>;

  listChallenges(country: string): Promise<Challenge[]>;
  joinChallenge(challengeId: string): Promise<string>;
  uploadEntryAudio(entryId: string, audio: Blob): Promise<void>;
  toggleEntryLike(entryId: string): Promise<void>;

  subscribe(roomId: string, onChange: () => void): () => void;
}

/* ------------------------------------------------------------------ */
/* Supabase backend                                                    */
/* ------------------------------------------------------------------ */

type Row = Record<string, unknown>;

/** Column list without `email`: the database hides that column from clients. */
const PROFILE_COLS =
  'id, username, display_name, country, avatar_url, gold, earnings_gold, created_at';

function nowIso(): string {
  return new Date().toISOString();
}

function mapProfile(row: Row, email = ''): Profile {
  return {
    id: String(row.id),
    email: email || String(row.email ?? ''),
    username: String(row.username ?? ''),
    displayName: String(row.display_name ?? row.username ?? 'VOZZA user'),
    country: String(row.country ?? 'WORLDWIDE'),
    avatarUrl: (row.avatar_url as string | null) ?? null,
    gold: Number(row.gold ?? 0),
    earningsGold: Number(row.earnings_gold ?? 0),
    createdAt: String(row.created_at ?? nowIso()),
  };
}

function mapRoom(row: Row): Room {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id ?? ''),
    ownerName: String(row.owner_name ?? 'Host'),
    title: String(row.title ?? 'Voice room'),
    description: String(row.description ?? ''),
    availability: (row.availability as string[] | null) ?? ['WORLDWIDE'],
    isLive: Boolean(row.is_live),
    giftGold: Number(row.gift_gold ?? 0),
    listenerCount: Number(row.listener_count ?? 0),
    createdAt: String(row.created_at ?? nowIso()),
    endedAt: (row.ended_at as string | null) ?? null,
    lastGiftAt: (row.last_gift_at as string | null) ?? null,
  };
}

function mapParticipant(row: Row): Participant {
  return {
    id: String(row.id),
    roomId: String(row.room_id),
    userId: String(row.user_id),
    name: String(row.name ?? 'Guest'),
    role: (row.role as Participant['role']) ?? 'listener',
    micOn: Boolean(row.mic_on),
    isMuted: Boolean(row.is_muted),
  };
}

function mapMessage(row: Row): ChatMessage {
  return {
    id: String(row.id),
    roomId: String(row.room_id),
    userId: String(row.user_id),
    name: String(row.name ?? 'Guest'),
    body: String(row.body ?? ''),
    createdAt: String(row.created_at ?? nowIso()),
  };
}

function matchesCountry(availability: string[], country: string): boolean {
  if (country === 'WORLDWIDE') return availability.includes('WORLDWIDE');
  return availability.includes(country) || availability.includes('WORLDWIDE');
}

function createSupabaseBackend(): Backend {
  const sb = () => getSupabase();

  /** Media lives in PRIVATE buckets, so every file is read through a signed URL. */
  async function signedUrl(bucket: string, path: string | null): Promise<string | null> {
    if (!path) return null;
    const { data, error } = await sb().storage.from(bucket).createSignedUrl(path, 60 * 60 * 6);
    if (error) return null;
    return data?.signedUrl ?? null;
  }

  /** Profiles store the avatar's storage path; the UI needs a signed URL. */
  async function withAvatar(profile: Profile | null): Promise<Profile | null> {
    if (!profile?.avatarUrl || /^https?:/.test(profile.avatarUrl)) return profile;
    return { ...profile, avatarUrl: (await signedUrl('avatars', profile.avatarUrl)) ?? null };
  }

  async function loadProfile(userId: string, email = ''): Promise<Profile | null> {
    const { data, error } = await sb()
      .from('profiles')
      .select(PROFILE_COLS)
      .eq('id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return withAvatar(data ? mapProfile(data as Row, email) : null);
  }

  async function ensureProfile(): Promise<Profile | null> {
    const { data } = await sb().auth.getUser();
    const user = data.user;
    if (!user) return null;
    const existing = await loadProfile(user.id, user.email ?? '');
    if (existing) return existing;

    const meta = (user.user_metadata ?? {}) as Record<string, string>;
    const username =
      meta.username || (user.email ? user.email.split('@')[0] : `vozza${user.id.slice(0, 5)}`);
    const { data: inserted, error } = await sb()
      .from('profiles')
      .upsert({
        id: user.id,
        email: user.email ?? '',
        username,
        display_name: meta.display_name || username,
        country: meta.country || 'WORLDWIDE',
        gold: 50,
      })
      .select(PROFILE_COLS)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return withAvatar(inserted ? mapProfile(inserted as Row, user.email ?? '') : null);
  }

  return {
    mode: 'supabase',

    async getSessionProfile() {
      const { data } = await sb().auth.getSession();
      if (!data.session) return null;
      return ensureProfile();
    },

    async signIn(email, password) {
      const { data, error } = await sb().auth.signInWithPassword({ email, password });
      if (error) throw new Error(error.message);
      const profile = await ensureProfile();
      if (!profile) throw new Error('Signed in but no VOZZA profile could be loaded.');
      return profile;
    },

    async signUp({ email, password, username, country }) {
      const { data, error } = await sb().auth.signUp({
        email,
        password,
        options: {
          data: { username, display_name: username, country },
        },
      });
      if (error) throw new Error(error.message);
      if (!data.session) return { profile: null, needsEmailConfirm: true };
      const profile = await ensureProfile();
      return { profile, needsEmailConfirm: false };
    },

    async signOut() {
      await sb().auth.signOut();
    },

    async updateProfile(patch) {
      const { data: auth } = await sb().auth.getUser();
      if (!auth.user) return null;
      const update: Row = {};
      if (patch.displayName !== undefined) update.display_name = patch.displayName;
      if (patch.country !== undefined) update.country = patch.country;
      if (patch.avatarUrl !== undefined) update.avatar_url = patch.avatarUrl;
      const { data, error } = await sb()
        .from('profiles')
        .update(update)
        .eq('id', auth.user.id)
        .select(PROFILE_COLS)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return withAvatar(data ? mapProfile(data as Row, auth.user.email ?? '') : null);
    },

    async uploadAvatar(file) {
      const { data: auth } = await sb().auth.getUser();
      if (!auth.user) throw new Error('Sign in to change your photo.');
      const ext = file.type === 'image/png' ? 'png' : 'jpg';
      const path = `${auth.user.id}/avatar-${Date.now()}.${ext}`;
      const { error: upErr } = await sb()
        .storage.from('avatars')
        .upload(path, file, {
          upsert: true,
          cacheControl: '3600',
          contentType: file.type || 'image/jpeg',
        });
      if (upErr) throw new Error(upErr.message);
      const { data, error } = await sb()
        .from('profiles')
        .update({ avatar_url: path })
        .eq('id', auth.user.id)
        .select(PROFILE_COLS)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return withAvatar(data ? mapProfile(data as Row, auth.user.email ?? '') : null);
    },

    async listRooms(country) {
      const { data, error } = await sb()
        .from('rooms')
        .select('*')
        .eq('is_live', true)
        .order('gift_gold', { ascending: false })
        .limit(60);
      if (error) throw new Error(error.message);
      const rooms = (data ?? []).map((r) => mapRoom(r as Row));
      const filtered = rooms.filter((r) => matchesCountry(r.availability, country));
      return filtered.length > 0 ? filtered : rooms.filter((r) => r.availability.includes('WORLDWIDE'));
    },

    async getRoom(roomId) {
      const { data, error } = await sb().from('rooms').select('*').eq('id', roomId).maybeSingle();
      if (error) throw new Error(error.message);
      return data ? mapRoom(data as Row) : null;
    },

    async createRoom({ title, description, availability }) {
      const { data: auth } = await sb().auth.getUser();
      if (!auth.user) throw new Error('Please sign in to create a room.');
      const profile = await ensureProfile();
      const { data, error } = await sb()
        .from('rooms')
        .insert({
          owner_id: auth.user.id,
          owner_name: profile?.displayName ?? 'Host',
          title,
          description,
          availability: availability.length ? availability : ['WORLDWIDE'],
        })
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      const room = mapRoom(data as Row);
      await sb().from('room_participants').insert({
        room_id: room.id,
        user_id: auth.user.id,
        name: profile?.displayName ?? 'Host',
        role: 'host',
        mic_on: false,
      });
      return room;
    },

    async endRoom(roomId) {
      const { error } = await sb()
        .from('rooms')
        .update({ is_live: false, ended_at: nowIso() })
        .eq('id', roomId);
      if (error) throw new Error(error.message);
    },

    async joinRoom(roomId) {
      const { data: auth } = await sb().auth.getUser();
      if (!auth.user) return;
      const profile = await ensureProfile();
      const { data: existing } = await sb()
        .from('room_participants')
        .select('id')
        .eq('room_id', roomId)
        .eq('user_id', auth.user.id)
        .is('left_at', null)
        .maybeSingle();
      if (existing) return;
      const { error } = await sb().from('room_participants').insert({
        room_id: roomId,
        user_id: auth.user.id,
        name: profile?.displayName ?? 'Guest',
        role: 'listener',
      });
      if (error) throw new Error(error.message);
    },

    async leaveRoom(roomId) {
      const { data: auth } = await sb().auth.getUser();
      if (!auth.user) return;
      await sb()
        .from('room_participants')
        .update({ left_at: nowIso(), mic_on: false })
        .eq('room_id', roomId)
        .eq('user_id', auth.user.id);
    },

    async listParticipants(roomId) {
      const { data, error } = await sb()
        .from('room_participants')
        .select('*')
        .eq('room_id', roomId)
        .is('left_at', null)
        .order('joined_at', { ascending: true });
      if (error) throw new Error(error.message);
      return (data ?? []).map((r) => mapParticipant(r as Row));
    },

    async setMic(roomId, micOn) {
      const { data: auth } = await sb().auth.getUser();
      if (!auth.user) return;
      const { error } = await sb()
        .from('room_participants')
        .update({ mic_on: micOn, role: micOn ? 'speaker' : 'listener' })
        .eq('room_id', roomId)
        .eq('user_id', auth.user.id)
        .is('left_at', null);
      if (error) throw new Error(error.message);
    },

    async moderateParticipant(roomId, userId, action) {
      if (action === 'kick') {
        const { error } = await sb()
          .from('room_participants')
          .update({ left_at: nowIso(), mic_on: false })
          .eq('room_id', roomId)
          .eq('user_id', userId)
          .is('left_at', null);
        if (error) throw new Error(error.message);
        return;
      }
      const { error } = await sb()
        .from('room_participants')
        .update({ is_muted: action === 'mute', mic_on: action === 'mute' ? false : true })
        .eq('room_id', roomId)
        .eq('user_id', userId)
        .is('left_at', null);
      if (error) throw new Error(error.message);
    },

    async listMessages(roomId) {
      const { data, error } = await sb()
        .from('messages')
        .select('*')
        .eq('room_id', roomId)
        .order('created_at', { ascending: true })
        .limit(150);
      if (error) throw new Error(error.message);
      return (data ?? []).map((r) => mapMessage(r as Row));
    },

    async sendMessage(roomId, body) {
      const { data: auth } = await sb().auth.getUser();
      if (!auth.user) throw new Error('Sign in to chat.');
      const profile = await ensureProfile();
      const { error } = await sb().from('messages').insert({
        room_id: roomId,
        user_id: auth.user.id,
        name: profile?.displayName ?? 'Guest',
        body,
      });
      if (error) throw new Error(error.message);
    },

    async sendGift(roomId, _toUserId, giftKey) {
      const gift = giftByKey(giftKey);
      /* The price comes from voz_gift_catalog in the database, never from the client. */
      const { data, error } = await sb().rpc('voz_send_gift', {
        p_room_id: roomId,
        p_gift_key: gift.key,
      });
      if (error) throw new Error(error.message);
      const row = Array.isArray(data) ? data[0] : data;
      return { gold: Number((row as Row | null)?.gold ?? 0) };
    },

    async claimAdGold() {
      const { data, error } = await sb().rpc('voz_claim_ad_gold');
      if (error) throw new Error(error.message);
      const row = (Array.isArray(data) ? data[0] : data) as Row | null;
      return { gold: Number(row?.gold ?? 0), awarded: Number(row?.awarded ?? 0) };
    },

    async listVideos(country) {
      const { data, error } = await sb()
        .from('videos')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(40);
      if (error) throw new Error(error.message);
      const { data: auth } = await sb().auth.getUser();
      let liked = new Set<string>();
      if (auth.user) {
        const { data: likes } = await sb()
          .from('video_likes')
          .select('video_id')
          .eq('user_id', auth.user.id);
        liked = new Set((likes ?? []).map((l) => String((l as Row).video_id)));
      }
      const videos: VideoItem[] = await Promise.all(
        (data ?? []).map(async (r) => {
          const row = r as Row;
          const [videoUrl, posterUrl] = await Promise.all([
            signedUrl('videos', (row.storage_path as string | null) ?? null),
            signedUrl('posters', (row.poster_path as string | null) ?? null),
          ]);
          return {
            id: String(row.id),
            userId: String(row.user_id),
            name: String(row.name ?? 'VOZZA creator'),
            caption: String(row.caption ?? ''),
            country: String(row.country ?? 'WORLDWIDE'),
            url: videoUrl ?? String(row.public_url ?? ''),
            posterUrl: posterUrl ?? ((row.poster_url as string | null) ?? null),
            likes: Number(row.likes ?? 0),
            likedByMe: liked.has(String(row.id)),
            createdAt: String(row.created_at ?? nowIso()),
          };
        }),
      );
      const filtered = videos.filter((v) => v.country === country || v.country === 'WORLDWIDE');
      return filtered.length ? filtered : videos;
    },

    async uploadVideo({ file, caption, country, posterDataUrl }) {
      const { data: auth } = await sb().auth.getUser();
      if (!auth.user) throw new Error('Sign in to upload.');
      const profile = await ensureProfile();
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '-');
      const stamp = Date.now();
      const path = `${auth.user.id}/${stamp}-${safeName}`;
      const { error: upErr } = await sb().storage.from('videos').upload(path, file, {
        cacheControl: '31536000',
        upsert: false,
        contentType: file.type || 'video/mp4',
      });
      if (upErr) throw new Error(upErr.message);
      /* The poster frame is a small JPEG in its own private bucket so the feed paints
         a thumbnail before the video decodes — no black box. */
      let posterPath: string | null = null;
      if (posterDataUrl) {
        try {
          const candidate = `${auth.user.id}/poster-${stamp}.jpg`;
          const posterBlob = await (await fetch(posterDataUrl)).blob();
          const { error: posterErr } = await sb().storage.from('posters').upload(candidate, posterBlob, {
            cacheControl: '31536000',
            upsert: false,
            contentType: 'image/jpeg',
          });
          if (!posterErr) posterPath = candidate;
        } catch {
          /* A missing poster must never block the upload itself. */
        }
      }
      const { data, error } = await sb()
        .from('videos')
        .insert({
          user_id: auth.user.id,
          name: profile?.displayName ?? 'VOZZA creator',
          caption,
          country,
          storage_path: path,
          poster_path: posterPath,
          mime_type: file.type || 'video/mp4',
        })
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      const row = data as Row;
      const [videoUrl, posterUrl] = await Promise.all([
        signedUrl('videos', path),
        signedUrl('posters', posterPath),
      ]);
      return {
        id: String(row.id),
        userId: String(row.user_id),
        name: String(row.name ?? 'VOZZA creator'),
        caption: String(row.caption ?? ''),
        country: String(row.country ?? 'WORLDWIDE'),
        url: videoUrl ?? '',
        posterUrl,
        likes: 0,
        likedByMe: false,
        createdAt: String(row.created_at ?? nowIso()),
      };
    },

    async toggleVideoLike(videoId) {
      const { error } = await sb().rpc('voz_toggle_video_like', { p_video_id: videoId });
      if (error) throw new Error(error.message);
    },

    async listChallenges(country) {
      const { data, error } = await sb()
        .from('challenges')
        .select('*, challenge_entries(*)')
        .order('created_at', { ascending: false })
        .limit(20);
      if (error) throw new Error(error.message);
      const { data: auth } = await sb().auth.getUser();
      let liked = new Set<string>();
      if (auth.user) {
        const { data: likes } = await sb()
          .from('challenge_likes')
          .select('entry_id')
          .eq('user_id', auth.user.id);
        liked = new Set((likes ?? []).map((l) => String((l as Row).entry_id)));
      }
      const challenges: Challenge[] = await Promise.all((data ?? []).map(async (raw) => {
        const row = raw as Row;
        const entries = await Promise.all(
          ((row.challenge_entries as Row[] | null) ?? []).map(async (e) => ({
            id: String(e.id),
            challengeId: String(e.challenge_id),
            userId: String(e.user_id),
            name: String(e.name ?? 'Singer'),
            audioUrl:
              (await signedUrl('voice', (e.audio_path as string | null) ?? null)) ??
              ((e.audio_url as string | null) ?? null),
            likes: Number(e.likes ?? 0),
            likedByMe: liked.has(String(e.id)),
            createdAt: String(e.created_at ?? nowIso()),
          })),
        );
        entries.sort((a, b) => b.likes - a.likes);
        return {
          id: String(row.id),
          title: String(row.title ?? 'Voice challenge'),
          description: String(row.description ?? ''),
          country: String(row.country ?? 'WORLDWIDE'),
          prizeGold: Number(row.prize_gold ?? 0),
          endsAt: String(row.ends_at ?? nowIso()),
          entries,
        };
      }));
      const filtered = challenges.filter(
        (c) => c.country === country || c.country === 'WORLDWIDE',
      );
      return filtered.length ? filtered : challenges;
    },

    async joinChallenge(challengeId) {
      const { data: auth } = await sb().auth.getUser();
      if (!auth.user) throw new Error('Sign in to join a challenge.');
      const profile = await ensureProfile();
      const { data, error } = await sb()
        .from('challenge_entries')
        .insert({
          challenge_id: challengeId,
          user_id: auth.user.id,
          name: profile?.displayName ?? 'Singer',
        })
        .select('id')
        .single();
      if (error) throw new Error(error.message);
      return String((data as Row).id);
    },

    async uploadEntryAudio(entryId, audio) {
      const { data: auth } = await sb().auth.getUser();
      if (!auth.user) throw new Error('Sign in to record an entry.');
      const path = `${auth.user.id}/${entryId}.webm`;
      const { error: upErr } = await sb()
        .storage.from('voice')
        .upload(path, audio, { cacheControl: '3600', upsert: true, contentType: 'audio/webm' });
      if (upErr) throw new Error(upErr.message);
      const { error } = await sb().rpc('voz_set_entry_audio', {
        p_entry_id: entryId,
        p_path: path,
      });
      if (error) throw new Error(error.message);
    },

    async toggleEntryLike(entryId) {
      const { error } = await sb().rpc('voz_toggle_entry_like', { p_entry_id: entryId });
      if (error) throw new Error(error.message);
    },

    subscribe(roomId, onChange) {
      const channel = sb()
        .channel(`room:${roomId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `room_id=eq.${roomId}` }, onChange)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'room_participants', filter: `room_id=eq.${roomId}` }, onChange)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'gifts', filter: `room_id=eq.${roomId}` }, onChange)
        .subscribe();
      return () => {
        void sb().removeChannel(channel);
      };
    },
  };
}

/* ------------------------------------------------------------------ */
/* Supabase is the only backend: there is no local demo fallback.       */
/* ------------------------------------------------------------------ */

export const api: Backend = createSupabaseBackend();
export const backendMode = api.mode;
