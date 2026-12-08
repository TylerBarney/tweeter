// AI-assisted: see AI-ATTRIBUTION.md

export class Chunker<T> {
  public constructor(private readonly size: number) {}

  public split(items: readonly T[]): T[][] {
    const groups: T[][] = [];

    for (let start = 0; start < items.length; start += this.size) {
      groups.push(items.slice(start, start + this.size));
    }

    return groups;
  }
}
