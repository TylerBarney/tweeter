# Lambda and API Gateway

Region `us-east-1`. One edge-optimized REST API named `tweeter-api`, deployed to a stage named `dev`. Terraform lives in `terraform/`. The AWS provider is `hashicorp/aws` version `>= 6.21.0`, which is what accepts runtime `nodejs24.x`. State stays local and is gitignored. Keep `.terraform.lock.hcl`. Do not destroy the stack unless asked.

## Reuse these

Do not create a second copy of any of these.

- Role `tweeter-lambda-role` (`aws_iam_role.lambda`). `lambda.amazonaws.com` can assume it. Attached policies: `AWSLambdaBasicExecutionRole` and `CloudWatchLogsFullAccess`. Inline policy `tweeter-lambda-data` (`aws_iam_role_policy.lambda_data`) grants DynamoDB data actions on the tables below and `s3:*` on the profile-image bucket.
- Layer `tweeter-dependencies` from `tweeter-server/layer.zip`, with `compatible_runtimes = ["nodejs24.x"]`. The zip root is `nodejs/node_modules/` and contains `tweeter-shared`, `date-fns`, `uuid`, `bcryptjs`, `@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb`, `@aws-sdk/client-s3`, and the packages those depend on.
- `tweeter-server/function.zip`, the compiled `tweeter-server/dist` tree. Every function uses this same zip. Terraform does not build either zip.
- REST API `aws_api_gateway_rest_api.tweeter`, deployment `aws_api_gateway_deployment.dev`, and stage `aws_api_gateway_stage.dev`.

If either zip is missing, stop and tell the user to run `npm run package:lambda` in `tweeter-server`.

## Request path

`POST /followee/list` with `Content-Type: application/json` hits an `AWS` integration, not `AWS_PROXY`. The `application/json` mapping template is `$input.json('$')`, so the Lambda event is the JSON body. The handler returns a response object. HTTP 200 sends that object through unchanged. There is no response mapping template.

A normal return stays 200, including `{ "success": false, ... }`. HTTP 400 and 500 are only for thrown errors:

- 400 when `errorMessage` matches `^\[Bad Request\].*`
- 500 when `errorMessage` matches `^\[Server Error\].*`

The 200 integration response has no selection pattern. It is the default. Do not add a catch-all `.*` pattern. The error body is the Lambda error JSON, passed through.

200, 400, and 500 each declare `Access-Control-Allow-Origin` and map it to `'*'`, including the single quotes. OPTIONS on the same resource is a `MOCK` integration that returns 200 with:

- `Access-Control-Allow-Origin` = `'*'`
- `Access-Control-Allow-Headers` = `'Content-Type,X-Amz-Date,Authorization,X-Api-Key,X-Amz-Security-Token'`
- `Access-Control-Allow-Methods` = `'POST,OPTIONS'`

Authorization on the method is `NONE`. When a call needs a token, the token is a field in the JSON body.

## Current routes

POST `/followee/list` invokes function `GetFollowees`, handler `lambda/follow/GetFolloweesLambda.handler`. It calls `FollowService.loadMoreFollowees`. Terraform output `followee_list_url` is the deployed URL.

POST `/follower/list` invokes function `GetFollowers`, handler `lambda/follow/GetFollowersLambda.handler`. It calls `FollowService.loadMoreFollowers`. Terraform output `follower_list_url` is the deployed URL.

Both follow events are a `PagedUserItemRequest`: `token`, `alias`, `pageSize` (a JSON number), and `lastItem` (`UserDto` or null). Both return a `PagedUserItemResponse`: `success`, `message`, `hasMore`, and `items`. Both services read pages from the follows table.

POST `/stories/list` invokes function `GetStories`, handler `lambda/status/GetStoriesLambda.handler`. It calls `StatusService.loadMoreStoryItems`. Terraform output `stories_list_url` is the deployed URL.

POST `/feed/list` invokes function `GetFeed`, handler `lambda/status/GetFeedLambda.handler`. It calls `StatusService.loadMoreFeedItems`. Terraform output `feed_list_url` is the deployed URL.

Both status-page events are a `PagedUserStatusItemRequest`: `token`, `alias`, `pageSize`, and `lastItem` (`StatusDto` or null). Both return a `PagedStatusItemResponse`. The story service reads `tweeter-story`. The feed service reads `tweeter-feed`.

POST `/status/post` invokes function `PostStatus`, handler `lambda/status/PostStatusLambda.handler`. It calls `StatusService.postStatus`. Terraform output `status_post_url` is the deployed URL. The event is a `PostStatusRequest`: `token` and `newStatus` (`StatusDto`). The return value is a `TweeterResponse`: `success` and `message`. `postStatus` writes the story item and enqueues one fan-out message. Follower feeds are filled by the queues in [status-fanout.md](status-fanout.md). `PostStatusFanOut` and `UpdateFeeds` have no API route.

