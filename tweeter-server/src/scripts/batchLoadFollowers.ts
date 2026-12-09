// AI-assisted: see AI-ATTRIBUTION.md
// Raise the write capacity of tweeter-users, tweeter-follows, and the followers index before running this script, then lower that capacity afterward.

import bcrypt from "bcryptjs";
import { GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { Chunker } from "../model/Chunker";
import { getDocumentClient, requireEnv } from "../model/dao/dynamo/documentClient";
import { FollowBatchWriter } from "../model/load/FollowBatchWriter";
import { BatchUser, UserBatchWriter } from "../model/load/UserBatchWriter";

const USER_COUNT = 10000;
const LOAD_GROUP = 1000;
const PASSWORD = "password";
const PASSWORD_ROUNDS = 10;
const IMAGE_URL =
  "https://faculty.cs.byu.edu/~jwilkerson/cs340/tweeter/images/donald_duck.png";

async function main(): Promise<void> {
  const followeeAlias = process.argv[2];
  if (followeeAlias === undefined || followeeAlias.length === 0) {
    throw new Error(
      "Pass the celebrity alias, for example npm run load:followers -- @daisy",
    );
  }

  const client = getDocumentClient();
  const usersTable = requireEnv("USERS_TABLE");
  const followsTable = requireEnv("FOLLOWS_TABLE");
  const existing = await client.send(
    new GetCommand({
      TableName: usersTable,
      Key: { alias: followeeAlias },
    }),
  );
  if (existing.Item === undefined) {
    throw new Error(`Missing user ${followeeAlias}`);
  }

  const passwordHash = await bcrypt.hash(PASSWORD, PASSWORD_ROUNDS);
  const users = Array.from({ length: USER_COUNT }, (_, index) => {
    const number = index + 1;
    return {
      alias: `@donald${number}`,
      firstName: "Donald",
      lastName: String(number),
      imageUrl: IMAGE_URL,
      followerCount: 0,
      followeeCount: 1,
    };
  });

  const userWriter = new UserBatchWriter(client, usersTable);
  const followWriter = new FollowBatchWriter(client, followsTable);
  const groups = new Chunker<BatchUser>(LOAD_GROUP).split(users);
  for (const [index, group] of groups.entries()) {
    const first = index * LOAD_GROUP + 1;
    const last = first + group.length - 1;
    console.log(`Writing @donald${first} through @donald${last}`);
    await userWriter.put(group, passwordHash);
    await followWriter.put(
      followeeAlias,
      group.map((user) => user.alias),
    );
  }
  await client.send(
    new UpdateCommand({
      TableName: usersTable,
      Key: { alias: followeeAlias },
      UpdateExpression: "SET followerCount = :count",
      ConditionExpression: "attribute_exists(alias)",
      ExpressionAttributeValues: { ":count": USER_COUNT },
    }),
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
