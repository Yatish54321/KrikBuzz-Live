export function authRateLimit(max = 10, windowMs = 60000) {
  const attempts = new Map();
  return (req, res, next) => {
    const now = Date.now();
    for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key);
    const ip = req.ip || "unknown";
    let entry = attempts.get(ip);
    if (!entry) {
      if (attempts.size >= 10000) return res.status(429).json({ error: "Please try again later" });
      entry = { count: 0, until: now + windowMs }; attempts.set(ip, entry);
    }
    if (entry.count >= max) {
      res.set("Retry-After", String(Math.ceil((entry.until - now) / 1000)));
      return res.status(429).json({ error: "Too many attempts. Try again in a minute." });
    }
    entry.count++; next();
  };
}
