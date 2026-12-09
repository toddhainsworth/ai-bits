/** The path a step lands on, held at either end; from no path it starts at the first. */
export const steppedPath = (paths: readonly string[], current: string | undefined, step: 1 | -1): string | undefined => {
  const at = current === undefined ? -1 : paths.indexOf(current)
  if (at === -1) return paths[0]

  return paths[Math.min(paths.length - 1, Math.max(0, at + step))]
}
