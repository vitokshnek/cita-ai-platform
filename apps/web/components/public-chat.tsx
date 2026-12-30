"use client";

import type { Weekday } from "@cita/shared";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

type TextPart = {
  type: "text";
  text: string;
};

type VerificationCardData = {
  verificationId: string;
  phoneNormalized: string;
  displayNumber: string;
  dialNumber: string;
  telUri: string;
  expiresAt: string;
  isTestNumber: boolean;
};

type DuplicateExistingAppointment = {
  serviceName: string;
  date: string;
  time: string;
  customerName: string;
};

type DuplicateProposedAppointment = {
  serviceId: string;
  serviceName: string;
  date: string;
  time: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  notes?: string;
};

type DuplicateCardData = {
  limitReached: boolean;
  maxActiveAppointments: number;
  existingCount: number;
  existingAppointments: DuplicateExistingAppointment[];
  proposedAppointment: DuplicateProposedAppointment;
};

type ConfirmedAppointmentResult = {
  id: string;
  serviceId: string;
  serviceName: string;
  date: string;
  time: string;
  timeZone: string;
  status: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
};

type RescheduledAppointmentResult = {
  id: string;
  serviceName: string;
  previousDate: string;
  previousTime: string;
  date: string;
  time: string;
  timeZone: string;
  customerName: string;
  status: string;
};

type EmailCaptureCardData = {
  appointmentId: string;
  serviceName: string;
  date: string;
  time: string;
  customerName: string;
};

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  parts: TextPart[];
  verificationCard?: VerificationCardData;
  duplicateCard?: DuplicateCardData;
  emailCaptureCard?: EmailCaptureCardData;
};

export type PublicServiceItem = {
  id: string;
  name: string;
  durationMinutes: number;
  priceEur: number;
  description: string | null;
};

export type PublicDaySchedule =
  | { closed: true }
  | { closed: false; open: string; close: string };

export type PublicWeekSchedule = Record<Weekday, PublicDaySchedule>;

type PublicChatProps = {
  businessId: string;
  businessName: string;
  timeZone: string;
  workingHours: PublicWeekSchedule;
  services: PublicServiceItem[];
};

const WEEKDAY_LABELS: ReadonlyArray<{ key: Weekday; label: string }> = [
  { key: "monday", label: "Lunes" },
  { key: "tuesday", label: "Martes" },
  { key: "wednesday", label: "Mi\u00e9rcoles" },
  { key: "thursday", label: "Jueves" },
  { key: "friday", label: "Viernes" },
  { key: "saturday", label: "S\u00e1bado" },
  { key: "sunday", label: "Domingo" },
];

function createChatSessionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const partA = Math.random().toString(36).slice(2, 12);
  const partB = Math.random().toString(36).slice(2, 12);
  return `sess_${Date.now().toString(36)}_${partA}${partB}`;
}

function formatPriceEur(value: number): string {
  return `${Number(value).toFixed(2).replace(".", ",")} \u20ac`;
}

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function getMessageText(message: ChatMessage): string {
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");
}

function extractVerificationCard(output: unknown): VerificationCardData | null {
  if (!output || typeof output !== "object") return null;
  const obj = output as Record<string, unknown>;
  if (
    obj.ok !== true ||
    obj.uiCard !== "phone_verification" ||
    obj.status !== "pending"
  ) {
    return null;
  }
  if (
    typeof obj.verificationId !== "string" ||
    typeof obj.phoneNormalized !== "string" ||
    typeof obj.displayNumber !== "string" ||
    typeof obj.dialNumber !== "string" ||
    typeof obj.telUri !== "string" ||
    typeof obj.expiresAt !== "string"
  ) {
    return null;
  }
  return {
    verificationId: obj.verificationId,
    phoneNormalized: obj.phoneNormalized,
    displayNumber: obj.displayNumber,
    dialNumber: obj.dialNumber,
    telUri: obj.telUri,
    expiresAt: obj.expiresAt,
    isTestNumber: Boolean(obj.isTestNumber),
  };
}

function extractDuplicateCard(output: unknown): DuplicateCardData | null {
  if (!output || typeof output !== "object") return null;
  const obj = output as Record<string, unknown>;
  if (
    obj.ok !== false ||
    obj.uiCard !== "duplicate_appointments" ||
    obj.code !== "duplicate_appointments_found"
  ) {
    return null;
  }
  if (
    typeof obj.limitReached !== "boolean" ||
    typeof obj.maxActiveAppointments !== "number" ||
    typeof obj.existingCount !== "number" ||
    !Array.isArray(obj.existingAppointments) ||
    !obj.proposedAppointment ||
    typeof obj.proposedAppointment !== "object"
  ) {
    return null;
  }

  const proposed = obj.proposedAppointment as Record<string, unknown>;
  if (
    typeof proposed.serviceId !== "string" ||
    typeof proposed.serviceName !== "string" ||
    typeof proposed.date !== "string" ||
    typeof proposed.time !== "string" ||
    typeof proposed.customerName !== "string" ||
    typeof proposed.customerPhone !== "string"
  ) {
    return null;
  }

  const existingAppointments: DuplicateExistingAppointment[] = [];
  for (const item of obj.existingAppointments) {
    if (!item || typeof item !== "object") return null;
    const row = item as Record<string, unknown>;
    if (
      typeof row.serviceName !== "string" ||
      typeof row.date !== "string" ||
      typeof row.time !== "string" ||
      typeof row.customerName !== "string"
    ) {
      return null;
    }
    existingAppointments.push({
      serviceName: row.serviceName,
      date: row.date,
      time: row.time,
      customerName: row.customerName,
    });
  }

  return {
    limitReached: obj.limitReached,
    maxActiveAppointments: obj.maxActiveAppointments,
    existingCount: obj.existingCount,
    existingAppointments,
    proposedAppointment: {
      serviceId: proposed.serviceId,
      serviceName: proposed.serviceName,
      date: proposed.date,
      time: proposed.time,
      customerName: proposed.customerName,
      customerPhone: proposed.customerPhone,
      ...(typeof proposed.customerEmail === "string"
        ? { customerEmail: proposed.customerEmail }
        : {}),
      ...(typeof proposed.notes === "string" ? { notes: proposed.notes } : {}),
    },
  };
}

