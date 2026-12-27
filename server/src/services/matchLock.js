let tail = Promise.resolve();
// One ordered queue for a ball and a prediction, preventing a boundary race.
export function withMatchLock(task) {
  const result = tail.then(task);
  tail = result.catch(() => {});
  return result;
}
