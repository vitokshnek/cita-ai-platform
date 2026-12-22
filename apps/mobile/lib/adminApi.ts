import * as SecureStore from "expo-secure-store";
import { getApiBaseUrl, getBusinessId } from "./chatApi";
import type { PushPlatform } from "./pushNotifications";

export type Weekday =
  | "monday"
  | "tuesday"
  | "wednesday"
  | "thursday"
  | "friday"
  | "saturday"
  | "sunday";

export type DayWorkingHours =
  | { closed: true }
  | { closed: false; open: string; close: string };

export type WeekWorkingHours = Record<Weekday, DayWorkingHours>;

export interface BusinessSettingsResult {
  businessName: string;
  timeZone: string;
  workingHours: WeekWorkingHours;
}

export interface AdminService {
  id: string;
  name: string;
  durationMinutes: number;
  priceEur: number;
  description: string | null;
  isActive: boolean;
  createdAt?: string;
}

export interface AdminAppointment {
  id: string;
  customerName: string;
  customerPhone: string | null;
  customerEmail?: string | null;
  reminderSentAt?: string | null;
  notes: string | null;
  status: string;
  serviceName: string;
  durationMinutes: number | null;
  date: string;
  startTime: string;
  endTime: string;
}

export interface AdminAppointmentsResult {
  businessName: string;
  timeZone: string;
  services: AdminService[];
  appointments: AdminAppointment[];
}

export interface AvailableSlotItem {
  startsAt: string;
  endsAt: string;
  label: string;
}

export interface AdminAvailabilityResult {
  date: string;
  timeZone: string;
  durationMinutes: number;
  closedReason: string | null;
  slots: AvailableSlotItem[];
}

export interface AdminScheduleBlock {
  id: string;
  startsAt: string;
  endsAt: string;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  isAllDay: boolean;
  reason: string | null;
}

export interface CreateScheduleBlockResult {
  block: AdminScheduleBlock;
  conflictingAppointmentsCount: number;
}

export interface KnowledgeChunk {
  id: string;
  content: string;
  created_at: string;
}

export class AdminUnauthorizedError extends Error {
  constructor(message = "Sesión expirada. Inicia sesión de nuevo.") {
    super(message);
    this.name = "AdminUnauthorizedError";
  }
}

const DEFAULT_TIMEOUT_MS = 25000;
const EMBEDDING_TIMEOUT_MS = 45000;
const ADMIN_TOKEN_STORAGE_KEY = "cita_admin_session_token_v1";
const PUSH_TOKEN_STORAGE_KEY = "cita_admin_push_token_v1";

let adminSessionToken: string | null = null;
let registeredPushToken: string | null = null;

function isTokenLocallyValid(token: string | null | undefined): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const expiresAt = Number(parts[0]);
  return Number.isSafeInteger(expiresAt) && expiresAt > Date.now();
}

async function saveStoredToken(token: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(ADMIN_TOKEN_STORAGE_KEY, token);
  } catch {
  }
}

async function readStoredToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(ADMIN_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

async function deleteStoredToken(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(ADMIN_TOKEN_STORAGE_KEY);
  } catch {
  }
}

async function saveStoredPushToken(token: string): Promise<void> {
  registeredPushToken = token;
  try {
    await SecureStore.setItemAsync(PUSH_TOKEN_STORAGE_KEY, token);
  } catch {
  }
}

async function readStoredPushToken(): Promise<string | null> {
  if (registeredPushToken) return registeredPushToken;
  try {
    const stored = await SecureStore.getItemAsync(PUSH_TOKEN_STORAGE_KEY);
    registeredPushToken = stored;
    return stored;
  } catch {
    return null;
  }
}

async function deleteStoredPushToken(): Promise<void> {
  registeredPushToken = null;
  try {
    await SecureStore.deleteItemAsync(PUSH_TOKEN_STORAGE_KEY);
  } catch {
  }
}

export function hasAdminToken(): boolean {
  return isTokenLocallyValid(adminSessionToken);
}

export async function clearAdminToken(): Promise<void> {
  adminSessionToken = null;
  await deleteStoredToken();
}

