import { supabase, type City, type Trip, type TripInput, type TripUpdate } from './supabase';
import { getIdentityKey } from './identity';

export async function fetchCities(): Promise<City[]> {
  const { data, error } = await supabase
    .from('cities')
    .select('*')
    .order('is_default', { ascending: false })
    .order('name', { ascending: true });

  if (error) throw error;
  return data ?? [];
}

// Признак того, что в БД ещё нет колонки expires_at (миграция не применена).
function isMissingExpiresAt(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === '42703' || /expires_at/.test(error.message ?? '');
}

// Признак отсутствия любой из опциональных колонок (expires_at / author_vk_id).
function isUndefinedColumn(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === '42703';
}

export async function fetchTrips(): Promise<Trip[]> {
  // Основной путь: отсекаем просроченные поездки прямо на уровне SQL.
  const { data, error } = await supabase
    .from('trips')
    .select('*')
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false });

  if (!error) return data ?? [];

  // Фолбэк для БД без применённой миграции expires_at — возвращаем все поездки.
  if (isMissingExpiresAt(error)) {
    const { data: all, error: fallbackError } = await supabase
      .from('trips')
      .select('*')
      .order('created_at', { ascending: false });

    if (fallbackError) throw fallbackError;
    return all ?? [];
  }

  throw error;
}

export async function fetchTrip(id: string): Promise<Trip | null> {
  const { data, error } = await supabase
    .from('trips')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (error) throw error;
  return data;
}

export async function createTrip(input: TripInput): Promise<Trip> {
  // Поездка автоматически "живёт" 3 дня с момента создания.
  const expires_at = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
  // Привязываем поездку к текущему пользователю, чтобы только он мог её менять.
  const author_vk_id = getIdentityKey() || null;

  const { data, error } = await supabase
    .from('trips')
    .insert({ ...input, expires_at, author_vk_id })
    .select()
    .single();

  if (!error) return data;

  // Фолбэк для БД без применённых миграций (expires_at / author_vk_id) —
  // создаём только с базовыми полями.
  if (isUndefinedColumn(error)) {
    const { data: fallbackData, error: fallbackError } = await supabase
      .from('trips')
      .insert(input)
      .select()
      .single();

    if (fallbackError) throw fallbackError;
    return fallbackData;
  }

  throw error;
}

export async function updateTrip(id: string, patch: TripUpdate): Promise<Trip> {
  const { data, error } = await supabase
    .from('trips')
    .update(patch)
    .eq('id', id)
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function deleteTrip(id: string): Promise<void> {
  const { error } = await supabase.from('trips').delete().eq('id', id);
  if (error) throw error;
}

export async function ensureCity(name: string, region?: string): Promise<City> {
  const trimmed = name.trim();
  const { data: existing } = await supabase
    .from('cities')
    .select('*')
    .eq('name', trimmed)
    .maybeSingle();

  if (existing) return existing;

  const { data, error } = await supabase
    .from('cities')
    .insert({ name: trimmed, region: region ?? null, is_default: false })
    .select()
    .single();

  if (error) throw error;
  return data;
}
