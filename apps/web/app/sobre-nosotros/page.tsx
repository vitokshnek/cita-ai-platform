import Link from "next/link";
import { VideoSlot } from "@/components/video-slot";
import { DEFAULT_BUSINESS_ID, loadPublicBusiness } from "@/lib/public-business";

export const dynamic = "force-dynamic";

const CLINIC_PILLARS = [
  {
    title: "Nuestras instalaciones",
    text: "Gabinetes luminosos equipados con diagn\u00f3stico digital y protocolos estrictos de higiene para visitas c\u00f3modas y precisas.",
  },
  {
    title: "C\u00f3mo trabajamos",
    text: "Explicaci\u00f3n clara antes de cada tratamiento, puntualidad en agenda y seguimiento cercano hasta confirmar que todo est\u00e1 en orden.",
  },
  {
    title: "Mutuas y facilidades",
    text: "Trabajamos con Sanitas, Adeslas, Mapfre y pacientes privados. Aceptamos tarjeta, efectivo y Bizum sin comisi\u00f3n.",
  },
  {
    title: "Ubicaci\u00f3n y parking",
    text: "Acceso c\u00f3modo en transporte p\u00fablico y parking concertado a 100 metros para que llegar a tu cita sea siempre sencillo.",
  },
];

export default async function SobreNosotrosPage() {
  const info = await loadPublicBusiness(DEFAULT_BUSINESS_ID);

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
          maxWidth: "960px",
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
            <div style={{ fontSize: "17px", fontWeight: 700, color: "#0f172a" }}>
              {info.businessName}
            </div>
            <div style={{ fontSize: "12px", color: "#64748b" }}>
              Conoce nuestras instalaciones y c&oacute;mo trabajamos
            </div>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <Link
              href="/"
              style={{
                fontSize: "12px",
                fontWeight: 600,
                padding: "7px 12px",
                borderRadius: "8px",
                border: "1px solid #cbd5e1",
                backgroundColor: "#ffffff",
                color: "#334155",
                textDecoration: "none",
              }}
            >
              Inicio
            </Link>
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
              Reservar cita
            </Link>
          </div>
        </header>

        <VideoSlot
          src="/videos/clinica-presentacion.mp4"
          badge={`${info.businessName} \u00b7 Presentaci\u00f3n`}
          durationLabel="V\u00eddeo breve"
          title="Nuestras instalaciones y c\u00f3mo trabajamos"
          description="Tras revisar la radiograf\u00eda y cerrar la visita con un \u00abBueno, ya est\u00e1 todo en orden\u00bb, nuestro doctor te muestra en menos de un minuto c\u00f3mo cuidamos cada detalle: equipamiento, equipo m\u00e9dico, mutuas y parking."
          highlights={[
            "Diagn\u00f3stico digital",
            "Trato cercano",
            "Sanitas \u00b7 Adeslas \u00b7 Mapfre",
            "Parking a 100 m",
          ]}
        />

        <section
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: "14px",
          }}
        >
          {CLINIC_PILLARS.map((item) => (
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

        {info.services.length > 0 && (
          <section
            style={{
              backgroundColor: "#ffffff",
              border: "1px solid #e2e8f0",
              borderRadius: "14px",
              padding: "18px 20px",
              boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)",
            }}
          >
            <h2
              style={{
                margin: "0 0 12px",
                fontSize: "16px",
                fontWeight: 700,
                color: "#0f172a",
              }}
            >
              Servicios disponibles
            </h2>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
                gap: "10px",
              }}
            >
              {info.services.map((svc) => (
                <div
                  key={svc.id}
                  style={{
                    padding: "12px",
                    borderRadius: "10px",
                    border: "1px solid #e2e8f0",
                    backgroundColor: "#f8fafc",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "8px",
                  }}
                >
                  <div>
                    <div style={{ fontSize: "13px", fontWeight: 700, color: "#0f172a" }}>
                      {svc.name}
                    </div>
                    <div style={{ fontSize: "11px", color: "#64748b" }}>
                      {svc.durationMinutes} min
                    </div>
                  </div>
                  <div
                    style={{
                      fontSize: "13px",
                      fontWeight: 700,
                      color: "#1d4ed8",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {svc.priceEur.toFixed(2).replace(".", ",")} &euro;
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section
          style={{
            background: "linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%)",
            color: "#ffffff",
            borderRadius: "16px",
            padding: "24px 22px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "16px",
          }}
        >
          <div>
            <p
              style={{
                margin: "0 0 4px",
                fontSize: "18px",
                fontWeight: 700,
              }}
            >
              &laquo;Nuestros pacientes siempre salen satisfechos.&raquo;
            </p>
            <p style={{ margin: 0, fontSize: "13px", color: "#cbd5e1" }}>
              Reserva tu pr&oacute;xima visita ahora en menos de un minuto.
            </p>
          </div>
          <Link
            href="/reservar"
            style={{
              padding: "11px 18px",
              borderRadius: "10px",
              backgroundColor: "#ffffff",
              color: "#0f172a",
              fontSize: "14px",
              fontWeight: 700,
              textDecoration: "none",
              whiteSpace: "nowrap",
            }}
          >
            Reservar cita ahora
          </Link>
        </section>

        <footer
          style={{
            textAlign: "center",
            fontSize: "11px",
            color: "#94a3b8",
            paddingBottom: "12px",
          }}
        >
          Ejemplo interactivo de demostraci&oacute;n (datos ficticios) &middot; Tecnolog&iacute;a Cita-AI
        </footer>
      </div>
    </main>
  );
}