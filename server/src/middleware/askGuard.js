// Public Ask is intentionally guest-accessible. Bound expensive work per
// socket IP and across this server instance without trusting forwarded headers.
// The caller releases only after work settles, so disconnects do not free slots early.
export function createAskGuard({ perIpLimit = 12, globalLimit = 60, windowMs = 60000, maxConcurrent = 4, now = Date.now } = {}) {
  const clients = new Map();
  let global = { count: 0, until: 0 };
  let active = 0;
  const reject = (until, time, error) => ({
    retryAfter: Math.max(1, Math.ceil((until - time) / 1000)), error
  });
  return {
    acquire(ip) {
      const time = now();
      if (global.until <= time) global = { count: 0, until: time + windowMs };
      // Only accepted requests add client entries, so their number is bounded
      // by the global budget and expired entries are removed on acquisition.
      for (const [key, value] of clients) if (value.until <= time) clients.delete(key);
      const key = ip || "unknown";
      const entry = clients.get(key) || { count: 0, until: time + windowMs };
      if (entry.count >= perIpLimit)
        return reject(entry.until, time, "Too many questions. Please try again shortly.");
      if (global.count >= globalLimit)
        return reject(global.until, time, "Ask the Match is busy. Please try again shortly.");
      if (active >= maxConcurrent)
        return { retryAfter: 2, error: "Ask the Match is busy. Please try again shortly." };
      clients.set(key, entry);
      entry.count++;
      global.count++;
      active++;
      let released = false;
      return {
        release() {
          if (released) return;
          released = true;
          active--;
        }
      };
    }
  };
}
export const askGuard = createAskGuard();
