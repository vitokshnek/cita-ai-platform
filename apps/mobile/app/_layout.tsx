import "../global.css";
import * as Notifications from "expo-notifications";
import { Stack, useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import {
  configureNotificationHandler,
  ensureAndroidNotificationChannel,
} from "../lib/pushNotifications";

configureNotificationHandler();

export default function RootLayout() {
  const router = useRouter();
  const handledNotificationIdRef = useRef<string | null>(null);
  const lastNotificationResponse = Notifications.useLastNotificationResponse();

  useEffect(() => {
    void ensureAndroidNotificationChannel();
  }, []);

  useEffect(() => {
    if (!lastNotificationResponse) return;
    if (
      lastNotificationResponse.actionIdentifier !==
      Notifications.DEFAULT_ACTION_IDENTIFIER
    ) {
      return;
    }

    const identifier = lastNotificationResponse.notification.request.identifier;
    if (handledNotificationIdRef.current === identifier) return;
    handledNotificationIdRef.current = identifier;

    router.navigate({
      pathname: "/admin",
      params: { pushEvent: identifier },
    });
  }, [lastNotificationResponse, router]);

  return <Stack screenOptions={{ headerShown: false }} />;
}
