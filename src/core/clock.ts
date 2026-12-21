/** Today in the shop's timezone as an ISO date. Shops run on Addis Ababa time (UTC+3), not the server's. */
export const today = (): string => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Addis_Ababa" });
