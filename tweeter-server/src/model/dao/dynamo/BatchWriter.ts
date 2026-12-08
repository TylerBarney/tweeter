// AI-assisted: see AI-ATTRIBUTION.md
import { BatchWriteCommand, DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { Chunker } from "../../Chunker";
import type { DynamoItem } from "./DynamoDao";

const ATTEMPT_CAP = 80;
const INITIAL_RETRY_DELAY_MS = 10;
const RETRY_DELAY_STEP_MS = 100;
const MAX_RETRY_DELAY_MS = 1000;

export class BatchWriter {
  public constructor(
    private readonly client: DynamoDBDocumentClient,
    private readonly chunker: Chunker<DynamoItem>,
  ) {}

  public async put(tableName: string, items: readonly DynamoItem[]): Promise<void> {
    let attempts = 0;
    let delayMs = INITIAL_RETRY_DELAY_MS;

    for (const group of this.chunker.split(items)) {
      let pending: DynamoItem[] = [...group];

      while (pending.length > 0) {
        attempts += 1;
        if (attempts > ATTEMPT_CAP) {
          throw new Error("Batch write exceeded the attempt cap");
        }

        try {
          const result = await this.client.send(
            new BatchWriteCommand({
              RequestItems: {
                [tableName]: pending.map((item) => ({
                  PutRequest: { Item: item },
                })),
              },
            }),
          );
          pending = (result.UnprocessedItems?.[tableName] ?? []).flatMap(
            (entry) => {
              const item = entry.PutRequest?.Item;
              return item === undefined ? [] : [item as DynamoItem];
            },
          );
        } catch (error) {
          if (errorName(error) !== "ProvisionedThroughputExceededException") {
            throw error;
          }
        }

        if (pending.length > 0) {
          await pause(delayMs);
          delayMs = Math.min(delayMs + RETRY_DELAY_STEP_MS, MAX_RETRY_DELAY_MS);
        }
      }
    }
  }
}

function errorName(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }

  const name = (error as { name?: unknown }).name;
  return typeof name === "string" ? name : undefined;
}

function pause(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}
