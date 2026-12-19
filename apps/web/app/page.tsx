import PublicChat from "@/components/public-chat";
import { createAdminClient } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const DEFAULT_BUSINESS_ID =
  process.env.DEFAULT_BUSINESS_ID?.trim() ||
  "c2765808-2911-4615-a6d9-85e8db1401d8";

async function getBusinessName(businessId: string): Promise<string> {
  try {
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("businesses")
      .select("name")
      .eq("id", businessId)
      .maybeSingle();

    if (error) {
      console.error("[/] getBusinessName error:", error);
      return "Clínica Dental";
    }

    return data?.name?.trim() || "Clínica Dental";
  } catch (error) {
    console.error("[/] getBusinessName unexpected error:", error);
    return "Clínica Dental";
  }
}

export default async function HomePage() {
  const businessName = await getBusinessName(DEFAULT_BUSINESS_ID);

  return (
    <PublicChat
      businessId={DEFAULT_BUSINESS_ID}
      businessName={businessName}
    />
  );
}