function extractEmailCaptureCard(output: unknown): EmailCaptureCardData | null {
  if (!output || typeof output !== "object") return null;
  const obj = output as Record<string, unknown>;
  if (obj.ok !== true || obj.uiCard !== "email_capture") return null;
  const cap = obj.emailCapture;
  if (!cap || typeof cap !== "object") return null;
  const row = cap as Record<string, unknown>;
  if (
    typeof row.appointmentId !== "string" ||
    typeof row.serviceName !== "string" ||
    typeof row.date !== "string" ||
    typeof row.time !== "string" ||
    typeof row.customerName !== "string"
  ) {
    return null;
  }
  return {
    appointmentId: row.appointmentId,
    serviceName: row.serviceName,
    date: row.date,
    time: row.time,
    customerName: row.customerName,
  };
}

type EmailCaptureCardProps = {
  card: EmailCaptureCardData;
  businessId: string;
  sessionId: string;
};

function EmailCaptureCard({ card, businessId, sessionId }: EmailCaptureCardProps) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "submitting" | "saved" | "dismissed">("idle");
  const [savedEmail, setSavedEmail] = useState<string | null>(null);
  const [emailSent, setEmailSent] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmitEmail(e: FormEvent) {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || state === "submitting") return;

    setState("submitting");
    setErrorMsg(null);
    try {
      const res = await fetch("/api/appointments/attach-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId,
          sessionId,
          appointmentId: card.appointmentId,
          email: trimmed,
        }),
      });

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        email?: string;
        emailSent?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok || !data.email) {
        setState("idle");
        setErrorMsg(data?.error || "No se pudo guardar el email.");
        return;
      }

      setSavedEmail(data.email);
      setEmailSent(Boolean(data.emailSent));
      setState("saved");
    } catch {
      setState("idle");
      setErrorMsg("Error de red al guardar el email.");
    }
  }

  if (state === "saved" && savedEmail) {
    return (
      <div
        style={{
          marginTop: "8px",
          padding: "10px 12px",
          borderRadius: "10px",
          backgroundColor: "#f0fdf4",
          border: "1px solid #bbf7d0",
          color: "#166534",
          fontSize: "12px",
          lineHeight: 1.4,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: "8px",
        }}
      >
        <div>
          <strong>Email guardado ({savedEmail})</strong>
          <div style={{ marginTop: "2px", color: "#15803d" }}>
            {emailSent
              ? "Te hemos enviado la confirmaci\u00f3n y lo usaremos para recordatorios y documentos de tu visita."
              : "Guardado en tu ficha para recordatorios y documentos de tu visita."}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setEmail(savedEmail);
            setErrorMsg(null);
            setState("idle");
          }}
          style={{
            flexShrink: 0,
            fontSize: "11px",
            fontWeight: 600,
            padding: "4px 8px",
            borderRadius: "6px",
            border: "1px solid #86efac",
            backgroundColor: "#ffffff",
            color: "#166534",
            cursor: "pointer",
          }}
        >
          Cambiar
        </button>
      </div>
    );
  }

  if (state === "dismissed") {
    return (
      <div
        style={{
          marginTop: "8px",
          padding: "8px 10px",
          borderRadius: "10px",
          backgroundColor: "#f8fafc",
          border: "1px solid #e2e8f0",
          color: "#475569",
          fontSize: "12px",
          lineHeight: 1.4,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "8px",
        }}
      >
        <span>
          Sin problema. Si lo deseas, podr&aacute;s facilitar tu email en recepci&oacute;n al acudir a la cl&iacute;nica.
        </span>
        <button
          type="button"
          onClick={() => {
            setErrorMsg(null);
            setState("idle");
          }}
          style={{
            fontSize: "11px",
            fontWeight: 600,
            padding: "4px 9px",
            borderRadius: "6px",
            border: "1px solid #cbd5e1",
            backgroundColor: "#ffffff",
            color: "#1e293b",
            cursor: "pointer",
            whiteSpace: "nowrap",
          }}
        >
          A&ntilde;adir ahora
        </button>
      </div>
    );
  }

  return (
    <div
      style={{
        marginTop: "8px",
        padding: "12px",
        borderRadius: "12px",
        backgroundColor: "#ffffff",
        border: "1px solid #cbd5e1",
        color: "#0f172a",
        fontSize: "13px",
        lineHeight: 1.4,
        display: "flex",
        flexDirection: "column",
        gap: "8px",
      }}
    >
      <div style={{ fontWeight: 700, fontSize: "13px", color: "#0f172a" }}>
        &iquest;Quieres a&ntilde;adir tu email? (Opcional)
      </div>
      <p style={{ margin: 0, fontSize: "12px", color: "#334155" }}>
        Para recibir confirmaci&oacute;n, recordatorio y documentos de tu visita. Tambi&eacute;n puedes facilitarlo en recepci&oacute;n al acudir a la cl&iacute;nica.
      </p>

      <form
        onSubmit={(e) => void handleSubmitEmail(e)}
        style={{ display: "flex", flexDirection: "column", gap: "8px" }}
      >
        <input
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setErrorMsg(null);
          }}
          placeholder="tu-email@ejemplo.com"
          maxLength={254}
          disabled={state === "submitting"}
          style={{
            width: "100%",
            boxSizing: "border-box",
            fontSize: "13px",
            padding: "8px 10px",
            borderRadius: "8px",
            border: "1px solid #cbd5e1",
            outline: "none",
          }}
        />

        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
          <button
            type="submit"
            disabled={state === "submitting" || !email.trim()}
            style={{
              flex: "1 1 140px",
              padding: "8px 12px",
              borderRadius: "8px",
              border: "none",
              backgroundColor:
                state === "submitting" || !email.trim() ? "#93c5fd" : "#2563eb",
              color: "#ffffff",
              fontSize: "12px",
              fontWeight: 600,
              cursor:
                state === "submitting" || !email.trim() ? "not-allowed" : "pointer",
            }}
          >
            {state === "submitting" ? "Guardando..." : "Guardar email"}
          </button>

          <button
            type="button"
            disabled={state === "submitting"}
            onClick={() => setState("dismissed")}
            style={{
              flex: "1 1 140px",
              padding: "8px 12px",
              borderRadius: "8px",
              border: "1px solid #cbd5e1",
              backgroundColor: "#f8fafc",
              color: "#334155",
              fontSize: "12px",
              fontWeight: 600,
              cursor: state === "submitting" ? "not-allowed" : "pointer",
            }}
          >
            Lo dar&eacute; en la cl&iacute;nica
          </button>
        </div>
      </form>

      {errorMsg ? (
        <div style={{ fontSize: "11px", color: "#b91c1c" }}>{errorMsg}</div>
      ) : null}
    </div>
  );
}

