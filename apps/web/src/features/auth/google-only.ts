/**
 * People sign in with Google only. The password form stays for the system account, at
 * `/login?password`, and for a build without Google (local work and the browser tests).
 */
export const googleOn = (): boolean => !!import.meta.env.VITE_GOOGLE_CLIENT_ID;
