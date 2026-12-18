// The HSMS session (device) id a headless line uses when DEVICE_ID is not set.
// It becomes the line's equipment id in the MES (LINE-NN), so lines started
// with identical settings (`docker compose up --scale line=N`) must not pick
// the same one. Drawn from the whole session id range: 0xFFFF is reserved for
// HSMS control messages. (It used to be 1-99: with five lines, two shared an
// id about 10% of the time and the MES merged them into one tool.)

export const DEVICE_ID_MIN = 1;
export const DEVICE_ID_MAX = 0xfffe;

export function randomDeviceId(rand: () => number = Math.random): number {
  return DEVICE_ID_MIN + Math.floor(rand() * (DEVICE_ID_MAX - DEVICE_ID_MIN + 1));
}
