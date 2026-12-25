# cita-ai-platform

**Plataforma web y móvil de gestión de citas 24/7 con asistente de IA (RAG) y medidas orientadas al cumplimiento RGPD.**

Monorepo full-stack en **TypeScript** desplegado en producción (demo pública: **Clínica Dental Velázquez**).

- **Demo en vivo (Web):** [https://cita-ai-platform.vercel.app](https://cita-ai-platform.vercel.app)
- **Autor:** Dmytro Kryvulya ([GitHub](https://github.com/vitokshnek))

---

## Arquitectura del Monorepo

El proyecto está organizado con `npm workspaces` para compartir lógica y validación de datos entre el backend, la web y la aplicación móvil:

- `@cita/web` — Aplicación web y backend serverless (**Next.js**, API Routes en Node.js runtime).
- `@cita/mobile` — Aplicación móvil multiplataforma para administración (**Expo / React Native**).
- `@cita/shared` — Esquemas de validación **Zod** y tipos TypeScript compartidos para mantener un contrato único de datos.

---

## Stack Tecnológico

- **Lenguajes y validación:** TypeScript, JavaScript, SQL, Zod
- **Frontend y móvil:** Next.js, React, React Native, Expo, EAS Update, `expo-secure-store`
- **Backend y base de datos:** Next.js API Routes, REST API, Supabase (PostgreSQL, Row Level Security, funciones RPC)
- **IA y búsqueda semántica:** OpenAI SDK (embeddings y búsqueda vectorial RAG en PostgreSQL)
- **Automatización y notificaciones:** Resend (emails transaccionales), Vercel Cron, Firebase Cloud Messaging (notificaciones push)
- **Despliegue:** Vercel

---

## Funcionalidades Principales

1. **Reserva de citas 24/7 y control de concurrencia**
   - Cálculo de disponibilidad real según servicios, horarios y bloqueos.
   - Prevención de reservas duplicadas a nivel de base de datos (restricción PostgreSQL `23P01`).
   - Limitación de peticiones (*rate limiting*) mediante función RPC (`consume_rate_limit`).

2. **Asistente de IA con RAG (Retrieval-Augmented Generation)**
   - Respuestas contextualizadas mediante OpenAI SDK y búsqueda semántica en PostgreSQL (`match_knowledge`).
   - Panel de administración para crear, vectorizar y eliminar bloques de la base de conocimiento.

3. **Panel administrativo multiplataforma (Web y Móvil)**
   - Agenda sincronizada con estados y notas, creación manual de citas con carga dinámica de huecos libres y cancelación.
   - Notificaciones push en tiempo real (`admin_push_tokens`).
   - Autenticación con cookie segura en web y almacenamiento cifrado (`expo-secure-store`) en móvil.

4. **Automatización y recordatorios**
   - Emails transaccionales y recordatorios automáticos 24 horas antes de la cita mediante **Resend** y **Vercel Cron** (`08:00 UTC`), protegidos con `CRON_SECRET`.

5. **Privacidad y RGPD**
   - Políticas de Row Level Security (**RLS**) en Supabase.
   - Página informativa `/privacidad`.
   - Función irreversible de anonimización de datos personales (elimina nombre, teléfono, email y notas, y cancela citas futuras confirmadas).

---

## Instalación y Desarrollo Local

### Requisitos previos
- Node.js 18+
- Cuenta en [Supabase](https://supabase.com) (PostgreSQL + `pgvector`)
- Clave de API de [OpenAI](https://platform.openai.com) y [Resend](https://resend.com)

### Pasos

1. **Clonar el repositorio:**
   ```bash
   git clone https://github.com/vitokshnek/cita-ai-platform.git
   cd cita-ai-platform
   ```

2. **Instalar dependencias:**
   ```bash
   npm install
   ```

3. **Configurar variables de entorno:**
   Crea los archivos `.env.local` en las aplicaciones correspondientes usando como referencia los `.env.example` (claves de Supabase, `OPENAI_API_KEY`, `RESEND_API_KEY`, `CRON_SECRET`).

4. **Ejecutar migraciones de base de datos:**
   Aplica las migraciones ubicadas en `supabase/migrations` en tu proyecto de Supabase.

5. **Iniciar en modo desarrollo:**
   - **Web:** `npm run dev --workspace=@cita/web`
   - **Móvil:** `npm run start --workspace=@cita/mobile`

---

## Contacto

**Dmytro Kryvulya** — Desarrollador Full-Stack  
Salamanca, España · [vitokshnek@gmail.com](mailto:vitokshnek@gmail.com) · [GitHub](https://github.com/vitokshnek)
