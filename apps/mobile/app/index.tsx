import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { getApiBaseUrl, sendChatMessage, type ChatMessage } from "../lib/chatApi";

const WELCOME_MESSAGE: ChatMessage = {
  id: "welcome",
  role: "assistant",
  text: "Hola, soy el asistente de Clínica Dental Velázquez. Puedo responder tus dudas sobre servicios, precios y horarios, o ayudarte a reservar, cambiar o cancelar una cita.",
  isGreeting: true,
};

const QUICK_PROMPTS = [
  "¿Qué servicios y precios tenéis?",
  "Quiero pedir una cita",
  "Quiero cambiar o cancelar mi cita",
];

function createMessageId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function HomeScreen() {
  const router = useRouter();
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const listRef = useRef<FlatList<ChatMessage>>(null);

  const handleReset = () => {
    if (isLoading) return;
    setMessages([WELCOME_MESSAGE]);
    setInput("");
    setErrorText(null);
  };

  const handleSend = async (presetText?: string) => {
    const text = (presetText ?? input).trim();
    if (!text || isLoading) return;

    const userMessage: ChatMessage = {
      id: createMessageId(),
      role: "user",
      text,
    };

    const nextHistory = [...messages, userMessage];
    setMessages(nextHistory);
    setInput("");
    setErrorText(null);
    setIsLoading(true);

    try {
      const reply = await sendChatMessage(nextHistory);
      const assistantMessage: ChatMessage = {
        id: createMessageId(),
        role: "assistant",
        text: reply,
      };
      setMessages((prev) => [...prev, assistantMessage]);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Error de conexión con el servidor.";
      setErrorText(message);
      setMessages(messages);
      setInput(text);
    } finally {
      setIsLoading(false);
    }
  };

  const handleOpenWebPrivacy = async () => {
    try {
      await Linking.openURL(`${getApiBaseUrl()}/privacidad`);
    } catch {
      // If browser cannot be opened, summary remains visible in modal
    }
  };

  const canSend = input.trim().length > 0 && !isLoading;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#f8fafc" }}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 20}
      >
        <View className="flex-row items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
          <View className="flex-1 pr-2">
            <Text className="text-base font-semibold text-slate-900">
              Clínica Dental Velázquez
            </Text>
            <Text className="text-xs text-slate-500">Asistente virtual 24/7</Text>
          </View>
          <View className="flex-row items-center gap-2">
            <Pressable
              onPress={() => router.push("/admin")}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5"
            >
              <Text className="text-xs font-medium text-slate-700">Admin</Text>
            </Pressable>
            <Pressable
              onPress={handleReset}
              disabled={isLoading}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5"
            >
              <Text className="text-xs font-medium text-slate-700">Nueva charla</Text>
            </Pressable>
          </View>
        </View>

        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: 16, paddingBottom: 24, gap: 12 }}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
          renderItem={({ item }) => {
            const isUser = item.role === "user";
            return (
              <View className={isUser ? "items-end" : "items-start"}>
                <View
                  className={
                    isUser
                      ? "max-w-[85%] rounded-2xl rounded-br-sm bg-slate-900 px-4 py-3"
                      : "max-w-[85%] rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-4 py-3"
                  }
                >
                  <Text
                    className={
                      isUser
                        ? "text-sm leading-5 text-white"
                        : "text-sm leading-5 text-slate-800"
                    }
                  >
                    {item.text}
                  </Text>
                </View>
              </View>
            );
          }}
          ListFooterComponent={
            <View className="mt-2 gap-3">
              {messages.length === 1 && !isLoading ? (
                <View className="flex-row flex-wrap gap-2">
                  {QUICK_PROMPTS.map((prompt) => (
                    <Pressable
                      key={prompt}
                      onPress={() => handleSend(prompt)}
                      className="rounded-full border border-slate-300 bg-white px-3 py-2"
                    >
                      <Text className="text-xs font-medium text-slate-700">{prompt}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}

              {isLoading ? (
                <View className="items-start">
                  <View className="flex-row items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3">
                    <ActivityIndicator size="small" color="#0f172a" />
                    <Text className="text-sm text-slate-500">Escribiendo...</Text>
                  </View>
                </View>
              ) : null}
            </View>
          }
        />

        {errorText ? (
          <View className="border-t border-red-200 bg-red-50 px-4 py-2">
            <Text className="text-xs text-red-700">{errorText}</Text>
          </View>
        ) : null}

        <View className="flex-row items-end gap-2 border-t border-slate-200 bg-white px-3 py-2.5">
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder="Escribe tu mensaje..."
            placeholderTextColor="#94a3b8"
            multiline
            maxLength={2000}
            editable={!isLoading}
            className="max-h-28 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900"
          />
          <Pressable
            onPress={() => handleSend()}
            disabled={!canSend}
            className={
              canSend
                ? "rounded-xl bg-slate-900 px-4 py-2.5"
                : "rounded-xl bg-slate-300 px-4 py-2.5"
            }
          >
            <Text className="text-sm font-semibold text-white">Enviar</Text>
          </Pressable>
        </View>

        <View className="flex-row flex-wrap items-center justify-center gap-1 border-t border-slate-100 bg-slate-50 px-3 py-1.5">
          <Text className="text-xs text-slate-500">
            Nombre y teléfono solo para gestionar tu cita.
          </Text>
          <Pressable onPress={() => setPrivacyOpen(true)}>
            <Text className="text-xs font-semibold text-slate-700 underline">
              Privacidad (RGPD)
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      <Modal
        visible={privacyOpen}
        animationType="slide"
        onRequestClose={() => setPrivacyOpen(false)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: "#f8fafc" }}>
          <View className="flex-row items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
            <Text className="text-base font-semibold text-slate-900">
              Privacidad y RGPD
            </Text>
            <Pressable
              onPress={() => setPrivacyOpen(false)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5"
            >
              <Text className="text-xs font-medium text-slate-700">Cerrar</Text>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
            <View className="rounded-xl border border-amber-200 bg-amber-50 p-3">
              <Text className="text-xs text-amber-900">
                Información base adaptable por cada negocio: en uso comercial se
                completan razón social, NIF y correo del responsable.
              </Text>
            </View>

            <View className="rounded-2xl border border-slate-200 bg-white p-4 gap-2">
              <Text className="text-sm font-semibold text-slate-900">
                Finalidad de los datos
              </Text>
              <Text className="text-xs leading-5 text-slate-700">
                Tu nombre y teléfono se utilizan únicamente para confirmar,
                cambiar, cancelar tu cita o avisarte si hay algún cambio. No
                compartas datos bancarios ni información médica sensible en el
                chat.
              </Text>
            </View>

            <View className="rounded-2xl border border-slate-200 bg-white p-4 gap-2">
              <Text className="text-sm font-semibold text-slate-900">
                Seguridad y supresión
              </Text>
              <Text className="text-xs leading-5 text-slate-700">
                Para evitar abuso automatizado, se aplican límites de uso con
                una huella temporal cifrada (no guardamos tu IP en claro). Puedes
                pedir en cualquier momento al negocio que anonimice tus datos o
                ejercer tus derechos ante la AEPD (www.aepd.es).
              </Text>
            </View>

            <Pressable
              onPress={() => void handleOpenWebPrivacy()}
              className="items-center rounded-xl bg-slate-900 py-3"
            >
              <Text className="text-sm font-semibold text-white">
                Ver política completa en la web
              </Text>
            </Pressable>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}