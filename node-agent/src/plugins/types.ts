export type Plugin = {
  id: string;
  register: () => Promise<void>;
};