export async function restoreAdminSession(): Promise<boolean> {
  if (isTokenLocallyValid(adminSessionToken)) {
    return true;
  }

  const stored = await readStoredToken();
  if (!isTokenLocallyValid(stored)) {
    await clearAdminToken();
    return false;
  }

  adminSessionToken = stored;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch(`${getApiBaseUrl()}/api/admin/auth`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${stored}`,
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      return true;
    }

    const data = (await response.json().catch(() => null)) as {
      authenticated?: boolean;
    } | null;

    if (data && data.authenticated === false) {
      await clearAdminToken();
      return false;
    }

    return true;
  } catch {
    return true;
  } finally {
    clearTimeout(timer);
  }
}

async function requestJson<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PATCH" | "DELETE";
    body?: Record<string, unknown>;
    requireAuth?: boolean;
    timeoutMs?: number;
  } = {},
): Promise<T> {
  const {
    method = "GET",
    body,
    requireAuth = true,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  } = options;

  if (requireAuth && !adminSessionToken) {
    throw new AdminUnauthorizedError();
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (body) {
    headers["Content-Type"] = "application/json";
  }

  if (adminSessionToken) {
    headers.Authorization = `Bearer ${adminSessionToken}`;
  }

  try {
    const response = await fetch(`${getApiBaseUrl()}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    const rawText = await response.text();
    let parsed: Record<string, unknown> | null = null;

    if (rawText.trim()) {
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        parsed = null;
      }
    }

    const serverError =
      typeof parsed?.error === "string" && parsed.error.trim()
        ? parsed.error.trim()
        : null;

    if (response.status === 401 && requireAuth) {
      await clearAdminToken();
      throw new AdminUnauthorizedError(
        serverError ?? "Sesión expirada. Inicia sesión de nuevo.",
      );
    }

    if (!response.ok) {
      throw new Error(serverError ?? `Error del servidor (${response.status}).`);
    }

    return (parsed ?? {}) as T;
  } catch (error) {
    if (error instanceof AdminUnauthorizedError) {
      throw error;
    }
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("La solicitud tardó demasiado. Inténtalo de nuevo.");
    }
    if (error instanceof Error) {
      throw error;
    }
    throw new Error("Error de conexión con el servidor.");
  } finally {
    clearTimeout(timer);
  }
}

export async function registerAdminPushToken(
  expoPushToken: string,
  platform: PushPlatform,
): Promise<void> {
  await requestJson<{ ok: boolean }>("/api/push-tokens", {
    method: "POST",
    body: {
      businessId: getBusinessId(),
      expoPushToken,
      platform,
    },
  });
  await saveStoredPushToken(expoPushToken);
}

export async function loginAdmin(password: string): Promise<void> {
  const data = await requestJson<{
    ok?: boolean;
    authenticated?: boolean;
    token?: string;
  }>("/api/admin/auth", {
    method: "POST",
    body: { password, includeToken: true },
    requireAuth: false,
  });

  if (!data.token) {
    throw new Error(
      "El servidor no devolvió token de sesión. Despliega la actualización del backend en Vercel.",
    );
  }

  adminSessionToken = data.token;
  await saveStoredToken(data.token);
}

