import mongoose from "mongoose";

// A durable unique slot prevents background calls from exhausting the shared
// free daily quota, even when a deployment restarts or two instances overlap.
// Commentary: one per 10 min (144/day); innings highlights: one per 30 min
// (48/day). User-facing Ask and moderation are not subject to these slots.
export function createPacedBackgroundBudget({ kind, intervalMs, now = Date.now, reserve, getGenerator }) {
  let lastSlot = null;
  const slot = () => Math.floor(now() / intervalMs);
  return {
    available: () => slot() !== lastSlot && Boolean(getGenerator()),
    claim: () => {
      const s = slot(), generator = getGenerator();
      if (s === lastSlot || !generator) return null;
      lastSlot = s;
      return async (...args) => {
        if (!(await reserve(kind + ":" + s))) throw new Error("Background AI budget slot already used");
        return generator(...args);
      };
    }
  };
}

export async function reserveBackgroundSlot(id) {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) return false;
  try {
    await mongoose.connection.db.collection("ai_background_slots").insertOne({ _id: id, createdAt: new Date() });
    return true;
  } catch { return false; } // Fail closed: never spend quota if reservation cannot be persisted.
}