type PhoneVerificationCardProps = {
  card: VerificationCardData;
  sessionId: string;
  onVerified: (verificationId: string, phoneNormalized: string) => void;
};

function PhoneVerificationCard({
  card,
  sessionId,
  onVerified,
}: PhoneVerificationCardProps) {
  const [status, setStatus] = useState<"pending" | "verified" | "expired">("pending");
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [canSimulate, setCanSimulate] = useState(false);
  const [checking, setChecking] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(() =>
    Math.max(0, Math.ceil((new Date(card.expiresAt).getTime() - Date.now()) / 1000)),
  );

  const onVerifiedRef = useRef(onVerified);
  onVerifiedRef.current = onVerified;

  const statusRef = useRef(status);
  statusRef.current = status;

  const checkStatus = useCallback(
    async (includeQr: boolean) => {
      if (!sessionId || statusRef.current !== "pending") return;
      setChecking(true);
      setStatusError(null);
      try {
        const params = new URLSearchParams({
          verificationId: card.verificationId,
          sessionId,
        });
        if (includeQr) params.set("includeQr", "1");

        const res = await fetch(`/api/verify/status?${params.toString()}`, {
          method: "GET",
          cache: "no-store",
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          status?: "pending" | "verified" | "expired";
          qrDataUrl?: string;
          canSimulate?: boolean;
          error?: string;
        } | null;

        if (!res.ok || !data?.ok || !data.status) {
          if (res.status === 404) {
            setStatus("expired");
          } else if (data?.error) {
            setStatusError(data.error);
          }
          return;
        }

        if (typeof data.qrDataUrl === "string") {
          setQrDataUrl(data.qrDataUrl);
        }
        setCanSimulate(Boolean(data.canSimulate));

        if (data.status === "verified") {
          setStatus("verified");
          onVerifiedRef.current(card.verificationId, card.phoneNormalized);
        } else if (data.status === "expired") {
          setStatus("expired");
        }
      } catch {
        setStatusError("No se pudo comprobar el estado. Reintenta en unos segundos.");
      } finally {
        setChecking(false);
      }
    },
    [card.verificationId, card.phoneNormalized, sessionId],
  );

  useEffect(() => {
    void checkStatus(true);
  }, [checkStatus]);

  useEffect(() => {
    if (status !== "pending") return;

    const pollTimer = window.setInterval(() => {
      void checkStatus(false);
    }, 2500);

    const countdownTimer = window.setInterval(() => {
      const next = Math.max(
        0,
        Math.ceil((new Date(card.expiresAt).getTime() - Date.now()) / 1000),
      );
      setRemainingSeconds(next);
      if (next <= 0) {
        void checkStatus(false);
      }
    }, 1000);

    const handleResume = () => {
      if (document.visibilityState === "visible") {
        void checkStatus(false);
      }
    };

    const handleFocus = () => {
      void checkStatus(false);
    };

    document.addEventListener("visibilitychange", handleResume);
    window.addEventListener("focus", handleFocus);

    return () => {
      window.clearInterval(pollTimer);
      window.clearInterval(countdownTimer);
      document.removeEventListener("visibilitychange", handleResume);
      window.removeEventListener("focus", handleFocus);
    };
  }, [status, card.expiresAt, checkStatus]);

  async function handleSimulateCall() {
    if (simulating || status !== "pending") return;
    setSimulating(true);
    setStatusError(null);
    try {
      const res = await fetch("/api/verify/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          verificationId: card.verificationId,
          sessionId,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        status?: string;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        setStatusError(data?.error || "No se pudo simular la llamada.");
        return;
      }

      setStatus("verified");
      onVerifiedRef.current(card.verificationId, card.phoneNormalized);
    } catch {
      setStatusError("Error de red al simular la llamada.");
    } finally {
      setSimulating(false);
    }
  }

  if (status === "verified") {
    return (
      <div
        style={{
          marginTop: "8px",
          padding: "10px 12px",
          borderRadius: "10px",
          backgroundColor: "#f0fdf4",
          border: "1px solid #bbf7d0",
          color: "#166534",
          fontSize: "13px",
          lineHeight: 1.4,
        }}
      >
        <strong>Tel&eacute;fono verificado ({card.phoneNormalized})</strong>
        <div style={{ fontSize: "12px", marginTop: "2px", color: "#15803d" }}>
          Verificaci&oacute;n completada. Continuando con tu solicitud...
        </div>
      </div>
    );
  }

  if (status === "expired") {
    return (
      <div
        style={{
          marginTop: "8px",
          padding: "10px 12px",
          borderRadius: "10px",
          backgroundColor: "#fffbeb",
          border: "1px solid #fde68a",
          color: "#92400e",
          fontSize: "12px",
          lineHeight: 1.4,
        }}
      >
        <strong>Verificaci&oacute;n caducada</strong>
        <div style={{ marginTop: "2px" }}>
          Han pasado 5 minutos sin recibir la llamada. Escribe en el chat para solicitar una nueva verificaci&oacute;n.
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        marginTop: "8px",
        padding: "12px",
        borderRadius: "12px",
        backgroundColor: "#ffffff",
        border: "1px solid #cbd5e1",
        color: "#0f172a",
        fontSize: "13px",
        lineHeight: 1.45,
        display: "flex",
        flexDirection: "column",
        gap: "10px",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
          flexWrap: "wrap",
        }}
      >
        <span style={{ fontWeight: 700, fontSize: "13px", color: "#0f172a" }}>
          Verificaci&oacute;n telef&oacute;nica gratuita
        </span>
        <span
          style={{
            fontSize: "11px",
            fontWeight: 600,
            padding: "2px 8px",
            borderRadius: "999px",
            backgroundColor: "#eff6ff",
            color: "#1d4ed8",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          Expira en {formatCountdown(remainingSeconds)}
        </span>
      </div>

      <p style={{ margin: 0, fontSize: "12px", color: "#334155" }}>
        Haz una llamada perdida desde <strong>{card.phoneNormalized}</strong> al n&uacute;mero{" "}
        <strong>{card.displayNumber}</strong>. Se colgar&aacute; autom&aacute;ticamente sin coste.
      </p>

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "12px",
          alignItems: "center",
        }}
      >
        {qrDataUrl ? (
          <div
            style={{
              padding: "6px",
              borderRadius: "10px",
              border: "1px solid #e2e8f0",
              backgroundColor: "#ffffff",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "4px",
            }}
          >
            <img
              src={qrDataUrl}
              alt={`QR para llamar al ${card.displayNumber}`}
              width={136}
              height={136}
              style={{ display: "block", borderRadius: "4px" }}
            />
            <span style={{ fontSize: "10px", color: "#64748b", textAlign: "center" }}>
              Escanea desde tu m&oacute;vil
            </span>
          </div>
        ) : null}

        <div
          style={{
            flex: "1 1 180px",
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
        >
          <a
            href={card.telUri}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "9px 14px",
              borderRadius: "8px",
              backgroundColor: "#2563eb",
              color: "#ffffff",
              fontWeight: 600,
              fontSize: "13px",
              textDecoration: "none",
              textAlign: "center",
            }}
          >
            Llamar ahora &middot; {card.displayNumber}
          </a>

          <button
            type="button"
            disabled={checking}
            onClick={() => void checkStatus(false)}
            style={{
              padding: "7px 12px",
              borderRadius: "8px",
              border: "1px solid #cbd5e1",
              backgroundColor: "#f8fafc",
              color: "#334155",
              fontSize: "12px",
              fontWeight: 600,
              cursor: checking ? "wait" : "pointer",
            }}
          >
            {checking ? "Comprobando..." : "Ya he llamado \u00b7 Comprobar"}
          </button>

          {canSimulate ? (
            <button
              type="button"
              disabled={simulating}
              onClick={() => void handleSimulateCall()}
              style={{
                padding: "7px 12px",
                borderRadius: "8px",
                border: "1px dashed #7c3aed",
                backgroundColor: "#f5f3ff",
                color: "#5b21b6",
                fontSize: "12px",
                fontWeight: 600,
                cursor: simulating ? "wait" : "pointer",
              }}
            >
              {simulating ? "Simulando..." : "Simular llamada (admin)"}
            </button>
          ) : null}
        </div>
      </div>

      <div style={{ fontSize: "11px", color: "#64748b" }}>
        Aseg&uacute;rate de no tener el n&uacute;mero oculto (CLIR).
        {card.isTestNumber ? " Modo prueba activo." : ""}
      </div>

      {statusError ? (
        <div style={{ fontSize: "11px", color: "#b91c1c" }}>{statusError}</div>
      ) : null}
    </div>
  );
}

