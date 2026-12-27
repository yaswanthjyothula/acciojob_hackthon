/**
 * The two public test logins, as published in the README. Everyone shares them, so the server
 * never lets anybody change their name, password or two-step login.
 */
export const TEST_LOGINS = {
  fan: { email: "fan@krikbuzz.test", password: "fan-pass-2026" },
  admin: { email: "admin@krikbuzz.test", password: "admin-pass-2026" },
} as const;
