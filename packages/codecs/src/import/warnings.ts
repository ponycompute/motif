/** Collects import warnings in the order they were first raised, without repeats. */
export class ImportWarnings {
  readonly #messages = new Set<string>();

  add(message: string): void {
    this.#messages.add(message);
  }

  list(): string[] {
    return [...this.#messages];
  }
}
