export interface FieldOwnership {
  owner: string;
  actor: string | null;
  at: string;
}

export interface TripListItem {
  id: string;
  title: string;
  status: string;
  startDate: string | null;
  endDate: string | null;
  nights: number | null;
  groupSizeAdults: number;
  travelStyle: string;
  version: number;
  updatedAt: string;
  pendingSuggestions: number;
  webUrl: string;
}

export interface Stop {
  id: string;
  dayId: string;
  seq: number;
  name: string;
  placeQuery: string | null;
  category: string;
  plannedTime: string | null;
  durationMin: number | null;
  notes: string | null;
  status: string;
  version: number;
  userOwnedFields: string[];
}

export interface Day {
  id: string;
  dayNumber: number;
  date: string | null;
  title: string;
  fromPlace: string | null;
  toPlace: string | null;
  driveKmEst: number | null;
  driveHrsEst: number | null;
  overnightCity: string | null;
  summary: string | null;
  notes: string | null;
  version: number;
  userOwnedFields: string[];
  stops: Stop[];
}

export interface Place {
  id: string;
  name: string;
  region: string | null;
  kind: string | null;
  notes: string | null;
  userOwnedFields: string[];
}

export interface RouteOption {
  id: string;
  code: string;
  name: string;
  isPrimary: boolean;
  mode: string;
  summary: string | null;
  difficulty: string | null;
  bestTime: string | null;
  vehicle: string | null;
  nights: number | null;
  points: string[];
  notes: string | null;
  version: number;
  userOwnedFields: string[];
}

export interface Quote {
  id: string;
  operatorName: string;
  operatorPhone: string | null;
  packageName: string;
  nights: number | null;
  paxQuoted: number | null;
  pricePerPerson: number | null;
  currency: string;
  taxIncluded: boolean | null;
  gstPct: number | null;
  vehicle: string | null;
  hotelCategory: string | null;
  mealPlan: string | null;
  inclusions: string[];
  exclusions: string[];
  status: string;
  notes: string | null;
  url: string | null;
  userOwnedFields: string[];
}

export interface TripLink {
  id: string;
  entityType: string | null;
  entityId: string | null;
  kind: string;
  label: string;
  url: string;
  part: number | null;
  partCount: number | null;
  origin: string;
}

export interface Note {
  id: string;
  title: string;
  bodyMd: string;
  kind: string;
  pinned: boolean;
  version: number;
  userOwnedFields: string[];
}

export interface Suggestion {
  id: string;
  entityType: string;
  entityId: string;
  field: string;
  currentValue: string | null;
  proposedValue: string | null;
  actor: string | null;
  reason: string;
  status: string;
  createdAt: string;
}

export interface TripDetail {
  id: string;
  title: string;
  summary: string | null;
  status: string;
  startDate: string | null;
  endDate: string | null;
  nights: number | null;
  originCity: string | null;
  homeCity: string | null;
  groupSizeAdults: number;
  groupSizeChildren: number;
  travelStyle: string;
  currency: string;
  timezone: string;
  tags: string[];
  version: number;
  fieldMeta: Record<string, FieldOwnership>;
  userOwnedFields: string[];
  days: Day[];
  places: Place[];
  routes: RouteOption[];
  quotes: Quote[];
  links: TripLink[];
  notes: Note[];
  suggestions: Suggestion[];
  updatedAt: string;
  webUrl: string;
}

export interface Me {
  name: string;
  kind: string;
  isAdmin: boolean;
  scopes: string;
}

export interface AccessToken {
  id: string;
  name: string;
  tokenPrefix: string;
  scopes: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
}

export interface CreatedToken extends AccessToken {
  token: string;
}

export const STATUSES = ['idea', 'planning', 'booked', 'ongoing', 'done', 'archived'];

export function inr(value: number | null): string {
  if (value == null) {
    return 'Ask for a price';
  }
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value);
}

export function when(start: string | null, end: string | null): string {
  if (!start) {
    return 'Dates open';
  }
  const fmt = (value: string) => new Date(value + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  return end ? `${fmt(start)} – ${fmt(end)}` : fmt(start);
}
