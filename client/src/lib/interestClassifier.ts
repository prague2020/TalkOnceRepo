import { apiRequest } from "./queryClient";

export interface AdTopic {
  id: string;
  name: string;
  keywords: string[];
  isActive: boolean;
}

interface TopicMatch {
  topicId: string;
  count: number;
}

const topicKeywordsCache: Map<string, string[]> = new Map();
let cachedTopics: AdTopic[] = [];

export async function loadTopics(): Promise<AdTopic[]> {
  try {
    const response = await fetch("/api/ad-topics");
    if (!response.ok) return [];
    cachedTopics = await response.json();
    cachedTopics.forEach((topic) => {
      topicKeywordsCache.set(topic.id, topic.keywords || []);
    });
    return cachedTopics;
  } catch {
    return [];
  }
}

export function classifyText(text: string): TopicMatch[] {
  const normalizedText = text.toLowerCase();
  const matches: TopicMatch[] = [];

  for (const [topicId, keywords] of topicKeywordsCache.entries()) {
    let matchCount = 0;
    for (const keyword of keywords) {
      const regex = new RegExp(`\\b${keyword.toLowerCase()}\\b`, "gi");
      const found = normalizedText.match(regex);
      if (found) {
        matchCount += found.length;
      }
    }
    if (matchCount > 0) {
      matches.push({ topicId, count: matchCount });
    }
  }

  return matches.sort((a, b) => b.count - a.count);
}

export async function reportInterests(matches: TopicMatch[]): Promise<void> {
  for (const match of matches) {
    try {
      await apiRequest("POST", "/api/user-interests/increment", {
        topicId: match.topicId,
        increment: match.count,
      });
    } catch (error) {
      console.error("Failed to report interest:", error);
    }
  }
}

export async function analyzeConversation(messages: string[]): Promise<void> {
  if (cachedTopics.length === 0) {
    await loadTopics();
  }

  const combinedText = messages.join(" ");
  const matches = classifyText(combinedText);
  
  if (matches.length > 0) {
    await reportInterests(matches);
  }
}

export async function analyzeMessage(message: string): Promise<void> {
  if (cachedTopics.length === 0) {
    await loadTopics();
  }

  const matches = classifyText(message);
  
  if (matches.length > 0) {
    await reportInterests(matches);
  }
}

export function getTopicName(topicId: string): string | undefined {
  return cachedTopics.find((t) => t.id === topicId)?.name;
}

export async function trackSession(): Promise<void> {
  try {
    await apiRequest("POST", "/api/user-sessions/online", {});
  } catch (error) {
    console.error("Failed to track session:", error);
  }
}

let sessionTracked = false;

export async function initializeInterestTracking(): Promise<void> {
  await loadTopics();
  
  if (!sessionTracked) {
    await trackSession();
    sessionTracked = true;
  }
}
