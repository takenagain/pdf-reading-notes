// A list of listeners for one kind of event.
export class Signal<T = void> {
  private readonly listeners = new Set<(value: T) => void>();

  // Returns the function that stops listening.
  on(listener: (value: T) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  emit(value: T): void {
    for (const listener of [...this.listeners]) listener(value);
  }
}
