#!/usr/bin/env bash
# Preview only. On an update this uploads a private build, then creates a change set.
set -euo pipefail
cd "$(dirname "$0")/.."
export AWS_PAGER=''
export AWS_REGION=ap-southeast-2
stack=${WARMLINK_STACK:-warmlink-winter}
name=WarmLink-$(date -u +%Y%m%d%H%M%S)
template=file://infra/warmlink.yaml
aws cloudformation validate-template --template-body "$template" --query Capabilities
params=()
if existing=$(aws cloudformation describe-stacks --stack-name "$stack" --query 'Stacks[0].StackStatus' --output text 2>&1); then
  if [[ "$existing" != CREATE_COMPLETE && "$existing" != UPDATE_COMPLETE && "$existing" != UPDATE_ROLLBACK_COMPLETE ]]; then
    echo "Review stack status $existing before proceeding." >&2
    exit 1
  fi
  project=$(aws cloudformation describe-stacks --stack-name "$stack" --query "Stacks[0].Tags[?Key=='Project'].Value | [0]" --output text)
  [[ "$project" == WarmLink ]] || { echo 'Refusing to update an unrelated stack.' >&2; exit 1; }
  bucket=$(aws cloudformation describe-stacks --stack-name "$stack" --query "Stacks[0].Outputs[?OutputKey=='Bucket'].OutputValue | [0]" --output text)
  [[ -n "$bucket" && "$bucket" != None ]] || { echo 'Missing release bucket.' >&2; exit 1; }
  npm run cloud:build
  digest=$(shasum -a 256 build/cloud.zip | cut -c1-64)
  key=releases/$digest.zip
  aws s3 cp build/cloud.zip "s3://$bucket/$key" --sse AES256 --only-show-errors
  params=(--parameters "ParameterKey=Release,ParameterValue=$key")
  kind=UPDATE
  waiter=stack-update-complete
elif [[ "$existing" == *"ValidationError"* && "$existing" == *"does not exist"* ]]; then
  kind=CREATE
  waiter=stack-create-complete
else
  echo "$existing" >&2
  exit 1
fi
cs=$(aws cloudformation create-change-set --stack-name "$stack" --change-set-name "$name" \
  --change-set-type "$kind" --template-body "$template" --capabilities CAPABILITY_IAM \
  --tags Key=Project,Value=WarmLink Key=Stage,Value=Hackathon \
  ${params[@]+"${params[@]}"} --query Id --output text)
aws cloudformation wait change-set-create-complete --change-set-name "$cs" || true
aws cloudformation describe-change-set --change-set-name "$cs" \
  --query '[Status,StatusReason,Changes[*].ResourceChange.[Action,LogicalResourceId,Replacement]]'
aws cloudformation describe-events --change-set-name "$cs" \
  --query "OperationEvents[?EventType=='VALIDATION_ERROR'].[ValidationName,LogicalResourceId,ValidationPath,ValidationStatus,ValidationStatusReason]"
ready=$(aws cloudformation describe-change-set --change-set-name "$cs" --query Status --output text)
[[ "$ready" == CREATE_COMPLETE ]] || { echo 'No executable change set. Review the result above.' >&2; exit 1; }
echo "Review the proposed changes above. To apply this $kind in Sydney, run"
printf 'aws cloudformation execute-change-set --region ap-southeast-2 --stack-name %q --change-set-name %q\n' "$stack" "$name"
printf 'aws cloudformation %s %s --region ap-southeast-2 --stack-name %q\n' wait "$waiter" "$stack"
