import type { Config } from "@netlify/functions";
import { nightlySheetsSync } from "../../src/jobs/jobs";

export default async () => console.log(await nightlySheetsSync());
export const config: Config = { schedule: "0 21 * * *" }; // midnight Addis Ababa
