// AI-assisted: see AI-ATTRIBUTION.md
import { Status, StatusDto, User } from "tweeter-shared";
import { FollowDao } from "../dao/FollowDao";
import { StatusDao } from "../dao/StatusDao";
import { FeedUpdateMessage, PostedStatusMessage } from "../queue/StatusQueue";
import { Service } from "./Service";

export class StatusService extends Service {
  private feedDao: StatusDao;
  private storyDao: StatusDao;
  private followDao: FollowDao;
  public constructor() {
    super();
    this.feedDao = this.factory.feedDao;
    this.storyDao = this.factory.storyDao;
    this.followDao = this.factory.followDao;
  }
  public loadMoreStoryItems(
    token: string,
    userAlias: string,
    pageSize: number,
    lastItem: StatusDto | null,
  ): Promise<[StatusDto[], boolean]> {
    return this.loadStatuses(this.storyDao, userAlias, pageSize, lastItem);
  }

  public loadMoreFeedItems(
    token: string,
    userAlias: string,
    pageSize: number,
    lastItem: StatusDto | null,
  ): Promise<[StatusDto[], boolean]> {
    return this.loadStatuses(this.feedDao, userAlias, pageSize, lastItem);
  }

  public async postStatus(token: string, newStatus: StatusDto): Promise<void> {
    const status = Status.fromDto(newStatus);
    if (status === null) {
      return;
    }

    await this.storyDao.put(status);
    await this.factory.statusQueue.sendPost({
      post: status.post,
      timestamp: status.timestamp,
      authorAlias: status.user.alias,
    });
  }

  public async enqueueFeedUpdates(posted: PostedStatusMessage): Promise<void> {
    const pages = await this.followDao.getFollowerAliasPages(posted.authorAlias);
    const updates = pages.map((followerAliases) => ({
      post: posted.post,
      timestamp: posted.timestamp,
      authorAlias: posted.authorAlias,
      followerAliases,
    }));
    if (updates.length > 0) {
      await this.factory.statusQueue.sendFeedUpdates(updates);
    }
  }

  public async writeFeedUpdate(update: FeedUpdateMessage): Promise<void> {
    const status = new Status(
      update.post,
      new User("", "", update.authorAlias, ""),
      update.timestamp,
    );
    await this.feedDao.put(status, [...update.followerAliases]);
  }

  private loadStatuses(
    dao: StatusDao,
    userAlias: string,
    pageSize: number,
    lastItem: StatusDto | null,
  ): Promise<[StatusDto[], boolean]> {
    return this.loadPage(
      () => dao.getPage(userAlias, pageSize, Status.fromDto(lastItem)),
      (status) => status.dto,
    );
  }
}
