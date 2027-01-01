# Staging Foundation Design

## Goal

Create the first reusable infrastructure slice for the MyZappi staging account: one regional KMS key and the session DynamoDB table, managed by AWS SAM/CloudFormation.

## Scope

- Target environment: the separate MyZappi staging AWS account in `eu-west-1`.
- Resources: one customer-managed KMS key with an alias and one DynamoDB `session` table.
- The table uses the existing `session-id` partition key and enables TTL on `ttl`.
- The table uses DynamoDB on-demand billing for a low-traffic learning environment.
- Resource names are prefixed with the configurable environment name.
- CloudFormation outputs expose the key ARN, alias ARN, table name, and table ARN for later slices.

## Non-goals

- Do not modify, import, or deploy anything to the production account.
- Do not create Lambda functions, API Gateway resources, SQS queues, or EventBridge schedules yet.
- Do not migrate or copy production data or credentials.
- Do not configure organization policies, CI/CD, or cross-account access in this slice.

## Design decisions

The template uses AWS SAM syntax with ordinary CloudFormation resources where the resource has configuration-specific properties. A customer-managed KMS key is created now so later application slices can use the same staging key for application-level credential encryption. The session table is intentionally isolated from production through the staging account, while its physical name remains aligned with the application’s existing table contract.

The KMS key policy initially grants the owning account root principal full key administration. Lambda execution permissions will be added alongside the application resources in a later slice, keeping this foundation stack narrowly scoped.

## Acceptance criteria

1. The template parses as valid YAML.
2. The template contains an AWS SAM transform and only the foundation resources described above.
3. The session table has partition key `session-id` of type String.
4. TTL is enabled for attribute `ttl`.
5. The KMS key has automatic rotation enabled and the documented `alias/myZappiApiKey` alias.
6. The stack exposes stable outputs for later templates or deployment commands.
7. No production AWS account or application resource is referenced.

## Verification and rollback

Validate the template locally before deployment. In the staging account, deploy the stack, describe the table and key, verify the TTL setting, and then run a harmless test write/read/delete against the session table. The stack can be deleted after verification; the first slice contains no production data.
