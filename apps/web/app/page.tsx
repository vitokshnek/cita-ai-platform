import { WEEKDAYS, workingHoursSchema, type Weekday } from "@cita/shared";
import PublicChat, {
  type PublicServiceItem,
  type PublicWeekSchedule,
} from "@/components/public-chat";
import { createAdminClient } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const DEFAULT_BUSINESS_ID =
  process.env.DEFAULT_BUSINESS_ID?.trim() ||
  "c2765808-2911-4615-a6d9-85e8db1401d8";

function normalizePublicHours(raw: unknown): PublicWeekSchedule {
  const parsed = workingHoursSchema.safeParse(raw);
  const data = parsed.success ? parsed.data : {};
  const result = {} as PublicWeekSchedule;

  for (const day of WEEKDAYS) {
    const entry = data[day];
    if (
      entry &&
      !entry.closed &&
      entry.open &&
      entry.close &&
      entry.close > entry.open
    ) {
      result[day] = { closed: false, open: entry.open, close: entry.close };
    } else {
      result[day] = { closed: true };
    }
  }
  return result;
}

function emptyWeekSchedule(): PublicWeekSchedule {
  const result = {} as PublicWeekSchedule;
  for (const day of WEEKDAYS as readonly Weekday[]) {
    result[day] = { closed: true };
  }
  return result;
}

async function loadPublicBusiness(businessId: string): Promise<{
  businessName: string;
  timeZone: string;
  workingHours: PublicWeekSchedule;
  services: PublicServiceItem[];
}> {
  try {
    const supabase = createAdminClient();
    const [{ data: business, error: bizError }, { data: services, error: svcError }] =
      await Promise.all([
        supabase
          .from("businesses")
          .select("name, timezone, working_hours")
          .eq("id", businessId)
          .maybeSingle(),
        supabase
          .from("services")
          .select("id, name, duration_minutes, price_eur, description")
          .eq("business_id", businessId)
          .eq("is_active", true)
          .order("name", { ascending: true }),
      ]);

    if (bizError || svcError) {
      console.error("[/] loadPublicBusiness error:", { bizError, svcError });
    }

    return {
      businessName: business?.name?.trim() || "Clínica Dental",
      timeZone: business?.timezone || "Europe/Madrid",
      workingHours: business?.working_hours
        ? normalizePublicHours(business.working_hours)
        : emptyWeekSchedule(),
      services: (services ?? []).map((row) => ({
        id: row.id,
        name: row.name,
        durationMinutes: row.duration_minutes,
        priceEur: Number(row.price_eur),
        description: row.description ?? null,
      })),
    };
  } catch (error) {
    console.error("[/] loadPublicBusiness unexpected error:", error);
    return {
      businessName: "Clínica Dental",
      timeZone: "Europe/Madrid",
      workingHours: emptyWeekSchedule(),
      services: [],
    };
  }
}

export default async function HomePage() {
  const info = await loadPublicBusiness(DEFAULT_BUSINESS_ID);

  return (
    <PublicChat
      businessId={DEFAULT_BUSINESS_ID}
      businessName={info.businessName}
      timeZone={info.timeZone}
      workingHours={info.workingHours}
      services={info.services}
    />
  );
}