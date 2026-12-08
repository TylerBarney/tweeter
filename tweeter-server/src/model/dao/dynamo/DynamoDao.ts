// AI-assisted: see AI-ATTRIBUTION.md
import { User } from "tweeter-shared";
import {
  BatchGetCommand,
  BatchWriteCommand,
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { Chunker } from "../../Chunker";
import { DataPage } from "../DataPage";

export type DynamoItem = Record<string, unknown>;

const BATCH_WRITE_LIMIT = 25;
const BATCH_GET_LIMIT = 100;
const BATCH_WRITE_ATTEMPT_CAP = 80;
const INITIAL_RETRY_DELAY_MS = 10;
const RETRY_DELAY_STEP_MS = 100;
const MAX_RETRY_DELAY_MS = 1000;

type QueryPageOptions<T> = {
  tableName: string;
  indexName?: string;
  partitionKey: string;
  partitionValue: string;
  sortKey: string;
  limit: number;
  startSortValue?: string | number;
  scanIndexForward?: boolean;
  mapItem: (item: DynamoItem) => T;
};

export abstract class DynamoDao {
  private readonly writeChunker = new Chunker<DynamoItem>(BATCH_WRITE_LIMIT);
  private readonly readChunker = new Chunker<DynamoItem>(BATCH_GET_LIMIT);

  protected constructor(protected readonly client: DynamoDBDocumentClient) {}

  protected async queryPage<T>(
    options: QueryPageOptions<T>,
  ): Promise<DataPage<T>> {
    const page = await this.sendQuery(options);
    return new DataPage(page.values, page.lastKey !== undefined);
  }

  protected async eachQueryPage<T>(
    options: QueryPageOptions<T>,
    visit: (values: T[]) => Promise<void>,
  ): Promise<void> {
    let startKey: Record<string, unknown> | undefined;
    do {
      const page = await this.sendQuery(options, startKey);
      if (page.values.length > 0) {
        await visit(page.values);
      }
      options = { ...options, startSortValue: undefined };
      startKey = page.lastKey;
    } while (startKey !== undefined);
  }

  private async sendQuery<T>(
    options: QueryPageOptions<T>,
    exclusiveStartKey?: Record<string, unknown>,
  ): Promise<{ values: T[]; lastKey?: Record<string, unknown> }> {
    const result = await this.client.send(
      new QueryCommand({
        TableName: options.tableName,
        ...(options.indexName === undefined
          ? {}
          : { IndexName: options.indexName }),
        KeyConditionExpression: "#pk = :pk",
        ExpressionAttributeNames: { "#pk": options.partitionKey },
        ExpressionAttributeValues: { ":pk": options.partitionValue },
        Limit: options.limit,
        ScanIndexForward: options.scanIndexForward ?? true,
        ...this.startKey(options, exclusiveStartKey),
      }),
    );

    return {
      values: (result.Items ?? []).map((item) =>
        options.mapItem(item as DynamoItem),
      ),
      lastKey: result.LastEvaluatedKey as Record<string, unknown> | undefined,
    };
  }

  private startKey<T>(
    options: QueryPageOptions<T>,
    exclusiveStartKey?: Record<string, unknown>,
  ): { ExclusiveStartKey?: Record<string, unknown> } {
    if (exclusiveStartKey !== undefined) {
      return { ExclusiveStartKey: exclusiveStartKey };
    }

    if (options.startSortValue === undefined) {
      return {};
    }

    return {
      ExclusiveStartKey: {
        [options.partitionKey]: options.partitionValue,
        [options.sortKey]: options.startSortValue,
      },
    };
  }

  protected async getItem(
    tableName: string,
    key: DynamoItem,
  ): Promise<DynamoItem | undefined> {
    const result = await this.client.send(
      new GetCommand({
        TableName: tableName,
        Key: key,
      }),
    );

    return result.Item as DynamoItem | undefined;
  }

  protected toUser(item: DynamoItem): User {
    return new User(
      String(item.firstName),
      String(item.lastName),
      String(item.alias),
      String(item.imageUrl),
    );
  }

  protected putItem(
    tableName: string,
    item: DynamoItem,
    condition?: string,
    names?: Record<string, string>,
  ): Promise<boolean> {
    return this.write(() =>
      this.client.send(
        new PutCommand({
          TableName: tableName,
          Item: item,
          ...(condition === undefined
            ? {}
            : { ConditionExpression: condition }),
          ...(names === undefined ? {} : { ExpressionAttributeNames: names }),
        }),
      ),
    );
  }

  protected updateItem(
    tableName: string,
    key: DynamoItem,
    options: {
      expression: string;
      names?: Record<string, string>;
      values?: DynamoItem;
      condition?: string;
    },
  ): Promise<boolean> {
    return this.write(() =>
      this.client.send(
        new UpdateCommand({
          TableName: tableName,
          Key: key,
          UpdateExpression: options.expression,
          ...(options.names === undefined
            ? {}
            : { ExpressionAttributeNames: options.names }),
          ...(options.values === undefined
            ? {}
            : { ExpressionAttributeValues: options.values }),
          ...(options.condition === undefined
            ? {}
            : { ConditionExpression: options.condition }),
        }),
      ),
    );
  }

  protected async deleteItem(
    tableName: string,
    key: DynamoItem,
  ): Promise<void> {
    await this.client.send(
      new DeleteCommand({
        TableName: tableName,
        Key: key,
      }),
    );
  }

  private async write(send: () => Promise<unknown>): Promise<boolean> {
    try {
      await send();
      return true;
    } catch (error) {
      if (this.errorName(error) === "ConditionalCheckFailedException") {
        return false;
      }

      throw error;
    }
  }

  protected errorName(error: unknown): string | undefined {
    if (typeof error !== "object" || error === null) {
      return undefined;
    }

    const name = (error as { name?: unknown }).name;
    return typeof name === "string" ? name : undefined;
  }

  protected async usersByAlias(
    tableName: string,
    aliases: string[],
  ): Promise<Map<string, User>> {
    const unique = [...new Set(aliases)];
    if (unique.length === 0) {
      return new Map();
    }

    const items =
      unique.length === 1
        ? [await this.getItem(tableName, { alias: unique[0] })].filter(
            (item): item is DynamoItem => item !== undefined,
          )
        : await this.batchGet(
            tableName,
            unique.map((alias) => ({ alias })),
          );

    return new Map(items.map((item) => [String(item.alias), this.toUser(item)]));
  }

  protected async mapWithUsers<T, R>(
    usersTable: string,
    items: T[],
    aliasOf: (item: T) => string,
    build: (item: T, user: User) => R,
  ): Promise<R[]> {
    const users = await this.usersByAlias(usersTable, items.map(aliasOf));
    return items.flatMap((item) => {
      const user = users.get(aliasOf(item));
      return user === undefined ? [] : [build(item, user)];
    });
  }

  protected async batchWrite(
    tableName: string,
    items: DynamoItem[],
  ): Promise<void> {
    let attempts = 0;
    let delayMs = INITIAL_RETRY_DELAY_MS;

    for (const group of this.writeChunker.split(items)) {
      let request = group.map((item) => ({
        PutRequest: { Item: item },
      }));

      while (request.length > 0) {
        attempts += 1;
        if (attempts > BATCH_WRITE_ATTEMPT_CAP) {
          throw new Error("Batch write exceeded the attempt cap");
        }

        try {
          const result = await this.client.send(
            new BatchWriteCommand({
              RequestItems: { [tableName]: request },
            }),
          );
          request = (result.UnprocessedItems?.[tableName] ??
            []) as typeof request;
        } catch (error) {
          if (this.errorName(error) !== "ProvisionedThroughputExceededException") {
            throw error;
          }
        }

        if (request.length > 0) {
          await this.pause(delayMs);
          delayMs = Math.min(delayMs + RETRY_DELAY_STEP_MS, MAX_RETRY_DELAY_MS);
        }
      }
    }
  }

  private pause(milliseconds: number): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, milliseconds);
    });
  }

  protected async batchGet(
    tableName: string,
    keys: DynamoItem[],
  ): Promise<DynamoItem[]> {
    const items: DynamoItem[] = [];

    for (const group of this.readChunker.split(keys)) {
      let request: DynamoItem[] = group;

      while (request.length > 0) {
        const result = await this.client.send(
          new BatchGetCommand({
            RequestItems: {
              [tableName]: { Keys: request },
            },
          }),
        );

        items.push(...((result.Responses?.[tableName] ?? []) as DynamoItem[]));
        request = (result.UnprocessedKeys?.[tableName]?.Keys ??
          []) as DynamoItem[];
      }
    }

    return items;
  }
}
