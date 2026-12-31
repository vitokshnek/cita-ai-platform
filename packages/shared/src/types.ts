import { z } from "zod";

export const appointmentStatusSchema = z.enum([
  "pending",
  "confirmed",
  "cancelled",
]);

export type AppointmentStatus = z.infer<typeof appointmentStatusSchema>;

export const messageRoleSchema = z.enum(["user", "assistant", "system"]);

export type MessageRole = z.infer<typeof messageRoleSchema>;

const uuidSchema = z.string().uuid();

export const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const CUSTOMER_EMAIL_REGEX =
  /^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]{2,}$/;

export const customerEmailSchema = z
  .string()
  .trim()
  .max(254, "El email es demasiado largo.")
  .refine(
    (value) => CUSTOMER_EMAIL_REGEX.test(value),
    "El email no tiene un formato válido.",
  );

export const WEEKDAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

export type Weekday = (typeof WEEKDAYS)[number];

export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    );
  }, "Fecha inexistente");

export const dayScheduleSchema = z
  .object({
    closed: z.boolean().optional(),
    open: timeSchema.optional(),
    close: timeSchema.optional(),
  })
  .strict();

export const workingHoursSchema = z
  .object({
    monday: dayScheduleSchema.optional(),
    tuesday: dayScheduleSchema.optional(),
    wednesday: dayScheduleSchema.optional(),
    thursday: dayScheduleSchema.optional(),
    friday: dayScheduleSchema.optional(),
    saturday: dayScheduleSchema.optional(),
    sunday: dayScheduleSchema.optional(),
  })
  .strict();

export type WorkingHours = z.infer<typeof workingHoursSchema>;

const editableDayScheduleSchema = z
  .object({
    closed: z.boolean(),
    open: timeSchema.optional(),
    close: timeSchema.optional(),
  })
  .strict()
  .superRefine((day, ctx) => {
    if (!day.closed) {
      if (!day.open || !day.close) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Indica hora de apertura y cierre (HH:mm) para los días abiertos.",
        });
      } else if (day.close <= day.open) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "La hora de cierre debe ser posterior a la de apertura.",
        });
      }
    }
  });

export const updateWorkingHoursInputSchema = z
  .object({
    businessId: uuidSchema,
    workingHours: z
      .object({
        monday: editableDayScheduleSchema,
        tuesday: editableDayScheduleSchema,
        wednesday: editableDayScheduleSchema,
        thursday: editableDayScheduleSchema,
        friday: editableDayScheduleSchema,
        saturday: editableDayScheduleSchema,
        sunday: editableDayScheduleSchema,
      })
      .strict(),
  })
  .strict();

export type UpdateWorkingHoursInput = z.infer<typeof updateWorkingHoursInputSchema>;

export const createServiceInputSchema = z
  .object({
    businessId: uuidSchema,
    name: z
      .string()
      .trim()
      .min(2, "El nombre del servicio debe tener al menos 2 caracteres.")
      .max(120),
    durationMinutes: z
      .number()
      .int("La duración debe ser un número entero de minutos.")
      .min(5, "La duración mínima es de 5 minutos.")
      .max(480, "La duración máxima es de 480 minutos."),
    priceEur: z
      .number()
      .finite("El precio no es válido.")
      .min(0, "El precio no puede ser negativo.")
      .max(100000, "El precio supera el límite permitido."),
    description: z.string().trim().max(500).optional().nullable(),
    isActive: z.boolean().optional().default(true),
  })
  .strict();

export type CreateServiceInput = z.infer<typeof createServiceInputSchema>;

