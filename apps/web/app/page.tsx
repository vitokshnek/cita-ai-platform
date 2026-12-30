import SplashGate from "@/components/splash-gate";
import { DEFAULT_BUSINESS_ID, loadPublicBusiness } from "@/lib/public-business";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const info = await loadPublicBusiness(DEFAULT_BUSINESS_ID);

  return <SplashGate businessName={info.businessName} />;
}