POST `/followee/count` invokes function `GetFolloweeCount`, handler `lambda/follow/GetFolloweeCountLambda.handler`. It calls `FollowService.getFolloweeCount`. Terraform output `followee_count_url` is the deployed URL.

POST `/follower/count` invokes function `GetFollowerCount`, handler `lambda/follow/GetFollowerCountLambda.handler`. It calls `FollowService.getFollowerCount`. Terraform output `follower_count_url` is the deployed URL.

POST `/follow`, POST `/unfollow`, POST `/followee/count`, and POST `/follower/count` all take a `FollowRequest`: `token` and `user` (`UserDto`). `/follow` invokes function `Follow`, handler `lambda/follow/FollowLambda.handler`, and calls `FollowService.follow`. Terraform output `follow_url` is the deployed URL. `/unfollow` invokes function `Unfollow`, handler `lambda/follow/UnfollowLambda.handler`, and calls `FollowService.unfollow`. Terraform output `unfollow_url` is the deployed URL. Both return a `FollowResponse`: `success`, `message`, `followerCount`, and `followeeCount`, and both handlers are built by `createFollowHandler`. Follow and unfollow write the edge and the two counts in DynamoDB, then return those counts. The count routes return a `FollowCountResponse`: `success`, `message`, and `count`. Both count handlers are built by `createFollowCountHandler`. Each count is the stored `followerCount` or `followeeCount`.

POST `/follower/status` invokes function `GetFollowerStatus`, handler `lambda/follow/GetFollowerStatusLambda.handler`. It calls `FollowService.getIsFollowerStatus`. Terraform output `follower_status_url` is the deployed URL. The event is a `FollowerStatusRequest`, which extends `FollowRequest` with `selectedUser` (`UserDto`). The return value is a `FollowerStatusResponse`: `success`, `message`, and `isFollower`. The boolean is a read of the follows table.

POST `/user/get` invokes function `GetUser`, handler `lambda/user/GetUserLambda.handler`. It calls `UserService.getUser`. Terraform output `user_get_url` is the deployed URL. The event is a `UserRequest`: `token` and `alias`. The return value is a `UserResponse`: `success`, `message`, and `user` (`UserDto` or null). The handler authorizes the token, then loads the user from the users table.

POST `/user/login` invokes function `Login`, handler `lambda/user/LoginLambda.handler`. It calls `AuthorizationService.login`. Terraform output `user_login_url` is the deployed URL. The event is a `LoginRequest`: `alias` and `password`.

POST `/user/register` invokes function `Register`, handler `lambda/user/RegisterLambda.handler`. It calls `UserService.register`. Terraform output `user_register_url` is the deployed URL. The event is a `RegisterRequest`, which extends `LoginRequest` with `firstName`, `lastName`, `userImageBytes` (a string), and `imageFileExtension`.

Both return an `AuthenticationResponse`: `success`, `message`, `user` (`UserDto`), and `authToken` (`AuthTokenDto`). Both handlers are built by `createAuthenticationHandler`. `login` compares the password with the stored bcrypt hash and returns that user with a new auth token. An empty alias, or an alias and password that do not match, throws `[Bad Request]`. `register` stores a bcrypt hash and the profile image, then signs the user in. A taken alias throws `[Bad Request]`. Neither handler throws `[Server Error]`. Both routes still have the shared 200, 400, and 500 integration responses.

POST `/user/logout` invokes function `Logout`, handler `lambda/user/LogoutLambda.handler`. It calls `UserService.logout`. Terraform output `user_logout_url` is the deployed URL. The event is a `TokenRequest`: `token`. The return value is a `TweeterResponse`: `success` and `message`. The handler authorizes the token, then deletes it. A missing or expired token throws `[Bad Request]`. The route has the shared 200, 400, and 500 integration responses.

Every handler that receives a token calls `AuthorizationService` before its service method. A missing, unknown, or expired token throws `[Bad Request] User is not authorized`, which API Gateway maps to 400. Login and register check the password instead, because those requests have no session yet. A token lasts 30 minutes from its last successful use.

`TweeterRequest` has no fields. `TokenRequest` extends it and adds `token`. `UserRequest` adds `alias`. `PagedItemRequest` extends `UserRequest` and adds `pageSize` and `lastItem`. `PostStatusRequest` does not extend `UserRequest`. `FollowRequest` carries the user as a `UserDto`. `FollowerStatusRequest` adds the selected user. `LoginRequest` adds `alias` and `password` and does not include a token. `RegisterRequest` extends `LoginRequest`. A route key with one segment, such as `follow` or `unfollow`, is a resource on the API root. A key with two segments still uses the first segment as the parent.

Handlers live in `local.lambda_handlers` in `terraform/lambda.tf`. Routes live in `local.routes` in `terraform/api.tf`. A route key is the path without a leading slash, such as `follower/list` or `follow`. The first segment of a two-part key is the parent resource, so another route under `/followee/...` reuses that parent and adds a sibling of `list`. POST, OPTIONS, CORS, the 400 and 500 selection patterns, the invoke permission, the deployment trigger, and `local.method_docs` are all generated from those maps.

