# Staging Lambda Compute Design

## Goal

Add the Lambda compute layer for the isolated staging account without changing or replacing the existing DynamoDB/KMS foundation resources.

## Scope

- Five Java 21 Lambda functions matching the repository modules.
- Separate execution roles with shared application table/KMS access and function-specific permissions.
- Explicit CloudWatch log groups with finite retention.
- EventBridge Scheduler execution role for application-created user schedules.
- Disabled-by-default automation timer.
- Optional SQS event source mapping for the state reconciler, enabled only after the queue exists.
- CloudFormation exports from the foundation stack for cross-stack IAM references.

## Non-goals

- No API Gateway, SQS queue, DLQ, S3 bucket, website, Alexa skill, or Login with Amazon resource is created in this slice.
- No production account or production resource is referenced.
- No VPC or NAT Gateway is created.
- No deployment is performed automatically.

## Design decisions

The compute resources are kept in a separate stack so Lambda changes cannot accidentally replace stateful DynamoDB or KMS resources. Lambda deployment packages are supplied from an existing private artifact bucket because CloudFormation cannot create a function from a missing JAR object.

The state reconciler mapping and automation schedule are disabled by default. The first deployment therefore creates inert compute resources that can be inspected before triggers are enabled. The application-created schedules remain runtime resources: CloudFormation creates only the IAM role that EventBridge Scheduler uses to invoke `sqs-handler`.

The current application uses a customer-managed KMS key for credential encryption, while DynamoDB tables continue to use DynamoDB server-side encryption as configured by the foundation stack. The SQS queue remains a dependency of the next infrastructure slice.

## Acceptance criteria

1. The compute template defines all five current Lambda handlers with Java 21.
2. Each function has a separate execution role and explicit 14-day log group.
3. Lambda roles can access the foundation tables and application KMS key through exported foundation outputs.
4. API and Alexa roles can create/delete application schedules and pass only the Scheduler execution role.
5. The automation processor can asynchronously invoke itself.
6. The state reconciler mapping is disabled unless explicitly enabled.
7. The automation timer is disabled until explicitly enabled.
8. No foundation table or KMS resource is deleted, replaced, or renamed by the compute stack.

## Known follow-ups

- Create the FIFO reconciliation queue and DLQ, then enable the state reconciler mapping.
- Add API Gateway for the REST proxy Lambda.
- Parameterize the hardcoded graph bucket in `GraphManagementService` before enabling graph generation in staging.
- Move Alexa client secrets to SSM Parameter Store SecureString.
- Update the SQS handler to report failed records so malformed messages can reach the DLQ correctly.
