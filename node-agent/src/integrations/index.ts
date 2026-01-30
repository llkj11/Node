export type Integration = {
  start: () => Promise<void>;
  stop: () => Promise<void>;
};
