import type { Config } from "@netlify/functions";
import { handleApi } from "../../src/http/router";

export default (req: Request) => handleApi(req);
export const config: Config = { path: "/api/*" };
