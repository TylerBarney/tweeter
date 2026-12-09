#!/usr/bin/env bash
# Raise capacity only for a load or the pass-off check, then run down in the same hour.
set -euo pipefail

region="${AWS_REGION:-us-east-1}"

wait_active() {
  local table="$1"
  while true; do
    local status index_status
    status="$(aws dynamodb describe-table \
      --region "$region" \
      --table-name "$table" \
      --query 'Table.TableStatus' \
      --output text)"
    index_status="$(aws dynamodb describe-table \
      --region "$region" \
      --table-name "$table" \
      --query 'Table.GlobalSecondaryIndexes[].IndexStatus' \
      --output text)"
    if [[ "$status" == "ACTIVE" && "$index_status" != *UPDATING* && "$index_status" != *CREATING* ]]; then
      return
    fi
    sleep 2
  done
}

update_table() {
  local table="$1"
  local read_capacity="$2"
  local write_capacity="$3"
  local current
  current="$(aws dynamodb describe-table \
    --region "$region" \
    --table-name "$table" \
    --query 'Table.ProvisionedThroughput.[ReadCapacityUnits,WriteCapacityUnits]' \
    --output text)"
  if [[ "$current" == "${read_capacity}	${write_capacity}" ]]; then
    return
  fi
  aws dynamodb update-table \
    --region "$region" \
    --table-name "$table" \
    --provisioned-throughput "ReadCapacityUnits=${read_capacity},WriteCapacityUnits=${write_capacity}"
  wait_active "$table"
}

update_index() {
  local table="$1"
  local index="$2"
  local read_capacity="$3"
  local write_capacity="$4"
  local current
  current="$(aws dynamodb describe-table \
    --region "$region" \
    --table-name "$table" \
    --query "Table.GlobalSecondaryIndexes[?IndexName=='${index}'].ProvisionedThroughput.[ReadCapacityUnits,WriteCapacityUnits]" \
    --output text)"
  if [[ "$current" == "${read_capacity}	${write_capacity}" ]]; then
    return
  fi
  aws dynamodb update-table \
    --region "$region" \
    --table-name "$table" \
    --global-secondary-index-updates "[{\"Update\":{\"IndexName\":\"${index}\",\"ProvisionedThroughput\":{\"ReadCapacityUnits\":${read_capacity},\"WriteCapacityUnits\":${write_capacity}}}}]"
  wait_active "$table"
}

load_up() {
  update_table tweeter-users 2 200
  update_table tweeter-follows 2 200
  update_index tweeter-follows followers 2 200
}

test_up() {
  update_table tweeter-feed 100 100
  update_index tweeter-follows followers 100 1
}

down() {
  update_table tweeter-users 2 2
  update_table tweeter-auth-tokens 2 2
  update_table tweeter-follows 2 1
  update_index tweeter-follows followers 2 1
  update_table tweeter-story 2 2
  update_table tweeter-feed 5 10
}

case "${1:-}" in
  load-up) load_up ;;
  test-up) test_up ;;
  down) down ;;
  *)
    echo "Usage: $0 load-up|test-up|down" >&2
    exit 1
    ;;
esac
