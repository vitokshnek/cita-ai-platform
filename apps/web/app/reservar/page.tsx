import PublicChat from "@/components/public-chat";
import { DEFAULT_BUSINESS_ID, loadPublicBusiness } from "@/lib/public-business";

export const dynamic = "force-dynamic";

export default async function ReservarPage() {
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