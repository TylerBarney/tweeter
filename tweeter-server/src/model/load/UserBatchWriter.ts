// AI-assisted: see AI-ATTRIBUTION.md
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { Chunker } from "../Chunker";
import { BatchWriter } from "../dao/dynamo/BatchWriter";
import { DynamoItem } from "../dao/dynamo/DynamoDao";

const BATCH_SIZE = 25;

export interface BatchUser {
  readonly alias: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly imageUrl: string;
  readonly followerCount: number;
  readonly followeeCount: number;
}

export class UserBatchWriter {
  private readonly writer: BatchWriter;

  public constructor(
    client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {
    this.writer = new BatchWriter(client, new Chunker<DynamoItem>(BATCH_SIZE));
  }

  public put(users: readonly BatchUser[], passwordHash: string): Promise<void> {
    return this.writer.put(
      this.tableName,
      users.map((user) => ({
        alias: user.alias,
        firstName: user.firstName,
        lastName: user.lastName,
        imageUrl: user.imageUrl,
        passwordHash,
        followerCount: user.followerCount,
        followeeCount: user.followeeCount,
      })),
    );
  }
}
