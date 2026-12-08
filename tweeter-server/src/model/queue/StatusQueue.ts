// AI-assisted: see AI-ATTRIBUTION.md

export interface PostedStatusMessage {
  readonly post: string;
  readonly timestamp: number;
  readonly authorAlias: string;
}

export interface FeedUpdateMessage extends PostedStatusMessage {
  readonly followerAliases: readonly string[];
}

export interface StatusQueue {
  sendPost(message: PostedStatusMessage): Promise<void>;

  sendFeedUpdates(messages: readonly FeedUpdateMessage[]): Promise<void>;
}
