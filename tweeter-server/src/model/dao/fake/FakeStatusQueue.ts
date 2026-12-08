// AI-assisted: see AI-ATTRIBUTION.md
import {
  FeedUpdateMessage,
  PostedStatusMessage,
  StatusQueue,
} from "../../queue/StatusQueue";

export class FakeStatusQueue implements StatusQueue {
  public readonly postedMessages: PostedStatusMessage[] = [];
  public readonly feedMessages: FeedUpdateMessage[] = [];

  public async sendPost(message: PostedStatusMessage): Promise<void> {
    this.postedMessages.push(message);
  }

  public async sendFeedUpdates(
    messages: readonly FeedUpdateMessage[],
  ): Promise<void> {
    this.feedMessages.push(...messages);
  }
}
