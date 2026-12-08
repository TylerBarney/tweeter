resource "aws_sqs_queue" "post_status_dlq" {
  name = "tweeter-post-status-dlq"
}

resource "aws_sqs_queue" "feed_updates_dlq" {
  name = "tweeter-feed-updates-dlq"
}

resource "aws_sqs_queue" "post_status" {
  name                       = "tweeter-post-status"
  receive_wait_time_seconds  = 20
  visibility_timeout_seconds = 360

  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.post_status_dlq.arn
    maxReceiveCount     = 3
  })
}

resource "aws_sqs_queue" "feed_updates" {
  name                       = "tweeter-feed-updates"
  receive_wait_time_seconds  = 20
  visibility_timeout_seconds = 540

  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.feed_updates_dlq.arn
    maxReceiveCount     = 3
  })
}
