import type { JobName } from "./jobs";

/** UTC cron expressions. Netlify reads the literals in netlify/functions/*.mts; the Docker server reads this table. A test keeps the two in sync. */
export const SCHEDULES: Record<JobName, string> = {
  "daily-reminders": "0 5 * * *", // 08:00 Addis Ababa (UTC+3)
  "weekly-summary": "0 5 * * 1", // Monday 08:00
  "daily-alerts": "30 5 * * *", // 08:30
  "nightly-sheets-sync": "0 21 * * *", // midnight
};
