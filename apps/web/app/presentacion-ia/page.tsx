import type { Metadata } from "next";
import Link from "next/link";
import { VideoSlot } from "@/components/video-slot";

export const metadata: Metadata = {
  title: "Cita-AI \u2014 Presentaci\u00f3n para cl\u00ednicas",
  description:
    "Asistente de reservas IA 24/7, agenda en tiempo real y arquitectura evolutiva adaptable a cada cl\u00ednica.",
};

const CORE_BENEFITS = [
  {
    title: "Atenci\u00f3n 24/7 sin llamadas perdidas",
    text: "Responde dudas sobre precios, mutuas, horarios o ubicaci\u00f3n y cierra citas reales incluso fuera de horario de recepci\u00f3n.",
  },
  {
    title: "Cero reservas falsas (RGPD)",
    text: "Cada reserva, cambio o cancelaci\u00f3n se valida mediante llamada perdida gratuita desde el tel\u00e9fono del paciente, sin coste ni fricci\u00f3n.",
  },
  {
    title: "Menos carga en recepci\u00f3n",
    text: "El propio paciente consulta, reprograma o cancela su cita desde el chat y recibe confirmaci\u00f3n y recordatorio autom\u00e1tico por email.",
  },
];

const FEATURE_BLOCKS = [
  {
    title: "Chat IA conectado a agenda real",
    text: "Solo ofrece huecos disponibles seg\u00fan duraci\u00f3n de cada servicio, festivos, pausas puntuales y horario semanal de la cl\u00ednica.",
  },
  {
    title: "Base de conocimiento editable",
    text: "Desde el panel privado actualizas servicios, precios, mutuas o normas y el asistente lo incorpora al instante mediante b\u00fasqueda sem\u00e1ntica.",
  },
  {
    title: "Panel de administraci\u00f3n claro",
    text: "Agenda separada en Activas y Canceladas, alta manual, edici\u00f3n con aviso al paciente y anonimizaci\u00f3n irreversible conforme a RGPD.",
  },
  {
    title: "Despliegue r\u00e1pido y marca propia",
    text: "Se configura con el nombre, servicios, horarios e imagen de tu cl\u00ednica, listo para compartir en web, Google Maps o redes.",
  },
];

const EVOLUTION_MODULES = [
  "Confirmaciones y recordatorios por WhatsApp Cloud API desde el n\u00famero propio de la cl\u00ednica (m\u00f3dulo opcional).",
  "Reglas avanzadas por especialista, gabinete, duraci\u00f3n o antelaci\u00f3n m\u00ednima.",
  "Flujos previos a la visita, encuestas de satisfacci\u00f3n y campos personalizados en la ficha.",
  "Integraci\u00f3n progresiva de nuevos m\u00f3dulos sobre el c\u00f3digo en producci\u00f3n a medida que crece la cl\u00ednica.",
];

