locals {
  function_zip = "${path.module}/../tweeter-server/function.zip"
  layer_zip    = "${path.module}/../tweeter-server/layer.zip"
  lambda_policy_arns = toset([
    "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole",
    "arn:aws:iam::aws:policy/CloudWatchLogsFullAccess",
  ])
  lambda_handlers = {
    get_followees = {
      function_name = "GetFollowees"
      handler       = "lambda/follow/GetFolloweesLambda.handler"
    }
    get_followers = {
      function_name = "GetFollowers"
      handler       = "lambda/follow/GetFollowersLambda.handler"
    }
    get_stories = {
      function_name = "GetStories"
      handler       = "lambda/status/GetStoriesLambda.handler"
    }
    get_feed = {
      function_name = "GetFeed"
      handler       = "lambda/status/GetFeedLambda.handler"
    }
    post_status = {
      function_name = "PostStatus"
      handler       = "lambda/status/PostStatusLambda.handler"
    }
    get_followee_count = {
      function_name = "GetFolloweeCount"
      handler       = "lambda/follow/GetFolloweeCountLambda.handler"
    }
    get_follower_count = {
      function_name = "GetFollowerCount"
      handler       = "lambda/follow/GetFollowerCountLambda.handler"
    }
    follow = {
      function_name = "Follow"
      handler       = "lambda/follow/FollowLambda.handler"
    }
    unfollow = {
      function_name = "Unfollow"
      handler       = "lambda/follow/UnfollowLambda.handler"
    }
    get_follower_status = {
      function_name = "GetFollowerStatus"
      handler       = "lambda/follow/GetFollowerStatusLambda.handler"
    }
    get_user = {
      function_name = "GetUser"
      handler       = "lambda/user/GetUserLambda.handler"
    }
    login = {
      function_name = "Login"
      handler       = "lambda/user/LoginLambda.handler"
    }
    register = {
      function_name = "Register"
      handler       = "lambda/user/RegisterLambda.handler"
    }
    logout = {
      function_name = "Logout"
      handler       = "lambda/user/LogoutLambda.handler"
    }
    post_status_fanout = {
      function_name = "PostStatusFanOut"
      handler       = "lambda/status/PostStatusFanOutLambda.handler"
    }
    update_feeds = {
      function_name = "UpdateFeeds"
      handler       = "lambda/status/UpdateFeedsLambda.handler"
    }
  }
  lambda_timeout_seconds = {
    post_status_fanout = 60
    update_feeds       = 90
  }
}

resource "aws_iam_role" "lambda" {
  name = "tweeter-lambda-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = "sts:AssumeRole"
        Principal = {
          Service = "lambda.amazonaws.com"
        }
      }
    ]
  })
}

resource "aws_iam_role_policy_attachment" "lambda" {
  for_each = local.lambda_policy_arns

  role       = aws_iam_role.lambda.name
  policy_arn = each.value
}

resource "aws_lambda_layer_version" "dependencies" {
  filename            = local.layer_zip
  layer_name          = "tweeter-dependencies"
  compatible_runtimes = ["nodejs24.x"]
  source_code_hash    = filebase64sha256(local.layer_zip)

  lifecycle {
    create_before_destroy = true

    precondition {
      condition     = fileexists(local.layer_zip)
      error_message = "Missing tweeter-server/layer.zip. Run npm run package:lambda in tweeter-server."
    }
  }
}

resource "aws_lambda_function" "handler" {
  for_each = local.lambda_handlers

  function_name    = each.value.function_name
  filename         = local.function_zip
  source_code_hash = filebase64sha256(local.function_zip)
  handler          = each.value.handler
  runtime          = "nodejs24.x"
  role             = aws_iam_role.lambda.arn
  layers           = [aws_lambda_layer_version.dependencies.arn]
  memory_size      = 256
  timeout          = lookup(local.lambda_timeout_seconds, each.key, 15)

  environment {
    variables = {
      USERS_TABLE             = aws_dynamodb_table.users.name
      AUTH_TOKENS_TABLE       = aws_dynamodb_table.auth_tokens.name
      FOLLOWS_TABLE           = aws_dynamodb_table.follows.name
      FOLLOWS_FOLLOWERS_INDEX = local.followers_index_name
      STORY_TABLE             = aws_dynamodb_table.story.name
      FEED_TABLE              = aws_dynamodb_table.feed.name
      PROFILE_IMAGE_BUCKET    = aws_s3_bucket.profile_images.bucket
      PROFILE_IMAGE_PREFIX    = local.profile_image_prefix
      POST_STATUS_QUEUE_URL   = aws_sqs_queue.post_status.url
      FEED_UPDATE_QUEUE_URL   = aws_sqs_queue.feed_updates.url
    }
  }

  depends_on = [
    aws_iam_role_policy_attachment.lambda,
    aws_iam_role_policy.lambda_data,
  ]

  lifecycle {
    precondition {
      condition     = fileexists(local.function_zip)
      error_message = "Missing tweeter-server/function.zip. Run npm run package:lambda in tweeter-server."
    }
  }
}

resource "aws_lambda_event_source_mapping" "status_queue" {
  for_each = {
    post_status_fanout = aws_sqs_queue.post_status.arn
    update_feeds       = aws_sqs_queue.feed_updates.arn
  }

  event_source_arn        = each.value
  function_name           = aws_lambda_function.handler[each.key].arn
  batch_size              = 1
  function_response_types = ["ReportBatchItemFailures"]

  scaling_config {
    maximum_concurrency = 2
  }
}
