import Link from "next/link";
import { createAdminClient } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const DEFAULT_BUSINESS_ID =
  process.env.DEFAULT_BUSINESS_ID?.trim() ||
  "c2765808-2911-4615-a6d9-85e8db1401d8";

async function getBusinessName(businessId: string): Promise<string> {
  try {
    const supabase = createAdminClient();
    const { data } = await supabase
      .from("businesses")
      .select("name")
      .eq("id", businessId)
      .maybeSingle();
    return data?.name?.trim() || "Cita";
  } catch {
    return "Cita";
  }
}

export default async function PrivacyPage() {
  const businessName = await getBusinessName(DEFAULT_BUSINESS_ID);

  return (
    <main
      style={{
        minHeight: "100vh",
        padding: "24px 16px",
        boxSizing: "border-box",
      }}
    >
      <article
        style={{
          maxWidth: "760px",
          margin: "0 auto",
          backgroundColor: "#ffffff",
          border: "1px solid #e2e8f0",
          borderRadius: "14px",
          padding: "28px 24px",
          boxShadow: "0 1px 3px rgba(15, 23, 42, 0.06)",
          lineHeight: 1.6,
          fontSize: "14px",
          color: "#1e293b",
        }}
      >
        <div style={{ marginBottom: "18px" }}>
          <Link
            href="/"
            style={{
              fontSize: "13px",
              color: "#2563eb",
              textDecoration: "none",
              fontWeight: 600,
            }}
          >
            ← Volver al chat de reservas
          </Link>
        </div>

        <h1 style={{ margin: "0 0 8px", fontSize: "22px", color: "#0f172a" }}>
          Política de privacidad y protección de datos
        </h1>
        <p style={{ margin: "0 0 18px", fontSize: "13px", color: "#64748b" }}>
          {businessName} · Información básica conforme al RGPD (UE) 2016/679 y la LOPDGDD
        </p>

        <div
          style={{
            marginBottom: "20px",
            padding: "12px 14px",
            borderRadius: "10px",
            backgroundColor: "#fffbeb",
            border: "1px solid #fde68a",
            fontSize: "12px",
            color: "#92400e",
          }}
        >
          Aviso de plantilla: sustituye los campos entre corchetes por los datos
          legales reales del negocio antes de uso comercial.
        </div>

        <section style={{ marginBottom: "18px" }}>
          <h2 style={{ fontSize: "16px", margin: "0 0 6px", color: "#0f172a" }}>
            1. Responsable del tratamiento
          </h2>
          <p style={{ margin: 0 }}>
            <strong>Razón social:</strong> [Nombre o Razón Social del negocio]
            <br />
            <strong>NIF/CIF:</strong> [NIF/CIF]
            <br />
            <strong>Dirección:</strong> [Dirección postal completa]
            <br />
            <strong>Correo de contacto RGPD:</strong> [privacidad@ejemplo.es]
          </p>
        </section>

        <section style={{ marginBottom: "18px" }}>
          <h2 style={{ fontSize: "16px", margin: "0 0 6px", color: "#0f172a" }}>
            2. Qué datos recogemos y para qué
          </h2>
          <p style={{ margin: 0 }}>
            Recogemos únicamente el <strong>nombre</strong>, el{" "}
            <strong>teléfono de contacto</strong>, el servicio elegido y las
            notas breves que tú indiques para gestionar, confirmar, cambiar o
            cancelar tu cita, así como contactar contigo si surge cualquier
            incidencia con la reserva. Para prevenir abuso en el servicio, la
            dirección IP se transforma mediante una huella criptográfica (hash
            SHA-256) temporal y no se almacena en claro en los límites de uso.
          </p>
        </section>

        <section style={{ marginBottom: "18px" }}>
          <h2 style={{ fontSize: "16px", margin: "0 0 6px", color: "#0f172a" }}>
            3. Base jurídica
          </h2>
          <p style={{ margin: 0 }}>
            La base legal es la aplicación de medidas precontractuales o la
            ejecución del servicio de reserva solicitado por el cliente (art.
            6.1.b del RGPD) y el interés legítimo en la seguridad de la
            plataforma frente a abuso automatizado (art. 6.1.f del RGPD).
          </p>
        </section>

        <section style={{ marginBottom: "18px" }}>
          <h2 style={{ fontSize: "16px", margin: "0 0 6px", color: "#0f172a" }}>
            4. Encargados del tratamiento
          </h2>
          <p style={{ margin: 0 }}>
            Los datos se procesan a través de proveedores de alojamiento web,
            base de datos, notificaciones y procesamiento del asistente de IA
            necesarios para prestar el servicio. No vendas ni cedas los datos a
            terceros con fines publicitarios; no introduzcas datos médicos
            sensibles ni datos bancarios en el chat.
          </p>
        </section>

        <section style={{ marginBottom: "18px" }}>
          <h2 style={{ fontSize: "16px", margin: "0 0 6px", color: "#0f172a" }}>
            5. Conservación y anonimización
          </h2>
          <p style={{ margin: 0 }}>
            Los datos personales se conservan mientras sean necesarios para la
            gestión de la cita y las obligaciones legales aplicables. Cuando el
            titular solicite la supresión, el negocio puede anonimizar la cita
            eliminando nombre, teléfono y notas desde el panel de
            administración.
          </p>
        </section>

        <section>
          <h2 style={{ fontSize: "16px", margin: "0 0 6px", color: "#0f172a" }}>
            6. Derechos del titular
          </h2>
          <p style={{ margin: 0 }}>
            Puedes solicitar el acceso, rectificación, supresión, limitación u
            oposición al tratamiento de tus datos escribiendo a{" "}
            <strong>[privacidad@ejemplo.es]</strong>. También puedes presentar
            una reclamación ante la Agencia Española de Protección de Datos (
            <a
              href="https://www.aepd.es"
              target="_blank"
              rel="noreferrer"
              style={{ color: "#2563eb" }}
            >
              www.aepd.es
            </a>
            ).
          </p>
        </section>
      </article>
    </main>
  );
}