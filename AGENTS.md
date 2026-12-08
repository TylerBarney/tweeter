# Tweeter

Tweeter is a simplified social app (BYU CS 340): users, short public statuses, stories, follows, and feeds. The repo is an npm workspace.

- `tweeter-shared` — domain types (`User`, `Status`, `AuthToken`, `Follow`, `PostSegment`) and `FakeData`. Anything the client and server both need lives here. Export new shared types from `tweeter-shared/src/index.ts` by name.
- `tweeter-web` — React + Vite client. Views in `src/components`, presenters in `src/presenter`, application logic in `src/model.service`.
- `tweeter-server` — Lambda handlers in `src/lambda` and server services in `src/model/service`.
- `terraform/` — the deployed API Gateway and Lambda stack.

The UI calls the deployed API through `ServerFacade` and `ClientCommunicator`. The client does not use `FakeData`. The deployed routes are POST `/followee/list`, POST `/follower/list`, POST `/followee/count`, POST `/follower/count`, POST `/follower/status`, POST `/follow`, POST `/unfollow`, POST `/user/get`, POST `/user/login`, POST `/user/register`, POST `/user/logout`, POST `/stories/list`, POST `/feed/list`, and POST `/status/post`. Those handlers call the server services, which use the DynamoDB DAOs. Posting a status writes the story and fans the feed out through SQS. The server layout is described in [reference/architecture.md](reference/architecture.md).

## Where to read more

- [reference/domain.md](reference/domain.md) — users, statuses, stories, follows, feeds
- [reference/requirements.md](reference/requirements.md) — session, status, and follow behavior, plus UI rules
- [reference/architecture.md](reference/architecture.md) — current client layers, the deployed route, and the target server and network layout
- [reference/lambda-api.md](reference/lambda-api.md) — how the Lambda and API Gateway are set up, and how to add the next function and route
- [reference/dynamoDB.md](reference/dynamoDB.md) — DynamoDB table keys, indexes, and item attributes
- [reference/status-fanout.md](reference/status-fanout.md) — the two queues that copy a new status into follower feeds

## Working in this repo

Views only display output and receive input. Presenters own validation, paging, and service calls, and update the view through a view interface. Services own data access. Presenters do not touch the DOM; services do not render UI.

Extend the existing presenter bases (`Presenter`, `MessagePresenter`, `AuthenticationPresenter`, `PagedItemPresenter`) instead of copying try/catch, auth-then-navigate, or paging logic. Page size is 10.

From `tweeter-web`: `npm start` runs the app, `npm run build` typechecks and builds, `npm test` runs Jest. After changing `tweeter-shared`, build that module, then build `tweeter-web`. Tests live in `tweeter-web/test`. Presenter tests use ts-mockito. Component tests use React Testing Library. Mock `useUserInfo` with Jest when a component under test needs a current user and auth token.

## Adding a Lambda or API route

Read [reference/lambda-api.md](reference/lambda-api.md) and copy the shape of POST `/followee/list`. Reuse the existing role, layer, function zip, REST API, and `dev` stage. Do not create a second API, role, layer, or stage, and do not switch the integration to `AWS_PROXY`. If `tweeter-server/layer.zip` or `tweeter-server/function.zip` is missing, stop and say to run `npm run package:lambda` in `tweeter-server`.

## Avoid Code Duplication at all costs

User the following patterns when writing or reviewing code in order to remove and reduce code duplication:

- Generics
- Inheritance
- Composition
- Template Method
- Pass in functions

## AI attribution

After each task that changes files, append an entry to
AI-ATTRIBUTION.md in the repository root, creating the file if it does
not exist. Use this format, with today's date:

## YYYY-MM-DD: <each file changed, with (new file) after new ones>

- Tool: <tool name>
- Task: <the task I gave you, in one or two sentences>
- Review: TODO
  Leave the Review line as TODO. I fill it in after I review the change.
  List every file you changed or created, including tests, and do not
  list anything you did not change.
  If a TypeScript file you created or changed does not already start
  with this line, add it as the first line:
  // AI-assisted: see AI-ATTRIBUTION.md

## Cursor Cloud specific instructions

Cloud Builds run the install command in `.cursor/environment.json` from the repo root: install the root workspaces, install `tweeter-server` (it is not a workspace), then build `tweeter-shared`. Re-run that same command when `package.json` or a lockfile changes. `tweeter-shared` publishes `dist/`; the server and the web package resolve that build.

The web app is a Vite dev server. The environment starts it with `npm start` in `tweeter-web` and exposes port 5173. Vite is configured with `server.open`, so it tries to open a browser; the server still listens if that fails. There is no local API process. The client calls the deployed API.

From `tweeter-web`, `npm test` runs Jest and `npm run build` typechecks and builds. From `tweeter-server`, `npm run build` compiles. Do not run `terraform apply` or `npm run package:lambda` unless the task asks for a deploy. AWS credentials are not in this repo.
