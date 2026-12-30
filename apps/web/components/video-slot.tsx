"use client";

import { useEffect, useState } from "react";

type VideoSlotProps = {
  src: string;
  badge: string;
  title: string;
  description: string;
  durationLabel: string;
  highlights?: string[];
};

export function VideoSlot({
  src,
  badge,
  title,
  description,
  durationLabel,
  highlights,
}: VideoSlotProps) {
  const [unavailable, setUnavailable] = useState(false);

  return (
    <div
      style={{
        borderRadius: "16px",
        overflow: "hidden",
        border: "1px solid #cbd5e1",
        backgroundColor: "#0f172a",
        boxShadow: "0 10px 28px rgba(15, 23, 42, 0.12)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
          flexWrap: "wrap",
          padding: "10px 14px",
          backgroundColor: "#0b1220",
          borderBottom: "1px solid rgba(148, 163, 184, 0.2)",
          color: "#e2e8f0",
          fontSize: "12px",
        }}
      >
        <span style={{ fontWeight: 600 }}>{badge}</span>
        <span
          style={{
            fontSize: "11px",
            padding: "2px 8px",
            borderRadius: "999px",
            backgroundColor: "rgba(37, 99, 235, 0.25)",
            color: "#bfdbfe",
            fontWeight: 600,
          }}
        >
          {durationLabel}
        </span>
      </div>

      {!unavailable ? (
        <video
          src={src}
          controls
          playsInline
          preload="metadata"
          onError={() => setUnavailable(true)}
          style={{
            width: "100%",
            display: "block",
            aspectRatio: "16 / 9",
            backgroundColor: "#020617",
          }}
        />
      ) : (
        <div
          style={{
            minHeight: "250px",
            padding: "28px 24px",
            background:
              "linear-gradient(135deg, #0f172a 0%, #1e293b 52%, #1e3a5f 100%)",
            color: "#f8fafc",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            gap: "12px",
          }}
        >
          <div
            style={{
              width: "44px",
              height: "44px",
              borderRadius: "999px",
              backgroundColor: "rgba(37, 99, 235, 0.28)",
              border: "1px solid rgba(147, 197, 253, 0.45)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "16px",
              color: "#dbeafe",
            }}
            aria-hidden="true"
          >
            &#9654;
          </div>
          <h3 style={{ margin: 0, fontSize: "19px", fontWeight: 700, lineHeight: 1.25 }}>
            {title}
          </h3>
          <p
            style={{
              margin: 0,
              fontSize: "13px",
              lineHeight: 1.55,
              color: "#cbd5e1",
              maxWidth: "680px",
            }}
          >
            {description}
          </p>
          {highlights && highlights.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "4px" }}>
              {highlights.map((item) => (
                <span
                  key={item}
                  style={{
                    fontSize: "11px",
                    padding: "4px 10px",
                    borderRadius: "999px",
                    backgroundColor: "rgba(255, 255, 255, 0.1)",
                    border: "1px solid rgba(255, 255, 255, 0.16)",
                    color: "#e2e8f0",
                  }}
                >
                  {item}
                </span>
              ))}
            </div>
          )}
          <div style={{ fontSize: "11px", color: "#94a3b8", marginTop: "4px" }}>
            Presentaci&oacute;n audiovisual en preparaci&oacute;n &middot; El recorrido completo figura debajo.
          </div>
        </div>
      )}
    </div>
  );
}

export function AdminVideoBackdrop({ src }: { src: string }) {
  const [unavailable, setUnavailable] = useState(false);

  return (
    <div
      aria-hidden="true"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 0,
        overflow: "hidden",
        pointerEvents: "none",
        background:
          "linear-gradient(135deg, #0f172a 0%, #1e293b 48%, #1e3a5f 100%)",
      }}
    >
      {!unavailable && (
        <video
          src={src}
          autoPlay
          muted
          loop
          playsInline
          onError={() => setUnavailable(true)}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            opacity: 0.42,
          }}
        />
      )}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "radial-gradient(circle at 25% 20%, rgba(37, 99, 235, 0.22), rgba(15, 23, 42, 0.72) 70%)",
        }}
      />
    </div>
  );
}

export function AdminTimeGreeting() {
  const [greeting, setGreeting] = useState(
    "Te deseamos una excelente jornada de trabajo.",
  );

  useEffect(() => {
    try {
      const hourStr = new Intl.DateTimeFormat("es-ES", {
        timeZone: "Europe/Madrid",
        hour: "2-digit",
        hour12: false,
      }).format(new Date());
      const hour = Number.parseInt(hourStr, 10);
      if (Number.isFinite(hour)) {
        if (hour >= 6 && hour < 13) {
          setGreeting("Buenos d\u00edas, te deseamos una excelente jornada.");
        } else if (hour >= 13 && hour < 20) {
          setGreeting("Buenas tardes, te deseamos una excelente jornada.");
        } else {
          setGreeting("Buenas noches, te deseamos una excelente jornada.");
        }
      }
    } catch {
      setGreeting("Te deseamos una excelente jornada de trabajo.");
    }
  }, []);

  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "6px",
        padding: "5px 10px",
        borderRadius: "999px",
        backgroundColor: "#eff6ff",
        border: "1px solid #bfdbfe",
        color: "#1e40af",
        fontSize: "12px",
        fontWeight: 600,
        marginBottom: "12px",
      }}
    >
      {greeting}
    </div>
  );
}