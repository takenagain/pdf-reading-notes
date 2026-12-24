// Runs jobs one after another. A job that fails is reported, and the jobs after it still run: one failed
// save must not stop the saves and the colour changes that come later.
export class JobQueue {
  private tail: Promise<void> = Promise.resolve();

  constructor(private readonly report: (error: unknown) => void) {}

  add(job: () => Promise<unknown>): void {
    this.tail = this.tail.then(job).then(
      () => undefined,
      (error: unknown) => this.report(error),
    );
  }
}
