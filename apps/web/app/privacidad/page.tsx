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
            href="/reservar"
            style={{
              fontSize: "13px",
              color: "#2563eb",
              textDecoration: "none",
              fontWeight: 600,
            }}
          >
            &larr; Volver al chat de reservas
          </Link>
        </div>

        <h1 style={{ margin: "0 0 8px", fontSize: "22px", color: "#0f172a" }}>
          Pol&iacute;tica de privacidad y protecci&oacute;n de datos
        </h1>
        <p style={{ margin: "0 0 18px", fontSize: "13px", color: "#64748b" }}>
          {businessName} &middot; Informaci&oacute;n b&aacute;sica conforme al RGPD (UE) 2016/679 y la LOPDGDD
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
            <strong>Raz&oacute;n social:</strong> [Nombre o Raz&oacute;n Social del negocio]
            <br />
            <strong>NIF/CIF:</strong> [NIF/CIF]
            <br />
            <strong>Direcci&oacute;n:</strong> [Direcci&oacute;n postal completa]
            <br />
            <strong>Correo de contacto RGPD:</strong> [privacidad@ejemplo.es]
          </p>
        </section>

        <section style={{ marginBottom: "18px" }}>
          <h2 style={{ fontSize: "16px", margin: "0 0 6px", color: "#0f172a" }}>
            2. Qu&eacute; datos recogemos y para qu&eacute;
          </h2>
          <p style={{ margin: 0 }}>
            Recogemos &uacute;nicamente el <strong>nombre</strong>, el{" "}
            <strong>tel&eacute;fono de contacto</strong>, el servicio elegido y las
            notas breves que t&uacute; indiques para gestionar, confirmar, cambiar o
            cancelar tu cita, as&iacute; como contactar contigo si surge cualquier
            incidencia con la reserva. De forma <strong>opcional</strong>, puedes
            facilitar tu <strong>correo electr&oacute;nico</strong> (tras confirmar
            la cita o en recepci&oacute;n al acudir a la cl&iacute;nica) exclusivamente
            para enviarte confirmaciones, recordatorios y documentaci&oacute;n
            relacionada con tu visita. Para verificar tu identidad al gestionar citas
            se emplea una llamada perdida gratuita y, para prevenir abuso, la
            direcci&oacute;n IP se transforma mediante una huella criptogr&aacute;fica
            (hash SHA-256) temporal sin almacenarse en claro. El campo interno de{" "}
            <strong>notas</strong> de cada cita se conserva junto con el historial de
            visitas para anotaciones administrativas y, si el negocio lo decide,
            referencias internas de su propio sistema de gesti&oacute;n; la
            decisi&oacute;n sobre qu&eacute; informaci&oacute;n anotar y conservar en
            dicho campo corresponde al negocio responsable del tratamiento, sin
            perjuicio de las obligaciones aplicables conforme al RGPD y la LOPDGDD
            (no se recomienda introducir diagn&oacute;sticos ni datos cl&iacute;nicos
            sensibles).
          </p>
        </section>

        <section style={{ marginBottom: "18px" }}>
          <h2 style={{ fontSize: "16px", margin: "0 0 6px", color: "#0f172a" }}>
            3. Base jur&iacute;dica
          </h2>
          <p style={{ margin: 0 }}>
            La base legal es la aplicaci&oacute;n de medidas precontractuales o la
            ejecuci&oacute;n del servicio de reserva solicitado por el cliente (art.
            6.1.b del RGPD) y el inter&eacute;s leg&iacute;timo en la seguridad de la
            plataforma frente a abuso automatizado o accesos no autorizados (art.
            6.1.f del RGPD).
          </p>
        </section>

        <section style={{ marginBottom: "18px" }}>
          <h2 style={{ fontSize: "16px", margin: "0 0 6px", color: "#0f172a" }}>
            4. Encargados del tratamiento
          </h2>
          <p style={{ margin: 0 }}>
            Los datos se procesan a trav&eacute;s de proveedores de alojamiento web,
            base de datos, telefon&iacute;a de verificaci&oacute;n, env&iacute;o de
            correo electr&oacute;nico, notificaciones y procesamiento del asistente de
            IA necesarios para prestar el servicio. No cedemos datos a terceros con
            fines publicitarios; no introduzcas datos m&eacute;dicos sensibles ni
            datos bancarios en el chat.
          </p>
        </section>

        <section style={{ marginBottom: "18px" }}>
          <h2 style={{ fontSize: "16px", margin: "0 0 6px", color: "#0f172a" }}>
            5. Conservaci&oacute;n, anonimizaci&oacute;n y supresi&oacute;n
          </h2>
          <p style={{ margin: 0 }}>
            Los datos personales se conservan mientras sean necesarios para la
            gesti&oacute;n de la cita y las obligaciones legales aplicables. Cuando el
            titular solicite la rectificaci&oacute;n o supresi&oacute;n, el negocio
            puede actualizar, anonimizar (eliminando nombre, tel&eacute;fono, email y
            notas) o eliminar definitivamente el registro desde el panel de
            administraci&oacute;n.
          </p>
        </section>

        <section>
          <h2 style={{ fontSize: "16px", margin: "0 0 6px", color: "#0f172a" }}>
            6. Derechos del titular
          </h2>
          <p style={{ margin: 0 }}>
            Puedes solicitar el acceso, rectificaci&oacute;n, supresi&oacute;n, limitaci&oacute;n u
            oposici&oacute;n al tratamiento de tus datos escribiendo a{" "}
            <strong>[privacidad@ejemplo.es]</strong>. Tambi&eacute;n puedes presentar
            una reclamaci&oacute;n ante la Agencia Espa&ntilde;ola de Protecci&oacute;n de Datos (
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