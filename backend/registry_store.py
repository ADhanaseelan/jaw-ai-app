"""Registry storage contract. No AWS resource is provisioned by this module."""
from copy import deepcopy
from threading import RLock


class Conflict(Exception):
    """A conditional create/update lost a race."""


class MemoryRegistry:
    """Explicit, volatile development/test store; never a production fallback."""

    def __init__(self):
        self._items = {}
        self._lock = RLock()

    def get(self, pk, sk):
        with self._lock:
            return deepcopy(self._items.get((pk, sk)))

    def list(self, pk):
        with self._lock:
            return [deepcopy(v) for (p, _), v in self._items.items() if p == pk]

    def commit(self, changes):
        """Atomically put/delete (item, expected_revision). Delete uses __delete__ marker."""
        with self._lock:
            keys = set()
            for item, expected in changes:
                key = item["PK"], item["SK"]
                if key in keys:
                    raise ValueError("Duplicate transaction key")
                keys.add(key)
                old = self._items.get(key)
                if (expected is None and old is not None) or (
                    expected is not None and (old is None or old["revision"] != expected)
                ):
                    raise Conflict()
            for item, _ in changes:
                key = (item["PK"], item["SK"])
                if item.get("__delete__") is True:
                    self._items.pop(key, None)
                else:
                    self._items[key] = deepcopy(item)


class DynamoRegistry:
    """DynamoDB Standard table, String PK/SK; use an EC2 IAM role, not static keys."""

    def __init__(self, table, region="ap-southeast-2", client=None):
        from boto3.dynamodb.types import TypeDeserializer, TypeSerializer
        import boto3
        self._client = client or boto3.client("dynamodb", region_name=region)
        self._table = table
        self._ser = TypeSerializer()
        self._des = TypeDeserializer()

    def _encode(self, item):
        return {k: self._ser.serialize(v) for k, v in item.items()}

    def _decode(self, item):
        return {k: self._des.deserialize(v) for k, v in item.items()}

    def get(self, pk, sk):
        result = self._client.get_item(
            TableName=self._table, Key=self._encode({"PK": pk, "SK": sk}),
            ConsistentRead=True,
        )
        return self._decode(result["Item"]) if "Item" in result else None

    def list(self, pk):
        args = dict(TableName=self._table, KeyConditionExpression="#p = :p",
                    ExpressionAttributeNames={"#p": "PK"},
                    ExpressionAttributeValues={":p": self._ser.serialize(pk)},
                    ConsistentRead=True)
        rows = []
        while True:
            result = self._client.query(**args)
            rows.extend(self._decode(item) for item in result["Items"])
            if not result.get("LastEvaluatedKey"):
                return rows
            args["ExclusiveStartKey"] = result["LastEvaluatedKey"]

    def commit(self, changes):
        from botocore.exceptions import ClientError
        puts = []
        for item, expected in changes:
            deleting = item.get("__delete__") is True
            if deleting and expected is None:
                raise ValueError("Deletion requires an expected revision")
            put = (dict(TableName=self._table, Key=self._encode({"PK":item["PK"],"SK":item["SK"]}))
                   if deleting else dict(TableName=self._table, Item=self._encode(item)))
            if expected is None:
                put.update(ConditionExpression="attribute_not_exists(#p)",
                           ExpressionAttributeNames={"#p": "PK"})
            else:
                put.update(ConditionExpression="#r = :r",
                           ExpressionAttributeNames={"#r": "revision"},
                           ExpressionAttributeValues={":r": self._ser.serialize(expected)})
            puts.append({"Delete" if deleting else "Put": put})
        try:
            self._client.transact_write_items(TransactItems=puts)
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "TransactionCanceledException" and any(
                reason.get("Code") == "ConditionalCheckFailed"
                for reason in exc.response.get("CancellationReasons", [])
            ):
                raise Conflict() from exc
            raise
