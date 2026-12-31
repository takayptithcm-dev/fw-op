import { ProductionManual } from "../types";

export const sendChatMessage = async (
  history: { role: string; parts: { text: string }[] }[],
  message: string,
  knowledgeBase: string
) => {
  try {
    const response = await fetch("/api/gemini/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ history, message, knowledgeBase }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || "Không thể gửi tin nhắn. Vui lòng thử lại.");
    }

    const data = await response.json();
    return data.text as string;
  } catch (error) {
    console.error("Error in chat:", error);
    if (error instanceof Error && error.message) {
      throw error;
    }
    throw new Error("Không thể gửi tin nhắn. Vui lòng thử lại.");
  }
};

export const generateProductionManual = async (
  renderImagesBase64: string[],
  techDrawingsBase64: string[],
  environment: "indoor" | "outdoor",
  standardMaterials: string[],
  knowledgeBase: string,
  model3DContext?: string,
  model3DViewsBase64?: string[]
): Promise<ProductionManual> => {
  try {
    const response = await fetch("/api/gemini/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        renderImagesBase64,
        techDrawingsBase64,
        environment,
        standardMaterials,
        knowledgeBase,
        model3DContext,
        model3DViewsBase64,
      }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || "Không thể tạo manual. Vui lòng thử lại.");
    }

    return (await response.json()) as ProductionManual;
  } catch (error) {
    console.error("Error generating manual:", error);
    if (error instanceof Error && error.message) {
      throw error;
    }
    throw new Error("Không thể tạo manual. Vui lòng thử lại.");
  }
};
