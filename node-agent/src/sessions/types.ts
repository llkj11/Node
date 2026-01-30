export type SessionMessage = {
  role: "user" | "assistant" | "tool" | "system";
  content: string;
};

export type SessionRecord = {
  sessionKey: string;
  messages: SessionMessage[];
};
