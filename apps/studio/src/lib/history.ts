/**
 * Undo/redo over immutable snapshots. Edits that arrive in quick succession under the same
 * `group` (typing in one field, dragging a colour picker) collapse into one undo step.
 */
export interface Commit<T> {
  value: T;
  group?: string;
  at?: number;
}

export class History<T> {
  private past: T[] = [];
  private future: T[] = [];
  private lastGroup: string | undefined;
  private lastAt = 0;
  private listeners = new Set<(value: T) => void>();

  constructor(
    private current: T,
    private readonly limit = 100,
    private readonly mergeMs = 800,
  ) {}

  get value(): T {
    return this.current;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  subscribe(fn: (value: T) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  commit({ value, group, at = Date.now() }: Commit<T>): void {
    if (value === this.current) return;
    const merge = group !== undefined && group === this.lastGroup && at - this.lastAt <= this.mergeMs;
    if (!merge) {
      this.past.push(this.current);
      if (this.past.length > this.limit) this.past.shift();
    }
    this.future = [];
    this.current = value;
    this.lastGroup = group;
    this.lastAt = at;
    this.emit();
  }

  /** Replace the value without creating an undo step (e.g. selecting a page). */
  replace(value: T): void {
    this.current = value;
    this.emit();
  }

  undo(): boolean {
    const prev = this.past.pop();
    if (prev === undefined) return false;
    this.future.push(this.current);
    this.current = prev;
    this.lastGroup = undefined;
    this.emit();
    return true;
  }

  redo(): boolean {
    const next = this.future.pop();
    if (next === undefined) return false;
    this.past.push(this.current);
    this.current = next;
    this.lastGroup = undefined;
    this.emit();
    return true;
  }

  private emit(): void {
    for (const fn of this.listeners) fn(this.current);
  }
}