export const updateServiceInputSchema = z
  .object({
    businessId: uuidSchema,
    serviceId: uuidSchema,
    name: z
      .string()
      .trim()
      .min(2, "El nombre del servicio debe tener al menos 2 caracteres.")
      .max(120)
      .optional(),
    durationMinutes: z
      .number()
      .int("La duración debe ser un número entero de minutos.")
      .min(5, "La duración mínima es de 5 minutos.")
      .max(480, "La duración máxima es de 480 minutos.")
      .optional(),
    priceEur: z
      .number()
      .finite("El precio no es válido.")
      .min(0, "El precio no puede ser negativo.")
      .max(100000, "El precio supera el límite permitido.")
      .optional(),
    description: z.string().trim().max(500).optional().nullable(),
    isActive: z.boolean().optional(),
  })
  .strict();

export type UpdateServiceInput = z.infer<typeof updateServiceInputSchema>;

export const messageSchema = z
  .object({
    id: uuidSchema,
    businessId: uuidSchema,
    role: messageRoleSchema,
    content: z.string().min(1),
    createdAt: z.string().datetime({ offset: true }),
  })
  .strict();

export type Message = z.infer<typeof messageSchema>;

export const appointmentSchema = z
  .object({
    id: uuidSchema,
    businessId: uuidSchema,
    serviceId: uuidSchema,
    customerName: z.string().trim().min(2).max(120),
    customerPhone: z.string().trim().min(5).max(30).nullable(),
    startsAt: z.string().datetime({ offset: true }),
    endsAt: z.string().datetime({ offset: true }),
    status: appointmentStatusSchema,
    notes: z.string().trim().max(500).nullable(),
    createdAt: z.string().datetime({ offset: true }),
  })
  .strict();

export type Appointment = z.infer<typeof appointmentSchema>;

export const searchBusinessInfoSchema = z
  .object({
    businessId: uuidSchema.describe("UUID del negocio de esta conversación."),
    query: z
      .string()
      .trim()
      .min(2)
      .max(500)
      .describe("Pregunta o términos a buscar en la base de conocimiento."),
  })
  .strict();

export type SearchBusinessInfoInput = z.infer<typeof searchBusinessInfoSchema>;

export const availabilityQuerySchema = z
  .object({
    businessId: uuidSchema.describe("UUID del negocio de esta conversación."),
    serviceId: uuidSchema.describe("UUID del servicio que el cliente quiere reservar."),
    date: isoDateSchema.describe("Día local del negocio, en formato YYYY-MM-DD."),
  })
  .strict();

export type AvailabilityQuery = z.infer<typeof availabilityQuerySchema>;

export const createAppointmentInputSchema = z
  .object({
    businessId: uuidSchema.describe("UUID del negocio de esta conversación."),
    serviceId: uuidSchema.describe("UUID del servicio confirmado por el cliente."),
    startsAt: z
      .string()
      .datetime({ offset: true })
      .describe("startsAt exacto de un hueco devuelto por check_availability."),
    customerName: z
      .string()
      .trim()
      .min(2)
      .max(120)
      .describe("Nombre de la persona que reserva."),
    customerPhone: z
      .string()
      .trim()
      .min(5)
      .max(30)
      .optional()
      .describe("Teléfono de contacto, si el cliente lo ha dado."),
    customerEmail: customerEmailSchema
      .optional()
      .describe("Email opcional del cliente para confirmación y recordatorio."),
    notes: z.string().trim().max(500).optional().describe("Nota breve opcional."),
  })
  .strict();

export type CreateAppointmentInput = z.infer<typeof createAppointmentInputSchema>;