export async function logoutAdmin(): Promise<void> {
  const previousToken = adminSessionToken;
  const storedPushToken = await readStoredPushToken();

  if (previousToken && storedPushToken) {
    try {
      const businessId = encodeURIComponent(getBusinessId());
      const expoPushToken = encodeURIComponent(storedPushToken);
      await fetch(
        getApiBaseUrl() +
          "/api/push-tokens?businessId=" +
          businessId +
          "&expoPushToken=" +
          expoPushToken,
        {
          method: "DELETE",
          headers: { Authorization: "Bearer " + previousToken },
        },
      );
    } catch {
    }
  }

  await deleteStoredPushToken();
  await clearAdminToken();

  if (!previousToken) return;

  try {
    await fetch(`${getApiBaseUrl()}/api/admin/auth`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${previousToken}` },
    });
  } catch {
  }
}

export async function fetchAdminAppointments(): Promise<AdminAppointmentsResult> {
  const businessId = encodeURIComponent(getBusinessId());
  const data = await requestJson<{
    ok: boolean;
    businessName?: string;
    timeZone?: string;
    services?: AdminService[];
    appointments?: AdminAppointment[];
  }>(`/api/appointments?businessId=${businessId}`);

  return {
    businessName: data.businessName ?? "Clínica Dental",
    timeZone: data.timeZone ?? "Europe/Madrid",
    services: data.services ?? [],
    appointments: data.appointments ?? [],
  };
}

export async function fetchAdminAvailability(
  serviceId: string,
  date: string,
): Promise<AdminAvailabilityResult> {
  const businessId = encodeURIComponent(getBusinessId());
  const svc = encodeURIComponent(serviceId);
  const dt = encodeURIComponent(date);
  const data = await requestJson<{
    ok: boolean;
    date: string;
    timeZone: string;
    durationMinutes: number;
    closedReason: string | null;
    slots: AvailableSlotItem[];
  }>(`/api/availability?businessId=${businessId}&serviceId=${svc}&date=${dt}`);

  return {
    date: data.date,
    timeZone: data.timeZone,
    durationMinutes: data.durationMinutes,
    closedReason: data.closedReason ?? null,
    slots: data.slots ?? [],
  };
}

export async function createManualAppointment(input: {
  serviceId: string;
  date: string;
  time: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  notes?: string;
}): Promise<AdminAppointment> {
  const data = await requestJson<{
    ok: boolean;
    appointment?: AdminAppointment;
  }>("/api/appointments", {
    method: "POST",
    body: {
      businessId: getBusinessId(),
      serviceId: input.serviceId,
      date: input.date,
      time: input.time,
      customerName: input.customerName.trim(),
      customerPhone: input.customerPhone.trim(),
      customerEmail: input.customerEmail?.trim() || null,
      notes: input.notes?.trim() || null,
    },
  });

  if (!data.appointment) {
    throw new Error("No se recibió la cita creada desde el servidor.");
  }

  return data.appointment;
}

export async function cancelAdminAppointment(
  appointmentId: string,
): Promise<void> {
  await requestJson<{ ok: boolean }>("/api/appointments", {
    method: "PATCH",
    body: {
      businessId: getBusinessId(),
      appointmentId,
      status: "cancelled",
    },
  });
}

export async function anonymizeAdminAppointment(
  appointmentId: string,
): Promise<{ status: string; customerName: string }> {
  const data = await requestJson<{
    ok: boolean;
    appointment?: {
      id: string;
      status: string;
      customerName: string;
    };
  }>("/api/appointments", {
    method: "PATCH",
    body: {
      businessId: getBusinessId(),
      appointmentId,
      action: "anonymize",
    },
  });

  return {
    status: data.appointment?.status ?? "cancelled",
    customerName: data.appointment?.customerName ?? "Cliente anonimizado",
  };
}

export async function fetchScheduleBlocks(): Promise<AdminScheduleBlock[]> {
  const businessId = encodeURIComponent(getBusinessId());
  const data = await requestJson<{
    ok: boolean;
    blocks?: AdminScheduleBlock[];
  }>(`/api/schedule-blocks?businessId=${businessId}`);

  return data.blocks ?? [];
}

export async function createScheduleBlock(input: {
  startDate: string;
  endDate?: string;
  allDay: boolean;
  startTime?: string;
  endTime?: string;
  reason?: string;
}): Promise<CreateScheduleBlockResult> {
  const body: Record<string, unknown> = {
    businessId: getBusinessId(),
    startDate: input.startDate,
    allDay: input.allDay,
  };

  if (input.allDay && input.endDate?.trim()) {
    body.endDate = input.endDate.trim();
  }
  if (!input.allDay) {
    body.startTime = input.startTime?.trim();
    body.endTime = input.endTime?.trim();
  }
  if (input.reason?.trim()) {
    body.reason = input.reason.trim();
  }

  const data = await requestJson<{
    ok: boolean;
    block?: AdminScheduleBlock;
    conflictingAppointmentsCount?: number;
  }>("/api/schedule-blocks", {
    method: "POST",
    body,
  });

  if (!data.block) {
    throw new Error("No se recibió el bloqueo guardado desde el servidor.");
  }

  return {
    block: data.block,
    conflictingAppointmentsCount: data.conflictingAppointmentsCount ?? 0,
  };
}

export async function deleteScheduleBlock(blockId: string): Promise<void> {
  const businessId = encodeURIComponent(getBusinessId());
  const id = encodeURIComponent(blockId);
  await requestJson<{ ok: boolean }>(
    `/api/schedule-blocks?businessId=${businessId}&id=${id}`,
    {
      method: "DELETE",
    },
  );
}

export async function fetchBusinessSettings(): Promise<BusinessSettingsResult> {
  const businessId = encodeURIComponent(getBusinessId());
  const data = await requestJson<{
    ok: boolean;
    businessName: string;
    timeZone: string;
    workingHours: WeekWorkingHours;
  }>(`/api/business-settings?businessId=${businessId}`);

  return {
    businessName: data.businessName,
    timeZone: data.timeZone,
    workingHours: data.workingHours,
  };
}

export async function updateWorkingHours(
  workingHours: WeekWorkingHours,
): Promise<BusinessSettingsResult> {
  const data = await requestJson<{
    ok: boolean;
    businessName: string;
    timeZone: string;
    workingHours: WeekWorkingHours;
  }>("/api/business-settings", {
    method: "PATCH",
    body: {
      businessId: getBusinessId(),
      workingHours,
    },
  });

  return {
    businessName: data.businessName,
    timeZone: data.timeZone,
    workingHours: data.workingHours,
  };
}

export async function fetchAdminServices(): Promise<AdminService[]> {
  const businessId = encodeURIComponent(getBusinessId());
  const data = await requestJson<{
    ok: boolean;
    services?: AdminService[];
  }>(`/api/services?businessId=${businessId}`);

  return data.services ?? [];
}

export async function createAdminService(input: {
  name: string;
  durationMinutes: number;
  priceEur: number;
  description?: string | null;
  isActive: boolean;
}): Promise<AdminService> {
  const data = await requestJson<{
    ok: boolean;
    service?: AdminService;
  }>("/api/services", {
    method: "POST",
    body: {
      businessId: getBusinessId(),
      name: input.name.trim(),
      durationMinutes: input.durationMinutes,
      priceEur: input.priceEur,
      description: input.description?.trim() || null,
      isActive: input.isActive,
    },
  });

  if (!data.service) {
    throw new Error("No se recibió el servicio creado desde el servidor.");
  }

  return data.service;
}

export async function updateAdminService(
  serviceId: string,
  input: {
    name?: string;
    durationMinutes?: number;
    priceEur?: number;
    description?: string | null;
    isActive?: boolean;
  },
): Promise<AdminService> {
  const body: Record<string, unknown> = {
    businessId: getBusinessId(),
    serviceId,
  };
  if (input.name !== undefined) body.name = input.name.trim();
  if (input.durationMinutes !== undefined) {
    body.durationMinutes = input.durationMinutes;
  }
  if (input.priceEur !== undefined) body.priceEur = input.priceEur;
  if (input.description !== undefined) {
    body.description = input.description?.trim() || null;
  }
  if (input.isActive !== undefined) body.isActive = input.isActive;

  const data = await requestJson<{
    ok: boolean;
    service?: AdminService;
  }>("/api/services", {
    method: "PATCH",
    body,
  });

  if (!data.service) {
    throw new Error("No se recibió el servicio actualizado desde el servidor.");
  }

  return data.service;
}

export async function deleteAdminService(serviceId: string): Promise<void> {
  const businessId = encodeURIComponent(getBusinessId());
  const id = encodeURIComponent(serviceId);
  await requestJson<{ ok: boolean }>(
    `/api/services?businessId=${businessId}&id=${id}`,
    {
      method: "DELETE",
    },
  );
}

export async function fetchKnowledgeChunks(): Promise<KnowledgeChunk[]> {
  const businessId = encodeURIComponent(getBusinessId());
  const data = await requestJson<{
    ok: boolean;
    chunks?: KnowledgeChunk[];
  }>(`/api/knowledge?businessId=${businessId}`);

  return data.chunks ?? [];
}

export async function addKnowledgeChunk(
  content: string,
): Promise<KnowledgeChunk> {
  const data = await requestJson<{
    ok: boolean;
    chunk?: KnowledgeChunk;
  }>("/api/knowledge", {
    method: "POST",
    body: {
      businessId: getBusinessId(),
      content: content.trim(),
    },
    timeoutMs: EMBEDDING_TIMEOUT_MS,
  });

  if (!data.chunk) {
    throw new Error("No se recibió el bloque guardado desde el servidor.");
  }

  return data.chunk;
}

export async function deleteKnowledgeChunk(chunkId: string): Promise<void> {
  const businessId = encodeURIComponent(getBusinessId());
  const id = encodeURIComponent(chunkId);
  await requestJson<{ ok: boolean }>(
    `/api/knowledge?businessId=${businessId}&id=${id}`,
    {
      method: "DELETE",
    },
  );
}