type DuplicateAppointmentCardProps = {
  card: DuplicateCardData;
  businessId: string;
  sessionId: string;
  isChatLoading: boolean;
  onConfirmed: (appointment: ConfirmedAppointmentResult) => void;
  onRescheduled: (appointment: RescheduledAppointmentResult) => void;
};

function DuplicateAppointmentCard({
  card,
  businessId,
  sessionId,
  isChatLoading,
  onConfirmed,
  onRescheduled,
}: DuplicateAppointmentCardProps) {
  const [actionState, setActionState] = useState<
    "idle" | "submitting" | "rescheduling" | "confirmed" | "rescheduled" | "limit_reached"
  >(card.limitReached ? "limit_reached" : "idle");
  const [confirmedAppt, setConfirmedAppt] = useState<ConfirmedAppointmentResult | null>(null);
  const [rescheduledAppt, setRescheduledAppt] = useState<RescheduledAppointmentResult | null>(null);
  const [rescheduleTargetKey, setRescheduleTargetKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const submittingRef = useRef(false);

  const proposed = card.proposedAppointment;

  async function handleConfirmBoth() {
    if (submittingRef.current || actionState !== "idle" || isChatLoading) return;
    submittingRef.current = true;
    setActionState("submitting");
    setErrorMsg(null);
    try {
      const res = await fetch("/api/appointments/confirm-duplicate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId,
          sessionId,
          serviceId: proposed.serviceId,
          date: proposed.date,
          time: proposed.time,
          customerName: proposed.customerName,
          customerPhone: proposed.customerPhone,
          ...(proposed.customerEmail ? { customerEmail: proposed.customerEmail } : {}),
          ...(proposed.notes ? { notes: proposed.notes } : {}),
          allowDuplicate: true,
        }),
      });

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        code?: string;
        error?: string;
        appointment?: ConfirmedAppointmentResult;
      } | null;

      if (!res.ok || !data?.ok || !data.appointment) {
        if (data?.code === "phone_limit") {
          setActionState("limit_reached");
        } else {
          setActionState("idle");
        }
        setErrorMsg(data?.error || "No se pudo confirmar la cita adicional.");
        return;
      }

      setConfirmedAppt(data.appointment);
      setActionState("confirmed");
      onConfirmed(data.appointment);
    } catch {
      setActionState("idle");
      setErrorMsg("Error de red al confirmar la cita adicional.");
    } finally {
      submittingRef.current = false;
    }
  }

  async function handleRescheduleClick(existing: DuplicateExistingAppointment, targetKey: string) {
    if (
      submittingRef.current ||
      actionState === "submitting" ||
      actionState === "rescheduling" ||
      actionState === "confirmed" ||
      actionState === "rescheduled" ||
      isChatLoading
    ) {
      return;
    }
    submittingRef.current = true;
    setActionState("rescheduling");
    setRescheduleTargetKey(targetKey);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/appointments/reschedule-duplicate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessId,
          sessionId,
          customerPhone: proposed.customerPhone,
          currentDate: existing.date,
          currentTime: existing.time,
          newDate: proposed.date,
          newTime: proposed.time,
          newServiceId: proposed.serviceId,
        }),
      });

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        rescheduledAppointment?: RescheduledAppointmentResult;
      } | null;

      if (!res.ok || !data?.ok || !data.rescheduledAppointment) {
        setActionState(card.limitReached ? "limit_reached" : "idle");
        setRescheduleTargetKey(null);
        setErrorMsg(data?.error || "No se pudo reprogramar la cita.");
        return;
      }

      setRescheduledAppt(data.rescheduledAppointment);
      setActionState("rescheduled");
      onRescheduled(data.rescheduledAppointment);
    } catch {
      setActionState(card.limitReached ? "limit_reached" : "idle");
      setRescheduleTargetKey(null);
      setErrorMsg("Error de red al reprogramar la cita.");
    } finally {
      submittingRef.current = false;
    }
  }

  if (actionState === "confirmed" && confirmedAppt) {
    return (
      <div
        style={{
          marginTop: "8px",
          padding: "10px 12px",
          borderRadius: "10px",
          backgroundColor: "#f0fdf4",
          border: "1px solid #bbf7d0",
          color: "#166534",
          fontSize: "13px",
          lineHeight: 1.4,
        }}
      >
        <strong>Cita adicional confirmada</strong>
        <div style={{ fontSize: "12px", marginTop: "3px", color: "#15803d" }}>
          {confirmedAppt.serviceName} &middot; {confirmedAppt.date} a las {confirmedAppt.time} ({confirmedAppt.customerName})
        </div>
      </div>
    );
  }

  if (actionState === "rescheduled" && rescheduledAppt) {
    return (
      <div
        style={{
          marginTop: "8px",
          padding: "10px 12px",
          borderRadius: "10px",
          backgroundColor: "#f0fdf4",
          border: "1px solid #bbf7d0",
          color: "#166534",
          fontSize: "13px",
          lineHeight: 1.4,
        }}
      >
        <strong>Cita reprogramada</strong>
        <div style={{ fontSize: "12px", marginTop: "3px", color: "#15803d" }}>
          {rescheduledAppt.serviceName} &middot; {rescheduledAppt.previousDate} ({rescheduledAppt.previousTime}) &rarr; {rescheduledAppt.date} a las {rescheduledAppt.time}
        </div>
      </div>
    );
  }

  const isLimit = actionState === "limit_reached" || card.limitReached;
  const isBusy =
    actionState === "submitting" || actionState === "rescheduling" || isChatLoading;
  const confirmButtonLabel =
    card.existingCount >= 2
      ? "A\u00f1adir esta cita y confirmar"
      : "Mantener ambas y confirmar";

  return (
    <div
      style={{
        marginTop: "8px",
        padding: "12px",
        borderRadius: "12px",
        backgroundColor: "#ffffff",
        border: `1px solid ${isLimit ? "#fde68a" : "#cbd5e1"}`,
        color: "#0f172a",
        fontSize: "13px",
        lineHeight: 1.4,
        display: "flex",
        flexDirection: "column",
        gap: "10px",
      }}
    >
      <div
        style={{
          fontWeight: 700,
          fontSize: "13px",
          color: isLimit ? "#92400e" : "#0f172a",
        }}
      >
        {isLimit
          ? `L\u00edmite alcanzado (${card.existingCount}/${card.maxActiveAppointments} citas activas)`
          : `Ya tienes ${card.existingCount === 1 ? "una cita confirmada" : `${card.existingCount} citas confirmadas`}`}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "6px", fontSize: "12px" }}>
        {card.existingAppointments.map((appt, idx) => (
          <div
            key={`${appt.date}-${appt.time}-${idx}`}
            style={{
              padding: "6px 8px",
              borderRadius: "8px",
              backgroundColor: "#f8fafc",
              border: "1px solid #e2e8f0",
              color: "#334155",
            }}
          >
            <strong>Existente:</strong> {appt.serviceName} &middot; {appt.date} a las {appt.time}{appt.customerName ? ` (${appt.customerName})` : ""}
          </div>
        ))}

        <div
          style={{
            padding: "6px 8px",
            borderRadius: "8px",
            backgroundColor: "#eff6ff",
            border: "1px solid #bfdbfe",
            color: "#1e3a8a",
          }}
        >
          <strong>Nueva propuesta:</strong> {proposed.serviceName} &middot; {proposed.date} a las {proposed.time}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
        {!isLimit ? (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleConfirmBoth()}
            style={{
              padding: "9px 12px",
              borderRadius: "8px",
              border: "none",
              backgroundColor: isBusy ? "#93c5fd" : "#2563eb",
              color: "#ffffff",
              fontSize: "13px",
              fontWeight: 600,
              cursor: isBusy ? "wait" : "pointer",
            }}
          >
            {actionState === "submitting" ? "Confirmando..." : confirmButtonLabel}
          </button>
        ) : null}

        {card.existingAppointments.map((appt, idx) => {
          const targetKey = `${appt.date}-${appt.time}-${idx}`;
          const isThisRescheduling =
            actionState === "rescheduling" && rescheduleTargetKey === targetKey;
          return (
            <button
              key={`resch-${targetKey}`}
              type="button"
              disabled={isBusy}
              onClick={() => void handleRescheduleClick(appt, targetKey)}
              style={{
                padding: "8px 12px",
                borderRadius: "8px",
                border: "1px solid #cbd5e1",
                backgroundColor: "#f8fafc",
                color: "#334155",
                fontSize: "12px",
                fontWeight: 600,
                cursor: isBusy ? "wait" : "pointer",
              }}
            >
              {isThisRescheduling
                ? "Reprogramando..."
                : `Reprogramar la del ${appt.date} (${appt.time})`}
            </button>
          );
        })}
      </div>

      {errorMsg ? (
        <div style={{ fontSize: "11px", color: "#b91c1c" }}>{errorMsg}</div>
      ) : null}
    </div>
  );
}

