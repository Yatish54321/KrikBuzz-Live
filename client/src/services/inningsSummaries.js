function valid(summary) {
  return summary && Number.isSafeInteger(summary.sequence) && Array.isArray(summary.highlights) && summary.highlights.length === 3 && summary.highlights.every(line => typeof line === "string" && line.length > 0);
}
export function mergeInningsSummaries(previous, incoming) {
  const bySequence = new Map(previous.filter(valid).map(item => [item.sequence, item]));
  for (const item of incoming.filter(valid)) {
    const old = bySequence.get(item.sequence);
    if (!old || old.mode !== "gemini" || item.mode === "gemini") bySequence.set(item.sequence, item);
  }
  return Array.from(bySequence.values()).sort((a,b) => a.sequence-b.sequence).slice(-2);
}
