// AI-assisted: see AI-ATTRIBUTION.md
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { Chunker } from "../Chunker";
import { BatchWriter } from "../dao/dynamo/BatchWriter";
import { DynamoItem } from "../dao/dynamo/DynamoDao";

const BATCH_SIZE = 25;

export class FollowBatchWriter {
  private readonly writer: BatchWriter;

  public constructor(
    client: DynamoDBDocumentClient,
    private readonly tableName: string,
  ) {
    this.writer = new BatchWriter(client, new Chunker<DynamoItem>(BATCH_SIZE));
  }

  public put(
    followeeAlias: string,
    followerAliases: readonly string[],
  ): Promise<void> {
    return this.writer.put(
      this.tableName,
      followerAliases.map((followerAlias) => ({
        followerAlias,
        followeeAlias,
      })),
    );
  }
}
