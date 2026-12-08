import { getSupabase, isSupabaseConfigured } from './supabaseClient';
import {
  CHANGE_EVENT,
  getSessionUserId,
  mutate,
  newId,
  nowIso,
  readState,
  setSessionUserId,
} from './demoDb';
import type {
  Challenge,
  ChatMessage,
  Participant,
  Profile,
  Room,
  VideoItem,
} from './types';
import { AD_DAILY_LIMIT, AD_REWARD_GOLD, HOST_SHARE, giftByKey } from './types';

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
  mode: 'supabase' | 'demo';
  getSessionProfile(): Promise<Profile | null>;
  signIn(email: string, password: string): Promise<Profile>;
  signUp(input: SignUpInput): Promise<{ profile: Profile | null; needsEmailConfirm: boolean }>;
  signOut(): Promise<void>;
  updateProfile(patch: Partial<Pick<Profile, 'displayName' | 'country' | 'avatarUrl'>>): Promise<Profile | null>;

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
  joinChallenge(challengeId: string): Promise<void>;
  toggleEntryLike(entryId: string): Promise<void>;

  subscribe(roomId: string, onChange: () => void): () => void;
}

function shareOf(gold: number): number {
  return Math.floor(gold * HOST_SHARE);
}

/* ------------------------------------------------------------------ */
/* Supabase backend                                                    */
/* ------------------------------------------------------------------ */

type Row = Record<string, unknown>;

