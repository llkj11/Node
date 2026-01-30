import fs from "node:fs";
import path from "node:path";
import type { CronJob, CronStore } from "./types.js";

export type CronStoreOptions = {
  jobsFile: string;
};

export function createCronStore(options: CronStoreOptions): CronStore {
  const jobsFile = options.jobsFile;

  return {
    async list() {
      return readJobs();
    },
    async upsert(job) {
      const jobs = readJobs();
      const index = jobs.findIndex((entry) => entry.id === job.id);
      if (index >= 0) jobs[index] = job;
      else jobs.push(job);
      writeJobs(jobs);
    },
    async remove(id) {
      const jobs = readJobs().filter((job) => job.id !== id);
      writeJobs(jobs);
    }
  };

  function readJobs(): CronJob[] {
    if (!fs.existsSync(jobsFile)) return [];
    const raw = fs.readFileSync(jobsFile, "utf8");
    if (!raw.trim()) return [];
    return JSON.parse(raw) as CronJob[];
  }

  function writeJobs(jobs: CronJob[]): void {
    ensureDir();
    fs.writeFileSync(jobsFile, `${JSON.stringify(jobs, null, 2)}\n`, "utf8");
  }

  function ensureDir(): void {
    const dir = path.dirname(jobsFile);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }
}
