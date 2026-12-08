# Status fan-out

A post writes the author's story, then sends one SQS message. Follower feeds are filled by a second queue. The post request returns after the story write and that first send. The flow is described here and wired in `terraform/queue.tf` and `terraform/lambda.tf`.

## Post

`PostStatus` (`lambda/status/PostStatusLambda.handler`, timeout 15 seconds) authorizes the token and calls `StatusService.postStatus`. That writes one `tweeter-story` item and calls `statusQueue.sendPost`. The body is `{ post, timestamp, authorAlias }`. It carries no token, name, or image. This Lambda does not query followers and does not write `tweeter-feed`.

The queue is `tweeter-post-status`. Long polling is 20 seconds. The visibility timeout is 360 seconds. After 3 receives a message moves to `tweeter-post-status-dlq`.

## Fan-out

`PostStatusFanOut` (`lambda/status/PostStatusFanOutLambda.handler`, timeout 60 seconds) is triggered by `tweeter-post-status`. There is no API Gateway route. The event source uses batch size 1 and maximum concurrency 2, and the handler reports `batchItemFailures`.

For each record, `StatusService.enqueueFeedUpdates` calls `FollowDao.getFollowerAliasPages`. That queries the `followers` index in pages of 1,000 aliases. The service builds one feed-update message per page:

```
{ post, timestamp, authorAlias, followerAliases }
```

`followerAliases` holds 1 to 1,000 aliases. `sendFeedUpdates` sends those messages to `tweeter-feed-updates` with `SendMessageBatch`, at most 10 messages per call. Ten thousand followers are 10 messages, which is one batch. An author with no followers sends nothing. This Lambda does not write the story or the feed.

## Feed writer

`UpdateFeeds` (`lambda/status/UpdateFeedsLambda.handler`, timeout 90 seconds) is triggered by `tweeter-feed-updates`. There is no API Gateway route. The event source uses batch size 1 and maximum concurrency 2. The queue's visibility timeout is 540 seconds. After 3 receives a message moves to `tweeter-feed-updates-dlq`.

`StatusService.writeFeedUpdate` builds `new Status(post, new User("", "", authorAlias, ""), timestamp)` and calls `feedDao.put` with the whole alias list. The empty name and image are enough because the feed item stores `post`, `timestamp`, and `authorAlias`. This Lambda does not read the users, story, follows, or feed tables.

`DynamoDao.batchWrite` splits that list with `Chunker` into groups of 25, the `BatchWriteItem` limit. Unprocessed items and `ProvisionedThroughputExceededException` wait 10 ms, then 100 ms more on each retry, up to 1 second. The whole write stops after 80 attempts. Putting the same key again overwrites the same post.

Two feed writers at concurrency 2 share the table's write capacity. Feed write stays at or below 100 WCU. The committed Terraform value is 10. Raise it to 100 only for the pass-off check, then put it back. Do not leave feed write at 100.

## Reads

`GetStories` queries `tweeter-story` and can see the post as soon as `PostStatus` returns. `GetFeed` queries `tweeter-feed` for rows already written. It does not look up who the viewer follows now. A person who followed after the post has no row. A person who unfollowed keeps rows written while they followed.
