// AI-assisted: see AI-ATTRIBUTION.md
import { FeedUpdateMessage } from "../../model/queue/StatusQueue";
import { StatusService } from "../../model/service/StatusService";

interface UpdateFeedsEvent {
  Records: { body: string; messageId: string }[];
}

export const handler = async (event: UpdateFeedsEvent) => {
  const batchItemFailures: { itemIdentifier: string }[] = [];

  for (const record of event.Records) {
    try {
      const update = JSON.parse(record.body) as FeedUpdateMessage;
      await new StatusService().writeFeedUpdate(update);
    } catch {
      batchItemFailures.push({ itemIdentifier: record.messageId });
    }
  }

  return { batchItemFailures };
};
