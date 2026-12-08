// AI-assisted: see AI-ATTRIBUTION.md
import { PostedStatusMessage } from "../../model/queue/StatusQueue";
import { StatusService } from "../../model/service/StatusService";

interface PostStatusFanOutEvent {
  Records: { body: string; messageId: string }[];
}

export const handler = async (event: PostStatusFanOutEvent) => {
  const batchItemFailures: { itemIdentifier: string }[] = [];

  for (const record of event.Records) {
    try {
      const posted = JSON.parse(record.body) as PostedStatusMessage;
      await new StatusService().enqueueFeedUpdates(posted);
    } catch {
      batchItemFailures.push({ itemIdentifier: record.messageId });
    }
  }

  return { batchItemFailures };
};
