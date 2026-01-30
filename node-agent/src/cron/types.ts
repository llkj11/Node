export type CronJob = {
  id: string;
  schedule: string;
  payload: Record<string, unknown>;
};

export type CronStore = {
  list: () => Promise<CronJob[]>;
  upsert: (job: CronJob) => Promise<void>;
  remove: (id: string) => Promise<void>;
};