export const createManualAppointmentInputSchema = z
  .object({
    businessId: uuidSchema,
    serviceId: uuidSchema,
    date: isoDateSchema,
    time: timeSchema,
    customerName: z.string().trim().min(2).max(120),
    customerPhone: z
      .string()
      .trim()
      .min(1, "El teléfono de contacto es obligatorio.")
      .max(30),
    customerEmail: z.string().trim().max(254).optional().nullable(),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export type CreateManualAppointmentInput = z.infer<
  typeof createManualAppointmentInputSchema
>;

export const createScheduleBlockInputSchema = z
  .object({
    businessId: uuidSchema,
    startDate: isoDateSchema,
    endDate: isoDateSchema.optional(),
    allDay: z.boolean().default(true),
    startTime: timeSchema.optional(),
    endTime: timeSchema.optional(),
    reason: z.string().trim().max(200).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.allDay) {
      if (val.endDate && val.endDate < val.startDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["endDate"],
          message: "La fecha de fin no puede ser anterior a la de inicio.",
        });
      }
    } else {
      if (!val.startTime || !val.endTime) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["startTime"],
          message: "Indica hora de inicio y hora de fin para un bloqueo parcial.",
        });
      } else if (val.endTime <= val.startTime) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["endTime"],
          message: "La hora de fin debe ser posterior a la de inicio.",
        });
      }
    }
  });

export type CreateScheduleBlockInput = z.infer<
  typeof createScheduleBlockInputSchema
>;

export const updateScheduleBlockInputSchema = z
  .object({
    businessId: uuidSchema,
    blockId: uuidSchema,
    startDate: isoDateSchema,
    endDate: isoDateSchema.optional(),
    allDay: z.boolean().default(true),
    startTime: timeSchema.optional(),
    endTime: timeSchema.optional(),
    reason: z.string().trim().max(200).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.allDay) {
      if (val.endDate && val.endDate < val.startDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["endDate"],
          message: "La fecha de fin no puede ser anterior a la de inicio.",
        });
      }
    } else {
      if (!val.startTime || !val.endTime) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["startTime"],
          message: "Indica hora de inicio y hora de fin para un bloqueo parcial.",
        });
      } else if (val.endTime <= val.startTime) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["endTime"],
          message: "La hora de fin debe ser posterior a la de inicio.",
        });
      }
    }
  });

export type UpdateScheduleBlockInput = z.infer<
  typeof updateScheduleBlockInputSchema
>;

export const upsertScheduleOverrideInputSchema = z
  .object({
    businessId: uuidSchema,
    overrideDate: isoDateSchema,
    isClosed: z.boolean(),
    openTime: timeSchema.optional(),
    closeTime: timeSchema.optional(),
    reason: z.string().trim().max(200).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (!val.isClosed) {
      if (!val.openTime || !val.closeTime) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["openTime"],
          message: "Indica hora de apertura y cierre para el d\u00eda especial.",
        });
      } else if (val.closeTime <= val.openTime) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["closeTime"],
          message: "La hora de cierre debe ser posterior a la de apertura.",
        });
      }
    }
  });

export type UpsertScheduleOverrideInput = z.infer<
  typeof upsertScheduleOverrideInputSchema
>;

export const knowledgeInputSchema = z
  .object({
    businessId: uuidSchema,
    content: z.string().trim().min(1).max(8000),
  })
  .strict();

export type KnowledgeInput = z.infer<typeof knowledgeInputSchema>;

export const pushTokenInputSchema = z
  .object({
    businessId: uuidSchema,
    expoPushToken: z
      .string()
      .trim()
      .regex(/^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/),
    platform: z.enum(["android", "ios", "web"]).optional(),
  })
  .strict();

