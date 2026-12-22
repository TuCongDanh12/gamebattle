import type {
  FighterDetailResponse,
  FighterListResponse,
  FighterSaveResponse,
  LoginResponse,
} from "@arena/shared";

const TOKEN_KEY = "arena_battle_jwt";
const USER_KEY = "arena_battle_user";

export function getSavedToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function getSavedUser(): "coder1" | "coder2" | null {
  const u = localStorage.getItem(USER_KEY);
  return u === "coder1" || u === "coder2" ? u : null;
}

export function saveAuth(token: string, userId: "coder1" | "coder2"): void {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, userId);
}

export function clearAuth(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const token = getSavedToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(url, { ...init, headers });
  const data = await res.json();
  if (!res.ok) {
    throw data;
  }
  return data as T;
}

export async function login(username: string, password: string): Promise<LoginResponse> {
  const res = await fetch("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error ?? "Đăng nhập thất bại");
  }
  return data as LoginResponse;
}

export function fetchTemplate(): Promise<{ code: string }> {
  return apiFetch<{ code: string }>("/api/fighter/template");
}

export function listFighters(): Promise<FighterListResponse> {
  return apiFetch<FighterListResponse>("/api/fighters");
}

export function reloadFighters(): Promise<
  FighterListResponse & { errors?: Record<string, string[]> }
> {
  return apiFetch<FighterListResponse & { errors?: Record<string, string[]> }>(
    "/api/fighters/reload",
    { method: "POST" },
  );
}

export function fetchFighter(id: string): Promise<FighterDetailResponse> {
  return apiFetch<FighterDetailResponse>(`/api/fighters/${encodeURIComponent(id)}`);
}

export function createFighter(
  displayName: string,
  code?: string,
): Promise<FighterDetailResponse> {
  return apiFetch<FighterDetailResponse>("/api/fighters", {
    method: "POST",
    body: JSON.stringify({ displayName, code }),
  });
}

export async function saveFighter(
  id: string,
  code: string,
  displayName?: string,
): Promise<FighterSaveResponse> {
  const token = getSavedToken();
  const res = await fetch(`/api/fighters/${encodeURIComponent(id)}/save`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ code, displayName }),
  });
  return (await res.json()) as FighterSaveResponse;
}

export function selectActiveFighter(id: string): Promise<{ ok: boolean; activeId: string }> {
  return apiFetch<{ ok: boolean; activeId: string }>(
    `/api/fighters/${encodeURIComponent(id)}/select`,
    { method: "POST" },
  );
}

export function deleteFighter(id: string): Promise<{ ok: boolean; activeId: string | null }> {
  return apiFetch<{ ok: boolean; activeId: string | null }>(
    `/api/fighters/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}
