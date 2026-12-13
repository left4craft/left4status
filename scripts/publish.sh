#!/usr/bin/env bash
set -euo pipefail
archive=${1:?Pass the configured static site ZIP}
app=d34l46zfs2w4cr
branch=main
target=(--app-id "$app" --branch-name "$branch" --region ca-central-1)

unzip -tq "$archive" >/dev/null
config=$(unzip -p "$archive" status-config.json | jq -er '.api')
deployment=$(aws amplify create-deployment "${target[@]}" --output json)
job=$(jq -er '.jobId' <<<"$deployment")
upload=$(jq -er '.zipUploadUrl' <<<"$deployment")
# Pass the temporary URL on stdin to keep it out of process arguments and logs.
printf 'url = "%s"\n' "$upload" | curl --config - --proto '=https' --fail --silent --show-error \
  --retry 3 --max-time 120 --upload-file "$archive" --output /dev/null
unset deployment upload
aws amplify start-deployment "${target[@]}" --job-id "$job" >/dev/null

for attempt in {1..60}; do
  state=$(aws amplify get-job "${target[@]}" --job-id "$job" --query 'job.summary.status' --output text)
  echo "Amplify Hosting job $job is $state"
  case "$state" in
    SUCCEED)
      site="https://$branch.$app.amplifyapp.com"
      for check in {1..12}; do
        if curl -fsS --max-time 10 "$site/status-config.json?job=$job" | jq -e --arg api "$config" '.api == $api' >/dev/null; then
          echo "Verified site configuration at $site"
          exit 0
        fi
        sleep 5
      done
      echo "Published site is missing the expected API configuration" >&2
      exit 1 ;;
    PENDING|PROVISIONING|RUNNING) sleep 10 ;;
    *) echo "Check Amplify Hosting job $job" >&2; exit 1 ;;
  esac
done
echo "Timed out waiting for Amplify Hosting job $job" >&2
exit 1