export type PushTokenInput = z.infer<typeof pushTokenInputSchema>;

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      businesses: {
        Row: {
          id: string;
          name: string;
          timezone: string;
          working_hours: Json;
        };
        Insert: {
          id?: string;
          name: string;
          timezone?: string;
          working_hours?: Json;
        };
        Update: {
          id?: string;
          name?: string;
          timezone?: string;
          working_hours?: Json;
        };
        Relationships: [];
      };
      services: {
        Row: {
          id: string;
          business_id: string;
          name: string;
          duration_minutes: number;
          price_eur: number;
          description: string | null;
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          business_id: string;
          name: string;
          duration_minutes?: number;
          price_eur: number;
          description?: string | null;
          is_active?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          business_id?: string;
          name?: string;
          duration_minutes?: number;
          price_eur?: number;
          description?: string | null;
          is_active?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      appointments: {
        Row: {
          id: string;
          business_id: string;
          service_id: string;
          customer_name: string;
          customer_phone: string | null;
          customer_email: string | null;
          reminder_sent_at: string | null;
          starts_at: string;
          ends_at: string;
          status: AppointmentStatus;
          notes: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          business_id: string;
          service_id: string;
          customer_name: string;
          customer_phone?: string | null;
          customer_email?: string | null;
          reminder_sent_at?: string | null;
          starts_at: string;
          ends_at: string;
          status?: AppointmentStatus;
          notes?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          business_id?: string;
          service_id?: string;
          customer_name?: string;
          customer_phone?: string | null;
          customer_email?: string | null;
          reminder_sent_at?: string | null;
          starts_at?: string;
          ends_at?: string;
          status?: AppointmentStatus;
          notes?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      schedule_overrides: {
        Row: {
          id: string;
          business_id: string;
          override_date: string;
          is_closed: boolean;
          open_time: string | null;
          close_time: string | null;
          reason: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          business_id: string;
          override_date: string;
          is_closed?: boolean;
          open_time?: string | null;
          close_time?: string | null;
          reason?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          business_id?: string;
          override_date?: string;
          is_closed?: boolean;
          open_time?: string | null;
          close_time?: string | null;
          reason?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      schedule_blocks: {
        Row: {
          id: string;
          business_id: string;
          starts_at: string;
          ends_at: string;
          reason: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          business_id: string;
          starts_at: string;
          ends_at: string;
          reason?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          business_id?: string;
          starts_at?: string;
          ends_at?: string;
          reason?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      rate_limits: {
        Row: {
          bucket_key: string;
          window_started_at: string;
          request_count: number;
          updated_at: string;
        };
        Insert: {
          bucket_key: string;
          window_started_at?: string;
          request_count?: number;
          updated_at?: string;
        };
        Update: {
          bucket_key?: string;
          window_started_at?: string;
          request_count?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      knowledge_chunks: {
        Row: {
          id: string;
          business_id: string;
          content: string;
          embedding: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          business_id: string;
          content: string;
          embedding?: number[] | string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          business_id?: string;
          content?: string;
          embedding?: number[] | string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      admin_push_tokens: {
        Row: {
          id: string;
          business_id: string;
          expo_push_token: string;
          platform: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          business_id: string;
          expo_push_token: string;
          platform?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          business_id?: string;
          expo_push_token?: string;
          platform?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      booking_verifications: {
        Row: {
          id: string;
          business_id: string;
          session_id: string;
          channel: "call" | "email";
          phone_normalized: string;
          phone_match_key: string;
          ip_hash: string;
          status: "pending" | "verified" | "expired";
          expires_at: string;
          verified_at: string | null;
          verified_until: string | null;
          provider_call_sid: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          business_id: string;
          session_id: string;
          channel?: "call" | "email";
          phone_normalized: string;
          phone_match_key: string;
          ip_hash: string;
          status?: "pending" | "verified" | "expired";
          expires_at: string;
          verified_at?: string | null;
          verified_until?: string | null;
          provider_call_sid?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          business_id?: string;
          session_id?: string;
          channel?: "call" | "email";
          phone_normalized?: string;
          phone_match_key?: string;
          ip_hash?: string;
          status?: "pending" | "verified" | "expired";
          expires_at?: string;
          verified_at?: string | null;
          verified_until?: string | null;
          provider_call_sid?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      match_knowledge: {
        Args: {
          query_embedding: number[];
          match_threshold: number;
          match_count: number;
          p_business_id: string;
        };
        Returns: {
          id: string;
          business_id: string;
          content: string;
          similarity: number;
        }[];
      };
      consume_rate_limit: {
        Args: {
          p_key: string;
          p_limit: number;
          p_window_seconds: number;
        };
        Returns: {
          allowed: boolean;
          current_count: number;
          reset_at: string;
        }[];
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};