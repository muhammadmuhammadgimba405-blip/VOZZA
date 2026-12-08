import type {
  Challenge,
  ChatMessage,
  Gift,
  Participant,
  Profile,
  Room,
  VideoItem,
} from './types';

const STORAGE_KEY = 'vozza.demo.v3';
const SESSION_KEY = 'vozza.demo.session';
export const CHANGE_EVENT = 'vozza:demo-change';

export interface DemoState {
  profiles: Record<string, Profile>;
  emailIndex: Record<string, string>;
  rooms: Room[];
  participants: Participant[];
  messages: ChatMessage[];
  videos: VideoItem[];
  challenges: Challenge[];
  gifts: Gift[];
  adViews: Record<string, string[]>;
  videoLikes: Record<string, string[]>;
  entryLikes: Record<string, string[]>;
}

function uid(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

function iso(offsetMinutes = 0): string {
  return new Date(Date.now() - offsetMinutes * 60_000).toISOString();
}

function makeProfile(
  id: string,
  username: string,
  displayName: string,
  country: string,
  gold = 40,
  earningsGold = 0,
): Profile {
  return {
    id,
    email: `${username}@vozza.demo`,
    username,
    displayName,
    country,
    avatarUrl: null,
    gold,
    earningsGold,
    createdAt: iso(6000),
  };
}

function seed(): DemoState {
  const amaka = makeProfile('p_amaka', 'amaka', 'Amaka O.', 'NG', 120, 168);
  const kwame = makeProfile('p_kwame', 'kwame', 'Kwame B.', 'GH', 80, 96);
  const sara = makeProfile('p_sara', 'sara', 'Sara A.', 'SA', 60, 42);
  const jay = makeProfile('p_jay', 'jay', 'Jay Miller', 'US', 95, 30);
  const tunde = makeProfile('p_tunde', 'tunde', 'Tunde X', 'NG', 55, 18);
  const nia = makeProfile('p_nia', 'nia', 'Nia Cole', 'GB', 70, 24);

  const profiles = [amaka, kwame, sara, jay, tunde, nia].reduce<Record<string, Profile>>(
    (acc, p) => {
      acc[p.id] = p;
      return acc;
    },
    {},
  );

  const rooms: Room[] = [
    {
      id: 'r_ghana',
      ownerId: kwame.id,
      ownerName: kwame.displayName,
      title: 'Ghana Vibes 🇬🇭',
      description: 'Highlife, gist and good energy from Accra. Come and talk.',
      availability: ['WORLDWIDE', 'GH'],
      isLive: true,
      giftGold: 148,
      listenerCount: 42,
      createdAt: iso(96),
      endedAt: null,
      lastGiftAt: iso(2),
    },
    {
      id: 'r_nigeria',
      ownerId: amaka.id,
      ownerName: amaka.displayName,
      title: 'Nigeria Night Talk',
      description: 'Lagos after dark. Free to talk, gifts optional.',
      availability: ['WORLDWIDE', 'NG'],
      isLive: true,
      giftGold: 312,
      listenerCount: 88,
      createdAt: iso(74),
      endedAt: null,
      lastGiftAt: iso(1),
    },
    {
      id: 'r_saudi',
      ownerId: sara.id,
      ownerName: sara.displayName,
      title: 'Saudi Talk',
      description: 'Arabic and English conversation room for everyone.',
      availability: ['WORLDWIDE', 'SA'],
      isLive: true,
      giftGold: 64,
      listenerCount: 21,
      createdAt: iso(52),
      endedAt: null,
      lastGiftAt: iso(6),
    },
    {
      id: 'r_uk',
      ownerId: nia.id,
      ownerName: nia.displayName,
      title: 'UK Late Lounge',
      description: 'Late night London talk, diaspora stories welcome.',
      availability: ['WORLDWIDE', 'GB'],
      isLive: true,
      giftGold: 96,
      listenerCount: 34,
      createdAt: iso(38),
      endedAt: null,
      lastGiftAt: iso(4),
    },
    {
      id: 'r_usa',
      ownerId: jay.id,
      ownerName: jay.displayName,
      title: 'USA Open Mic',
      description: 'Freestyle and voice challenges, winner takes the gold.',
      availability: ['WORLDWIDE', 'US'],
      isLive: true,
      giftGold: 22,
      listenerCount: 12,
      createdAt: iso(20),
      endedAt: null,
      lastGiftAt: iso(12),
    },
  ];

  const participants: Participant[] = [
    { id: uid('pt'), roomId: 'r_ghana', userId: kwame.id, name: kwame.displayName, role: 'host', micOn: true, isMuted: false },
    { id: uid('pt'), roomId: 'r_ghana', userId: tunde.id, name: tunde.displayName, role: 'speaker', micOn: true, isMuted: false },
    { id: uid('pt'), roomId: 'r_ghana', userId: nia.id, name: nia.displayName, role: 'listener', micOn: false, isMuted: false },
    { id: uid('pt'), roomId: 'r_nigeria', userId: amaka.id, name: amaka.displayName, role: 'host', micOn: true, isMuted: false },
    { id: uid('pt'), roomId: 'r_nigeria', userId: jay.id, name: jay.displayName, role: 'speaker', micOn: true, isMuted: false },
    { id: uid('pt'), roomId: 'r_saudi', userId: sara.id, name: sara.displayName, role: 'host', micOn: true, isMuted: false },
    { id: uid('pt'), roomId: 'r_uk', userId: nia.id, name: nia.displayName, role: 'host', micOn: true, isMuted: false },
    { id: uid('pt'), roomId: 'r_usa', userId: jay.id, name: jay.displayName, role: 'host', micOn: true, isMuted: false },
  ];

  const messages: ChatMessage[] = [
    { id: uid('m'), roomId: 'r_ghana', userId: kwame.id, name: kwame.displayName, body: 'Welcome to Ghana Vibes! Free to talk, gifts optional 💛', createdAt: iso(12) },
    { id: uid('m'), roomId: 'r_ghana', userId: nia.id, name: nia.displayName, body: 'Joining from London 🇬🇧', createdAt: iso(9) },
    { id: uid('m'), roomId: 'r_nigeria', userId: amaka.id, name: amaka.displayName, body: 'Lagos is live. Who is speaking tonight?', createdAt: iso(7) },
  ];

  const videos: VideoItem[] = [
    {
      id: 'v_1',
      userId: amaka.id,
      name: amaka.displayName,
      caption: 'Lagos street freestyle — 30 seconds of fire 🔥',
      country: 'NG',
      url: 'https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoyrides.mp4',
      posterUrl: null,
      likes: 128,
      likedByMe: false,
      createdAt: iso(140),
    },
    {
      id: 'v_2',
      userId: kwame.id,
      name: kwame.displayName,
      caption: 'Accra sunset from the rooftop 🌇',
      country: 'GH',
      url: 'https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4',
      posterUrl: null,
      likes: 76,
      likedByMe: false,
      createdAt: iso(300),
    },
    {
      id: 'v_3',
      userId: sara.id,
      name: sara.displayName,
      caption: 'Voice challenge entry: my best Oud line 🎶',
      country: 'SA',
      url: 'https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4',
      posterUrl: null,
      likes: 54,
      likedByMe: false,
      createdAt: iso(520),
    },
  ];

  const challenges: Challenge[] = [
    {
      id: 'c_1',
      title: 'Best Voice of the Week',
      description: 'Post a 30 second voice clip. Winner is whoever has the most likes.',
      country: 'WORLDWIDE',
      prizeGold: 500,
      endsAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      entries: [
        { id: 'ce_1', challengeId: 'c_1', userId: amaka.id, name: amaka.displayName, audioUrl: null, likes: 214, likedByMe: false, createdAt: iso(400) },
        { id: 'ce_2', challengeId: 'c_1', userId: kwame.id, name: kwame.displayName, audioUrl: null, likes: 187, likedByMe: false, createdAt: iso(360) },
        { id: 'ce_3', challengeId: 'c_1', userId: sara.id, name: sara.displayName, audioUrl: null, likes: 96, likedByMe: false, createdAt: iso(200) },
      ],
    },
    {
      id: 'c_2',
      title: 'Naija Comedy Voice',
      description: 'Make us laugh in 20 seconds. Most likes wins.',
      country: 'NG',
      prizeGold: 250,
      endsAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
      entries: [
        { id: 'ce_4', challengeId: 'c_2', userId: amaka.id, name: amaka.displayName, audioUrl: null, likes: 88, likedByMe: false, createdAt: iso(120) },
      ],
    },
  ];

  return {
    profiles,
    emailIndex: Object.values(profiles).reduce<Record<string, string>>((acc, p) => {
      acc[p.email.toLowerCase()] = p.id;
      return acc;
    }, {}),
    rooms,
    participants,
    messages,
    videos,
    challenges,
    gifts: [],
    adViews: {},
    videoLikes: {},
    entryLikes: {},
  };
}

let cache: DemoState | null = null;

export function readState(): DemoState {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DemoState;
      if (parsed && parsed.rooms && parsed.profiles) {
        cache = parsed;
        return cache;
      }
    }
  } catch {
    /* ignore corrupt state and reseed */
  }
  cache = seed();
  persist();
  return cache;
}

export function persist(): void {
  if (!cache) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
  } catch {
    /* storage full — keep in memory */
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function mutate(fn: (state: DemoState) => void): DemoState {
  const state = readState();
  fn(state);
  persist();
  return state;
}

export function getSessionUserId(): string | null {
  try {
    return localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

export function setSessionUserId(id: string | null): void {
  try {
    if (id) localStorage.setItem(SESSION_KEY, id);
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function newId(prefix: string): string {
  return uid(prefix);
}

export function nowIso(): string {
  return new Date().toISOString();
}
