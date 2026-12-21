import type { Config } from "@netlify/functions";
import { dailyAlerts } from "../../src/jobs/jobs";

export default async () => console.log(await dailyAlerts());
export const config: Config = { schedule: "30 5 * * *" }; // 08:30 Addis Ababa
