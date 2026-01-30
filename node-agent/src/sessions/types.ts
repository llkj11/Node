export type SessionMessage = {
  role: "user" | "assistant" | "tool" | "system";
  content: string;
  timestamp?: number;
};

export type SessionRecord = {
  sessionKey: string;
  messages: SessionMessage[];
};