Each route sets `request_model` and `response_model`. Those names are `aws_api_gateway_model` resources in `terraform/models.tf`. The POST method attaches the request model for `application/json`, and the 200 method response attaches the response model. No request validator is attached, so the models are for the exported Swagger and do not reject calls. A field that can be null keeps its value type, and its description says when it is null. DTO models are created first, then `StatusDto`, then the request and response models, because a model `$ref` has to exist before the model that points at it.

## Adding another function and route

1. Add `tweeter-server/src/lambda/<area>/<Name>Lambda.ts`. Export `handler`. The argument is the shared request type, not an API Gateway proxy event. Return the shared response type. Call the server service. Throw a message starting with `[Bad Request]` or `[Server Error]` only when that status is required.
2. Export any new shared request or response type from `tweeter-shared/src/index.ts` by name.
3. From `tweeter-server`, run `npm run package:lambda`. That rebuilds both zips. Do not zip inside Terraform.
4. Add one entry to `local.lambda_handlers`. `function_name` is the handler name, such as `GetFollowers`. `handler` is the path under `dist` without `.js`, plus `.handler`, such as `lambda/follow/GetFollowersLambda.handler`. Every function already shares the zip, hash, `nodejs24.x` runtime, role, layer, policy-attachment dependency, and zip-file precondition.
5. Add one entry to `local.routes`. The key is the path, such as `follower/list`. `function_key` matches the lambda map. `description` is the POST method documentation. `request_model` and `response_model` are the shared type names. Add any new model to `terraform/models.tf` in the DTO map, the `StatusDto` map, or the request and response map, matching the dependency order above. That entry creates the path resources, the POST integration (`AWS`, not `AWS_PROXY`, template `$input.json('$')`, authorization `NONE`), the 200, 400, and 500 responses, the OPTIONS mock, the invoke permission for `/*/POST/<path>` only, and both Documentation tab entries. The documentation version id is a hash of those descriptions, and the `dev` stage already points at `aws_api_gateway_documentation_version.published`.
6. The deployment already depends on the route resources and hashes `local.routes` and the model schemas. A new map entry redeploys the `dev` stage. Do not add a copied method block.
7. Add an output in `terraform/outputs.tf`: `"${aws_api_gateway_stage.dev.invoke_url}/<path>"`.

Status fan-out uses the queues in `terraform/queue.tf`. Do not add another queue unless the task asks for it. DynamoDB and the profile-image bucket already exist; do not create a second copy. Do not change a handler's request or response types to fit API Gateway.

## Data stores

Terraform in `terraform/data.tf` creates the tables and the bucket. The default DAO factory supplies the DynamoDB and S3 implementations. Every Lambda receives the names in its environment. Queue Lambdas and queue URLs are described in [status-fanout.md](status-fanout.md).

Provisioned capacity lives in `local.dynamodb_capacity`. The sum of read capacity and the sum of write capacity, including the followers index, stay at or under 25 so the account stays in the DynamoDB free tier. A check named `dynamodb_free_tier` rejects a plan that goes over. Raise a number only for a short pass-off, then put it back. Do not enable DAX. Do not add CloudWatch alarms for these tables. The free tier allows 8 alarms, and creating or editing a table in the console can recreate them.

Table names, keys, the followers index, and item attributes are in [dynamoDB.md](dynamoDB.md).

Profile images use bucket `aws_s3_bucket.profile_images` (`tweeter-profile-images-<account id>`). Object ownership is `BucketOwnerPreferred`, so object ACLs work. Block Public Access blocks nothing. Register writes the object at `image/<fileName>` with ACL `public-read`. The bucket policy allows public `s3:GetObject` on `image/*`. The public URL is `https://<bucket>.s3.us-east-1.amazonaws.com/image/<fileName>`.

Lambda environment variables: `USERS_TABLE`, `AUTH_TOKENS_TABLE`, `FOLLOWS_TABLE`, `FOLLOWS_FOLLOWERS_INDEX`, `STORY_TABLE`, `FEED_TABLE`, `PROFILE_IMAGE_BUCKET`, `PROFILE_IMAGE_PREFIX`, `POST_STATUS_QUEUE_URL`, `FEED_UPDATE_QUEUE_URL`.

## Checks

From `terraform/`, `terraform init -backend=false` and `terraform validate` must pass. Run `terraform apply` only when the task says to deploy. After apply, call the new handler directly and POST that same JSON to the new URL. The status is 200, `Access-Control-Allow-Origin` is `*`, and the body equals the handler's return value. Delete every temporary test file, test script, and test-only dependency before finishing. Do not test the 400 and 500 patterns unless that handler throws `[Bad Request]` or `[Server Error]`.
