export type RoomRole = 'host' | 'speaker' | 'listener';

export interface Profile {
  id: string;
  email: string;
  username: string;
  displayName: string;
  country: string;
  avatarUrl?: string | null;
  gold: number;
  earningsGold: number;
  createdAt: string;
}

export interface Room {
  id: string;
  ownerId: string;
  ownerName: string;
  title: string;
  description: string;
  availability: string[];
  isLive: boolean;
  giftGold: number;
  listenerCount: number;
  createdAt: string;
  endedAt: string | null;
  lastGiftAt: string | null;
}

export interface Participant {
  id: string;
  roomId: string;
  userId: string;
  name: string;
  role: RoomRole;
  micOn: boolean;
  isMuted: boolean;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  userId: string;
  name: string;
  body: string;
  createdAt: string;
}

export interface Gift {
  id: string;
  roomId: string;
  fromUser: string;
  fromName: string;
  toUser: string;
  giftKey: string;
  gold: number;
  createdAt: string;
}

export interface VideoItem {
  id: string;
  userId: string;
  name: string;
  caption: string;
  country: string;
  url: string;
  posterUrl: string | null;
  likes: number;
  likedByMe: boolean;
  createdAt: string;
  pending?: boolean;
}

export interface ChallengeEntry {
  id: string;
  challengeId: string;
  userId: string;
  name: string;
  audioUrl: string | null;
  likes: number;
  likedByMe: boolean;
  createdAt: string;
}

export interface Challenge {
  id: string;
  title: string;
  description: string;
  country: string;
  prizeGold: number;
  endsAt: string;
  entries: ChallengeEntry[];
}

export interface GiftDefinition {
  key: string;
  label: string;
  emoji: string;
  gold: number;
}

/** Gift catalog from the VOZZA spec: Rose 1 Gold, Heart 5 Gold, Crown 20 Gold. */
export const GIFT_CATALOG: GiftDefinition[] = [
  { key: 'rose', label: 'Rose', emoji: '🌹', gold: 1 },
  { key: 'heart', label: 'Heart', emoji: '💖', gold: 5 },
  { key: 'crown', label: 'Crown', emoji: '👑', gold: 20 },
];

export const HOST_SHARE = 0.7;
export const PLATFORM_SHARE = 0.3;

/** 1 Gold = ₦50 for Nigeria, $0.05 everywhere else. */
export const GOLD_NGN = 50;
export const GOLD_USD = 0.05;

export const AD_REWARD_GOLD = 2;
export const AD_DAILY_LIMIT = 10;

export const COUNTRIES = [
  { code: 'WORLDWIDE', label: 'Everywhere', flag: '🌍' },
  { code: 'NG', label: 'Nigeria', flag: '🇳🇬' },
  { code: 'GH', label: 'Ghana', flag: '🇬🇭' },
  { code: 'NE', label: 'Niger', flag: '🇳🇪' },
  { code: 'TD', label: 'Chad', flag: '🇹🇩' },
  { code: 'US', label: 'USA', flag: '🇺🇸' },
  { code: 'GB', label: 'UK', flag: '🇬🇧' },
  { code: 'SA', label: 'Saudi', flag: '🇸🇦' },
  { code: 'ZA', label: 'South Africa', flag: '🇿🇦' },
  { code: 'KE', label: 'Kenya', flag: '🇰🇪' },
  { code: 'IN', label: 'India', flag: '🇮🇳' },
  { code: 'BR', label: 'Brazil', flag: '🇧🇷' },
] as const;

export function countryLabel(code: string): string {
  const found = COUNTRIES.find((c) => c.code === code);
  return found ? found.label : code;
}

export function countryFlag(code: string): string {
  const found = COUNTRIES.find((c) => c.code === code);
  return found ? found.flag : '🏳️';
}

export function giftByKey(key: string): GiftDefinition {
  return GIFT_CATALOG.find((g) => g.key === key) ?? GIFT_CATALOG[0];
}

export function formatGoldPrice(gold: number, country: string): string {
  if (country === 'NG') return `₦${(gold * GOLD_NGN).toLocaleString('en-NG')}`;
  return `$${(gold * GOLD_USD).toFixed(2)}`;
}
