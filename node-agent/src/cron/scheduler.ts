import cron from "node-cron";
import type { CronJob, CronStore } from "./types.js";

export type Scheduler = {
  start: () => Promise<void>;
  stop: () => Promise<void>;
  add: (job: CronJob) => Promise<void>;
  remove: (jobId: string) => Promise<void>;
};

export type SchedulerOptions = {
  store: CronStore;
  onRun: (job: CronJob) => Promise<void>;
};

export function createScheduler(options: SchedulerOptions): Scheduler {
  const tasks = new Map<string, cron.ScheduledTask>();

  return {
    async start() {
      const jobs = await options.store.list();
      for (const job of jobs) schedule(job);
    },
    async stop() {
      for (const task of tasks.values()) task.stop();
      tasks.clear();
    },
    async add(job) {
      await options.store.upsert(job);
      schedule(job);
    },
    async remove(jobId) {
      await options.store.remove(jobId);
      const task = tasks.get(jobId);
      if (task) task.stop();
      tasks.delete(jobId);
    }
  };

  function schedule(job: CronJob): void {
    if (tasks.has(job.id)) return;
    const task = cron.schedule(job.schedule, async () => {
      await options.onRun(job);
    });
    tasks.set(job.id, task);
  }
}
