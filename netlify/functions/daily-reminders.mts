import type { Config } from "@netlify/functions";
import { dailyReminders } from "../../src/jobs/jobs";

export default async () => console.log(await dailyReminders());
export const config: Config = { schedule: "0 5 * * *" }; // 08:00 Addis Ababa (UTC+3)