function mapProfile(row: Row): Profile {
  return {
    id: String(row.id),
    email: String(row.email ?? ''),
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

  async function loadProfile(userId: string): Promise<Profile | null> {
    const { data, error } = await sb().from('profiles').select('*').eq('id', userId).maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapProfile(data as Row) : null;
  }

  async function ensureProfile(): Promise<Profile | null> {
    const { data } = await sb().auth.getUser();
    const user = data.user;
    if (!user) return null;
    const existing = await loadProfile(user.id);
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
      .select('*')
      .maybeSingle();
    if (error) throw new Error(error.message);
    return inserted ? mapProfile(inserted as Row) : null;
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
        .select('*')
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data ? mapProfile(data as Row) : null;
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

    async sendGift(roomId, toUserId, giftKey) {
      const gift = giftByKey(giftKey);
      const { data, error } = await sb().rpc('voz_send_gift', {
        p_room_id: roomId,
        p_to_user: toUserId,
        p_gift_key: gift.key,
        p_gold: gift.gold,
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
      const videos: VideoItem[] = (data ?? []).map((r) => {
        const row = r as Row;
        return {
          id: String(row.id),
          userId: String(row.user_id),
          name: String(row.name ?? 'VOZZA creator'),
          caption: String(row.caption ?? ''),
          country: String(row.country ?? 'WORLDWIDE'),
          url: String(row.public_url ?? ''),
          posterUrl: (row.poster_url as string | null) ?? null,
          likes: Number(row.likes ?? 0),
          likedByMe: liked.has(String(row.id)),
          createdAt: String(row.created_at ?? nowIso()),
        };
      });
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
      const { data: pub } = sb().storage.from('videos').getPublicUrl(path);
      /* The poster frame is a small JPEG so the feed paints a thumbnail before the
         video decodes — no black box, and far less data than preloading the clip. */
      let posterUrl: string | null = null;
      if (posterDataUrl) {
        try {
          const posterPath = `${auth.user.id}/poster-${stamp}.jpg`;
          const posterBlob = await (await fetch(posterDataUrl)).blob();
          const { error: posterErr } = await sb().storage.from('videos').upload(posterPath, posterBlob, {
            cacheControl: '31536000',
            upsert: false,
            contentType: 'image/jpeg',
          });
          if (!posterErr) {
            posterUrl = sb().storage.from('videos').getPublicUrl(posterPath).data.publicUrl;
          }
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
          public_url: pub.publicUrl,
          poster_url: posterUrl,
        })
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      const row = data as Row;
      return {
        id: String(row.id),
        userId: String(row.user_id),
        name: String(row.name ?? 'VOZZA creator'),
        caption: String(row.caption ?? ''),
        country: String(row.country ?? 'WORLDWIDE'),
        url: String(row.public_url ?? ''),
        posterUrl: (row.poster_url as string | null) ?? null,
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
      const challenges: Challenge[] = (data ?? []).map((raw) => {
        const row = raw as Row;
        const entries = ((row.challenge_entries as Row[] | null) ?? [])
          .map((e) => ({
            id: String(e.id),
            challengeId: String(e.challenge_id),
            userId: String(e.user_id),
            name: String(e.name ?? 'Singer'),
            audioUrl: (e.audio_url as string | null) ?? null,
            likes: Number(e.likes ?? 0),
            likedByMe: liked.has(String(e.id)),
            createdAt: String(e.created_at ?? nowIso()),
          }))
          .sort((a, b) => b.likes - a.likes);
        return {
          id: String(row.id),
          title: String(row.title ?? 'Voice challenge'),
          description: String(row.description ?? ''),
          country: String(row.country ?? 'WORLDWIDE'),
          prizeGold: Number(row.prize_gold ?? 0),
          endsAt: String(row.ends_at ?? nowIso()),
          entries,
        };
      });
      const filtered = challenges.filter(
        (c) => c.country === country || c.country === 'WORLDWIDE',
      );
      return filtered.length ? filtered : challenges;
    },

    async joinChallenge(challengeId) {
      const { data: auth } = await sb().auth.getUser();
      if (!auth.user) throw new Error('Sign in to join a challenge.');
      const profile = await ensureProfile();
      const { error } = await sb().from('challenge_entries').insert({
        challenge_id: challengeId,
        user_id: auth.user.id,
        name: profile?.displayName ?? 'Singer',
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
/* Demo backend (no Supabase credentials yet)                          */
/* ------------------------------------------------------------------ */

function createDemoBackend(): Backend {
  function current(): Profile | null {
    const state = readState();
    const id = getSessionUserId();
    return id ? state.profiles[id] ?? null : null;
  }

  function requireUser(): Profile {
    const user = current();
    if (!user) throw new Error('Please sign in first.');
    return user;
  }

  return {
    mode: 'demo',

    async getSessionProfile() {
      return current();
    },

    async signIn(email, password) {
      if (!password) throw new Error('Enter your password.');
      const state = readState();
      const id = state.emailIndex[email.toLowerCase()];
      if (!id || !state.profiles[id]) {
        throw new Error('No VOZZA account for that email. Create one instead.');
      }
      setSessionUserId(id);
      return state.profiles[id];
    },

    async signUp({ email, password, username, country }) {
      if (!email.includes('@')) throw new Error('Enter a valid email.');
      if (password.length < 6) throw new Error('Password must be at least 6 characters.');
      const state = readState();
      const key = email.toLowerCase();
      if (state.emailIndex[key]) throw new Error('That email already has an account. Sign in.');
      const id = newId('p');
      const profile: Profile = {
        id,
        email: key,
        username,
        displayName: username,
        country,
        avatarUrl: null,
        gold: 50,
        earningsGold: 0,
        createdAt: nowIso(),
      };
      mutate((s) => {
        s.profiles[id] = profile;
        s.emailIndex[key] = id;
      });
      setSessionUserId(id);
      return { profile, needsEmailConfirm: false };
    },

    async signOut() {
      setSessionUserId(null);
    },

    async updateProfile(patch) {
      const user = requireUser();
      let updated: Profile | null = null;
      mutate((s) => {
        const p = s.profiles[user.id];
        if (!p) return;
        if (patch.displayName) p.displayName = patch.displayName;
        if (patch.country) p.country = patch.country;
        if (patch.avatarUrl !== undefined) p.avatarUrl = patch.avatarUrl;
        updated = { ...p };
        s.participants.forEach((pt) => {
          if (pt.userId === user.id) pt.name = p.displayName;
        });
      });
      return updated;
    },

    async listRooms(country) {
      const state = readState();
      const live = state.rooms.filter((r) => r.isLive);
      const filtered = live
        .filter((r) => matchesCountry(r.availability, country))
        .sort((a, b) => b.giftGold - a.giftGold);
      return filtered.length ? filtered : live.filter((r) => r.availability.includes('WORLDWIDE'));
    },

    async getRoom(roomId) {
      return readState().rooms.find((r) => r.id === roomId) ?? null;
    },

    async createRoom({ title, description, availability }) {
      const user = requireUser();
      const room: Room = {
        id: newId('r'),
        ownerId: user.id,
        ownerName: user.displayName,
        title,
        description,
        availability: availability.length ? availability : ['WORLDWIDE'],
        isLive: true,
        giftGold: 0,
        listenerCount: 1,
        createdAt: nowIso(),
        endedAt: null,
        lastGiftAt: null,
      };
      mutate((s) => {
        s.rooms.unshift(room);
        s.participants.push({
          id: newId('pt'),
          roomId: room.id,
          userId: user.id,
          name: user.displayName,
          role: 'host',
          micOn: false,
          isMuted: false,
        });
      });
      return room;
    },

    async endRoom(roomId) {
      const user = requireUser();
      mutate((s) => {
        const room = s.rooms.find((r) => r.id === roomId);
        if (room && room.ownerId === user.id) {
          room.isLive = false;
          room.endedAt = nowIso();
        }
      });
    },

    async joinRoom(roomId) {
      const user = requireUser();
      mutate((s) => {
        const exists = s.participants.some((p) => p.roomId === roomId && p.userId === user.id);
        if (!exists) {
          s.participants.push({
            id: newId('pt'),
            roomId,
            userId: user.id,
            name: user.displayName,
            role: 'listener',
            micOn: false,
            isMuted: false,
          });
        }
        const room = s.rooms.find((r) => r.id === roomId);
        if (room) {
          room.listenerCount = s.participants.filter((p) => p.roomId === roomId).length;
        }
      });
    },

    async leaveRoom(roomId) {
      const user = current();
      if (!user) return;
      mutate((s) => {
        s.participants = s.participants.filter(
          (p) => !(p.roomId === roomId && p.userId === user.id),
        );
      });
    },

    async listParticipants(roomId) {
      return readState().participants.filter((p) => p.roomId === roomId);
    },

    async setMic(roomId, micOn) {
      const user = requireUser();
      mutate((s) => {
        const p = s.participants.find((x) => x.roomId === roomId && x.userId === user.id);
        if (p) {
          p.micOn = micOn;
          p.role = micOn ? 'speaker' : 'listener';
        }
      });
    },

    async moderateParticipant(roomId, userId, action) {
      mutate((s) => {
        if (action === 'kick') {
          s.participants = s.participants.filter(
            (p) => !(p.roomId === roomId && p.userId === userId),
          );
          return;
        }
        const p = s.participants.find((x) => x.roomId === roomId && x.userId === userId);
        if (p) {
          p.isMuted = action === 'mute';
          if (action === 'mute') p.micOn = false;
        }
      });
    },

    async listMessages(roomId) {
      return readState()
        .messages.filter((m) => m.roomId === roomId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },

    async sendMessage(roomId, body) {
      const user = requireUser();
      const msg: ChatMessage = {
        id: newId('m'),
        roomId,
        userId: user.id,
        name: user.displayName,
        body,
        createdAt: nowIso(),
      };
      mutate((s) => {
        s.messages.push(msg);
      });
    },

    async sendGift(roomId, toUserId, giftKey) {
      const user = requireUser();
      const gift = giftByKey(giftKey);
      let balance = user.gold;
      mutate((s) => {
        const me = s.profiles[user.id];
        if (!me || me.gold < gift.gold) throw new Error('Not enough Gold. Watch an ad for free Gold.');
        me.gold -= gift.gold;
        balance = me.gold;
        const room = s.rooms.find((r) => r.id === roomId);
        if (room) {
          room.giftGold += gift.gold;
          room.lastGiftAt = nowIso();
        }
        const host = s.profiles[toUserId];
        if (host) host.earningsGold += shareOf(gift.gold);
        s.gifts.push({
          id: newId('g'),
          roomId,
          fromUser: user.id,
          fromName: user.displayName,
          toUser: toUserId,
          giftKey: gift.key,
          gold: gift.gold,
          createdAt: nowIso(),
        });
      });
      return { gold: balance };
    },

    async claimAdGold() {
      const user = requireUser();
      const today = new Date().toISOString().slice(0, 10);
      let awarded = 0;
      let balance = user.gold;
      mutate((s) => {
        const me = s.profiles[user.id];
        if (!me) return;
        const views = (s.adViews[user.id] ?? []).filter((d) => d === today);
        if (views.length >= AD_DAILY_LIMIT) {
          throw new Error(`Daily limit reached (${AD_DAILY_LIMIT} ads per day). Come back tomorrow.`);
        }
        s.adViews[user.id] = [...(s.adViews[user.id] ?? []), today];
        me.gold += AD_REWARD_GOLD;
        awarded = AD_REWARD_GOLD;
        balance = me.gold;
      });
      return { gold: balance, awarded };
    },

    async listVideos(country) {
      const state = readState();
      const list = [...state.videos].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const filtered = list.filter((v) => v.country === country || v.country === 'WORLDWIDE');
      return filtered.length ? filtered : list;
    },

    async uploadVideo({ file, caption, country, posterDataUrl }) {
      const user = requireUser();
      const url = URL.createObjectURL(file);
      const video: VideoItem = {
        id: newId('v'),
        userId: user.id,
        name: user.displayName,
        caption,
        country,
        url,
        posterUrl: posterDataUrl ?? null,
        likes: 0,
        likedByMe: false,
        createdAt: nowIso(),
      };
      mutate((s) => {
        s.videos.unshift(video);
      });
      return video;
    },

    async toggleVideoLike(videoId) {
      const user = requireUser();
      mutate((s) => {
        const video = s.videos.find((v) => v.id === videoId);
        if (!video) return;
        const likers = new Set(s.videoLikes[videoId] ?? []);
        if (likers.has(user.id)) {
          likers.delete(user.id);
          video.likes = Math.max(0, video.likes - 1);
        } else {
          likers.add(user.id);
          video.likes += 1;
        }
        s.videoLikes[videoId] = [...likers];
        video.likedByMe = likers.has(user.id);
      });
    },

    async listChallenges(country) {
      const state = readState();
      const mine = new Set(state.entryLikes ? Object.keys(state.entryLikes) : []);
      const list = state.challenges.map((c) => ({
        ...c,
        entries: [...c.entries]
          .map((e) => ({ ...e, likedByMe: e.likedByMe }))
          .sort((a, b) => b.likes - a.likes),
      }));
      const filtered = list.filter((c) => c.country === country || c.country === 'WORLDWIDE');
      void mine;
      return filtered.length ? filtered : list;
    },

    async joinChallenge(challengeId) {
      const user = requireUser();
      mutate((s) => {
        const challenge = s.challenges.find((c) => c.id === challengeId);
        if (!challenge) return;
        const exists = challenge.entries.some((e) => e.userId === user.id);
        if (exists) throw new Error('You already joined this challenge.');
        challenge.entries.push({
          id: newId('ce'),
          challengeId,
          userId: user.id,
          name: user.displayName,
          audioUrl: null,
          likes: 0,
          likedByMe: false,
          createdAt: nowIso(),
        });
      });
    },

    async toggleEntryLike(entryId) {
      const user = requireUser();
      mutate((s) => {
        for (const challenge of s.challenges) {
          const entry = challenge.entries.find((e) => e.id === entryId);
          if (!entry) continue;
          const likers = new Set(s.entryLikes[entryId] ?? []);
          if (likers.has(user.id)) {
            likers.delete(user.id);
            entry.likes = Math.max(0, entry.likes - 1);
          } else {
            likers.add(user.id);
            entry.likes += 1;
          }
          s.entryLikes[entryId] = [...likers];
          entry.likedByMe = likers.has(user.id);
          return;
        }
      });
    },

    subscribe(_roomId, onChange) {
      const handler = () => onChange();
      window.addEventListener(CHANGE_EVENT, handler);
      window.addEventListener('storage', handler);
      const timer = window.setInterval(handler, 4000);
      return () => {
        window.removeEventListener(CHANGE_EVENT, handler);
        window.removeEventListener('storage', handler);
        window.clearInterval(timer);
      };
    },
  };
}

export const api: Backend = isSupabaseConfigured ? createSupabaseBackend() : createDemoBackend();
export const backendMode = api.mode;
