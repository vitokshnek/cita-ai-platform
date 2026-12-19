import { embed } from "ai";
import { openai } from "@ai-sdk/openai";

export async function embedText(value: string) {
  const { embedding } = await embed({
    model: openai.embeddingModel("text-embedding-3-small"),
    value,
  });

  return embedding;
}
