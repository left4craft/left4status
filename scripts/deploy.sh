#!/usr/bin/env bash
set -euo pipefail
: "${ARTIFACT_BUCKET:?Set ARTIFACT_BUCKET from bootstrap outputs}"
: "${RUNTIME_BOUNDARY:?Set RUNTIME_BOUNDARY from bootstrap outputs}"
export AWS_REGION=ca-central-1
export AWS_DEFAULT_REGION="$AWS_REGION"
export AWS_PAGER=""
stack=left4status-v3
aws amplifygen3 help >/dev/null
sam deploy --stack-name "$stack" --template-file infrastructure/template.yaml \
  --region "$AWS_REGION" --s3-bucket "$ARTIFACT_BUCKET" --s3-prefix "$stack" \
  --capabilities CAPABILITY_IAM --no-confirm-changeset --no-fail-on-empty-changeset \
  --parameter-overrides "RuntimeBoundary=$RUNTIME_BOUNDARY" "EnableAlerts=${ENABLE_ALERTS:-false}"
api=$(aws cloudformation describe-stacks --stack-name "$stack" \
  --query "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue" --output text)
curl --retry 5 --retry-all-errors --max-time 15 --fail --silent --show-error "${api}v1/status" | jq -e '.services | type == "array"'
node scripts/configure-site.mjs "$api"
aws amplifygen3 deploy --env production --prebuilt
aws cloudformation describe-stacks --stack-name "$stack" --query 'Stacks[0].Outputs' --output table
