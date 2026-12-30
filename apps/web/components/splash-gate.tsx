"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type SplashGateProps = {
  businessName: string;
};

const SPLASH_DURATION_MS = 1800;
const SPLASH_SEEN_KEY = "cita_splash_seen_v1";

export default function SplashGate({ businessName }: SplashGateProps) {
  const [introDone, setIntroDone] = useState(false);

  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(SPLASH_SEEN_KEY) === "1") {
        setIntroDone(true);
        return;
      }
    } catch {
      // Ignore storage access errors in private browsing
    }

    const timer = window.setTimeout(() => {
      setIntroDone(true);
      try {
        window.sessionStorage.setItem(SPLASH_SEEN_KEY, "1");
      } catch {
        // Ignore storage errors
      }
    }, SPLASH_DURATION_MS);

    return () => window.clearTimeout(timer);
  }, []);

  function handleQuickNavigate() {
    try {
      window.sessionStorage.setItem(SPLASH_SEEN_KEY, "1");
    } catch {
      // Ignore storage errors
    }
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px",
        boxSizing: "border-box",
        background:
          "radial-gradient(circle at top, #dbeafe 0%, #f1f5f9 52%, #e2e8f0 100%)",
      }}
    >
      <style>{`
        @keyframes citaSplashProgress {
          from { width: 0%; }
          to { width: 100%; }
        }
        @keyframes citaCardReveal {
          from { opacity: 0; transform: translateY(10px) scale(0.985); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .cita-splash-card {
          animation: citaCardReveal 0.65s ease-out both;
        }
        .cita-splash-bar-fill {
          animation: citaSplashProgress 1.8s ease-out forwards;
        }
      `}</style>

      <section
        className="cita-splash-card"
        style={{
          width: "100%",
          maxWidth: "560px",
          backgroundColor: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: "20px",
          padding: "36px 28px 28px",
          boxShadow: "0 18px 40px rgba(15, 23, 42, 0.08)",
          textAlign: "center",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "16px",
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            padding: "5px 12px",
            borderRadius: "999px",
            backgroundColor: "#eff6ff",
            border: "1px solid #bfdbfe",
            color: "#1d4ed8",
            fontSize: "12px",
            fontWeight: 700,
            letterSpacing: "0.02em",
          }}
        >
          Cita-AI &middot; Reserva inteligente 24/7
        </div>

        <h1
          style={{
            margin: 0,
            fontSize: "30px",
            lineHeight: 1.15,
            fontWeight: 800,
            color: "#0f172a",
            letterSpacing: "-0.02em",
          }}
        >
          {businessName}
        </h1>

        <p
          style={{
            margin: 0,
            fontSize: "15px",
            lineHeight: 1.55,
            color: "#475569",
            maxWidth: "440px",
          }}
        >
          Pide, consulta o modifica tu cita en segundos con nuestro asistente
          inteligente, o conoce nuestras instalaciones y c&oacute;mo trabajamos.
        </p>

        <div
          style={{
            width: "100%",
            maxWidth: "240px",
            height: "4px",
            borderRadius: "999px",
            backgroundColor: "#e2e8f0",
            overflow: "hidden",
            marginTop: "2px",
          }}
          aria-hidden="true"
        >
          <div
            className={introDone ? undefined : "cita-splash-bar-fill"}
            style={{
              height: "100%",
              width: introDone ? "100%" : "0%",
              backgroundColor: "#2563eb",
              borderRadius: "999px",
            }}
          />
        </div>

        <div
          style={{
            width: "100%",
            display: "flex",
            flexWrap: "wrap",
            gap: "12px",
            justifyContent: "center",
            marginTop: "8px",
          }}
        >
          <Link
            href="/reservar"
            onClick={handleQuickNavigate}
            style={{
              flex: "1 1 200px",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "13px 18px",
              borderRadius: "12px",
              backgroundColor: "#2563eb",
              color: "#ffffff",
              fontSize: "15px",
              fontWeight: 700,
              textDecoration: "none",
              boxShadow: "0 6px 16px rgba(37, 99, 235, 0.25)",
            }}
          >
            Reservar cita
          </Link>

          <Link
            href="/sobre-nosotros"
            onClick={handleQuickNavigate}
            style={{
              flex: "1 1 200px",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "13px 18px",
              borderRadius: "12px",
              backgroundColor: "#ffffff",
              color: "#0f172a",
              border: "1px solid #cbd5e1",
              fontSize: "15px",
              fontWeight: 700,
              textDecoration: "none",
            }}
          >
            Sobre nosotros
          </Link>
        </div>

        <p style={{ margin: "4px 0 0", fontSize: "11px", color: "#64748b" }}>
          {introDone
            ? "Selecciona una opci\u00f3n para comenzar."
            : "Puedes pulsar cualquier bot\u00f3n al instante para continuar."}
        </p>

        <div
          style={{
            width: "100%",
            borderTop: "1px solid #f1f5f9",
            paddingTop: "12px",
            marginTop: "4px",
            fontSize: "11px",
            color: "#94a3b8",
            lineHeight: 1.4,
          }}
        >
          Ejemplo interactivo de demostraci&oacute;n (datos ficticios) &middot; Impulsado por{" "}
          <strong style={{ color: "#64748b" }}>Cita-AI</strong>
        </div>
      </section>
    </main>
  );
}