export default function PublicChat({
  businessId,
  businessName,
  timeZone,
  workingHours,
  services,
}: PublicChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sessionId, setSessionId] = useState<string>("");
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const messagesRef = useRef<ChatMessage[]>(messages);
  messagesRef.current = messages;
  const isLoadingRef = useRef<boolean>(isLoading);
  isLoadingRef.current = isLoading;
  const sessionIdRef = useRef<string>(sessionId);
  sessionIdRef.current = sessionId;

  const autoContinuedIdsRef = useRef<Set<string>>(new Set());
  const pendingAutoContinueRef = useRef<{
    text: string;
    sessionId: string;
  } | null>(null);

  useEffect(() => {
    const initial = createChatSessionId();
    sessionIdRef.current = initial;
    setSessionId(initial);
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  const sendMessage = useCallback(
    async (textToSend: string) => {
      const trimmedText = textToSend.trim();
      if (!trimmedText || isLoadingRef.current) return;

      let activeSessionId = sessionIdRef.current;
      if (!activeSessionId) {
        activeSessionId = createChatSessionId();
        sessionIdRef.current = activeSessionId;
        setSessionId(activeSessionId);
      }

      setErrorMsg(null);
      const userMessage: ChatMessage = {
        id: `user-${Date.now()}`,
        role: "user",
        parts: [{ type: "text", text: trimmedText }],
      };

      const nextMessages = [...messagesRef.current, userMessage];
      const assistantId = `assistant-${Date.now() + 1}`;
      const payloadMessages = nextMessages.map(({ id, role, parts }) => ({
        id,
        role,
        parts,
      }));

      setMessages([
        ...nextMessages,
        { id: assistantId, role: "assistant", parts: [{ type: "text", text: "" }] },
      ]);
      setInput("");
      isLoadingRef.current = true;
      setIsLoading(true);

      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            businessId,
            sessionId: activeSessionId,
            messages: payloadMessages,
          }),
        });

        if (!response.ok) {
          const errData = (await response.json().catch(() => null)) as {
            error?: string;
          } | null;
          throw new Error(
            errData?.error || `Error del servidor (${response.status})`,
          );
        }

        if (!response.body) {
          throw new Error("El servidor no devolvi\u00f3 flujo de respuesta.");
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let accumulatedText = "";
        let needsParagraphBreak = false;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split("\n\n");
          buffer = events.pop() ?? "";

          for (const event of events) {
            for (const line of event.split("\n")) {
              if (!line.startsWith("data: ")) continue;
              const raw = line.slice(6).trim();
              if (!raw || raw === "[DONE]") continue;

              try {
                const parsed = JSON.parse(raw) as {
                  type?: string;
                  delta?: string;
                  errorText?: string;
                  output?: unknown;
                };

                if (
                  parsed.type === "text-delta" &&
                  typeof parsed.delta === "string"
                ) {
                  if (needsParagraphBreak) {
                    if (accumulatedText.length > 0 && parsed.delta.length > 0) {
                      const trimmedStart = parsed.delta.replace(/^\s+/, "");
                      if (trimmedStart.length === 0) {
                        continue;
                      }
                      if (!accumulatedText.endsWith("\n\n")) {
                        accumulatedText = accumulatedText.replace(/[ \t]+$/, "");
                        accumulatedText += accumulatedText.endsWith("\n") ? "\n" : "\n\n";
                      }
                      accumulatedText += trimmedStart;
                      needsParagraphBreak = false;
                    } else {
                      accumulatedText += parsed.delta;
                      if (parsed.delta.trim().length > 0) {
                        needsParagraphBreak = false;
                      }
                    }
                  } else {
                    accumulatedText += parsed.delta;
                  }

                  setMessages((prev) =>
                    prev.map((msg) =>
                      msg.id === assistantId
                        ? {
                            ...msg,
                            parts: [{ type: "text", text: accumulatedText }],
                          }
                        : msg,
                    ),
                  );
                } else if (parsed.type === "tool-output-available") {
                  needsParagraphBreak = true;
                  const verificationCard = extractVerificationCard(parsed.output);
                  const duplicateCard = extractDuplicateCard(parsed.output);
                  const emailCaptureCard = extractEmailCaptureCard(parsed.output);
                  if (verificationCard || duplicateCard || emailCaptureCard) {
                    setMessages((prev) =>
                      prev.map((msg) =>
                        msg.id === assistantId
                          ? {
                              ...msg,
                              ...(verificationCard ? { verificationCard } : {}),
                              ...(duplicateCard ? { duplicateCard } : {}),
                              ...(emailCaptureCard ? { emailCaptureCard } : {}),
                            }
                          : msg,
                      ),
                    );
                  }
                } else if (parsed.type === "error" && parsed.errorText) {
                  throw new Error(parsed.errorText);
                }
              } catch (parseErr) {
                if (parseErr instanceof Error && parseErr.message !== raw) {
                  throw parseErr;
                }
              }
            }
          }
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Error inesperado al conectar.";
        setErrorMsg(message);
        setMessages((prev) =>
          prev.filter(
            (msg) =>
              msg.id !== assistantId ||
              getMessageText(msg) !== "" ||
              Boolean(msg.verificationCard) ||
              Boolean(msg.duplicateCard) ||
              Boolean(msg.emailCaptureCard),
          ),
        );
      } finally {
        isLoadingRef.current = false;
        setIsLoading(false);
      }
    },
    [businessId],
  );

  useEffect(() => {
    if (isLoading) return;
    const pending = pendingAutoContinueRef.current;
    if (!pending) return;
    pendingAutoContinueRef.current = null;
    if (pending.sessionId === sessionIdRef.current) {
      void sendMessage(pending.text);
    }
  }, [isLoading, sendMessage]);

  const handlePhoneVerified = useCallback(
    (verificationId: string, phoneNormalized: string) => {
      if (autoContinuedIdsRef.current.has(verificationId)) return;
      autoContinuedIdsRef.current.add(verificationId);

      const followUpText = `Ya he verificado mi tel\u00e9fono (${phoneNormalized}). Por favor, contin\u00faa con mi solicitud.`;
      if (isLoadingRef.current) {
        pendingAutoContinueRef.current = {
          text: followUpText,
          sessionId: sessionIdRef.current,
        };
      } else {
        void sendMessage(followUpText);
      }
    },
    [sendMessage],
  );

  const handleDuplicateConfirmed = useCallback(
    (appt: ConfirmedAppointmentResult) => {
      const confirmationText = [
        "Tu cita adicional ha sido reservada con \u00e9xito:",
        `- **Servicio:** ${appt.serviceName}`,
        `- **Fecha:** ${appt.date}`,
        `- **Hora:** ${appt.time}`,
        `- **Nombre:** ${appt.customerName}`,
        `- **Tel\u00e9fono:** ${appt.customerPhone}`,
      ].join("\n");

      setMessages((prev) => [
        ...prev,
        {
          id: `assistant-dup-${Date.now()}`,
          role: "assistant",
          parts: [{ type: "text", text: confirmationText }],
          ...(!appt.customerEmail
            ? {
                emailCaptureCard: {
                  appointmentId: appt.id,
                  serviceName: appt.serviceName,
                  date: appt.date,
                  time: appt.time,
                  customerName: appt.customerName,
                },
              }
            : {}),
        },
      ]);
    },
    [],
  );

  const handleDuplicateRescheduled = useCallback(
    (appt: RescheduledAppointmentResult) => {
      const confirmationText = [
        "Tu cita ha sido reprogramada con \u00e9xito:",
        `- **Servicio:** ${appt.serviceName}`,
        `- **Anterior:** ${appt.previousDate} a las ${appt.previousTime}`,
        `- **Nueva fecha:** ${appt.date}`,
        `- **Nueva hora:** ${appt.time}`,
        `- **Nombre:** ${appt.customerName}`,
      ].join("\n");

      setMessages((prev) => [
        ...prev,
        {
          id: `assistant-resch-${Date.now()}`,
          role: "assistant",
          parts: [{ type: "text", text: confirmationText }],
        },
      ]);
    },
    [],
  );

  function handleResetChat() {
    const nextSessionId = createChatSessionId();
    sessionIdRef.current = nextSessionId;
    setSessionId(nextSessionId);
    pendingAutoContinueRef.current = null;
    autoContinuedIdsRef.current.clear();
    setMessages([]);
    setErrorMsg(null);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendMessage(input);
  }

  function handleSelectService(serviceName: string) {
    setInput(`Quiero reservar una cita de ${serviceName}`);
    inputRef.current?.focus();
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        padding: "20px",
        boxSizing: "border-box",
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      <style>{`
        .public-layout {
          width: 100%;
          max-width: 1120px;
          display: grid;
          grid-template-columns: minmax(0, 1.35fr) minmax(280px, 0.85fr);
          gap: 18px;
          align-items: start;
        }
        .public-chat-card {
          height: 86vh;
          min-height: 520px;
        }
        .public-info-column {
          max-height: 86vh;
          overflow-y: auto;
        }
        @media (max-width: 900px) {
          .public-layout {
            grid-template-columns: 1fr;
          }
          .public-chat-card {
            height: 82vh;
            min-height: 460px;
          }
          .public-info-column {
            max-height: none;
            overflow-y: visible;
          }
        }
      `}</style>

      <div className="public-layout">
        <div
          className="public-chat-card"
          style={{
            backgroundColor: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: "14px",
            boxShadow: "0 1px 3px rgba(15, 23, 42, 0.06)",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          <header
            style={{
              padding: "16px 18px",
              borderBottom: "1px solid #e2e8f0",
              backgroundColor: "#ffffff",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "12px",
            }}
          >
            <div>
              <h1 style={{ margin: 0, fontSize: "18px", fontWeight: 700 }}>
                {businessName}
              </h1>
              <p style={{ margin: "2px 0 0", fontSize: "12px", color: "#64748b" }}>
                Asistente de reservas IA &middot; Respuesta inmediata
              </p>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                flexWrap: "wrap",
              }}
            >
              <Link
                href="/sobre-nosotros"
                style={{
                  fontSize: "12px",
                  fontWeight: 600,
                  padding: "6px 10px",
                  borderRadius: "8px",
                  border: "1px solid #bfdbfe",
                  backgroundColor: "#eff6ff",
                  color: "#1d4ed8",
                  textDecoration: "none",
                  whiteSpace: "nowrap",
                }}
              >
                Sobre nosotros
              </Link>
              <button
                type="button"
                onClick={handleResetChat}
                style={{
                  fontSize: "12px",
                  padding: "6px 10px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  backgroundColor: "#ffffff",
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                }}
              >
                Limpiar chat
              </button>
            </div>
          </header>

          <section
            style={{
              flex: 1,
              overflowY: "auto",
              padding: "16px",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
            }}
          >
            {messages.length === 0 && (
              <div style={{ fontSize: "14px", color: "#475569" }}>
                <p style={{ marginTop: 0 }}>
                  &iquest;En qu&eacute; podemos ayudarte hoy? Escribe tu consulta o elige una
                  opci&oacute;n:
                </p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                  {[
                    "\u00bfQu\u00e9 servicios ofrec\u00e9is y cu\u00e1les son los precios?",
                    "\u00bfD\u00f3nde est\u00e1is ubicados y con qu\u00e9 mutuas trabaj\u00e1is?",
                    "Quiero reservar una cita",
                    "Quiero cambiar o cancelar mi cita",
                  ].map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => void sendMessage(sample)}
                      style={{
                        fontSize: "12px",
                        backgroundColor: "#f8fafc",
                        color: "#334155",
                        padding: "7px 12px",
                        borderRadius: "999px",
                        border: "1px solid #cbd5e1",
                        cursor: "pointer",
                        textAlign: "left",
                      }}
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg, msgIndex) => {
              const content = getMessageText(msg);
              const isUser = msg.role === "user";
              const isLast = msgIndex === messages.length - 1;
              return (
                <div
                  key={msg.id}
                  style={{
                    display: "flex",
                    justifyContent: isUser ? "flex-end" : "flex-start",
                  }}
                >
                  <div
                    style={{
                      maxWidth: isUser ? "82%" : "88%",
                      borderRadius: "14px",
                      padding: "10px 14px",
                      fontSize: "14px",
                      lineHeight: 1.45,
                      whiteSpace: "pre-wrap",
                      backgroundColor: isUser ? "#2563eb" : "#f1f5f9",
                      color: isUser ? "#ffffff" : "#0f172a",
                      border: isUser ? "none" : "1px solid #e2e8f0",
                    }}
                  >
                    {content ? (
                      isUser ? (
                        content
                      ) : (
                        content.split(/(\*\*[^*\n]+\*\*)/g).map((part, idx) =>
                          part.startsWith("**") &&
                          part.endsWith("**") &&
                          part.length > 4 ? (
                            <strong key={idx}>{part.slice(2, -2)}</strong>
                          ) : (
                            part
                          ),
                        )
                      )
                    ) : !msg.verificationCard &&
                      !msg.duplicateCard &&
                      !msg.emailCaptureCard &&
                      isLoading &&
                      isLast ? (
                      "Consultando agenda..."
                    ) : null}

                    {!isUser && msg.verificationCard && sessionId ? (
                      <PhoneVerificationCard
                        card={msg.verificationCard}
                        sessionId={sessionId}
                        onVerified={handlePhoneVerified}
                      />
                    ) : null}

                    {!isUser && msg.duplicateCard && sessionId ? (
                      <DuplicateAppointmentCard
                        card={msg.duplicateCard}
                        businessId={businessId}
                        sessionId={sessionId}
                        isChatLoading={isLoading}
                        onConfirmed={handleDuplicateConfirmed}
                        onRescheduled={handleDuplicateRescheduled}
                      />
                    ) : null}

                    {!isUser && msg.emailCaptureCard && sessionId ? (
                      <EmailCaptureCard
                        card={msg.emailCaptureCard}
                        businessId={businessId}
                        sessionId={sessionId}
                      />
                    ) : null}
                  </div>
                </div>
              );
            })}

            {errorMsg && (
              <div
                style={{
                  padding: "10px 12px",
                  borderRadius: "8px",
                  backgroundColor: "#fef2f2",
                  border: "1px solid #fecaca",
                  color: "#b91c1c",
                  fontSize: "12px",
                }}
              >
                {errorMsg}
              </div>
            )}

            <div ref={bottomRef} />
          </section>

          <form
            onSubmit={handleSubmit}
            style={{
              padding: "12px 16px",
              borderTop: "1px solid #e2e8f0",
              display: "flex",
              gap: "8px",
              backgroundColor: "#ffffff",
            }}
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={"Escribe tu mensaje aqu\u00ed..."}
              maxLength={2000}
              disabled={isLoading}
              style={{
                flex: 1,
                fontSize: "14px",
                padding: "9px 12px",
                border: "1px solid #cbd5e1",
                borderRadius: "8px",
                outline: "none",
              }}
            />
            <button
              type="submit"
              disabled={isLoading || !input.trim()}
              style={{
                padding: "9px 16px",
                fontSize: "14px",
                fontWeight: 600,
                borderRadius: "8px",
                border: "none",
                backgroundColor:
                  isLoading || !input.trim() ? "#93c5fd" : "#2563eb",
                color: "#ffffff",
                cursor: isLoading || !input.trim() ? "not-allowed" : "pointer",
              }}
            >
              Enviar
            </button>
          </form>

          <div
            style={{
              padding: "8px 14px",
              borderTop: "1px solid #f1f5f9",
              backgroundColor: "#f8fafc",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "center",
              gap: "4px",
              fontSize: "11px",
              color: "#64748b",
              textAlign: "center",
            }}
          >
            <span>Nombre y tel&eacute;fono solo para gestionar tu cita.</span>
            <Link
              href="/privacidad"
              style={{
                color: "#334155",
                fontWeight: 600,
                textDecoration: "underline",
              }}
            >
              Privacidad (RGPD)
            </Link>
          </div>
        </div>

        <aside
          className="public-info-column"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "14px",
          }}
        >
          <section
            style={{
              backgroundColor: "#ffffff",
              border: "1px solid #e2e8f0",
              borderRadius: "14px",
              padding: "16px",
              boxShadow: "0 1px 3px rgba(15, 23, 42, 0.06)",
            }}
          >
            <h2
              style={{
                margin: "0 0 4px",
                fontSize: "15px",
                fontWeight: 700,
                color: "#0f172a",
              }}
            >
              Servicios disponibles
            </h2>
            <p style={{ margin: "0 0 12px", fontSize: "12px", color: "#64748b" }}>
              Pulsa un servicio para preparar la reserva en el chat.
            </p>

            {services.length === 0 ? (
              <p style={{ margin: 0, fontSize: "13px", color: "#64748b" }}>
                No hay servicios publicados actualmente.
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {services.map((svc) => (
                  <button
                    key={svc.id}
                    type="button"
                    onClick={() => handleSelectService(svc.name)}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: "10px 12px",
                      borderRadius: "10px",
                      border: "1px solid #e2e8f0",
                      backgroundColor: "#f8fafc",
                      cursor: "pointer",
                      display: "flex",
                      flexDirection: "column",
                      gap: "3px",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "baseline",
                        gap: "8px",
                      }}
                    >
                      <span
                        style={{
                          fontSize: "13px",
                          fontWeight: 600,
                          color: "#0f172a",
                        }}
                      >
                        {svc.name}
                      </span>
                      <span
                        style={{
                          fontSize: "13px",
                          fontWeight: 700,
                          color: "#2563eb",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {formatPriceEur(svc.priceEur)}
                      </span>
                    </div>
                    <span style={{ fontSize: "11px", color: "#64748b" }}>
                      {svc.durationMinutes} min
                    </span>
                    {svc.description ? (
                      <span
                        style={{
                          fontSize: "12px",
                          color: "#475569",
                          lineHeight: 1.35,
                        }}
                      >
                        {svc.description}
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section
            style={{
              backgroundColor: "#ffffff",
              border: "1px solid #e2e8f0",
              borderRadius: "14px",
              padding: "16px",
              boxShadow: "0 1px 3px rgba(15, 23, 42, 0.06)",
            }}
          >
            <h2
              style={{
                margin: "0 0 4px",
                fontSize: "15px",
                fontWeight: 700,
                color: "#0f172a",
              }}
            >
              Horario habitual
            </h2>
            <p style={{ margin: "0 0 10px", fontSize: "11px", color: "#64748b" }}>
              Zona horaria: {timeZone}
            </p>

            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              {WEEKDAY_LABELS.map(({ key, label }) => {
                const day = workingHours[key];
                return (
                  <div
                    key={key}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontSize: "13px",
                      paddingBottom: "5px",
                      borderBottom: "1px solid #f1f5f9",
                    }}
                  >
                    <span style={{ color: "#334155", fontWeight: 500 }}>
                      {label}
                    </span>
                    <span
                      style={{
                        color: day.closed ? "#94a3b8" : "#0f172a",
                        fontVariantNumeric: "tabular-nums",
                        fontWeight: day.closed ? 400 : 600,
                      }}
                    >
                      {day.closed ? "Cerrado" : `${day.open} \u2013 ${day.close}`}
                    </span>
                  </div>
                );
              })}
            </div>

            <p
              style={{
                margin: "12px 0 0",
                fontSize: "11px",
                color: "#64748b",
                lineHeight: 1.4,
              }}
            >
              Festivos y pausas puntuales se aplican autom&aacute;ticamente en los
              huecos ofrecidos por el chat. El email al reservar es opcional.
            </p>
          </section>
        </aside>
      </div>
    </main>
  );
}