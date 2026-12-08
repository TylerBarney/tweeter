// AI-assisted: see AI-ATTRIBUTION.md
import "isomorphic-fetch";
import {
  anything,
  capture,
  instance,
  mock,
  spy,
  verify,
  when,
} from "@typestrong/ts-mockito";
import {
  PostStatusPresenter,
  PostStatusView,
} from "../../src/presenter/PostStatusPresenter";
import { alias, createLiveApi, uniqueSuffix } from "../integration/liveApi";

jest.setTimeout(90000);

const api = createLiveApi();

afterAll(async () => {
  await api.cleanup();
});

describe("PostStatusPresenter integration", () => {
  it("posts a status and reads that status back from the story", async () => {
    const registered = await api.registerUser(
      alias("poster", uniqueSuffix()),
      "Ada",
      "Lovelace",
    );
    const [user, authToken] = await api.serverFacade.login({
      alias: registered.user.alias,
      password: "password",
    });

    try {
      const view = mock<PostStatusView>();
      when(view.displayInfoMessage(anything(), anything())).thenReturn(
        "toastId",
      );
      const presenter = new PostStatusPresenter(instance(view));
      const presenterSpy = spy(presenter);
      const serviceSpy = spy(presenter.service);
      when(presenterSpy.service).thenReturn(instance(serviceSpy));

      await instance(presenterSpy).submitPost(
        "integration post",
        user,
        authToken,
      );

      verify(view.displayInfoMessage("Successfully Posted!", 2000)).once();
      const [, posted] = capture(serviceSpy.postStatus).last();
      const [items] = await instance(serviceSpy).loadMoreStoryItems(
        authToken,
        user.alias,
        10,
        null,
      );
      const story = items[0];

      expect(story.post).toEqual(posted.post);
      expect(story.timestamp).toEqual(posted.timestamp);
      expect(story.user.alias).toEqual(posted.user.alias);
      expect(story.user.firstName).toEqual(posted.user.firstName);
      expect(story.user.lastName).toEqual(posted.user.lastName);
      expect(story.user.imageUrl).toEqual(posted.user.imageUrl);
    } finally {
      await api.serverFacade.logout({ token: authToken.token });
    }
  });
});
