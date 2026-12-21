import type { Config } from "@netlify/functions";
import { weeklySummary } from "../../src/jobs/jobs";

export default async () => console.log(await weeklySummary());
export const config: Config = { schedule: "0 5 * * 1" }; // Monday 08:00 Addis Ababa