export default function PresentacionIaPage() {
  return (
    <main
      style={{
        minHeight: "100vh",
        padding: "20px",
        boxSizing: "border-box",
        backgroundColor: "#f1f5f9",
      }}
    >
      <div
        style={{
          maxWidth: "1020px",
          margin: "0 auto",
          display: "flex",
          flexDirection: "column",
          gap: "20px",
        }}
      >
        <header
          style={{
            backgroundColor: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: "14px",
            padding: "14px 18px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "12px",
            boxShadow: "0 1px 3px rgba(15, 23, 42, 0.05)",
          }}
        >
          <div>
            <div style={{ fontSize: "17px", fontWeight: 800, color: "#0f172a" }}>
              Cita-AI &mdash; Presentaci&oacute;n para cl&iacute;nicas
            </div>
            <div style={{ fontSize: "12px", color: "#64748b" }}>
              Recepci&oacute;n inteligente 24/7, agenda verificada y plataforma evolutiva
            </div>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <Link
              href="/reservar"
              style={{
                fontSize: "12px",
                fontWeight: 700,
                padding: "7px 14px",
                borderRadius: "8px",
                backgroundColor: "#2563eb",
                color: "#ffffff",
                textDecoration: "none",
              }}
            >
              Probar chat en vivo
            </Link>
            <Link
              href="/admin"
              style={{
                fontSize: "12px",
                fontWeight: 600,
                padding: "7px 12px",
                borderRadius: "8px",
                border: "1px solid #cbd5e1",
                backgroundColor: "#ffffff",
                color: "#0f172a",
                textDecoration: "none",
              }}
            >
              Panel de administraci&oacute;n
            </Link>
          </div>
        </header>

        <VideoSlot
          src="/videos/asistente-b2b.mp4"
          badge="Cita-AI \u00b7 Resumen ejecutivo"
          durationLabel="15\u201320 s"
          title="M\u00e1s citas confirmadas, menos interrupciones en recepci\u00f3n"
          description="En 20 segundos descubre c\u00f3mo Cita-AI convierte visitas web en citas verificadas en tu agenda real, automatiza cambios y cancelaciones y evoluciona con las necesidades de tu cl\u00ednica."
          highlights={[
            "24/7 sin llamadas perdidas",
            "Verificaci\u00f3n telef\u00f3nica RGPD",
            "Agenda en tiempo real",
            "Arquitectura adaptable",
          ]}
        />

        <section
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
            gap: "14px",
          }}
        >
          {CORE_BENEFITS.map((item) => (
            <article
              key={item.title}
              style={{
                backgroundColor: "#ffffff",
                border: "1px solid #e2e8f0",
                borderRadius: "14px",
                padding: "18px",
                boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)",
              }}
            >
              <h2
                style={{
                  margin: "0 0 8px",
                  fontSize: "15px",
                  fontWeight: 700,
                  color: "#0f172a",
                }}
              >
                {item.title}
              </h2>
              <p
                style={{
                  margin: 0,
                  fontSize: "13px",
                  lineHeight: 1.55,
                  color: "#475569",
                }}
              >
                {item.text}
              </p>
            </article>
          ))}
        </section>

        <section
          style={{
            backgroundColor: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: "16px",
            padding: "20px",
            boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)",
          }}
        >
          <h2
            style={{
              margin: "0 0 14px",
              fontSize: "17px",
              fontWeight: 700,
              color: "#0f172a",
            }}
          >
            Funcionalidades listas desde el primer d&iacute;a
          </h2>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: "12px",
            }}
          >
            {FEATURE_BLOCKS.map((feat) => (
              <div
                key={feat.title}
                style={{
                  padding: "14px",
                  borderRadius: "12px",
                  border: "1px solid #e2e8f0",
                  backgroundColor: "#f8fafc",
                }}
              >
                <div
                  style={{
                    fontSize: "14px",
                    fontWeight: 700,
                    color: "#0f172a",
                    marginBottom: "6px",
                  }}
                >
                  {feat.title}
                </div>
                <p
                  style={{
                    margin: 0,
                    fontSize: "12px",
                    lineHeight: 1.55,
                    color: "#475569",
                  }}
                >
                  {feat.text}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section
          style={{
            background: "linear-gradient(135deg, #0f172a 0%, #1e293b 55%, #1e3a8a 100%)",
            color: "#f8fafc",
            borderRadius: "16px",
            padding: "24px 22px",
            display: "flex",
            flexDirection: "column",
            gap: "14px",
          }}
        >
          <div
            style={{
              display: "inline-flex",
              alignSelf: "flex-start",
              padding: "4px 10px",
              borderRadius: "999px",
              backgroundColor: "rgba(59, 130, 246, 0.25)",
              border: "1px solid rgba(147, 197, 253, 0.4)",
              fontSize: "11px",
              fontWeight: 700,
              color: "#dbeafe",
            }}
          >
            Arquitectura evolutiva y adaptable
          </div>
          <h2 style={{ margin: 0, fontSize: "20px", fontWeight: 800 }}>
            No te adaptas a una plantilla r&iacute;gida: la plataforma evoluciona con tu cl&iacute;nica
          </h2>
          <p
            style={{
              margin: 0,
              fontSize: "13px",
              lineHeight: 1.6,
              color: "#cbd5e1",
              maxWidth: "820px",
            }}
          >
            Adem&aacute;s del n&uacute;cleo operativo listo para empezar hoy mismo, podemos
            integrar m&oacute;dulos a medida directamente sobre tu entorno en producci&oacute;n
            seg&uacute;n vuestro flujo de trabajo:
          </p>
          <ul
            style={{
              margin: 0,
              paddingLeft: "18px",
              display: "flex",
              flexDirection: "column",
              gap: "8px",
              fontSize: "13px",
              lineHeight: 1.5,
              color: "#e2e8f0",
            }}
          >
            {EVOLUTION_MODULES.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "10px",
              marginTop: "6px",
            }}
          >
            <Link
              href="/reservar"
              style={{
                padding: "10px 16px",
                borderRadius: "10px",
                backgroundColor: "#ffffff",
                color: "#0f172a",
                fontSize: "13px",
                fontWeight: 700,
                textDecoration: "none",
              }}
            >
              Probar el asistente en vivo
            </Link>
            <Link
              href="/sobre-nosotros"
              style={{
                padding: "10px 16px",
                borderRadius: "10px",
                backgroundColor: "rgba(255, 255, 255, 0.12)",
                border: "1px solid rgba(255, 255, 255, 0.28)",
                color: "#ffffff",
                fontSize: "13px",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              Ver ejemplo de cl&iacute;nica
            </Link>
            <Link
              href="/admin"
              style={{
                padding: "10px 16px",
                borderRadius: "10px",
                backgroundColor: "rgba(255, 255, 255, 0.12)",
                border: "1px solid rgba(255, 255, 255, 0.28)",
                color: "#ffffff",
                fontSize: "13px",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              Entrar al panel /admin
            </Link>
          </div>
        </section>

        <footer
          style={{
            textAlign: "center",
            fontSize: "11px",
            color: "#94a3b8",
            paddingBottom: "12px",
          }}
        >
          Cita-AI &middot; Entorno interactivo de demostraci&oacute;n con datos ficticios de ejemplo.
        </footer>
      </div>
    </main>
  );
}