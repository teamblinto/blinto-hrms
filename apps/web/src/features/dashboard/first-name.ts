/** "Ana" from "Md Ana Rahman" (home.js:59). */
export const firstName = (fullName: string): string =>
  fullName.replace(/^Md /, '').split(' ')[0] ?? fullName;
