// AI-assisted: see AI-ATTRIBUTION.md
import {
  SendMessageBatchCommand,
  SendMessageCommand,
  SQSClient,
} from "@aws-sdk/client-sqs";
import { Chunker } from "../Chunker";
import { requireEnv } from "../dao/dynamo/documentClient";
import { lazy } from "../dao/dynamo/lazy";
import {
  FeedUpdateMessage,
  PostedStatusMessage,
  StatusQueue,
} from "./StatusQueue";

const getSqsClient = lazy(() => new SQSClient({}));

export class SqsStatusQueue implements StatusQueue {
  private static readonly feedUpdateBatchLimit = 10;

  private readonly feedUpdateChunker = new Chunker<FeedUpdateMessage>(
    SqsStatusQueue.feedUpdateBatchLimit,
  );
  private readonly postStatusQueueUrl: string;
  private readonly feedUpdateQueueUrl: string;

  public constructor(private readonly client = getSqsClient()) {
    this.postStatusQueueUrl = requireEnv("POST_STATUS_QUEUE_URL");
    this.feedUpdateQueueUrl = requireEnv("FEED_UPDATE_QUEUE_URL");
  }

  public async sendPost(message: PostedStatusMessage): Promise<void> {
    await this.client.send(
      new SendMessageCommand({
        QueueUrl: this.postStatusQueueUrl,
        MessageBody: JSON.stringify(message),
      }),
    );
  }

  public async sendFeedUpdates(
    messages: readonly FeedUpdateMessage[],
  ): Promise<void> {
    for (const batch of this.feedUpdateChunker.split(messages)) {
      const result = await this.client.send(
        new SendMessageBatchCommand({
          QueueUrl: this.feedUpdateQueueUrl,
          Entries: batch.map((message, index) => ({
            Id: String(index),
            MessageBody: JSON.stringify(message),
          })),
        }),
      );

      const failed = result.Failed ?? [];
      if (failed.length > 0) {
        throw new Error(
          `Failed to send feed updates: ${failed
            .map((entry) => entry.Message ?? entry.Code ?? "unknown failure")
            .join("; ")}`,
        );
      }
    }
  }
}
