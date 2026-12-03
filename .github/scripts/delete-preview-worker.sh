#!/usr/bin/env bash
# Delete a preview Worker. Tolerates a Worker that never existed, but fails
# when a live Worker survives its delete retries. Replaces the old
# `echo y | npx wrangler delete ... || true` in preview.yml's cleanup job and
# preview-reconcile.yml's sweep: || true also swallowed real API failures, so
# a transient 503 left a live Worker behind while the callers went on to delete
# the environment — the only thing preview-reconcile.yml sweeps by — orphaning
# the Worker forever (blogstack-web-olive-pr-63 lived three months that way).
#
# Exit 0: the Worker is gone (deleted, or never existed). Exit 1: still live
# after RETRY_MAX_ATTEMPTS — keep the environment and let reconcile retry.
set -euo pipefail

name="${1:?usage: delete-preview-worker.sh <worker-name>}"
: "${CLOUDFLARE_API_TOKEN:?CLOUDFLARE_API_TOKEN must be set}"
: "${CLOUDFLARE_ACCOUNT_ID:?CLOUDFLARE_ACCOUNT_ID must be set}"

exists() {
  curl -fsS -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
    "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/workers/services/$name" \
    >/dev/null 2>&1
}

if ! exists; then
  echo "Preview Worker $name does not exist — nothing to delete."
  exit 0
fi

max_attempts="${RETRY_MAX_ATTEMPTS:-3}"
base_delay="${RETRY_BASE_DELAY_SECONDS:-10}"

attempt=1
until echo y | npx wrangler delete --name "$name"; do
  # wrangler can error after a server-side delete succeeded — verify, don't retry.
  if ! exists; then
    echo "Preview Worker $name is gone despite the error above."
    exit 0
  fi
  if [ "$attempt" -ge "$max_attempts" ]; then
    echo "::error::Preview Worker $name is still live after $attempt delete attempts" >&2
    exit 1
  fi
  delay=$((base_delay * attempt))
  echo "wrangler delete of $name failed (attempt $attempt/$max_attempts), retrying in ${delay}s..." >&2
  sleep "$delay"
  attempt=$((attempt + 1))
done
