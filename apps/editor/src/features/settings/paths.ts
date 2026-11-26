/**
 * A path as the user would rather read it: relative to the project when inside it, with
 * the home folder as ~ otherwise.
 */
export function shortPath(file: string, project?: string): string {
  if (project && file.startsWith(`${project}/`)) {
    return file.slice(project.length + 1);
  }
  const home = /^(\/Users\/[^/]+|\/home\/[^/]+)(?=\/)/.exec(file)?.[1];
  return home ? `~${file.slice(home.length)}` : file;
}
